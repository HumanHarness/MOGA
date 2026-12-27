//! The web: the engine worker's driver decodes, the engine draws (docs/decisions/web.md, section 4). Nothing is opened
//! here: a clip or picture the engine needs is asked for (`Media::wants`, `open`), the driver (runtime/engine-media.ts)
//! opens it with mediabunny, says when its frames are (`Media::feed`), and hands in each frame the engine asks for
//! (`Media::put_frame`; a picture with `Media::insert`). The next step is a zero-copy path: wgpu's
//! `copy_external_image_to_texture` takes a `VideoFrame` or `ImageBitmap` straight to a texture on WebGPU.

use super::{Backend, Decoder, Error, err};
use std::path::Path;

pub struct WebCodecs;

impl Backend for WebCodecs {
    fn name(&self) -> &'static str {
        "webcodecs"
    }

    fn fed(&self) -> bool {
        true
    }

    fn open_clip(
        &self,
        path: &Path,
        _: Option<crate::colour::Source>,
    ) -> Result<Box<dyn Decoder>, Error> {
        Err(err(format!(
            "{}: on the web the page decodes a clip and hands its frames in",
            path.display()
        )))
    }

    fn open_picture(&self, path: &Path, _: u64) -> Result<super::Picture, Error> {
        Err(err(format!(
            "{}: on the web the page decodes a picture and hands it in",
            path.display()
        )))
    }
}
