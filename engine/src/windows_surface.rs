//! A video frame Media Foundation decoded on the GPU, opened by the renderer where it lies (`media::windows::Shared`):
//! the shared NV12 texture is opened by wgpu's D3D12 device once (`OpenSharedHandle`: the very resource D3D11 wrote,
//! its layout the driver's own), and its two planes are turned into RGB on the GPU by the same pass as Apple's
//! surfaces (`crate::yuv`). Nothing is copied to the CPU and back, which a 4K frame cost about 12 MB each way.
//!
//! Only D3D12 opens them. Vulkan's import (`VK_KHR_external_memory_win32`, wgpu-hal's
//! `texture_from_d3d11_shared_handle`) makes a new two-plane image of its own layout and binds D3D11's memory to it:
//! on BEAR-PC's RTX 3090 a 640×360 frame came out in shifted blocks with its bottom third green, a 4K one blank, and
//! multi-clip playback lost the device. A Vulkan device keeps copying frames back.
//!
//! The renderer asks [`enable`] once for its device: only a D3D12 device on the decoders' own GPU (the same adapter
//! LUID) that samples NV12 lets clips share their frames.

use crate::media::windows::{Shared, allow_sharing, decoder_luid};
use windows::Win32::Graphics::Direct3D12::ID3D12Resource;

/// Whether `device` can open the decoders' shared frames; if so, clips start handing them over.
pub fn enable(device: &wgpu::Device) -> bool {
    if !device
        .features()
        .contains(wgpu::Features::TEXTURE_FORMAT_NV12)
    {
        return false;
    }
    let can = decoder_luid().is_some_and(|d| dx12_luid(device) == Some(d));
    if can {
        allow_sharing();
    }
    can
}

fn dx12_luid(device: &wgpu::Device) -> Option<i64> {
    // SAFETY: the hal device is only read for its adapter's LUID
    unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Dx12>()?;
        let luid = hal.raw_device().GetAdapterLuid();
        Some(((luid.HighPart as i64) << 32) | luid.LowPart as i64)
    }
}

/// `shared` opened as an NV12 texture of `device` (a D3D12 device whose [`enable`] said yes): sampled by its planes, Y′ as R8 and
/// CbCr as RG8. None when the driver refuses it.
pub fn import(device: &wgpu::Device, shared: &Shared) -> Option<wgpu::Texture> {
    let size = wgpu::Extent3d {
        width: shared.width,
        height: shared.height,
        depth_or_array_layers: 1,
    };
    let desc = wgpu::TextureDescriptor {
        label: Some("moga-gpu decoded frame"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::NV12,
        usage: wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
        texture_binding_view_dimension: None,
    };
    // SAFETY: the handle is the texture's own, kept open by `shared`; the resource opened is the texture itself, and
    // is described exactly as created (NV12, its size, one level, sampled)
    unsafe {
        if let Some(hal) = device.as_hal::<wgpu::hal::api::Dx12>() {
            let d3d = hal.raw_device();
            let mut resource: Option<ID3D12Resource> = None;
            d3d.OpenSharedHandle(shared.handle, &mut resource).ok()?;
            let raw = wgpu::hal::dx12::Device::texture_from_raw(
                resource?,
                wgpu::TextureFormat::NV12,
                wgpu::TextureDimension::D2,
                size,
                1,
                1,
                // the texture holds the resource it opened: nothing else to release with it
                None,
            );
            drop(hal);
            // the decoder's frame: its contents are the picture (`cleared`), its state unknown to wgpu
            return Some(device.create_texture_from_hal::<wgpu::hal::api::Dx12>(
                raw,
                &desc,
                wgpu::TextureUses::UNINITIALIZED,
                true,
            ));
        }
    }
    None
}

/// The two planes of an imported NV12 texture, as the YUV pass reads them.
pub fn planes(texture: &wgpu::Texture) -> (wgpu::TextureView, wgpu::TextureView) {
    let plane = |aspect, format| {
        texture.create_view(&wgpu::TextureViewDescriptor {
            format: Some(format),
            aspect,
            ..Default::default()
        })
    };
    (
        plane(wgpu::TextureAspect::Plane0, wgpu::TextureFormat::R8Unorm),
        plane(wgpu::TextureAspect::Plane1, wgpu::TextureFormat::Rg8Unorm),
    )
}
