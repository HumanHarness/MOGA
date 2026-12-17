//! No camera here (Linux, where the Studio is not shipped and the cloud only checks this crate): every start is
//! answered `NotFoundError`, as a computer without a camera answers.

use std::sync::Arc;

use super::Slot;

/// Never made on this platform: a frame of its own to share.
pub(crate) enum Shared {}

impl Shared {
    pub(crate) fn size(&self) -> (u32, u32) {
        match *self {}
    }

    pub(crate) fn texture(
        &self,
        _device: &nsh_gpu::wgpu::Device,
    ) -> Option<nsh_gpu::wgpu::Texture> {
        match *self {}
    }
}

pub(crate) struct Capture;

impl Capture {
    pub(crate) fn start(_device: Option<String>, slot: Arc<Slot>) -> Self {
        slot.list(&[]);
        slot.fail("NotFoundError");
        Capture
    }
}
