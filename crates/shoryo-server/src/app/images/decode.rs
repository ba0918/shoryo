use base64::prelude::*;
use image::{
    DynamicImage, ImageDecoder,
    codecs::{jpeg::JpegDecoder, png::PngDecoder, webp::WebPDecoder},
};
use std::io::Cursor;

const MAX_BYTES: usize = 10 * 1024 * 1024;
const CORRUPT: &str = "invalid or damaged image";
const STATIC: &str = "only static PNG, JPEG and WebP images are supported";

pub(super) struct Screenshot<'a> {
    pub format: &'a str,
    pub bytes: Vec<u8>,
    pub image: DynamicImage,
}

pub(super) fn data_url(data: &str) -> Result<Screenshot<'_>, &'static str> {
    let (format, encoded) = data
        .strip_prefix("data:image/")
        .and_then(|s| s.split_once(";base64,"))
        .ok_or(STATIC)?;
    let bytes = BASE64_STANDARD.decode(encoded).map_err(|_| CORRUPT)?;
    let image = decode(format, &bytes)?;
    Ok(Screenshot {
        format,
        bytes,
        image,
    })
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
        assert!(decode("png", &png(4096, 2048)).is_ok());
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
}
