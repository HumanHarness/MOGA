//! Android: MediaCodec, not written yet. What it needs, so the next step starts from the facts:
//!
//! - Decode with `AMediaExtractor` + `AMediaCodec` (NDK, the `ndk` crate), frame times read from the extractor's
//!   sample times, as `apple.rs` reads them from the track, then the same `still_frames`.
//! - wgpu 29 has no way to import a MediaCodec frame (an `AHardwareBuffer` behind an `AImageReader`) as a texture.
//!   Two ways: import it ourselves through wgpu-hal's Vulkan backend (`VK_ANDROID_external_memory_android_hardware_buffer`
//!   with a sampler Y′CbCr conversion), or have MediaCodec write YUV to a byte buffer and upload it (a copy a frame).
//!   Until one is written, this backend decodes pictures only.

use super::{Backend, Decoder, Error, err};
use std::path::Path;

pub struct MediaCodec;

impl Backend for MediaCodec {
    fn name(&self) -> &'static str {
        "mediacodec"
    }

    fn open_clip(
        &self,
        path: &Path,
        _: Option<crate::colour::Source>,
    ) -> Result<Box<dyn Decoder>, Error> {
        Err(err(format!(
            "{}: video on Android (MediaCodec) is not written yet",
            path.display()
        )))
    }
}
