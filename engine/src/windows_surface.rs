//! A video frame Media Foundation decoded on the GPU, opened by the renderer where it lies (`media::windows::Shared`):
//! the frame's two planes, split on the decoders' D3D11 device into a Y′ texture (R8) and a CbCr one (R8G8), are each
//! opened once by wgpu's device, Vulkan (`VK_KHR_external_memory_win32`) or D3D12 (`OpenSharedHandle`), and turned
//! into RGB on the GPU by the same pass as Apple's surfaces (`crate::yuv`). Nothing is copied to the CPU and back,
//! which a 4K frame cost about 12 MB each way, and 45 to 53 ms of waiting a frame on BEAR-PC (#1587).
//!
//! The renderer asks [`enable`] once for its device: a Vulkan or D3D12 device on the decoders' own GPU (the same
//! adapter LUID) that opens the decoders' fence lets clips share their frames. Its queue waits on that fence, on the
//! GPU, for each frame's split before sampling it ([`Fence::wait`]); the clip's thread does not wait (#1633).

use crate::media::windows::{Plane, Shared, allow_sharing, decoder_fence, decoder_luid};
use std::sync::atomic::Ordering;
use windows::Win32::Graphics::Direct3D12::{ID3D12Fence, ID3D12Resource};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_R8_UNORM;

/// The decoders' fence opened on `device` when it can open their shared frames and wait on it; clips then start
/// handing their frames over.
pub fn enable(device: &wgpu::Device) -> Option<Fence> {
    let ours = vulkan_luid(device).or_else(|| dx12_luid(device));
    if ours.is_none() || ours != decoder_luid() {
        return None;
    }
    let fence = Fence::open(device)?;
    allow_sharing();
    Some(fence)
}

/// The decoders' fence ([`crate::media::windows::Fence`]) opened on the renderer's device: a Vulkan timeline semaphore
/// (`VK_KHR_external_semaphore_win32`, a D3D11 fence imported as a D3D12 one) or a D3D12 fence.
pub enum Fence {
    Vulkan {
        semaphore: ash::vk::Semaphore,
        /// keeps the device the semaphore was made on until it is destroyed
        device: wgpu::Device,
    },
    Dx12(ID3D12Fence),
}

impl Fence {
    fn open(device: &wgpu::Device) -> Option<Self> {
        use ash::vk;
        let shared = decoder_fence()?;
        // SAFETY: the semaphore is made on the hal device and destroyed with it held ([`Drop`]); the handle is the
        // fence's own, kept open for the process
        unsafe {
            if let Some(hal) = device.as_hal::<wgpu::hal::api::Vulkan>() {
                if !hal
                    .enabled_device_extensions()
                    .contains(&ash::khr::external_semaphore_win32::NAME)
                {
                    return None;
                }
                let raw = hal.raw_device();
                let mut timeline = vk::SemaphoreTypeCreateInfo::default()
                    .semaphore_type(vk::SemaphoreType::TIMELINE)
                    .initial_value(0);
                let semaphore = raw
                    .create_semaphore(
                        &vk::SemaphoreCreateInfo::default().push_next(&mut timeline),
                        None,
                    )
                    .ok()?;
                let win32 = ash::khr::external_semaphore_win32::Device::new(
                    hal.shared_instance().raw_instance(),
                    raw,
                );
                let imported = win32.import_semaphore_win32_handle(
                    &vk::ImportSemaphoreWin32HandleInfoKHR::default()
                        .semaphore(semaphore)
                        .handle_type(vk::ExternalSemaphoreHandleTypeFlags::D3D12_FENCE)
                        .handle(shared.handle.0 as vk::HANDLE),
                );
                if imported.is_err() {
                    raw.destroy_semaphore(semaphore, None);
                    return None;
                }
                drop(hal);
                return Some(Self::Vulkan {
                    semaphore,
                    device: device.clone(),
                });
            }
            if let Some(hal) = device.as_hal::<wgpu::hal::api::Dx12>() {
                let mut fence: Option<ID3D12Fence> = None;
                hal.raw_device()
                    .OpenSharedHandle(shared.handle, &mut fence)
                    .ok()?;
                return fence.map(Self::Dx12);
            }
        }
        None
    }

    /// Makes `queue`'s next submission wait, on the GPU, until `shared` is written.
    pub fn wait(&self, queue: &wgpu::Queue, shared: &Shared) {
        let value = shared.written.load(Ordering::Acquire);
        // SAFETY: the semaphore or fence lives as long as this; the wait is consumed by the queue's next submission
        unsafe {
            match self {
                Self::Vulkan { semaphore, .. } => {
                    if let Some(q) = queue.as_hal::<wgpu::hal::api::Vulkan>() {
                        // the YUV pass samples the planes from its fragment shader
                        q.add_wait_semaphore(
                            *semaphore,
                            Some(value),
                            ash::vk::PipelineStageFlags::FRAGMENT_SHADER,
                        );
                    }
                }
                Self::Dx12(fence) => {
                    if let Some(q) = queue.as_hal::<wgpu::hal::api::Dx12>() {
                        q.add_wait_fence(fence.clone(), value);
                    }
                }
            }
        }
    }
}

impl Drop for Fence {
    fn drop(&mut self) {
        if let Self::Vulkan { semaphore, device } = self {
            // SAFETY: waited on only by submissions of this device, all done once it is idle
            unsafe {
                if let Some(hal) = device.as_hal::<wgpu::hal::api::Vulkan>() {
                    let raw = hal.raw_device();
                    let _ = raw.device_wait_idle();
                    raw.destroy_semaphore(*semaphore, None);
                }
            }
        }
    }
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

/// `shared`'s planes opened as textures of `device` (one whose [`enable`] said yes): Y′ as R8, CbCr as RG8. None when
/// the driver refuses either.
pub fn import(device: &wgpu::Device, shared: &Shared) -> Option<[wgpu::Texture; 2]> {
    let [y, uv] = &shared.planes;
    Some([plane(device, y)?, plane(device, uv)?])
}

fn plane(device: &wgpu::Device, plane: &Plane) -> Option<wgpu::Texture> {
    let format = if plane.format == DXGI_FORMAT_R8_UNORM {
        wgpu::TextureFormat::R8Unorm
    } else {
        wgpu::TextureFormat::Rg8Unorm
    };
    let size = wgpu::Extent3d {
        width: plane.width,
        height: plane.height,
        depth_or_array_layers: 1,
    };
    let desc = wgpu::TextureDescriptor {
        label: Some("moga-gpu decoded plane"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
        texture_binding_view_dimension: None,
    };
    // SAFETY: the handle is the texture's own, kept open by `shared`; the texture opened is described exactly as the
    // decoders' device made it (its format and size, one level, sampled only)
    unsafe {
        if let Some(hal) = device.as_hal::<wgpu::hal::api::Vulkan>() {
            let raw = hal
                .texture_from_shared_handle(
                    plane.handle,
                    ash::vk::ExternalMemoryHandleTypeFlags::D3D11_TEXTURE,
                    &wgpu::hal::TextureDescriptor {
                        label: desc.label,
                        size,
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: desc.dimension,
                        format,
                        usage: wgpu::TextureUses::RESOURCE,
                        memory_flags: wgpu::hal::MemoryFlags::empty(),
                        texture_binding_view_dimension: None,
                        view_formats: Vec::new(),
                    },
                )
                .ok()?;
            drop(hal);
            // the decoder's frame: its contents are the picture (`cleared`), its state unknown to wgpu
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
            d3d.OpenSharedHandle(plane.handle, &mut resource).ok()?;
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
