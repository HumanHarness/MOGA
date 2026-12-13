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
    /// the element's `param:<name>` values at `t`, for the page to read
    pub params: &'a [(String, f64)],
    pub mode: Mode,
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
}
