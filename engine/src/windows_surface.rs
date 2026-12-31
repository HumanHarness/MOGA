//! A video frame Media Foundation decoded on the GPU, opened by the renderer where it lies (`media::windows::Shared`):
//! the frame's two planes, split on the decoders' D3D11 device into a Y′ texture (R8, or R16 for 10 bits) and a CbCr one (R8G8 or R16G16), are each
//! opened once by wgpu's device, Vulkan (`VK_KHR_external_memory_win32`) or D3D12 (`OpenSharedHandle`), and turned
//! into RGB on the GPU by the same pass as Apple's surfaces (`crate::yuv`). Nothing is copied to the CPU and back,
//! which a 4K frame cost about 12 MB each way, and 45 to 53 ms of waiting a frame on BEAR-PC (#1587).
//!
//! The renderer asks [`enable`] once for its device: a Vulkan or D3D12 device on the decoders' own GPU (the same
//! adapter LUID) lets clips share their frames.
//!
//! An export goes the other way (`crate::encode::d3d11`): the planes it converts a frame into are textures of the same
//! D3D11 device, opened here for writing ([`import_texture`]), and handed to Media Foundation's encoder where they lie.

use crate::media::windows::{Plane, Shared, allow_sharing, decoder_luid};
use windows::Win32::Graphics::Direct3D12::ID3D12Resource;
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_R8_UNORM, DXGI_FORMAT_R8G8_UNORM, DXGI_FORMAT_R16_UNORM, DXGI_FORMAT_R16G16_UNORM,
};

/// Whether `device` can open the decoders' shared frames; if so, clips start handing them over.
pub fn enable(device: &wgpu::Device) -> bool {
    let can = on_decoders_gpu(device);
    if can {
        allow_sharing(
            device
                .features()
                .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM),
        );
    }
    can
}

/// Whether `device` is a Vulkan device with `VK_KHR_external_memory_win32` or a D3D12 device on the GPU of the
/// decoders' D3D11 device: whether it can open that device's shared textures.
pub fn on_decoders_gpu(device: &wgpu::Device) -> bool {
    let ours = vulkan_luid(device).or_else(|| dx12_luid(device));
    ours.is_some() && ours == decoder_luid()
}

fn vulkan_luid(device: &wgpu::Device) -> Option<i64> {
    use ash::vk;
    // SAFETY: the hal device is only read for its physical device's properties
    unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Vulkan>()?;
        // a device without the extension cannot open them
        hal.enabled_device_extensions()
            .contains(&ash::khr::external_memory_win32::NAME)
            .then_some(())?;
        let instance = hal.shared_instance().raw_instance();
        let mut id = vk::PhysicalDeviceIDProperties::default();
        let mut props = vk::PhysicalDeviceProperties2::default().push_next(&mut id);
        instance.get_physical_device_properties2(hal.raw_physical_device(), &mut props);
        (id.device_luid_valid == vk::TRUE).then(|| i64::from_le_bytes(id.device_luid))
    }
}

fn dx12_luid(device: &wgpu::Device) -> Option<i64> {
    // SAFETY: the hal device is only read for its adapter's LUID
    unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Dx12>()?;
        let luid = hal.raw_device().GetAdapterLuid();
        Some(((luid.HighPart as i64) << 32) | luid.LowPart as i64)
    }
}

/// `shared`'s planes opened as textures of `device` (one whose [`enable`] said yes): Y′ as R8 or R16, CbCr as RG8 or RG16. None when
/// the driver refuses either.
pub fn import(device: &wgpu::Device, shared: &Shared) -> Option<[wgpu::Texture; 2]> {
    let [y, uv] = &shared.planes;
    Some([plane(device, y)?, plane(device, uv)?])
}

