//! What this process may keep on the GPU: the second limit on the textures a ledger holds for later
//! (docs/decisions/frame-supply.md#video-memory, #2104).
//!
//! The system gives each process a figure of its own for the GPU's memory, moves it as other apps need the GPU, and
//! expects the process to keep under it. It also says what the process uses in all, but not what for: beside the
//! textures kept, that is the decoders' frames, the targets frames are drawn in, the Studio's own drawing. [`look`]
//! works out that rest and leaves the kept textures what remains. The caches fill to it ([`Ledger::fills_to`]) and
//! give back past it, whole frames and layers as for the budget.
//!
//! A texture let go is in use until the GPU is done with it, and nobody says when that is. So after textures were let
//! go, the rest is known only between two bounds, and a look moves what is allowed only as far as both agree. Going by
//! either alone lets go of more than had to, or fills and empties for ever: `formal/frame-supply/VideoMemory.tla`
//! has both.
//!
//! A system that says nothing (or a device whose driver does not) sets no limit here. There, and where the figure
//! promises more than the device has, a texture the device refuses halves what is kept ([`Ledger::refused`]).

pub(crate) mod share;

use super::{HEADROOM, Ledger};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, Weak};

/// What the system says of the GPU's memory: for this process the bytes in use and the most it should use, and all
/// there is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Figure {
    pub used: u64,
    pub budget: u64,
    /// all the memory the GPU has, for every process together
    pub total: u64,
    /// which GPU it is, the same to every process; None for one that works in the computer's memory
    pub card: Option<Card>,
    /// in use to the system beside `used`: blocks the allocator keeps for the next textures
    pub empty: u64,
    /// what programs that are not MOGA hold of it; 0 where the system does not say
    pub foreign: u64,
    /// `used` has what the decoders hold
    pub decoders: bool,
}

/// A GPU with a memory of its own, as its driver names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Card(pub [u8; 16]);

impl std::fmt::Display for Card {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.0.iter().try_for_each(|b| write!(f, "{b:02x}"))
    }
}

/// Asks the system for a device's [`Figure`].
pub type Ask = dyn Fn() -> Option<Figure> + Send + Sync;
static ASKED: Mutex<Vec<Weak<Ask>>> = Mutex::new(Vec::new());

/// The ledger and the folder this process's account is kept in, and whether it is the Studio: once there is one.
type Account = (Arc<Ledger>, std::path::PathBuf, bool);
static ACCOUNT: Mutex<Option<Account>> = Mutex::new(None);

pub(super) fn set_account(account: Option<Account>) {
    *ACCOUNT.lock().unwrap_or_else(|e| e.into_inner()) = account;
}

/// Has the account's thread ask what the system says of `device`, which the process draws on, for as long as the caller
/// keeps what this answers.
#[must_use]
pub fn watch(device: &wgpu::Device) -> Arc<Ask> {
    let device = device.clone();
    let ask: Arc<Ask> = Arc::new(move || figure(&device));
    on_look(&ask);
    ask
}

/// Has the account's thread ask `figure` of the device the process draws on, for as long as the caller keeps it. Looks
/// at once: until then nothing says what a clip may take, or a cache keep.
fn on_look(figure: &Arc<Ask>) {
    {
        let mut all = ASKED.lock().unwrap_or_else(|e| e.into_inner());
        all.retain(|a| a.strong_count() > 0);
        all.push(Arc::downgrade(figure));
    }
    look();
}

