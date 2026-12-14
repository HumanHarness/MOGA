//! A video frame Media Foundation decoded on the GPU, opened by the renderer where it lies (`media::windows::Shared`):
//! the shared NV12 texture is imported into wgpu's device once (Vulkan through `VK_KHR_external_memory_win32`, D3D12
//! through `OpenSharedHandle`), and its two planes are turned into RGB on the GPU by the same pass as Apple's surfaces
//! (`crate::yuv`). Nothing is copied to the CPU and back, which a 4K frame cost about 12 MB each way.
//!
//! The renderer asks [`enable`] once for its device: only a device on the decoders' own GPU (the same adapter LUID),
//! able to sample NV12 and to open the handle, lets clips share their frames; any other keeps the copy back.

use crate::media::windows::{Shared, allow_sharing, decoder_luid};
use windows::Win32::Graphics::Direct3D12::{ID3D12Device, ID3D12Resource};

/// Whether `device` can open the decoders' shared frames; if so, clips start handing them over.
pub fn enable(device: &wgpu::Device) -> bool {
    if !device
        .features()
        .contains(wgpu::Features::TEXTURE_FORMAT_NV12)
    {
        return false;
    }
    let Some(decoder) = decoder_luid() else {
        return false;
    };
    let ours = vulkan_luid(device).or_else(|| dx12_luid(device));
    let can = ours == Some(decoder)
        && (dx12_luid(device).is_some()
            || device
                .features()
                .contains(wgpu::Features::VULKAN_EXTERNAL_MEMORY_WIN32));
    if can {
        allow_sharing();
    }
    can
}

fn vulkan_luid(device: &wgpu::Device) -> Option<i64> {
    use ash::vk;
    // SAFETY: the hal device is only read for its physical device's properties
    unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Vulkan>()?;
        let instance = hal.shared_instance().raw_instance();
        let mut id = vk::PhysicalDeviceIDProperties::default();
        let mut props = vk::PhysicalDeviceProperties2::default().push_next(&mut id);
        instance.get_physical_device_properties2(hal.raw_physical_device(), &mut props);
        (id.device_luid_valid == vk::TRUE).then(|| i64::from_le_bytes(id.device_luid))
    }
}

fn dx12_luid(device: &wgpu::Device) -> Option<i64> {
    // SAFETY: as above
    unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Dx12>()?;
        let luid = hal.raw_device().GetAdapterLuid();
        Some(((luid.HighPart as i64) << 32) | luid.LowPart as i64)
    }
}

/// `shared` opened as an NV12 texture of `device` (whose [`enable`] said yes): sampled by its planes, Y′ as R8 and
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
    };
    // SAFETY: the handle is the texture's own, kept open by `shared` (which the renderer holds while it holds the
    // import); the texture is described exactly as created (NV12, its size, one level, sampled)
    unsafe {
        if let Some(hal) = device.as_hal::<wgpu::hal::api::Vulkan>() {
            let raw = hal
                .texture_from_d3d11_shared_handle(
                    shared.handle,
                    &wgpu::hal::TextureDescriptor {
                        label: desc.label,
                        size,
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format: wgpu::TextureFormat::NV12,
                        usage: wgpu::TextureUses::RESOURCE,
                        memory_flags: wgpu::hal::MemoryFlags::empty(),
                        view_formats: vec![],
                    },
                )
                .ok()?;
            drop(hal);
            return Some(device.create_texture_from_hal::<wgpu::hal::api::Vulkan>(raw, &desc));
        }
        if let Some(hal) = device.as_hal::<wgpu::hal::api::Dx12>() {
            let d3d: &ID3D12Device = hal.raw_device();
            let mut resource: Option<ID3D12Resource> = None;
            d3d.OpenSharedHandle(shared.handle, &mut resource).ok()?;
            let raw = wgpu::hal::dx12::Device::texture_from_raw(
                resource?,
                wgpu::TextureFormat::NV12,
                wgpu::TextureDimension::D2,
                size,
                1,
                1,
            );
            drop(hal);
            return Some(device.create_texture_from_hal::<wgpu::hal::api::Dx12>(raw, &desc));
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
