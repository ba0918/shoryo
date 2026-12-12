use super::{Mark, MarkKind};
use image::{DynamicImage, Pixel, Rgba, RgbaImage};
use tiny_skia::{FillRule, Paint, PathBuilder, Pixmap, Rect, Stroke, Transform};

pub(super) fn draw(image: DynamicImage, marks: &[Mark]) -> Option<RgbaImage> {
    let mut result = image.into_rgba8();
    let (w, h) = result.dimensions();
    let mut layer = Pixmap::new(w, h)?;
    let (w, h) = (w as f32, h as f32);
    let scale = (w.min(h * 2.) / 1200.).max(0.35);
    let radius = 21. * scale;
    let inset = |position: f32, size: f32| {
        let margin = radius.min(size / 2.);
        (position * size).clamp(margin, size - margin)
    };
    let mut red = Paint::default();
    red.set_color_rgba8(213, 52, 57, 255);
    let stroke = Stroke {
        width: 5. * scale,
        ..Stroke::default()
    };
    for mark in marks {
        let (x, y) = (mark.x * w, mark.y * h);
        let mut path = PathBuilder::new();
        match mark.kind {
            MarkKind::Pin => {
                let (cx, cy) = (inset(mark.x, w), inset(mark.y, h));
                if (cx - x).hypot(cy - y) <= radius {
                    continue;
                }
                path.move_to(x, y);
                path.line_to(cx, cy);
            }
            MarkKind::Rect | MarkKind::Arrow => {
                let (ex, ey) = (mark.end_x? * w, mark.end_y? * h);
                path.move_to(x, y);
                if mark.kind == MarkKind::Rect {
                    path.line_to(ex, y);
                    path.line_to(ex, ey);
                    path.line_to(x, ey);
                    path.close();
                } else {
                    path.line_to(ex, ey);
                    let angle = (ey - y).atan2(ex - x);
                    for a in [angle - 0.5, angle + 0.5] {
                        path.move_to(ex, ey);
                        path.line_to(ex - 22. * scale * a.cos(), ey - 22. * scale * a.sin());
                    }
                }
            }
        }
        if let Some(path) = path.finish() {
            layer.stroke_path(&path, &red, &stroke, Transform::identity(), None);
        }
    }
    for mark in marks {
        let (x, y) = (inset(mark.x, w), inset(mark.y, h));
        layer.fill_path(
            &PathBuilder::from_circle(x, y, radius)?,
            &red,
            FillRule::Winding,
            Transform::identity(),
            None,
        );
        number(&mut layer, x, y, radius, mark.number)?;
    }
    for (pixel, overlay) in result.pixels_mut().zip(layer.pixels()) {
        if overlay.alpha() != 0 {
            let c = overlay.demultiply();
            pixel.blend(&Rgba([c.red(), c.green(), c.blue(), c.alpha()]));
        }
    }
    Some(result)
}

// The standalone binary cannot rely on a system font.
fn number(layer: &mut Pixmap, x: f32, y: f32, r: f32, n: u32) -> Option<()> {
    const DIGITS: [[u8; 5]; 10] = [
        [7, 5, 5, 5, 7],
        [2, 6, 2, 2, 7],
        [7, 1, 7, 4, 7],
        [7, 1, 7, 1, 7],
        [5, 5, 7, 1, 1],
        [7, 4, 7, 1, 7],
        [7, 4, 7, 5, 7],
        [7, 1, 2, 2, 2],
        [7, 5, 7, 5, 7],
        [7, 5, 7, 1, 7],
    ];
    let mut white = Paint::default();
    white.set_color_rgba8(255, 255, 255, 255);
    let digits = n.to_string();
    let columns = digits.len() * 4 - 1;
    let unit = r * 1.45 / (columns.max(6) as f32);
    let left = x - unit * columns as f32 / 2.;
    let top = y - unit * 2.5;
    for (i, digit) in digits.bytes().enumerate() {
        for (j, row) in DIGITS[usize::from(digit - b'0')].iter().enumerate() {
            for col in 0..3 {
                if row & (4 >> col) != 0 {
                    let rect = Rect::from_xywh(
                        left + (i * 4 + col) as f32 * unit,
                        top + j as f32 * unit,
                        unit,
                        unit,
                    )?;
                    layer.fill_rect(rect, &white, Transform::identity(), None);
                }
            }
        }
    }
    Some(())
}