/// Sizes what the account's ledger may hold in textures to what the system says now. Looks are long apart beside the frames in
/// flight (the account's thread takes one a second, however often it reads the account), so what was let go before the
/// last one is out of use. On a GPU that takes longer more goes than had to, and comes back with the next looks.
pub fn look() {
    // held throughout: a device made meanwhile looks as well
    let account = ACCOUNT.lock().unwrap_or_else(|e| e.into_inner());
    let Some((ledger, memory, shows)) = &*account else {
        return;
    };
    let asked: Vec<_> = {
        let all = ASKED.lock().unwrap_or_else(|e| e.into_inner());
        all.iter().filter_map(Weak::upgrade).collect()
    };
    // The process draws on one device. One that was lost may panic when asked, and says nothing from then on.
    let figure = asked.iter().rev().find_map(|ask| {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| ask())).unwrap_or(None)
    });
    match figure.and_then(|f| f.card) {
        Some(card) => share::join(memory, &card.to_string(), *shows),
        None => share::leave(),
    }
    fit(ledger, figure, &share::party());
}

/// How much of what a refusal took one look gives back: a sixteenth of what is left, and this much where little is.
// sched: later via ledger
const REGAIN: u64 = 16 << 20;

fn fit(ledger: &Ledger, figure: Option<Figure>, party: &share::Party) {
    if let Some(figure) = figure {
        ledger.size_frames(figure.total);
    }
    let textures = &ledger.textures;
    let before = textures.most();
    let all = textures.gone.load(Ordering::Relaxed);
    let gone = all - textures.looked.swap(all, Ordering::Relaxed);
    let held = ledger.textures();
    let allowed = match figure {
        None => u64::MAX,
        Some(figure) => {
            let Figure { used, budget, .. } = figure;
            let (more, less) = (
                used.saturating_sub(held),
                used.saturating_sub(held.saturating_add(gone)),
            );
            let part = party.divide(&figure, (more, less), held.saturating_add(gone));
            // the rest grows between two looks as well
            let fill = (budget - budget / HEADROOM).saturating_sub(part.asked);
            let least = fill.saturating_sub(more).min(part.least);
            let most = fill.saturating_sub(less).min(part.most);
            let was = match textures.allowed.load(Ordering::Relaxed) {
                u64::MAX => held,
                was => was,
            };
            let may = was.clamp(least, most);
            // no more than the others were told of, nor than they leave
            may.min(part.said).min(was.max(part.free))
        }
    };
    textures.allowed.store(allowed, Ordering::Relaxed);
    // only this thread raises it; a refusal meanwhile lowers it and stands
    let cap = textures.cap.load(Ordering::Relaxed);
    if cap != u64::MAX {
        let more = cap.saturating_add(cap / 16).saturating_add(REGAIN);
        let regained = if more >= allowed.min(ledger.budget()) {
            u64::MAX
        } else {
            more
        };
        let _ = textures
            .cap
            .compare_exchange(cap, regained, Ordering::Relaxed, Ordering::Relaxed);
    }
    if textures.most() > before {
        ledger.released();
    }
}

/// What the system says of `device`'s memory for this process. None when it does not say.
pub fn figure(device: &wgpu::Device) -> Option<Figure> {
    let mut figure = system(device)?;
    // Blocks the allocator keeps for the next textures are in use to the system, and there for the taking to us.
    if let Some(report) = device.generate_allocator_report() {
        let empty = report
            .total_reserved_bytes
            .saturating_sub(report.total_allocated_bytes);
        figure.empty = empty.min(figure.used);
        figure.used -= figure.empty;
    }
    Some(figure)
}

#[cfg(windows)]
fn system(device: &wgpu::Device) -> Option<Figure> {
    direct3d(device).or_else(|| vulkan(device))
}

#[cfg(target_os = "linux")]
fn system(device: &wgpu::Device) -> Option<Figure> {
    let figure = vulkan(device)?;
    #[cfg(feature = "libav")]
    if let Some(figure) = nvidia(figure) {
        return Some(figure);
    }
    Some(figure)
}