fn plane(device: &wgpu::Device, plane: &Plane) -> Option<wgpu::Texture> {
    let format = match plane.format {
        DXGI_FORMAT_R8_UNORM => wgpu::TextureFormat::R8Unorm,
        DXGI_FORMAT_R8G8_UNORM => wgpu::TextureFormat::Rg8Unorm,
        DXGI_FORMAT_R16_UNORM => wgpu::TextureFormat::R16Unorm,
        DXGI_FORMAT_R16G16_UNORM => wgpu::TextureFormat::Rg16Unorm,
        _ => return None,
    };
    // SAFETY: the handle is the texture's own, kept open by `shared`; the texture opened is described exactly as the
    // decoders' device made it (its format and size, one level, sampled only)
    unsafe {
        import_texture(
            device,
            plane.handle,
            format,
            (plane.width, plane.height),
            wgpu::TextureUsages::TEXTURE_BINDING,
            "moga-gpu decoded plane",
        )
    }
}

/// A D3D11 texture shared through the NT handle `handle`, opened as a texture of `device` (one on the decoders' GPU,
/// [`on_decoders_gpu`]) for `usage`: sampling ([`wgpu::TextureUsages::TEXTURE_BINDING`]), storage writes or drawing
/// into. None when the driver refuses it.
///
/// # Safety
/// `handle` is open, and its texture is `format` at `size`, one level, made with the binds `usage` needs.
pub unsafe fn import_texture(
    device: &wgpu::Device,
    handle: windows::Win32::Foundation::HANDLE,
    format: wgpu::TextureFormat,
    (width, height): (u32, u32),
    usage: wgpu::TextureUsages,
    label: &'static str,
) -> Option<wgpu::Texture> {
    let size = wgpu::Extent3d {
        width,
        height,
        depth_or_array_layers: 1,
    };
    let desc = wgpu::TextureDescriptor {
        label: Some(label),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
        texture_binding_view_dimension: None,
    };
    let mut uses = wgpu::TextureUses::empty();
    for (usage, use_) in [
        (
            wgpu::TextureUsages::TEXTURE_BINDING,
            wgpu::TextureUses::RESOURCE,
        ),
        (
            wgpu::TextureUsages::STORAGE_BINDING,
            wgpu::TextureUses::STORAGE_WRITE_ONLY,
        ),
        (
            wgpu::TextureUsages::RENDER_ATTACHMENT,
            wgpu::TextureUses::COLOR_TARGET,
        ),
        (wgpu::TextureUsages::COPY_SRC, wgpu::TextureUses::COPY_SRC),
    ] {
        if desc.usage.contains(usage) {
            uses |= use_;
        }
    }
    // SAFETY: the caller's: `handle` is open and its texture is described exactly by `desc`
    unsafe {
        if let Some(hal) = device.as_hal::<wgpu::hal::api::Vulkan>() {
            let raw = hal
                .texture_from_shared_handle(
                    handle,
                    ash::vk::ExternalMemoryHandleTypeFlags::D3D11_TEXTURE,
                    &wgpu::hal::TextureDescriptor {
                        label: desc.label,
                        size,
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: desc.dimension,
                        format,
                        usage: uses,
                        memory_flags: wgpu::hal::MemoryFlags::empty(),
                        texture_binding_view_dimension: None,
                        view_formats: Vec::new(),
                    },
                )
                .ok()?;
            drop(hal);
            // the other device's texture: its contents are its own (`cleared`), its state unknown to wgpu
            return Some(device.create_texture_from_hal::<wgpu::hal::api::Vulkan>(
                raw,
                &desc,
                wgpu::TextureUses::UNINITIALIZED,
                true,
            ));
        }
        if let Some(hal) = device.as_hal::<wgpu::hal::api::Dx12>() {
            let d3d = hal.raw_device();
            let mut resource: Option<ID3D12Resource> = None;
            d3d.OpenSharedHandle(handle, &mut resource).ok()?;
            let raw = wgpu::hal::dx12::Device::texture_from_raw(
                resource?,
                format,
                wgpu::TextureDimension::D2,
                size,
                1,
                1,
                // the texture holds the resource it opened: nothing else to release with it
                None,
            );
            drop(hal);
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

/// The views of an imported frame's two planes, as the YUV pass reads them.
pub fn planes(textures: &[wgpu::Texture; 2]) -> (wgpu::TextureView, wgpu::TextureView) {
    (
        textures[0].create_view(&Default::default()),
        textures[1].create_view(&Default::default()),
    )
}
