//! A video frame NVDEC decoded (libav's CUDA decoding, `media::libav::CudaFrame`) drawn without leaving the GPU: CUDA
//! copies its planes into a buffer of the renderer's Vulkan device, whose memory CUDA imported once
//! (`VK_KHR_external_memory_fd`, `cuImportExternalMemory`), and the same pass as every other NV12 frame turns them into
//! RGB (`crate::yuv`). Before, each frame came down to memory (`av_hwframe_transfer_data`) and went back up: a 4K frame
//! is 12 MB each way over PCIe, plus a copy on the CPU, where this is one copy in video memory.
//!
//! The copy is CUDA's because Vulkan cannot open libav's CUDA memory: CUDA only imports memory, it does not export
//! what `cuMemAlloc` made. A Vulkan import of VA-API's frames (DRM PRIME, on Intel and AMD) would need no copy at all,
//! but takes an image of the driver's own tiling (`VK_EXT_image_drm_format_modifier`), which wgpu does not enable.
//!
//! The renderer asks [`Link::new`] once for its device: a Vulkan device that can export its memory, on a machine where
//! CUDA's driver loads, lets clips leave their frames on the GPU ([`sharing`], while any renderer holds one). The first frame checks that CUDA's GPU is
//! the device's own (their UUIDs); if not, or if anything later fails, the link goes and frames come down as before.

use crate::media::libav::CudaFrame;
use ash::vk;
use std::ffi::{c_int, c_uint, c_ulonglong, c_void};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicUsize, Ordering};

/// Whether a renderer takes NVDEC's frames on the GPU now: clips leave them there ([`CudaFrame`]) only then.
pub fn sharing() -> bool {
    LINKS.load(Ordering::Acquire) > 0
}

/// Renderers holding a [`Link`] now.
static LINKS: AtomicUsize = AtomicUsize::new(0);

/// Buffers a renderer copies frames into, in turn: CUDA writes one while the GPU may still read the last two.
const RING: usize = 3;

type CuResult = c_int;
type CuDevicePtr = c_ulonglong;

/// `CUDA_EXTERNAL_MEMORY_HANDLE_DESC` (cuda.h): an opaque file descriptor's memory, `size` bytes.
#[repr(C)]
struct ExternalMemoryDesc {
    kind: c_uint,
    /// the union after it is aligned for its Windows pointers
    _align: c_uint,
    /// a union of an fd and two Windows pointers: the fd, then the rest of its 16 bytes
    fd: c_int,
    _union: [u32; 3],
    size: c_ulonglong,
    flags: c_uint,
    _reserved: [c_uint; 16],
}

/// `CUDA_EXTERNAL_MEMORY_BUFFER_DESC` (cuda.h).
#[repr(C)]
struct ExternalBufferDesc {
    offset: c_ulonglong,
    size: c_ulonglong,
    flags: c_uint,
    _reserved: [c_uint; 16],
}

/// `CUDA_MEMCPY2D` (cuda.h), device to device only.
#[repr(C)]
#[derive(Default)]
struct Copy2d {
    src_x: usize,
    src_y: usize,
    src_kind: c_uint,
    src_host: usize,
    src_device: CuDevicePtr,
    src_array: usize,
    src_pitch: usize,
    dst_x: usize,
    dst_y: usize,
    dst_kind: c_uint,
    dst_host: usize,
    dst_device: CuDevicePtr,
    dst_array: usize,
    dst_pitch: usize,
    width: usize,
    height: usize,
}

const CU_EXTERNAL_MEMORY_HANDLE_TYPE_OPAQUE_FD: c_uint = 1;
const CUDA_EXTERNAL_MEMORY_DEDICATED: c_uint = 1;
const CU_MEMORYTYPE_DEVICE: c_uint = 2;

/// CUDA's driver API, opened at run time as libav opens it (`libcuda.so.1`), so a machine without it still starts.
struct Cuda {
    push: unsafe extern "C" fn(*mut c_void) -> CuResult,
    pop: unsafe extern "C" fn(*mut *mut c_void) -> CuResult,
    device: unsafe extern "C" fn(*mut c_int) -> CuResult,
    uuid: unsafe extern "C" fn(*mut [u8; 16], c_int) -> CuResult,
    import: unsafe extern "C" fn(*mut *mut c_void, *const ExternalMemoryDesc) -> CuResult,
    mapped:
        unsafe extern "C" fn(*mut CuDevicePtr, *mut c_void, *const ExternalBufferDesc) -> CuResult,
    destroy: unsafe extern "C" fn(*mut c_void) -> CuResult,
    free: unsafe extern "C" fn(CuDevicePtr) -> CuResult,
    copy: unsafe extern "C" fn(*const Copy2d, *mut c_void) -> CuResult,
    sync: unsafe extern "C" fn(*mut c_void) -> CuResult,
    _lib: libloading::Library,
}