/// What NVIDIA's driver says of the card Vulkan draws on, process by process. Vulkan's own figure leaves out what CUDA
/// and NVDEC hold, and a child that is no MOGA process says nothing of itself: an export's ffmpeg encodes on the card.
#[cfg(all(target_os = "linux", feature = "libav"))]
fn nvidia(vulkan: Figure) -> Option<Figure> {
    let gpu = crate::media::nvml::named(vulkan.card?.0)?;
    let (taken, _) = gpu.memory()?;
    let processes = gpu.processes()?;
    let party = share::party();
    let (used, moga) = shares(
        &processes,
        std::process::id(),
        |pid| party.says(pid),
        parent,
    );
    Some(Figure {
        used,
        // what other programs hold comes off what MOGA's processes divide
        budget: vulkan.total,
        foreign: taken.saturating_sub(moga),
        decoders: true,
        ..vulkan
    })
}

/// What `me` has of what each process holds, and what all of MOGA has. A process that does not speak for itself
/// (`says`) is its nearest ancestor's that does.
#[cfg(target_os = "linux")]
#[cfg_attr(not(feature = "libav"), allow(dead_code))]
fn shares(
    processes: &[(u32, u64)],
    me: u32,
    says: impl Fn(u32) -> bool,
    parent: impl Fn(u32) -> Option<u32>,
) -> (u64, u64) {
    let (mut mine, mut moga) = (0u64, 0u64);
    for &(pid, bytes) in processes {
        let mut line = std::iter::successors(Some(pid), |&pid| parent(pid));
        if let Some(of) = line.find(|&pid| pid == me || says(pid)) {
            moga = moga.saturating_add(bytes);
            if of == me {
                mine = mine.saturating_add(bytes);
            }
        }
    }
    (mine, moga)
}

/// The process that started `pid`, while that runs.
#[cfg(target_os = "linux")]
#[cfg_attr(not(feature = "libav"), allow(dead_code))]
fn parent(pid: u32) -> Option<u32> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    // after the name, which may have anything in it: the state, then the parent
    let parent = stat.rsplit_once(')')?.1.split_whitespace().nth(1)?;
    parent.parse().ok().filter(|&pid| pid > 0)
}

/// What DXGI says of a D3D12 device's adapter.
#[cfg(windows)]
fn direct3d(device: &wgpu::Device) -> Option<Figure> {
    // SAFETY: the hal device is only read for its adapter's LUID, and only while wgpu keeps it alive
    let luid = unsafe {
        device
            .as_hal::<wgpu::hal::api::Dx12>()?
            .raw_device()
            .GetAdapterLuid()
    };
    let figure = named(luid)?;
    let card = (!shares_memory(device)?).then(|| {
        let mut name = [0; 16];
        name[..4].copy_from_slice(&luid.LowPart.to_ne_bytes());
        name[4..8].copy_from_slice(&luid.HighPart.to_ne_bytes());
        Card(name)
    });
    Some(Figure { card, ..figure })
}

/// What DXGI says of the adapter with this LUID.
#[cfg(windows)]
fn named(luid: windows::Win32::Foundation::LUID) -> Option<Figure> {
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory2, DXGI_CREATE_FACTORY_FLAGS, IDXGIFactory4,
    };
    // SAFETY: plain calls; what they return is owned here
    unsafe {
        let factory: IDXGIFactory4 = CreateDXGIFactory2(DXGI_CREATE_FACTORY_FLAGS(0)).ok()?;
        adapter(&factory.EnumAdapterByLuid(luid).ok()?)
    }
}

/// Whether a D3D12 device works in the computer's memory.
#[cfg(windows)]
fn shares_memory(device: &wgpu::Device) -> Option<bool> {
    use windows::Win32::Graphics::Direct3D12::{
        D3D12_FEATURE_ARCHITECTURE, D3D12_FEATURE_DATA_ARCHITECTURE,
    };
    let mut kind = D3D12_FEATURE_DATA_ARCHITECTURE::default();
    // SAFETY: the hal device is only read, while wgpu keeps it alive; the structure it fills is a live local
    unsafe {
        device
            .as_hal::<wgpu::hal::api::Dx12>()?
            .raw_device()
            .CheckFeatureSupport(
                D3D12_FEATURE_ARCHITECTURE,
                (&raw mut kind).cast(),
                size_of::<D3D12_FEATURE_DATA_ARCHITECTURE>() as u32,
            )
            .ok()?;
    }
    Some(kind.UMA.as_bool())
}

