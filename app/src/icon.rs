//! Draws the tray icon at runtime: a mouse silhouette filled with the active profile's colour.
//! Drawn from signed distance fields with supersampling, so edges stay smooth at any tray scale.

use tauri::image::Image;

/// Windows scales tray icons down from this; 64 keeps them crisp at 150-200 % display scaling.
const SIZE: u32 = 64;
const SUPERSAMPLE: u32 = 4;

/// Mouse body: a capsule filling most of the icon (tray icons are tiny; use the whole square).
const BODY_HALF_W: f32 = 0.56;
const BODY_HALF_H: f32 = 0.86;
const OUTLINE: f32 = 0.09;
/// Scroll wheel slot.
const WHEEL_HALF_W: f32 = 0.085;
const WHEEL_HALF_H: f32 = 0.19;
const WHEEL_Y: f32 = -0.40;
/// The line between the two buttons ends just under the wheel.
const SPLIT_HALF_W: f32 = 0.035;
const SPLIT_BOTTOM: f32 = -0.05;

const OUTLINE_COLOR: [u8; 3] = [0x14, 0x14, 0x17];
/// Small red dot in the corner when the receiver is not plugged in.
const WARN_COLOR: [u8; 3] = [0xF0, 0x3E, 0x3E];
const WARN_RADIUS: f32 = 0.3;
const WARN_CENTER: (f32, f32) = (0.62, 0.62);

pub enum IconState {
    Profile([u8; 3]),
    Disconnected([u8; 3]),
}

/// Distance to a rounded box (negative inside). `p` and `half` in icon units (-1..1).
fn rounded_box(px: f32, py: f32, half_w: f32, half_h: f32, radius: f32) -> f32 {
    let qx = px.abs() - half_w + radius;
    let qy = py.abs() - half_h + radius;
    let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    outside + qx.max(qy).min(0.0) - radius
}

fn circle(px: f32, py: f32, cx: f32, cy: f32, r: f32) -> f32 {
    ((px - cx).powi(2) + (py - cy).powi(2)).sqrt() - r
}

/// Colour and coverage of one sample point, painted back to front.
fn sample(px: f32, py: f32, state: &IconState) -> [f32; 4] {
    let (fill, warn) = match state {
        IconState::Profile(c) => (*c, false),
        IconState::Disconnected(c) => (*c, true),
    };
    let mut out = [0.0f32; 4];
    let mut paint = |color: [u8; 3], inside: bool| {
        if inside {
            out = [color[0] as f32, color[1] as f32, color[2] as f32, 1.0];
        }
    };
    let body = rounded_box(px, py, BODY_HALF_W, BODY_HALF_H, BODY_HALF_W);
    paint(OUTLINE_COLOR, body < OUTLINE);
    let faded = if warn { fill.map(|c| (c as f32 * 0.45) as u8) } else { fill };
    paint(faded, body < 0.0);
    let wheel = rounded_box(px, py - WHEEL_Y, WHEEL_HALF_W, WHEEL_HALF_H, WHEEL_HALF_W);
    paint(OUTLINE_COLOR, wheel < 0.0);
    let split_mid = (-BODY_HALF_H + SPLIT_BOTTOM) / 2.0;
    let split_half_h = (SPLIT_BOTTOM + BODY_HALF_H) / 2.0;
    let split = rounded_box(px, py - split_mid, SPLIT_HALF_W, split_half_h, 0.0);
    paint(OUTLINE_COLOR, split < 0.0 && body < -OUTLINE * 0.5);
    if warn {
        let (cx, cy) = WARN_CENTER;
        paint(OUTLINE_COLOR, circle(px, py, cx, cy, WARN_RADIUS + OUTLINE) < 0.0);
        paint(WARN_COLOR, circle(px, py, cx, cy, WARN_RADIUS) < 0.0);
    }
    out
}

pub fn render(state: &IconState) -> Image<'static> {
    let mut rgba = Vec::with_capacity((SIZE * SIZE * 4) as usize);
    let samples = (SUPERSAMPLE * SUPERSAMPLE) as f32;
    for y in 0..SIZE {
        for x in 0..SIZE {
            let mut acc = [0.0f32; 4];
            for sy in 0..SUPERSAMPLE {
                for sx in 0..SUPERSAMPLE {
                    let fx = (x as f32 + (sx as f32 + 0.5) / SUPERSAMPLE as f32) / SIZE as f32;
                    let fy = (y as f32 + (sy as f32 + 0.5) / SUPERSAMPLE as f32) / SIZE as f32;
                    let s = sample(fx * 2.0 - 1.0, fy * 2.0 - 1.0, state);
                    // Premultiply so edge pixels average correctly.
                    for c in 0..3 {
                        acc[c] += s[c] * s[3];
                    }
                    acc[3] += s[3];
                }
            }
            let alpha = acc[3] / samples;
            for c in acc.iter().take(3) {
                let v = if acc[3] > 0.0 { c / acc[3] } else { 0.0 };
                rgba.push(v.round() as u8);
            }
            rgba.push((alpha * 255.0).round() as u8);
        }
    }
    Image::new_owned(rgba, SIZE, SIZE)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The silhouette must stay inside the square (transparent corners) and fill its centre.
    #[test]
    fn icon_fits_and_has_transparent_corners() {
        for state in [IconState::Profile([255, 138, 31]), IconState::Disconnected([255, 138, 31])] {
            let img = render(&state);
            let rgba = img.rgba();
            let alpha = |x: u32, y: u32| rgba[((y * SIZE + x) * 4 + 3) as usize];
            assert_eq!(alpha(0, 0), 0);
            assert_eq!(alpha(SIZE - 1, 0), 0);
            assert_eq!(alpha(SIZE / 2, SIZE / 2), 255);
        }
    }
}