fn cuda() -> Option<&'static Cuda> {
    static CUDA: OnceLock<Option<Cuda>> = OnceLock::new();
    CUDA.get_or_init(|| {
        // SAFETY: NVIDIA's driver library, whose symbols have the signatures cuda.h gives them
        unsafe {
            let lib = libloading::Library::new("libcuda.so.1").ok()?;
            macro_rules! sym {
                ($name:literal) => {
                    *lib.get($name).ok()?
                };
            }
            Some(Cuda {
                push: sym!(b"cuCtxPushCurrent_v2\0"),
                pop: sym!(b"cuCtxPopCurrent_v2\0"),
                device: sym!(b"cuCtxGetDevice\0"),
                uuid: sym!(b"cuDeviceGetUuid\0"),
                import: sym!(b"cuImportExternalMemory\0"),
                mapped: sym!(b"cuExternalMemoryGetMappedBuffer\0"),
                destroy: sym!(b"cuDestroyExternalMemory\0"),
                free: sym!(b"cuMemFree_v2\0"),
                copy: sym!(b"cuMemcpy2DAsync_v2\0"),
                sync: sym!(b"cuStreamSynchronize\0"),
                _lib: lib,
            })
        }
    })
    .as_ref()
}

impl Cuda {
    /// `f` with `ctx` current on this thread; None if CUDA refuses any step.
    fn with<T>(&self, ctx: *mut c_void, f: impl FnOnce() -> Option<T>) -> Option<T> {
        // SAFETY: a context libav made, alive while its frames are
        unsafe {
            if (self.push)(ctx) != 0 {
                return None;
            }
            let out = f();
            let mut popped = std::ptr::null_mut();
            (self.pop)(&mut popped);
            out
        }
    }
}

/// A renderer's way to NVDEC's frames: its Vulkan device's buffers, each also open in CUDA.
pub struct Link {
    cuda: &'static Cuda,
    vk: Vulkan,
    /// the CUDA context frames come in (libav's, one a process), once checked to be on this device's GPU
    ctx: Option<usize>,
    slots: Vec<Slot>,
    next: usize,
}

/// What the link needs of the Vulkan device to make buffers CUDA can write.
struct Vulkan {
    device: ash::Device,
    fd: ash::khr::external_memory_fd::Device,
    memory: vk::PhysicalDeviceMemoryProperties,
    uuid: [u8; 16],
}

/// One buffer frames are copied into, its memory also mapped in CUDA.
struct Slot {
    buffer: wgpu::Buffer,
    size: u64,
    /// CUDA's import of its memory and its address there
    memory: usize,
    at: CuDevicePtr,
    ctx: usize,
    cuda: &'static Cuda,
    /// the submission that last read it, waited for before CUDA writes it again
    read: Option<wgpu::SubmissionIndex>,
}

impl Drop for Slot {
    fn drop(&mut self) {
        // CUDA lets go of its mapping and import; the memory itself is Vulkan's, freed with the buffer once the GPU is
        // done with it
        self.cuda.with(self.ctx as *mut c_void, || {
            // SAFETY: the mapping and import this slot made, used by nothing else
            unsafe {
                (self.cuda.free)(self.at);
                (self.cuda.destroy)(self.memory as *mut c_void);
            }
            Some(())
        });
    }
}

