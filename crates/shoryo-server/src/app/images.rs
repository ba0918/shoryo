mod composite;

use super::{ApiError, ApiResult, Shared, parse};
use axum::{
    extract::{Path, State},
    http::{StatusCode, header},
    response::IntoResponse,
};
use base64::prelude::*;
use image::{
    DynamicImage, ImageDecoder,
    codecs::{jpeg::JpegDecoder, png::PngDecoder, webp::WebPDecoder},
};
use serde::Deserialize;
use shoryo_core::{Annotation, AskId, AskImage, MarkKind, QuestionId};
use std::{fs, io::Cursor, sync::Arc};

const MAX_BYTES: usize = 10 * 1024 * 1024;
const CORRUPT: &str = "invalid or damaged image";
const STATIC: &str = "only static PNG, JPEG and WebP images are supported";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    question: QuestionId,
    text: String,
    follows: Option<AskId>,
    images: Vec<Upload>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Upload {
    label: String,
    data: String,
    annotations: Vec<Mark>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Mark {
    number: u32,
    kind: MarkKind,
    comment: String,
    x: f32,
    y: f32,
    end_x: Option<f32>,
    end_y: Option<f32>,
}

impl Mark {
    fn valid(&self) -> bool {
        let unit = |v: f32| (0.0..=1.0).contains(&v);
        self.number > 0
            && unit(self.x)
            && unit(self.y)
            && match self.kind {
                MarkKind::Pin => true,
                MarkKind::Rect | MarkKind::Arrow => {
                    self.end_x.is_some_and(unit) && self.end_y.is_some_and(unit)
                }
            }
    }
}

fn decode(format: &str, bytes: &[u8]) -> Result<DynamicImage, &'static str> {
    if bytes.len() > MAX_BYTES {
        return Err("image exceeds 10 MiB");
    }
    let reader = Cursor::new(bytes);
    let mut decoder: Box<dyn ImageDecoder + '_> = match format {
        "png" if bytes.ends_with(b"\0\0\0\0IEND\xaeB`\x82") => {
            let decoder = PngDecoder::new(reader).map_err(|_| CORRUPT)?;
            if decoder.is_apng().map_err(|_| CORRUPT)? {
                return Err(STATIC);
            }
            Box::new(decoder)
        }
        "jpeg" if bytes.ends_with(b"\xff\xd9") => {
            Box::new(JpegDecoder::new(reader).map_err(|_| CORRUPT)?)
        }
        "webp"
            if bytes.get(4..8) == Some(&((bytes.len().saturating_sub(8)) as u32).to_le_bytes()) =>
        {
            let decoder = WebPDecoder::new(reader).map_err(|_| CORRUPT)?;
            if decoder.has_animation() {
                return Err(STATIC);
            }
            Box::new(decoder)
        }
        "png" | "jpeg" | "webp" => return Err(CORRUPT),
        _ => return Err(STATIC),
    };
    let (w, h) = decoder.dimensions();
    if w > 8192 || h > 8192 || w * h > 8_388_608 {
        return Err("maximum 8192 px per side and 8388608 pixels total");
    }
    let orientation = decoder.orientation().map_err(|_| CORRUPT)?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| CORRUPT)?;
    image.apply_orientation(orientation);
    Ok(image)
}

fn invalid(reason: impl std::fmt::Display) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, reason)
}
fn failure(reason: impl std::fmt::Display) -> ApiError {
    ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, reason)
}

impl Upload {
    fn save(self, dir: &std::path::Path) -> Result<AskImage, ApiError> {
        let label = self.label;
        let bad = |why: &str| invalid(format!("Image {label}: {why}"));
        if self.annotations.len() > 4096
            || self.annotations.iter().any(|m| !m.valid())
            || self
                .annotations
                .windows(2)
                .any(|pair| pair[0].number >= pair[1].number)
        {
            return Err(bad(
                "invalid annotation numbers or positions (maximum 4096 annotations)",
            ));
        }
        let (format, encoded) = self
            .data
            .strip_prefix("data:image/")
            .and_then(|s| s.split_once(";base64,"))
            .ok_or_else(|| bad(STATIC))?;
        let bytes = BASE64_STANDARD.decode(encoded).map_err(|_| bad(CORRUPT))?;
        let image = decode(format, &bytes).map_err(bad)?;
        let original = dir.join(format!("{label}.{format}"));
        let io_error = |_| failure(format!("Image {label}: cannot save image"));
        fs::write(&original, bytes).map_err(io_error)?;
        let original = original.display().to_string();
        let (path, original_path) = if self.annotations.is_empty() {
            (original, None)
        } else {
            let path = dir.join(format!("{label}-marked.png"));
            composite::draw(image, &self.annotations)
                .ok_or_else(|| bad("cannot draw image"))?
                .save(&path)
                .map_err(|_| failure(format!("Image {label}: cannot save marked image")))?;
            (path.display().to_string(), Some(original))
        };
        Ok(AskImage {
            label,
            path,
            original_path,
            annotations: self
                .annotations
                .into_iter()
                .map(|m| Annotation {
                    kind: m.kind,
                    number: m.number,
                    comment: m.comment,
                })
                .collect(),
        })
    }
}