/// What DXGI lets this process use of an adapter's own memory (an integrated GPU's: what it shares of the system's).
#[cfg(windows)]
pub(crate) fn adapter(adapter: &windows::Win32::Graphics::Dxgi::IDXGIAdapter3) -> Option<Figure> {
    use windows::Win32::Graphics::Dxgi::{
        DXGI_MEMORY_SEGMENT_GROUP_LOCAL, DXGI_QUERY_VIDEO_MEMORY_INFO,
    };
    let mut info = DXGI_QUERY_VIDEO_MEMORY_INFO::default();
    // SAFETY: the structure DXGI fills is a live local
    unsafe {
        adapter
            .QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &mut info)
            .ok()?;
    }
    // SAFETY: the adapter is alive
    let own = unsafe { adapter.GetDesc() }.ok()?.DedicatedVideoMemory as u64;
    Some(Figure {
        used: info.CurrentUsage,
        budget: info.Budget,
        // an integrated GPU has little of its own and works in the system's
        total: own.max(info.Budget),
        card: None,
        empty: 0,
        foreign: 0,
        decoders: true,
    })
}

/// Vulkan's `VK_EXT_memory_budget`, which wgpu enables where the driver has it: the largest heap on the device.
#[cfg(any(target_os = "linux", windows))]
fn vulkan(device: &wgpu::Device) -> Option<Figure> {
    use ash::vk;
    // SAFETY: the hal device is only read, and only while wgpu keeps it alive; the structures the driver fills are
    // live locals, and the budget one is chained only when the extension that defines it is enabled.
    let (budget, memory, kind, name) = unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Vulkan>()?;
        if !hal
            .enabled_device_extensions()
            .contains(&ash::ext::memory_budget::NAME)
        {
            return None;
        }
        let mut budget = vk::PhysicalDeviceMemoryBudgetPropertiesEXT::default();
        let mut memory = vk::PhysicalDeviceMemoryProperties2::default().push_next(&mut budget);
        hal.shared_instance()
            .raw_instance()
            .get_physical_device_memory_properties2(hal.raw_physical_device(), &mut memory);
        let memory = memory.memory_properties;
        let mut name = vk::PhysicalDeviceIDProperties::default();
        let mut kind = vk::PhysicalDeviceProperties2::default().push_next(&mut name);
        hal.shared_instance()
            .raw_instance()
            .get_physical_device_properties2(hal.raw_physical_device(), &mut kind);
        let kind = kind.properties.device_type;
        (budget, memory, kind, name)
    };
    // an integrated GPU's heap is the computer's memory, whatever the driver calls it
    let card = (kind == vk::PhysicalDeviceType::DISCRETE_GPU).then(|| {
        // on Windows the name Direct3D has for it too
        if name.device_luid_valid == vk::TRUE {
            let mut luid = [0; 16];
            luid[..8].copy_from_slice(&name.device_luid);
            Card(luid)
        } else {
            Card(name.device_uuid)
        }
    });
    let heaps = memory.memory_heaps_as_slice().iter().enumerate();
    let (i, heap) = heaps
        .filter(|(_, h)| h.flags.contains(vk::MemoryHeapFlags::DEVICE_LOCAL))
        .max_by_key(|(_, h)| h.size)?;
    // Direct3D's figure has the decoders' surfaces too, which a process's Vulkan device knows nothing of
    #[cfg(windows)]
    if name.device_luid_valid == vk::TRUE {
        let [a, b, c, d, high @ ..] = name.device_luid;
        let luid = windows::Win32::Foundation::LUID {
            LowPart: u32::from_ne_bytes([a, b, c, d]),
            HighPart: i32::from_ne_bytes(high),
        };
        if let Some(figure) = named(luid) {
            let total = heap.size;
            return Some(Figure {
                total,
                card,
                ..figure
            });
        }
    }
    Some(Figure {
        used: budget.heap_usage[i],
        budget: budget.heap_budget[i],
        total: heap.size,
        card,
        empty: 0,
        foreign: 0,
        decoders: false,
    })
}