impl Link {
    /// A link for `device` when it can take NVDEC's frames (Vulkan, exporting memory as file descriptors, CUDA's driver
    /// loaded); then clips start leaving their frames on the GPU. `MOGA_ZERO_COPY=off` keeps them coming down.
    pub fn new(device: &wgpu::Device) -> Option<Self> {
        if std::env::var("MOGA_ZERO_COPY")
            .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "off" | "0" | "no" | "none"))
        {
            return None;
        }
        // SAFETY: the hal device is only read, and its ash tables cloned, while wgpu keeps it alive (the link's buffers
        // hold it)
        let vk = unsafe {
            let hal = device.as_hal::<wgpu::hal::api::Vulkan>()?;
            if !hal
                .enabled_device_extensions()
                .contains(&ash::khr::external_memory_fd::NAME)
            {
                return None;
            }
            let instance = hal.shared_instance().raw_instance();
            let physical = hal.raw_physical_device();
            let mut id = vk::PhysicalDeviceIDProperties::default();
            let mut props = vk::PhysicalDeviceProperties2::default().push_next(&mut id);
            instance.get_physical_device_properties2(physical, &mut props);
            let uuid = id.device_uuid;
            Vulkan {
                device: hal.raw_device().clone(),
                fd: ash::khr::external_memory_fd::Device::new(instance, hal.raw_device()),
                memory: instance.get_physical_device_memory_properties(physical),
                uuid,
            }
        };
        let cuda = cuda()?;
        LINKS.fetch_add(1, Ordering::AcqRel);
        Some(Link {
            cuda,
            vk,
            ctx: None,
            slots: Vec::new(),
            next: 0,
        })
    }

    /// `frame` (`w`×`h`) copied by CUDA into one of the link's buffers, and where its planes lie there; convert it, then
    /// say which submission read it ([`Link::read`]). None when it cannot be (the link is then done with: drop it).
    pub fn copy(
        &mut self,
        device: &wgpu::Device,
        frame: &CudaFrame,
        (w, h): (u32, u32),
    ) -> Option<(wgpu::Buffer, crate::yuv::BufferRows)> {
        let (ctx, stream) = frame.context();
        match self.ctx {
            Some(c) if c == ctx as usize => {}
            Some(_) => return None,
            None => {
                let uuid = self.cuda.with(ctx, || {
                    let mut dev = 0;
                    let mut uuid = [0u8; 16];
                    // SAFETY: plain queries of the current context
                    unsafe {
                        ((self.cuda.device)(&mut dev) == 0).then_some(())?;
                        ((self.cuda.uuid)(&mut uuid, dev) == 0).then_some(uuid)
                    }
                });
                if uuid != Some(self.vk.uuid) {
                    return None;
                }
                self.ctx = Some(ctx as usize);
            }
        }
        let pitch = (w as u64).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT as u64);
        let uv = pitch * h as u64;
        let size = uv + pitch * h.div_ceil(2) as u64;
        let i = self.next;
        self.next = (i + 1) % RING;
        if self.slots.get(i).is_none_or(|s| s.size < size) {
            let slot = self.slot(device, ctx, size)?;
            if i < self.slots.len() {
                self.slots[i] = slot;
            } else {
                self.slots.push(slot);
            }
        }
        let slot = &mut self.slots[i];
        if let Some(read) = slot.read.take() {
            crate::gpu::poll(
                device,
                wgpu::PollType::Wait {
                    submission_index: Some(read),
                    timeout: None,
                },
            )
            .ok()?;
        }
        let [(y_at, y_pitch), (uv_at, uv_pitch)] = frame.planes();
        let cuda = self.cuda;
        let at = slot.at;
        cuda.with(ctx, || {
            let plane = |src: CuDevicePtr, src_pitch: usize, dst: CuDevicePtr, rows: u32| Copy2d {
                src_kind: CU_MEMORYTYPE_DEVICE,
                src_device: src,
                src_pitch,
                dst_kind: CU_MEMORYTYPE_DEVICE,
                dst_device: dst,
                dst_pitch: pitch as usize,
                width: w as usize,
                height: rows as usize,
                ..Default::default()
            };
            // SAFETY: the frame's planes, alive while it is held, into the slot's mapping, which holds `size` bytes;
            // queued on the stream NVDEC wrote the frame on, and waited for before Vulkan reads the buffer
            unsafe {
                let copies = [
                    plane(y_at, y_pitch, at, h),
                    plane(uv_at, uv_pitch, at + uv, h / 2),
                ];
                for c in &copies {
                    ((cuda.copy)(c, stream) == 0).then_some(())?;
                }
                ((cuda.sync)(stream) == 0).then_some(())
            }
        })?;
        Some((
            self.slots[i].buffer.clone(),
            crate::yuv::BufferRows {
                pitch: pitch as u32,
                uv,
            },
        ))
    }

    /// The submission that read the buffer [`Link::copy`] last gave: CUDA writes it again only once that is done (at
    /// once when the queue did not take it, as nothing reads it then).
    pub fn read(&mut self, read: Option<wgpu::SubmissionIndex>) {
        let last = (self.next + RING - 1) % RING;
        if let Some(slot) = self.slots.get_mut(last) {
            slot.read = read;
        }
    }

    /// A buffer of `size` bytes in device memory Vulkan exports, imported and mapped in CUDA's context `ctx`.
    fn slot(&self, device: &wgpu::Device, ctx: *mut c_void, size: u64) -> Option<Slot> {
        let vk = &self.vk;
        let handle = vk::ExternalMemoryHandleTypeFlags::OPAQUE_FD;
        // SAFETY: objects of the link's device, each destroyed on the way out if a later step fails; the buffer and its
        // memory are handed to wgpu, which destroys and frees them when the buffer goes
        unsafe {
            let mut external = vk::ExternalMemoryBufferCreateInfo::default().handle_types(handle);
            let buffer = vk
                .device
                .create_buffer(
                    &vk::BufferCreateInfo::default()
                        .size(size)
                        .usage(
                            vk::BufferUsageFlags::TRANSFER_SRC | vk::BufferUsageFlags::TRANSFER_DST,
                        )
                        .sharing_mode(vk::SharingMode::EXCLUSIVE)
                        .push_next(&mut external),
                    None,
                )
                .ok()?;
            let need = vk.device.get_buffer_memory_requirements(buffer);
            let kind = (0..vk.memory.memory_type_count).find(|&t| {
                need.memory_type_bits & (1 << t) != 0
                    && vk.memory.memory_types[t as usize]
                        .property_flags
                        .contains(vk::MemoryPropertyFlags::DEVICE_LOCAL)
            });
            let memory = kind.and_then(|kind| {
                let mut export = vk::ExportMemoryAllocateInfo::default().handle_types(handle);
                let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().buffer(buffer);
                vk.device
                    .allocate_memory(
                        &vk::MemoryAllocateInfo::default()
                            .allocation_size(need.size)
                            .memory_type_index(kind)
                            .push_next(&mut export)
                            .push_next(&mut dedicated),
                        None,
                    )
                    .ok()
            });
            let Some(memory) = memory else {
                vk.device.destroy_buffer(buffer, None);
                return None;
            };
            let fail = || {
                vk.device.destroy_buffer(buffer, None);
                vk.device.free_memory(memory, None);
            };
            if vk.device.bind_buffer_memory(buffer, memory, 0).is_err() {
                fail();
                return None;
            }
            let Ok(fd) = vk.fd.get_memory_fd(
                &vk::MemoryGetFdInfoKHR::default()
                    .memory(memory)
                    .handle_type(handle),
            ) else {
                fail();
                return None;
            };
            let imported = self.cuda.with(ctx, || {
                let mut ext = std::ptr::null_mut();
                let desc = ExternalMemoryDesc {
                    kind: CU_EXTERNAL_MEMORY_HANDLE_TYPE_OPAQUE_FD,
                    _align: 0,
                    fd,
                    _union: [0; 3],
                    size: need.size,
                    flags: CUDA_EXTERNAL_MEMORY_DEDICATED,
                    _reserved: [0; 16],
                };
                // CUDA owns the fd once it imports it
                if (self.cuda.import)(&mut ext, &desc) != 0 {
                    libc_close(fd);
                    return None;
                }
                let mut at = 0;
                let map = ExternalBufferDesc {
                    offset: 0,
                    size,
                    flags: 0,
                    _reserved: [0; 16],
                };
                if (self.cuda.mapped)(&mut at, ext, &map) != 0 {
                    (self.cuda.destroy)(ext);
                    return None;
                }
                Some((ext as usize, at))
            });
            let Some((ext, at)) = imported else {
                fail();
                return None;
            };
            let hal = wgpu::hal::vulkan::Buffer::from_raw_managed(buffer, memory, 0, need.size);
            let buffer = device.create_buffer_from_hal::<wgpu::hal::api::Vulkan>(
                hal,
                &wgpu::BufferDescriptor {
                    label: Some("moga-gpu cuda frame"),
                    size,
                    usage: wgpu::BufferUsages::COPY_SRC,
                    mapped_at_creation: false,
                },
            );
            Some(Slot {
                buffer,
                size,
                memory: ext,
                at,
                ctx: ctx as usize,
                cuda: self.cuda,
                read: None,
            })
        }
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        LINKS.fetch_sub(1, Ordering::AcqRel);
    }
}

/// Closes a file descriptor CUDA refused.
fn libc_close(fd: c_int) {
    unsafe extern "C" {
        fn close(fd: c_int) -> c_int;
    }
    // SAFETY: the fd Vulkan gave, owned here
    unsafe { close(fd) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cuda_structs_are_laid_out_as_cuda_h() {
        assert_eq!(std::mem::size_of::<ExternalMemoryDesc>(), 104);
        assert_eq!(std::mem::offset_of!(ExternalMemoryDesc, fd), 8);
        assert_eq!(std::mem::offset_of!(ExternalMemoryDesc, size), 24);
        assert_eq!(std::mem::offset_of!(ExternalMemoryDesc, flags), 32);
        assert_eq!(std::mem::size_of::<ExternalBufferDesc>(), 88);
        assert_eq!(std::mem::size_of::<Copy2d>(), 128);
        assert_eq!(std::mem::offset_of!(Copy2d, dst_x), 56);
    }
}
