//! The web: the page decodes, the engine draws. WebCodecs runs in the page (the stage already decodes clips this way,
//! `runtime/footage.ts`), so a frame reaches the engine as a picture the page hands in with `Media::insert`, keyed by
//! its src and the still it shows. The next step is a zero-copy path: wgpu's `copy_external_image_to_texture` takes a
//! `VideoFrame` or `ImageBitmap` straight to a texture on WebGPU.

use super::{Backend, Decoder, Error, err};
use std::path::Path;

pub struct WebCodecs;

impl Backend for WebCodecs {
    fn name(&self) -> &'static str {
        "webcodecs"
    }

    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
        Err(err(format!(
            "{}: on the web the page decodes a clip and hands its frames in",
            path.display()
        )))
    }

    fn open_picture(&self, path: &Path) -> Result<super::Picture, Error> {
        Err(err(format!(
            "{}: on the web the page decodes a picture and hands it in",
            path.display()
        )))
    }
}