/// Metal's figures for the process on this GPU.
#[cfg(any(target_os = "macos", target_os = "ios"))]
fn system(device: &wgpu::Device) -> Option<Figure> {
    use objc2_metal::MTLDevice;
    // SAFETY: the hal device is only read, and only while wgpu keeps it alive.
    let hal = unsafe { device.as_hal::<wgpu::hal::api::Metal>()? };
    let metal = hal.raw_device();
    let card = (!metal.hasUnifiedMemory()).then(|| {
        let mut name = [0; 16];
        name[..8].copy_from_slice(&metal.registryID().to_ne_bytes());
        Card(name)
    });
    Some(Figure {
        used: metal.currentAllocatedSize() as u64,
        budget: metal.recommendedMaxWorkingSetSize(),
        total: metal.recommendedMaxWorkingSetSize(),
        card,
        empty: 0,
        foreign: 0,
        decoders: true,
    })
}

/// What `texture` takes of the GPU's memory: rows and tiles are filled up to the sizes the GPU works in, a third more
/// than its pixels for a small preview's frame on an NVIDIA card. None where the driver does not say.
pub fn texture_bytes(device: &wgpu::Device, texture: &wgpu::Texture) -> Option<u64> {
    let bytes = system_bytes(device, texture)?;
    (bytes > 0).then_some(bytes)
}

#[cfg(windows)]
fn system_bytes(device: &wgpu::Device, texture: &wgpu::Texture) -> Option<u64> {
    // SAFETY: the hal device and texture are only read, and only while wgpu keeps them alive
    let direct3d = unsafe {
        device
            .as_hal::<wgpu::hal::api::Dx12>()
            .zip(texture.as_hal::<wgpu::hal::api::Dx12>())
            .map(|(device, texture)| {
                let desc = texture.raw_resource().GetDesc();
                (device.raw_device().GetResourceAllocationInfo(0, &[desc])).SizeInBytes
            })
    };
    direct3d.or_else(|| vulkan_bytes(device, texture))
}

#[cfg(target_os = "linux")]
fn system_bytes(device: &wgpu::Device, texture: &wgpu::Texture) -> Option<u64> {
    vulkan_bytes(device, texture)
}

