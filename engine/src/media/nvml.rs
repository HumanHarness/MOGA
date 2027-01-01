//! What NVIDIA's driver says of its GPUs, through NVML: how busy NVDEC is, how much of the video memory is taken, and by
//! which process. `VK_EXT_memory_budget` cannot stand in for that: its usage leaves out what CUDA and NVDEC hold (#2104),
//! and says nothing of an encoder that runs in a process of its own (#3246).

use std::ffi::{CStr, CString, c_char, c_int, c_uint, c_void};
use std::sync::{Mutex, OnceLock, PoisonError};

type Status = c_int;
type Handle = *mut c_void;
type Named = unsafe extern "C" fn(*const c_char, *mut Handle) -> Status;
type Util = unsafe extern "C" fn(Handle, *mut c_uint, *mut c_uint) -> Status;
type Memory = unsafe extern "C" fn(Handle, *mut MemoryInfo) -> Status;
type Running = unsafe extern "C" fn(Handle, *mut c_uint, *mut ProcessInfo) -> Status;

/// nvml.h's `nvmlMemory_t`, in bytes.
#[repr(C)]
#[derive(Default)]
struct MemoryInfo {
    total: u64,
    free: u64,
    used: u64,
}

/// nvml.h's `nvmlProcessInfo_t`, in bytes.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct ProcessInfo {
    pid: c_uint,
    used: u64,
    gpu_instance: c_uint,
    compute_instance: c_uint,
}

/// NVML's answer where more processes run than it was given room for; it then says how many.
const INSUFFICIENT_SIZE: Status = 7;

struct Nvml {
    by_bus: Named,
    by_uuid: Named,
    util: Util,
    memory: Memory,
    /// those that draw, and those that compute; none with a driver before these calls
    running: Option<[Running; 2]>,
}

/// NVML, kept loaded: its functions and the handles it gives hold for the process.
fn nvml() -> Option<&'static Nvml> {
    static NVML: OnceLock<Option<Nvml>> = OnceLock::new();
    let open = || {
        // SAFETY: NVIDIA's driver library, whose symbols have the signatures nvml.h gives them, never unloaded
        unsafe {
            let lib =
                std::mem::ManuallyDrop::new(libloading::Library::new("libnvidia-ml.so.1").ok()?);
            let start: unsafe extern "C" fn() -> Status = *lib.get(b"nvmlInit_v2\0").ok()?;
            let running = |name: &[u8]| lib.get::<Running>(name).ok().map(|f| *f);
            let nvml = Nvml {
                by_bus: *lib.get(b"nvmlDeviceGetHandleByPciBusId_v2\0").ok()?,
                by_uuid: *lib.get(b"nvmlDeviceGetHandleByUUID\0").ok()?,
                util: *lib.get(b"nvmlDeviceGetDecoderUtilization\0").ok()?,
                memory: *lib.get(b"nvmlDeviceGetMemoryInfo\0").ok()?,
                running: running(b"nvmlDeviceGetGraphicsRunningProcesses_v3\0")
                    .zip(running(b"nvmlDeviceGetComputeRunningProcesses_v3\0"))
                    .map(|(a, b)| [a, b]),
            };
            (start() == 0).then_some(nvml)
        }
    };
    NVML.get_or_init(open).as_ref()
}

impl Nvml {
    fn find(&'static self, by: Named, name: &CStr) -> Option<Gpu> {
        let mut handle = std::ptr::null_mut();
        // SAFETY: a live string, and a live local for the handle
        (unsafe { by(name.as_ptr(), &mut handle) } == 0).then_some(Gpu { nvml: self, handle })
    }
}

#[derive(Clone, Copy)]
pub struct Gpu {
    nvml: &'static Nvml,
    handle: Handle,
}
// SAFETY: NVML is made for use from any thread, and the handle is only passed to it.
unsafe impl Send for Gpu {}
// SAFETY: as above.
unsafe impl Sync for Gpu {}

