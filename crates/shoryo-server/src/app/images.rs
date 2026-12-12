mod composite;
mod decode;

use super::{ApiError, ApiResult, Shared, parse};
use axum::{
    extract::{Path, State},
    http::{StatusCode, header},
    response::IntoResponse,
};
use serde::Deserialize;
use shoryo_core::{Annotation, AskId, AskImage, MarkKind, QuestionId};
use std::{fs, sync::Arc};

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
        let decode::Screenshot {
            format,
            bytes,
            image,
        } = decode::data_url(&self.data).map_err(bad)?;
        let original = dir.join(format!("{label}.{format}"));
        drop(self.data);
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

fn validate_batch(images: &[Upload]) -> Result<(), ApiError> {
    if !(1..=4).contains(&images.len()) {
        return Err(invalid("attach 1–4 images"));
    }
    let mut labels = std::collections::HashSet::new();
    for image in images {
        if image.label.is_empty()
            || image.label.len() > 16
            || !image.label.bytes().all(|b| b.is_ascii_uppercase())
            || !labels.insert(&image.label)
        {
            return Err(invalid("invalid or duplicate image label"));
        }
    }
    Ok(())
}

fn save_ask(shared: &Shared, request: Request) -> Result<(), ApiError> {
    validate_batch(&request.images)?;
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
    tokio::task::spawn_blocking(move || {
        let request = parse(&body)?;
        drop(body);
        save_ask(&target, request)
    })
    .await
    .map_err(failure)??;
    Ok(axum::Json(shared.view()).into_response())
}

pub(super) async fn get(
    State(shared): State<Arc<Shared>>,
    Path((id, index, version)): Path<(u64, usize, String)>,
) -> ApiResult {
    tokio::task::spawn_blocking(move || read_image(&shared, AskId(id), index, &version))
        .await
        .map_err(failure)?
}

fn read_image(shared: &Shared, id: AskId, index: usize, version: &str) -> ApiResult {
    let state = shared.snapshot();
    let missing = || ApiError::new(StatusCode::NOT_FOUND, "image not found");
    let image = state
        .topic
        .find_ask(id)
        .and_then(|a| a.images.get(index))
        .ok_or_else(missing)?;
    let path = match version {
        "original" => image.original_path.as_ref().unwrap_or(&image.path),
        "marked" => &image.path,
        _ => return Err(missing()),
    };
    let path = fs::canonicalize(path).map_err(|_| missing())?;
    drop(state);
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
    use image::{DynamicImage, GenericImageView};

    #[test]
    fn arrow_remains_on_target_at_maximum_area() {
        let image = DynamicImage::new_rgb8(4096, 2048);
        let mark = Mark {
            kind: MarkKind::Arrow,
            number: 3,
            comment: String::new(),
            x: 0.25,
            y: 0.25,
            end_x: Some(0.75),
            end_y: Some(0.75),
        };
        let target = image.get_pixel(3070, 1535);
        let outside = image.get_pixel(3070, 1500);
        let marked = composite::draw(image, &[mark]).unwrap();
        assert_ne!(*marked.get_pixel(3070, 1535), target);
        assert_eq!(*marked.get_pixel(3070, 1500), outside);
    }

    #[test]
    fn inset_pins_still_point_to_each_corner() {
        let image = DynamicImage::new_rgb8(1200, 600);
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
        let image = DynamicImage::new_rgb8(1200, 600);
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