#[cfg(any(target_os = "linux", windows))]
fn vulkan_bytes(device: &wgpu::Device, texture: &wgpu::Texture) -> Option<u64> {
    // SAFETY: the hal device and texture are only read, and only while wgpu keeps them alive
    unsafe {
        let device = device.as_hal::<wgpu::hal::api::Vulkan>()?;
        let texture = texture.as_hal::<wgpu::hal::api::Vulkan>()?;
        let needs = (device.raw_device()).get_image_memory_requirements(texture.raw_handle());
        Some(needs.size)
    }
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
fn system_bytes(_: &wgpu::Device, texture: &wgpu::Texture) -> Option<u64> {
    use objc2_metal::MTLResource;
    // SAFETY: the hal texture is only read, and only while wgpu keeps it alive
    let hal = unsafe { texture.as_hal::<wgpu::hal::api::Metal>()? };
    Some(hal.raw_handle().allocatedSize() as u64)
}

#[cfg(not(any(target_os = "linux", windows, target_os = "macos", target_os = "ios")))]
fn system_bytes(_: &wgpu::Device, _: &wgpu::Texture) -> Option<u64> {
    None
}

#[cfg(not(any(target_os = "linux", windows, target_os = "macos", target_os = "ios")))]
fn system(_: &wgpu::Device) -> Option<Figure> {
    None
}

#[cfg(test)]
mod tests {
    use super::super::{Charge, Class, Full};
    use super::*;

    const MIB: u64 = 1 << 20;

    /// A GPU as the system tells of it: what others use of the process's memory, and textures let go it still works on.
    struct Gpu {
        budget: u64,
        rest: u64,
        /// let go since the last look, and before it
        leaving: u64,
        late: u64,
    }

    struct Cache {
        ledger: Arc<Ledger>,
        kept: Vec<Charge>,
        gpu: Gpu,
        party: share::Party,
    }

    /// A kept frame's size here.
    const FRAME: u64 = 32 * MIB;

    impl Cache {
        fn new(budget: u64, rest: u64) -> Self {
            Self {
                ledger: Arc::new(Ledger::new(1 << 40)),
                kept: Vec::new(),
                party: share::Party::default(),
                gpu: Gpu {
                    budget,
                    rest,
                    leaving: 0,
                    late: 0,
                },
            }
        }

        /// What the figure leaves the cache once nothing is on its way out.
        fn fair(&self) -> u64 {
            (self.gpu.budget - self.gpu.budget / HEADROOM).saturating_sub(self.gpu.rest)
        }

        fn look(&mut self) {
            // the frames in flight at the look before are long done
            self.gpu.late = 0;
            let used = self.gpu.rest + self.ledger.textures() + self.gpu.leaving;
            let budget = self.gpu.budget;
            let total = u64::MAX;
            let card = None;
            fit(
                &self.ledger,
                Some(Figure {
                    used,
                    budget,
                    total,
                    card,
                    empty: 0,
                    foreign: 0,
                    decoders: true,
                }),
                &self.party,
            );
            self.gpu.late = std::mem::take(&mut self.gpu.leaving);
        }

        /// A look at a GPU of `total` bytes.
        fn look_at(&mut self, total: u64) {
            let (used, budget) = (self.gpu.rest + self.ledger.textures(), self.gpu.budget);
            let card = None;
            fit(
                &self.ledger,
                Some(Figure {
                    used,
                    budget,
                    total,
                    card,
                    empty: 0,
                    foreign: 0,
                    decoders: true,
                }),
                &self.party,
            );
        }

        /// Gives way and fills, as the caches do with each frame drawn.
        fn draw(&mut self) {
            while self.ledger.used() > self.ledger.fills_to() {
                self.gpu.leaving += self.kept.pop().unwrap().bytes();
            }
            while self.ledger.used() + FRAME <= self.ledger.fills_to() {
                self.kept
                    .push(self.ledger.charge_texture(Class::Later, FRAME));
            }
        }
    }

    /// Another app takes the GPU: the cache gives back what the figure asks and not more, though what it let go is
    /// counted as in use for a moment longer.
    #[test]
    fn a_smaller_figure_takes_what_it_asks_and_no_more() {
        let mut c = Cache::new(8192 * MIB, 1024 * MIB);
        c.look();
        c.draw();
        let full = c.ledger.textures();
        assert!(full <= c.fair() && full + FRAME > c.fair(), "{full}");
        c.gpu.budget /= 2;
        for _ in 0..4 {
            c.look();
            c.draw();
            let held = c.ledger.textures();
            assert!(held <= c.fair() && held + 2 * FRAME > c.fair(), "{held}");
        }
        assert!(c.ledger.textures() < full);
    }

    /// The system's figure goes up and down by itself: a full cache is woken for it only where it is what holds the
    /// cache back, and then once a whole frame more fits.
    #[test]
    fn a_full_cache_wakes_only_for_a_frame_more() {
        const STEP: u64 = FRAME / 8;
        let mut c = Cache::new(8192 * MIB, 0);
        c.ledger.set_budget(1024 * MIB);
        c.look();
        c.draw();
        let mut full = Full::new(&c.ledger, FRAME);
        for i in 0..100 {
            c.gpu.budget = (8192 - (i % 7) * 512) * MIB;
            c.look();
            assert!(!full.grew(&c.ledger), "the budget holds it back");
        }
        c.gpu.budget = 1024 * MIB;
        c.ledger.set_budget(8192 * MIB);
        for _ in 0..3 {
            c.look();
            c.draw();
        }
        let mut full = Full::new(&c.ledger, FRAME);
        for i in 0..100 {
            c.gpu.budget = 1024 * MIB + (i % 3) * STEP;
            c.look();
            assert!(!full.grew(&c.ledger), "less than a frame more");
        }
        let mut woken = 0;
        for i in 0..=20 {
            c.gpu.budget = 1024 * MIB + i * STEP;
            c.look();
            if full.grew(&c.ledger) {
                woken += 1;
                let had = c.ledger.textures();
                c.draw();
                assert!(c.ledger.textures() > had, "woken for nothing");
                full = Full::new(&c.ledger, FRAME);
            }
        }
        assert!((1..=3).contains(&woken), "{woken}");
    }

    /// Whole frames are held back by their own limit: neither the figure going up and down nor the budget wakes the
    /// cache for more, a larger GPU does.
    #[test]
    fn a_cache_full_of_whole_frames_wakes_for_their_limit_alone() {
        let mut c = Cache::new(8192 * MIB, 0);
        c.ledger.size_frames(8 * 4 * FRAME);
        let kept: Vec<_> = (0..4).map(|_| c.ledger.charge_frame(FRAME)).collect();
        assert!(!c.ledger.textures_over());
        let mut full = Full::new(&c.ledger, FRAME);
        for i in 0..100 {
            c.gpu.budget = (8192 - (i % 7) * 512) * MIB;
            c.ledger.set_budget((8192 - (i % 5) * 512) * MIB);
            c.look_at(8 * 4 * FRAME);
            assert!(!full.grew(&c.ledger), "their limit holds it back");
        }
        c.look_at(8 * 5 * FRAME);
        assert!(full.grew(&c.ledger));
        c.look_at(8 * 3 * FRAME);
        assert!(c.ledger.textures_over(), "a view nobody draws is asked");
        drop(kept);
    }

    /// An export's ffmpeg is the exporter's, not the Studio's that started the exporter; what no MOGA process started is
    /// another program's.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_child_that_says_nothing_is_its_nearest_ancestors_that_does() {
        let (studio, node, exporter, ffmpeg, pages, game) = (10, 11, 12, 13, 14, 20);
        let parent = |pid| match pid {
            11 | 14 => Some(studio),
            12 => Some(node),
            13 => Some(exporter),
            10 | 20 => Some(1),
            _ => None,
        };
        let says = |pid| pid == studio || pid == exporter;
        let all = [
            (studio, 1),
            (exporter, 2),
            (ffmpeg, 4),
            (pages, 8),
            (game, 16),
        ];
        assert_eq!(shares(&all, studio, says, parent), (9, 15));
        assert_eq!(shares(&all, exporter, says, parent), (6, 15));
        // before it said anything itself
        assert_eq!(shares(&all, exporter, |pid| pid == studio, parent), (6, 15));
        let me = std::process::id();
        let mut child = std::process::Command::new("sleep")
            .arg("9")
            .spawn()
            .unwrap();
        let found = super::parent(child.id());
        child.kill().unwrap();
        child.wait().unwrap();
        assert_eq!(found, Some(me));
    }

    /// The GPU's figure bounds textures alone: a clip's frames decoded into memory go on finding room.
    #[test]
    fn a_full_gpu_leaves_read_ahead_its_room() {
        let mut c = Cache::new(1024 * MIB, 1024 * MIB);
        let _ahead = c.ledger.charge(Class::Ahead, FRAME);
        c.look();
        c.draw();
        assert_eq!(c.ledger.textures(), 0);
        assert!(c.ledger.room_for(Class::Ahead, FRAME) && !c.ledger.textures_over());
    }

    /// No memory for a texture: less is kept at once, whatever the figure says, and it comes back.
    #[test]
    fn a_refusal_halves_what_is_kept_until_it_grows_back() {
        for told in [true, false] {
            let mut c = Cache::new(4096 * MIB, 0);
            if !told {
                c.ledger.set_budget(2048 * MIB);
            }
            let look = |c: &mut Cache| {
                if told {
                    c.look()
                } else {
                    fit(&c.ledger, None, &c.party)
                }
            };
            look(&mut c);
            c.draw();
            let full = c.ledger.textures();
            assert!(full > 0);
            c.ledger.refused();
            c.draw();
            assert!(c.ledger.textures() <= full / 2);
            let looks = (0..200)
                .take_while(|_| {
                    look(&mut c);
                    c.draw();
                    c.ledger.textures() < full
                })
                .count();
            assert!((2..200).contains(&looks), "{looks}");
        }
    }

    /// The walk of `formal/frame-supply/VideoMemory.tla`: the figure, the rest of the process and refusals move as
    /// they like among looks and frames, with what was let go in use for a while.
    #[test]
    fn video_memory_monkey_settles_on_what_the_figure_leaves() {
        for seed in 1..=400u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x % n
            };
            let mut c = Cache::new((1 + random(8)) * 1024 * MIB, 0);
            for step in 0..60 {
                match random(8) {
                    0 => c.gpu.budget = (1 + random(8)) * 1024 * MIB,
                    1 => c.gpu.rest = random(40) * 100 * MIB,
                    2 if random(4) == 0 => {
                        c.ledger.refused();
                        assert!(c.ledger.used() >= c.ledger.fills_to(), "{seed}/{step}");
                    }
                    3 => (c.gpu.leaving, c.gpu.late) = (0, 0),
                    4 | 5 => {
                        let before = c.ledger.textures.allowed.load(Ordering::Relaxed);
                        let fair = c.fair();
                        c.look();
                        let after = c.ledger.textures.allowed.load(Ordering::Relaxed);
                        assert!(after >= before.min(fair), "{seed}/{step}: too much goes");
                    }
                    _ => c.draw(),
                }
            }
            // nothing moves any more, and what goes is out of use by the next look, or not yet
            for look in 0..200 {
                if seed % 2 == 0 {
                    c.gpu.leaving = 0;
                }
                c.look();
                c.draw();
                let held = c.ledger.textures();
                assert!(
                    look < 190 || held <= c.fair() && held + FRAME > c.fair(),
                    "{seed}: {held} of {}",
                    c.fair()
                );
            }
        }
    }

    /// A driver that answers with less than the pixels would have the caches hold more than they say.
    #[test]
    fn a_texture_takes_its_pixels_at_least() {
        let Ok((_, device, _)) = pollster::block_on(crate::gpu::device(None)) else {
            eprintln!("skipped: no device");
            return;
        };
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: 694,
                height: 390,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let bytes = texture_bytes(&device, &texture).expect("the driver says");
        eprintln!("694x390 takes {bytes} bytes, {} of pixels", 694 * 390 * 4);
        assert!(bytes >= 694 * 390 * 4);
    }

    /// The preview's device on Windows: without a figure its cache fills past what the system lets the process use.
    #[cfg(windows)]
    #[test]
    fn a_d3d12_device_has_a_figure_that_counts_its_textures() {
        let Some((_, device, _)) = crate::gpu::device_on(wgpu::Backends::DX12) else {
            eprintln!("skipped: no D3D12 device");
            return;
        };
        let before = figure(&device).expect("a figure");
        assert!(before.budget > 0);
        let kept: Vec<_> = (0..4)
            .map(|_| {
                device.create_texture(&wgpu::TextureDescriptor {
                    label: None,
                    size: wgpu::Extent3d {
                        width: 4096,
                        height: 4096,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: wgpu::TextureFormat::Rgba16Float,
                    usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                })
            })
            .collect();
        let after = figure(&device).expect("a figure");
        assert!(after.used > before.used, "{before:?}, then {after:?}");
        drop(kept);
    }
}