/// The GPU libav's CUDA device decodes on: CUDA's device 0, found in NVML by its PCI bus id. None without NVIDIA's driver.
pub fn gpu() -> Option<Gpu> {
    static GPU: OnceLock<Option<Gpu>> = OnceLock::new();
    *GPU.get_or_init(|| {
        let mut id = [0 as c_char; 32];
        // SAFETY: CUDA's driver library, whose symbols have the signatures cuda.h gives them; the string it writes ends
        // within `id`
        unsafe {
            let cuda = libloading::Library::new("libcuda.so.1").ok()?;
            let init: unsafe extern "C" fn(c_uint) -> Status = *cuda.get(b"cuInit\0").ok()?;
            let device: unsafe extern "C" fn(*mut c_int, c_int) -> Status =
                *cuda.get(b"cuDeviceGet\0").ok()?;
            let bus: unsafe extern "C" fn(*mut c_char, c_int, c_int) -> Status =
                *cuda.get(b"cuDeviceGetPCIBusId\0").ok()?;
            let mut d = 0;
            if init(0) != 0
                || device(&mut d, 0) != 0
                || bus(id.as_mut_ptr(), id.len() as c_int, d) != 0
            {
                return None;
            }
            let nvml = nvml()?;
            nvml.find(nvml.by_bus, CStr::from_ptr(id.as_ptr()))
        }
    })
}

/// The GPU Vulkan names `uuid`, which NVIDIA's driver gives NVML too. None on another maker's.
pub fn named(uuid: [u8; 16]) -> Option<Gpu> {
    // a process draws on one
    static FOUND: Mutex<Option<([u8; 16], Option<Gpu>)>> = Mutex::new(None);
    let mut found = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some((_, gpu)) = found.filter(|(of, _)| *of == uuid) {
        return gpu;
    }
    let mut name = String::from("GPU");
    for (i, b) in uuid.iter().enumerate() {
        if [0, 4, 6, 8, 10].contains(&i) {
            name.push('-');
        }
        name.push_str(&format!("{b:02x}"));
    }
    let gpu = nvml().and_then(|n| n.find(n.by_uuid, &CString::new(name).ok()?));
    *found = Some((uuid, gpu));
    gpu
}

impl Gpu {
    /// NVDEC's busy share, all processes together.
    pub fn busy(&self) -> Option<f64> {
        let (mut percent, mut period) = (0, 0);
        // SAFETY: a handle NVML gave, for a device that stays while the driver is loaded
        (unsafe { (self.nvml.util)(self.handle, &mut percent, &mut period) } == 0)
            .then(|| f64::from(percent.min(100)) / 100.0)
    }

    /// The video memory taken, by every process, and all there is. None on a GPU that shares the computer's memory.
    pub fn memory(&self) -> Option<(u64, u64)> {
        let mut m = MemoryInfo::default();
        // SAFETY: as in `busy`; `m` is nvml.h's struct
        (unsafe { (self.nvml.memory)(self.handle, &mut m) } == 0).then_some((m.used, m.total))
    }

    /// The video memory of each process that has any: all it has, whatever took it. None where the driver does not say.
    pub fn processes(&self) -> Option<Vec<(u32, u64)>> {
        let mut all = std::collections::BTreeMap::new();
        for running in self.nvml.running? {
            for p in self.list(running)? {
                // one that draws and computes is in both lists, with all it has in each
                let most: &mut u64 = all.entry(p.pid).or_default();
                *most = (*most).max(p.used);
            }
        }
        // what nvml.h writes for "not available"
        (!all.values().any(|&used| used == u64::MAX)).then(|| all.into_iter().collect())
    }

    fn list(&self, running: Running) -> Option<Vec<ProcessInfo>> {
        let mut list = vec![ProcessInfo::default(); 64];
        loop {
            let mut count = list.len() as c_uint;
            // SAFETY: as in `busy`; NVML writes at most `count` of nvml.h's structs, which `list` has room for
            match unsafe { running(self.handle, &mut count, list.as_mut_ptr()) } {
                0 => {
                    list.truncate(count as usize);
                    return Some(list);
                }
                // more started since it said how many: some room beside them
                INSUFFICIENT_SIZE => {
                    list.resize(list.len().max(count as usize) + 16, Default::default())
                }
                _ => return None,
            }
        }
    }
}