fn save(shared: &Shared, body: &str) -> Result<(), ApiError> {
    let request: Request = parse(body)?;
    if !(1..=4).contains(&request.images.len()) {
        return Err(invalid("attach 1–4 images"));
    }
    let mut labels = std::collections::HashSet::new();
    for image in &request.images {
        if image.label.is_empty()
            || image.label.len() > 16
            || !image.label.bytes().all(|b| b.is_ascii_uppercase())
            || !labels.insert(&image.label)
        {
            return Err(invalid("invalid or duplicate image label"));
        }
    }
    let root = shared.location.dir.join("images");
    fs::create_dir_all(&root).map_err(failure)?;
    // A failed state write must discard the entire batch, even after the files were written.
    let dir = tempfile::tempdir_in(root.canonicalize().map_err(failure)?).map_err(failure)?;
    let images = request
        .images
        .into_iter()
        .map(|i| i.save(dir.path()))
        .collect::<Result<_, _>>()?;
    shared.change_or(
        |state| {
            state
                .topic
                .ask(request.question, request.text, request.follows, images)
        },
        |e| ApiError::refused(&e),
    )?;
    let _ = dir.keep();
    Ok(())
}

pub(super) async fn ask(State(shared): State<Arc<Shared>>, body: String) -> ApiResult {
    let target = shared.clone();
    tokio::task::spawn_blocking(move || save(&target, &body))
        .await
        .map_err(failure)??;
    Ok(axum::Json(shared.view()).into_response())
}

pub(super) async fn get(
    State(shared): State<Arc<Shared>>,
    Path((id, index, version)): Path<(u64, usize, String)>,
) -> ApiResult {
    let state = shared.snapshot();
    let missing = || ApiError::new(StatusCode::NOT_FOUND, "image not found");
    let image = state
        .topic
        .rounds
        .iter()
        .flat_map(|r| &r.asks)
        .find(|a| a.id == AskId(id))
        .and_then(|a| a.images.get(index))
        .ok_or_else(missing)?;
    let path = match version.as_str() {
        "original" => image.original_path.as_ref().unwrap_or(&image.path),
        "marked" => &image.path,
        _ => return Err(missing()),
    };
    let path = fs::canonicalize(path).map_err(|_| missing())?;
    if !path.starts_with(
        shared
            .location
            .dir
            .join("images")
            .canonicalize()
            .map_err(|_| missing())?,
    ) {
        return Err(missing());
    }
    let mime = match path.extension().and_then(|e| e.to_str()) {
        Some("png") => "image/png",
        Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => return Err(missing()),
    };
    let bytes = fs::read(path).map_err(|_| missing())?;
    Ok((
        [
            (header::CONTENT_TYPE, mime),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        bytes,
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, RgbImage};

    fn png(w: u32, h: u32) -> Vec<u8> {
        let mut bytes = Cursor::new(vec![]);
        RgbImage::new(w, h)
            .write_to(&mut bytes, ImageFormat::Png)
            .unwrap();
        bytes.into_inner()
    }

    #[test]
    fn screenshot_limits_precede_pixel_allocation() {
        assert_eq!(decode("png", &png(8192, 1)).unwrap().width(), 8192);
        assert!(decode("png", &png(8193, 1)).unwrap_err().contains("8192"));
        assert!(
            decode("png", &png(4096, 2049))
                .unwrap_err()
                .contains("8388608")
        );
        let bytes = vec![0; MAX_BYTES + 1];
        assert!(decode("png", &bytes).unwrap_err().contains("10 MiB"));
        assert_eq!(decode("png", &bytes[..MAX_BYTES]).unwrap_err(), CORRUPT);
    }

    #[test]
    fn arrow_remains_on_target_at_maximum_area() {
        let image = decode("png", &png(4096, 2048)).unwrap();
        let mark = Mark {
            kind: MarkKind::Arrow,
            number: 3,
            comment: String::new(),
            x: 0.25,
            y: 0.25,
            end_x: Some(0.75),
            end_y: Some(0.75),
        };
        let original = image.to_rgba8();
        let marked = composite::draw(image, &[mark]).unwrap();
        assert_ne!(marked.get_pixel(3070, 1535), original.get_pixel(3070, 1535));
        assert_eq!(marked.get_pixel(3070, 1500), original.get_pixel(3070, 1500));
    }

    #[test]
    fn inset_pins_still_point_to_each_corner() {
        let image = decode("png", &png(1200, 600)).unwrap();
        let original = image.to_rgba8();
        let corners = [(1, 0., 0.), (2, 1., 0.), (3, 0., 1.), (4, 1., 1.)];
        let pins = corners.map(|(number, x, y)| Mark {
            kind: MarkKind::Pin,
            number,
            comment: String::new(),
            x,
            y,
            end_x: None,
            end_y: None,
        });
        let marked = composite::draw(image, &pins).unwrap();
        for x in [0, 1199] {
            for y in [0, 599] {
                assert_ne!(marked.get_pixel(x, y), original.get_pixel(x, y));
            }
        }
    }

    #[test]
    fn a_pin_at_the_right_edge_shows_the_whole_number() {
        let image = decode("png", &png(1200, 600)).unwrap();
        let pin = |x| Mark {
            kind: MarkKind::Pin,
            number: 3,
            comment: String::new(),
            x,
            y: 0.5,
            end_x: None,
            end_y: None,
        };
        let original = image.to_rgba8();
        let center = composite::draw(image.clone(), &[pin(0.5)]).unwrap();
        let edge = composite::draw(image, &[pin(1.)]).unwrap();
        let badge = |img: &image::RgbaImage| {
            let left = img
                .enumerate_pixels()
                .filter(|&(x, y, p)| p != original.get_pixel(x, y))
                .map(|(x, _, _)| x)
                .min()
                .unwrap();
            img.enumerate_pixels()
                .filter(|&(x, y, p)| p != original.get_pixel(x, y))
                .map(|(x, y, p)| (x - left, y, *p))
                .collect::<Vec<_>>()
        };
        assert_ne!(edge.get_pixel(1199, 300), original.get_pixel(1199, 300));
        assert!(badge(&center) == badge(&edge));
    }
}
