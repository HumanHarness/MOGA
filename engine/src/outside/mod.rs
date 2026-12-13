//! Outside renderers: what draws an `<Html>` page the engine cannot translate (docs/decisions/gpu-engine.md#browser-content).
//!
//! An outside renderer runs a browser off screen and drives the page's clock from the engine's time: each frame the
//! engine asks it for the page at time `t`, and it draws that picture into a texture the engine owns
//! ([`OutsideRenderer::frame`]). The browser's own surface never leaves the renderer: on macOS it is only valid
//! while the browser's paint callback runs, and the browser reuses it for its next frames.
//!
//! A preview may take an older frame when the page is late ([`Mode::Preview`]); an export waits for the exact one,
//! and a page that skips or repeats a frame is an error there ([`Mode::Export`]).

#[cfg(all(feature = "cef", target_os = "macos"))]
pub mod cef;

use std::time::Duration;

/// How long the engine waits for a page's frame.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mode {
    /// The live preview: the frame if it comes within `budget`, the one the texture already holds if not.
    Preview { budget: Duration },
    /// An export: the exact frame, however long it takes; a frame the page cannot give is an error.
    Export,
}

/// What [`OutsideRenderer::frame`] left in the texture.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Got {
    /// the page at the time asked for
    Fresh,
    /// an earlier frame (a preview whose page was late): the texture is as it was
    Stale,
    /// a frame earlier than the one asked for, newer than the texture held (a preview whose page is late but moving
    /// on): the texture has it
    Behind,
}

/// One frame asked of a page.
#[derive(Debug, Clone)]
pub struct Request<'a> {
    /// the page: an http(s) URL, or a file relative to the project's folder
    pub src: &'a str,
    /// seconds into the element's own time
    pub t: f64,
    /// the composition's frame rate: the page's clock steps by 1/fps
    pub fps: f64,
    /// the element's size in CSS pixels (the page's viewport)
    pub css: [u32; 2],
    /// device pixels per CSS pixel: the texture is `css × scale`
    pub scale: f32,
    /// the element's `param:<name>` values at `t`, for the page to read (docs/decisions/html-pages.md, section 3)
    pub params: &'a [(String, ParamValue)],
    /// the element's own length in seconds (`moga.duration` in the page)
    pub duration: f64,
    pub mode: Mode,
}

/// A page parameter's value at a frame: what a `param:<name>` attribute gives (docs/decisions/html-pages.md).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum ParamValue {
    Number(f64),
    /// sRGB, straight alpha, each 0–255: tokens are resolved in the theme shown
    Color([u8; 4]),
    String(String),
}

impl ParamValue {
    /// As a CSS custom property is set on the page's root: a number unitless, a colour as `rgb(r g b / a)`, a string
    /// as a quoted CSS string.
    pub fn css(&self) -> String {
        match self {
            ParamValue::Number(v) => number(*v),
            ParamValue::Color([r, g, b, a]) => {
                format!("rgb({r} {g} {b} / {})", number(*a as f64 / 255.0))
            }
            ParamValue::String(s) => {
                let mut out = String::from("\"");
                for c in s.chars() {
                    match c {
                        '"' => out.push_str("\\\""),
                        '\\' => out.push_str("\\\\"),
                        '\n' => out.push_str("\\A "),
                        c if (c as u32) < 0x20 || c as u32 == 0x7f => {
                            out.push_str(&format!("\\{:X} ", c as u32))
                        }
                        c => out.push(c),
                    }
                }
                out.push('"');
                out
            }
        }
    }

    /// As `moga.params` holds it: a number, a colour as `#rrggbb` (`#rrggbbaa` when not opaque), a string.
    pub fn js(&self) -> serde_json::Value {
        match self {
            ParamValue::Number(v) if v.is_finite() => serde_json::json!(v),
            ParamValue::Number(_) => serde_json::json!(0),
            ParamValue::Color([r, g, b, 255]) => {
                serde_json::json!(format!("#{r:02x}{g:02x}{b:02x}"))
            }
            ParamValue::Color([r, g, b, a]) => {
                serde_json::json!(format!("#{r:02x}{g:02x}{b:02x}{a:02x}"))
            }
            ParamValue::String(s) => serde_json::json!(s),
        }
    }
}

/// A number as JavaScript prints it, near enough: no exponent, no trailing zeros, 0 for what is not finite.
fn number(v: f64) -> String {
    if !v.is_finite() {
        return "0".into();
    }
    let s = format!("{:.6}", v);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}

/// Draws pages for the engine. Called on the thread that draws frames (the main thread where the browser needs it).
pub trait OutsideRenderer {
    /// Draws `request`'s page at its time into `target` (Rgba8Unorm, sRGB-encoded, straight alpha, as a picture is;
    /// usable as a render attachment), on `device`.
    fn frame(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        request: &Request,
        target: &wgpu::Texture,
    ) -> Result<Got, String>;

    /// Lets the pages a preview asked for draw, together, for up to `budget`: until each has given its frame or the
    /// time is spent. A preview asks each page with no budget of its own, pumps, then asks again for what it got.
    fn pump(&mut self, budget: Duration) {
        let _ = budget;
    }

    /// A frame's pages have all been asked for: a renderer may let go of pages not asked for in a while.
    fn end_frame(&mut self) {}

    /// How many times a page was loaded again to go back in time (a page with `window.seek` is seeked instead).
    fn reloads(&self) -> usize {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_parameter_is_written_as_css_and_as_javascript() {
        assert_eq!(ParamValue::Number(1.5).css(), "1.5");
        assert_eq!(ParamValue::Number(2.0).css(), "2");
        assert_eq!(
            ParamValue::Color([103, 80, 164, 255]).css(),
            "rgb(103 80 164 / 1)"
        );
        assert_eq!(
            ParamValue::Color([0, 0, 0, 128]).css(),
            "rgb(0 0 0 / 0.501961)"
        );
        assert_eq!(
            ParamValue::String("a \"b\"\\".into()).css(),
            "\"a \\\"b\\\"\\\\\""
        );
        assert_eq!(
            ParamValue::Color([103, 80, 164, 255]).js(),
            serde_json::json!("#6750a4")
        );
        assert_eq!(
            ParamValue::Color([103, 80, 164, 128]).js(),
            serde_json::json!("#6750a480")
        );
        assert_eq!(
            ParamValue::String("Hello".into()).js(),
            serde_json::json!("Hello")
        );
    }
}
