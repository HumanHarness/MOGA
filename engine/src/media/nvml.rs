//! What NVIDIA's driver says of the GPU libav's CUDA device decodes on, through NVML: how busy NVDEC is and how much of
//! the video memory is taken, by every process. `VK_EXT_memory_budget` cannot stand in for the second: its usage leaves
//! out what CUDA and NVDEC hold (#2104).

use std::ffi::{c_char, c_int, c_uint, c_void};
use std::sync::{Mutex, OnceLock, PoisonError};

type Status = c_int;
type Util = unsafe extern "C" fn(*mut c_void, *mut c_uint, *mut c_uint) -> Status;
type Memory = unsafe extern "C" fn(*mut c_void, *mut MemoryInfo) -> Status;

/// nvml.h's `nvmlMemory_t`, in bytes.
#[repr(C)]
#[derive(Default)]
struct MemoryInfo {
    total: u64,
    free: u64,
    used: u64,
}

pub struct Gpu {
    handle: *mut c_void,
    util: Util,
    memory: Memory,
}
// SAFETY: NVML is made for use from any thread, and the handle is only passed to it.
unsafe impl Send for Gpu {}
// SAFETY: as above.
unsafe impl Sync for Gpu {}

/// CUDA's device 0, found in NVML by its PCI bus id. None without NVIDIA's driver.
pub fn gpu() -> Option<&'static Gpu> {
    static GPU: OnceLock<Option<Gpu>> = OnceLock::new();
    GPU.get_or_init(open).as_ref()
}

fn open() -> Option<Gpu> {
    // SAFETY: NVIDIA's driver libraries, whose symbols have the signatures cuda.h and nvml.h give them; NVML is never
    // unloaded, so its functions and the handle hold for the process
    unsafe {
        let cuda = libloading::Library::new("libcuda.so.1").ok()?;
        let init: unsafe extern "C" fn(c_uint) -> Status = *cuda.get(b"cuInit\0").ok()?;
        let device: unsafe extern "C" fn(*mut c_int, c_int) -> Status =
            *cuda.get(b"cuDeviceGet\0").ok()?;
        let bus: unsafe extern "C" fn(*mut c_char, c_int, c_int) -> Status =
            *cuda.get(b"cuDeviceGetPCIBusId\0").ok()?;
        let (mut d, mut id) = (0, [0 as c_char; 32]);
        if init(0) != 0 || device(&mut d, 0) != 0 || bus(id.as_mut_ptr(), id.len() as c_int, d) != 0
        {
            return None;
        }
        let nvml = std::mem::ManuallyDrop::new(libloading::Library::new("libnvidia-ml.so.1").ok()?);
        let start: unsafe extern "C" fn() -> Status = *nvml.get(b"nvmlInit_v2\0").ok()?;
        let by_bus: unsafe extern "C" fn(*const c_char, *mut *mut c_void) -> Status =
            *nvml.get(b"nvmlDeviceGetHandleByPciBusId_v2\0").ok()?;
        let util: Util = *nvml.get(b"nvmlDeviceGetDecoderUtilization\0").ok()?;
        let memory: Memory = *nvml.get(b"nvmlDeviceGetMemoryInfo\0").ok()?;
        let mut handle = std::ptr::null_mut();
        (start() == 0 && by_bus(id.as_ptr(), &mut handle) == 0).then_some(Gpu {
            handle,
            util,
            memory,
        })
    }
}

impl Gpu {
    /// NVDEC's busy share, all processes together.
    pub fn busy(&self) -> Option<f64> {
        let (mut percent, mut period) = (0, 0);
        // SAFETY: a handle NVML gave, for a device that stays while the driver is loaded
        (unsafe { (self.util)(self.handle, &mut percent, &mut period) } == 0)
            .then(|| f64::from(percent.min(100)) / 100.0)
    }

    /// The video memory taken, by every process, and all there is. None on a GPU that shares the computer's memory.
    pub fn memory(&self) -> Option<(u64, u64)> {
        let mut m = MemoryInfo::default();
        // SAFETY: as in `busy`; `m` is nvml.h's struct
        (unsafe { (self.memory)(self.handle, &mut m) } == 0).then_some((m.used, m.total))
    }
}

/// The video memory promised to clips whose decoder has not allocated its frames yet, which the driver's figure does
/// not show: a decoder allocates on its first picture, so clips opened together would all find the same room.
#[derive(Default)]
pub struct Room {
    promised: Mutex<u64>,
}

/// Memory promised to a clip, until its decoder has it or the clip goes.
pub struct Promise {
    room: &'static Room,
    bytes: u64,
}

impl Drop for Promise {
    fn drop(&mut self) {
        *self.room.lock() -= self.bytes;
    }
}

impl Room {
    fn lock(&self) -> std::sync::MutexGuard<'_, u64> {
        self.promised.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Promises `bytes`, when they fit beside what is taken and what is promised. `memory` is asked with the promises
    /// held still: one kept in between would be in neither sum.
    pub fn promise(
        &'static self,
        bytes: u64,
        memory: impl FnOnce() -> Option<(u64, u64)>,
    ) -> Option<Promise> {
        let mut promised = self.lock();
        if !super::places::fits(promised.saturating_add(bytes), memory()) {
            return None;
        }
        *promised += bytes;
        Some(Promise { room: self, bytes })
    }
}

/// The process's: one GPU decodes every clip.
pub fn room() -> &'static Room {
    static ROOM: OnceLock<Room> = OnceLock::new();
    ROOM.get_or_init(Room::default)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Clips open, get their first picture and close in any order while another program frees memory: their
    /// decoders never allocate past what the GPU has.
    #[test]
    fn clips_opened_together_never_take_more_than_the_gpu_has() {
        const TOTAL: u64 = 6000;
        for seed in 1..=300u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut roll = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x % n
            };
            let room: &'static Room = Box::leak(Box::default());
            let mut other = roll(4000);
            // each clip's size, and its promise until its first picture
            let mut clips: Vec<(u64, Option<Promise>)> = vec![];
            let taken = |clips: &[(u64, Option<Promise>)]| -> u64 {
                clips.iter().filter(|c| c.1.is_none()).map(|c| c.0).sum()
            };
            for _ in 0..200 {
                match roll(4) {
                    0 | 1 => {
                        let bytes = 100 + roll(900);
                        let used = other + taken(&clips);
                        if let Some(p) = room.promise(bytes, || Some((used, TOTAL))) {
                            clips.push((bytes, Some(p)));
                        }
                    }
                    2 if !clips.is_empty() => {
                        let i = roll(clips.len() as u64) as usize;
                        clips[i].1 = None;
                    }
                    3 if !clips.is_empty() => {
                        let i = roll(clips.len() as u64) as usize;
                        clips.swap_remove(i);
                    }
                    _ => other = roll(other + 1),
                }
                assert!(other + taken(&clips) <= TOTAL, "seed {seed}");
            }
            drop(clips);
            assert_eq!(*room.lock(), 0, "seed {seed}");
        }
    }

    #[test]
    fn a_gpu_that_does_not_say_refuses_nothing() {
        let room: &'static Room = Box::leak(Box::default());
        assert!(room.promise(u64::MAX / 2, || None).is_some());
    }
}
