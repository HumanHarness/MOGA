//! One ledger for the memory the preview keeps to play: the frames its video readers decode ahead and hold, and (as
//! they come) the pages' frames and whole frames it keeps. Each part takes from it as it holds memory and gives back
//! as it lets go, from any thread, so the parts share one budget rather than each counting on all of it.
//!
//! The budget is meant to be the preview's share of MOGA's one memory account (the person's cap in Settings, else half
//! the machine: `ops/memory.ts`), which the process owning that account hands this one (#2102,
//! `docs/decisions/resources.md`) through [`Ledger::set_budget`]. Until then, and in a player with no Studio around
//! it (`moga-play`, which says what it holds all the same: [`device::Device::alone`]; a standalone export), it is
//! [`DEFAULT_BUDGET`].
//!
//! Each charge has a priority [`Class`]. Past the budget, holders of the lowest class holding anything give back
//! first ([`Ledger::sheds`]); a higher class never waits on a lower one.
//!
//! A frame is counted at its decoded size wherever it lives (its pixels, a staging buffer, a decoder's surface), from
//! the moment it is decoded until the last hold on it goes ([`Charge`] travels with the picture). A texture kept for
//! later has a second limit, the figure the system gives this process on its GPU ([`video`]), and whole frames a third,
//! a share of the GPU's memory ([`Ledger::size_frames`]): the disk holds them too. The budget bounds
//! what is read ahead; what is held past it (frames still ahead after a jump back) is shed.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};

/// What this process holds, said to the device's other MOGA processes, and its budget sized to what they leave.
#[cfg(any(target_os = "macos", target_os = "linux", windows))]
pub mod device;

pub mod left;

#[cfg(not(target_arch = "wasm32"))]
pub mod video;

/// The budget of a ledger nobody sized: what the video readers held ahead before there was a ledger.
// sched: ahead via ledger
pub const DEFAULT_BUDGET: u64 = 1 << 30;

/// The part of a budget the caches leave to the clips' read-ahead: readers count what the caches hold as room and take
/// it before the caches give it back at the next draw, which took a full cache 56–64 MiB past a 1 GiB budget
/// (BEAR-PC).
pub const HEADROOM: u64 = 8;

/// The part of the GPU's memory whole frames kept for later may take, and the most of it: past it the disk holds them.
/// A frame played once is only ever a second play's saving. Bounded by the budget and the system's figure alone, one
/// play of a 60 s film left 3.4 GB on a card with room (#3236).
// sched: later via ledger
const FRAMES_SHARE: u64 = 8;
const FRAMES_MOST: u64 = 1 << 30;

/// How pressing what a charge holds is, most first (`docs/decisions/resources.md`, priority classes).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Class {
    /// what a person waits on this moment: the frame the playhead shows
    Now,
    /// what playback needs next: clips' read-ahead
    Ahead,
    /// a job a person started and waits for
    Asked,
    /// work for later: filling a frame cache
    Later,
    /// held elements' layers kept between frames (`layer_cache`): what a frame cache gives a frame first
    Layers,
    /// sweeps and indexing
    Upkeep,
}

const CLASSES: usize = 6;

#[cfg(not(target_arch = "wasm32"))]
pub struct RoomWake {
    pub(crate) ready: std::sync::atomic::AtomicBool,
    pub(crate) fits: Box<dyn Fn(&Ledger) -> bool + Send + Sync>,
    pub(crate) wake: Box<dyn Fn() + Send + Sync>,
}

#[cfg(not(target_arch = "wasm32"))]
impl RoomWake {
    pub fn ready(&self) -> bool {
        self.ready.load(Ordering::Acquire)
    }
}

#[derive(Debug)]
pub struct Ledger {
    budget: AtomicU64,
    used: AtomicU64,
    uncovered: AtomicU64,
    /// bytes held by each class, by [`Class`] as an index
    by_class: [AtomicU64; CLASSES],
    peak: AtomicU64,
    /// bytes of the kept layers that go as soon as the frame cache wants their room ([`Spare`])
    spare: AtomicU64,
    /// room set aside for one frame of each reader playing ([`Ledger::set_aside`])
    aside: AtomicU64,
    /// the textures kept for later, and what the GPU leaves them
    textures: Textures,
    /// the whole frames among them
    frames: Frames,
    #[cfg(not(target_arch = "wasm32"))]
    waiting: std::sync::Mutex<Vec<std::sync::Weak<RoomWake>>>,
}

/// The textures of a ledger, a part of what its classes hold: kept for later, so they can go when the GPU runs short.
#[derive(Debug)]
struct Textures {
    held: AtomicU64,
    /// all that was ever let go: what went lately may be in use on the GPU yet
    gone: AtomicU64,
    /// what `gone` was when [`video::look`] last read it
    looked: AtomicU64,
    /// the most of them the system's figure leaves room for ([`video::look`])
    allowed: AtomicU64,
    /// the most of them after the device refused one ([`Ledger::refused`])
    cap: AtomicU64,
}

/// The whole frames of a ledger, a part of its textures with a limit of their own.
#[derive(Debug)]
struct Frames {
    held: AtomicU64,
    /// what the frames being read from disk will hold once they are textures
    coming: AtomicU64,
    /// the most of them: [`FRAMES_SHARE`] of the GPU's memory ([`video::look`]), and [`FRAMES_MOST`]
    most: AtomicU64,
}

impl Default for Frames {
    fn default() -> Self {
        Self {
            held: AtomicU64::new(0),
            coming: AtomicU64::new(0),
            most: AtomicU64::new(FRAMES_MOST),
        }
    }
}

impl Default for Textures {
    fn default() -> Self {
        Self {
            held: AtomicU64::new(0),
            gone: AtomicU64::new(0),
            looked: AtomicU64::new(0),
            allowed: AtomicU64::new(u64::MAX),
            cap: AtomicU64::new(u64::MAX),
        }
    }
}

impl Textures {
    fn most(&self) -> u64 {
        let cap = self.cap.load(Ordering::Relaxed);
        self.allowed.load(Ordering::Relaxed).min(cap)
    }
}

impl Default for Ledger {
    fn default() -> Self {
        Self::new(DEFAULT_BUDGET)
    }
}

/// What the layers one renderer keeps beside its last frame's hold, as its ledger knows it for as long as this lives.
#[derive(Debug)]
pub(crate) struct Spare {
    ledger: Arc<Ledger>,
    bytes: AtomicU64,
}

impl Spare {
    pub fn new(ledger: Arc<Ledger>) -> Self {
        Self {
            ledger,
            bytes: AtomicU64::new(0),
        }
    }

    pub fn set(&self, bytes: u64) {
        self.ledger.spare.fetch_add(bytes, Ordering::Relaxed);
        let was = self.bytes.swap(bytes, Ordering::Relaxed);
        self.ledger.spare.fetch_sub(was, Ordering::Relaxed);
    }
}

impl Drop for Spare {
    fn drop(&mut self) {
        self.set(0);
    }
}

impl Ledger {
    pub fn new(budget: u64) -> Self {
        Self {
            budget: AtomicU64::new(budget),
            used: AtomicU64::new(0),
            uncovered: AtomicU64::new(0),
            by_class: Default::default(),
            peak: AtomicU64::new(0),
            spare: AtomicU64::new(0),
            aside: AtomicU64::new(0),
            textures: Textures::default(),
            frames: Frames::default(),
            #[cfg(not(target_arch = "wasm32"))]
            waiting: Default::default(),
        }
    }

    /// The process's ledger: every preview in it shares one budget, as the Studio leased it.
    pub fn shared() -> Arc<Self> {
        static SHARED: OnceLock<Arc<Ledger>> = OnceLock::new();
        SHARED.get_or_init(Arc::default).clone()
    }

    /// Sizes the budget (bytes). What is held past a smaller one is shed as its holders next look.
    pub fn set_budget(&self, bytes: u64) {
        if self.budget.swap(bytes, Ordering::Relaxed) < bytes {
            self.released();
        }
    }

    /// A single wake when a deferred allocation fits. Dropping the handle cancels it.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn wake_for(
        &self,
        class: Class,
        bytes: u64,
        wake: impl Fn() + Send + Sync + 'static,
    ) -> Arc<RoomWake> {
        let waiter = Arc::new(RoomWake {
            ready: Default::default(),
            fits: Box::new(move |ledger| ledger.room_for(class, bytes)),
            wake: Box::new(wake),
        });
        self.when_room(&waiter);
        waiter
    }

    /// Install first, then check under the same lock as releases. A return
    /// between failed admission and registration must also wake the view.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn when_room(&self, waiter: &Arc<RoomWake>) {
        self.waiting.lock().unwrap().push(Arc::downgrade(waiter));
        self.released();
    }

    fn released(&self) {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let mut ready = Vec::new();
            self.waiting.lock().unwrap().retain(|weak| {
                let Some(waiter) = weak.upgrade() else {
                    return false;
                };
                if !(waiter.fits)(self) {
                    return true;
                }
                ready.push(waiter);
                false
            });
            for waiter in ready {
                waiter.ready.store(true, Ordering::Release);
                (waiter.wake)();
            }
        }
    }

    pub fn budget(&self) -> u64 {
        self.budget.load(Ordering::Relaxed)
    }

    /// What the caches of textures fill the ledger to: [`HEADROOM`] short of its budget, and with no more textures than
    /// the GPU leaves them.
    pub fn fills_to(&self) -> u64 {
        self.fills_beside(self.used().saturating_sub(self.textures()))
    }

    /// [`Ledger::fills_to`] with `others` held beside the textures.
    fn fills_beside(&self, others: u64) -> u64 {
        let budget = self.budget();
        (budget - budget / HEADROOM).min(others.saturating_add(self.textures.most()))
    }

    /// Bytes of textures held.
    pub fn textures(&self) -> u64 {
        self.textures.held.load(Ordering::Relaxed)
    }

    /// Bytes of textures let go since the ledger was made.
    pub fn textures_gone(&self) -> u64 {
        self.textures.gone.load(Ordering::Acquire)
    }

    /// Whether more textures are held than the GPU leaves room for, or more whole frames than they may take.
    pub fn textures_over(&self) -> bool {
        self.textures() > self.textures.most() || self.frames() > self.frames_most()
    }

    /// Bytes of whole frames held as textures.
    pub fn frames(&self) -> u64 {
        self.frames.held.load(Ordering::Relaxed)
    }

    /// The most whole frames may hold.
    pub fn frames_most(&self) -> u64 {
        self.frames.most.load(Ordering::Relaxed)
    }

    /// Sizes the limit of the whole frames to a GPU of `memory` bytes.
    pub fn size_frames(&self, memory: u64) {
        let most = (memory / FRAMES_SHARE).min(FRAMES_MOST);
        if self.frames.most.swap(most, Ordering::Relaxed) < most {
            self.released();
        }
    }

    /// Whether a frame of `bytes` read from disk has room among the whole frames, beside those on their way, once
    /// `gives` of them went.
    pub fn frame_fits(&self, bytes: u64, gives: u64) -> bool {
        let coming = self.frames.coming.load(Ordering::Relaxed);
        self.frames() + coming + bytes <= self.frames_most().saturating_add(gives)
    }

    /// The device had no memory for a texture: what is kept of them is halved, whatever the system's figure says, and
    /// grows back a little with every [`video::look`]. Without it the next frame would ask for the same again.
    pub fn refused(&self) {
        let half = self.textures() / 2;
        self.textures.cap.fetch_min(half, Ordering::Relaxed);
    }

    /// Charges made beyond the current allowance stay separate until their own drop.
    pub fn uncovered(&self) -> u64 {
        self.uncovered.load(Ordering::Relaxed)
    }

    /// Bytes held now.
    pub fn used(&self) -> u64 {
        self.used.load(Ordering::Acquire)
    }

    /// The most bytes held at once since the ledger was made or [`Ledger::reset_peak`].
    pub fn peak(&self) -> u64 {
        self.peak.load(Ordering::Relaxed)
    }

    pub fn reset_peak(&self) {
        self.peak.store(self.used(), Ordering::Relaxed);
    }

    /// Bytes `class` holds now.
    pub fn held(&self, class: Class) -> u64 {
        self.by_class[class as usize].load(Ordering::Relaxed)
    }

    /// Whether more is held than the budget allows.
    pub fn over(&self) -> bool {
        self.used() > self.budget()
    }

    /// Whether holders of `class` are to give back what they can do without before they take `coming` bytes more:
    /// the budget would not hold it all, and no class below it holds anything left to give.
    pub fn sheds(&self, class: Class, coming: u64) -> bool {
        self.used() + coming > self.budget()
            && (class as usize + 1..CLASSES).all(|c| self.by_class[c].load(Ordering::Relaxed) == 0)
    }

    /// Whether `bytes` more of `class` fit, counting what the classes below it hold as room: they give it back as
    /// they next look ([`Ledger::over`]).
    pub fn room_for(&self, class: Class, bytes: u64) -> bool {
        self.used().saturating_sub(self.below(class)) + bytes <= self.budget()
    }

    /// Bytes the classes below `class` hold: room for it, given back as their holders next look.
    pub fn below(&self, class: Class) -> u64 {
        (class as usize + 1..CLASSES)
            .map(|c| self.by_class[c].load(Ordering::Relaxed))
            .sum()
    }

    /// Bytes held, as the frame cache is to count them: less the layers that go for it as they next look. The layers
    /// of the last frame drawn stay, and steady elements' items go only when another is sampled, so both count: left
    /// out, a frame of large layers held more than the budget beside a frame cache that saw nothing to give back.
    pub fn used_beside_spare(&self) -> u64 {
        self.used()
            .saturating_sub(self.spare.load(Ordering::Relaxed))
    }

    /// Sets `bytes` of the budget aside for as long as the guard lives: room every reader playing keeps for the one
    /// frame it always asks for, whatever else holds the budget. What others ask for beyond that one frame fits in
    /// the rest ([`Ledger::room_beside`]). Letting each reader take its one frame past a full budget instead took 16
    /// readers of 4K 4–30 % past it, more the slower they decoded (BEAR-PC).
    pub fn set_aside(self: &Arc<Self>, bytes: u64) -> Aside {
        self.aside.fetch_add(bytes, Ordering::Relaxed);
        Aside {
            ledger: self.clone(),
            bytes,
        }
    }

    /// Whether `bytes` more of `class`, beyond the one frame each reader has set aside, fit: [`Ledger::room_for`]
    /// in what the set-aside room leaves.
    pub fn room_beside(&self, class: Class, bytes: u64) -> bool {
        self.room_for(class, bytes + self.aside.load(Ordering::Relaxed))
    }

    /// Counts `bytes` of `class` held until the charge is dropped.
    pub fn charge(self: &Arc<Self>, class: Class, bytes: u64) -> Charge {
        self.by_class[class as usize].fetch_add(bytes, Ordering::Relaxed);
        let used = self.used.fetch_add(bytes, Ordering::Relaxed) + bytes;
        let uncovered = used.saturating_sub(self.budget()).min(bytes);
        self.uncovered.fetch_add(uncovered, Ordering::Relaxed);
        self.peak.fetch_max(used, Ordering::Relaxed);
        Charge {
            ledger: self.clone(),
            class,
            uncovered,
            bytes,
            of: Of::Memory,
        }
    }

    /// Counts a texture of `bytes` kept for later as `class`, until the charge is dropped.
    pub fn charge_texture(self: &Arc<Self>, class: Class, bytes: u64) -> Charge {
        self.textures.held.fetch_add(bytes, Ordering::Relaxed);
        let mut charge = self.charge(class, bytes);
        charge.of = Of::Texture;
        charge
    }

    /// Counts a whole frame kept as a texture of `bytes`, until the charge is dropped.
    pub fn charge_frame(self: &Arc<Self>, bytes: u64) -> Charge {
        self.frames.held.fetch_add(bytes, Ordering::Relaxed);
        let mut charge = self.charge_texture(Class::Later, bytes);
        charge.of = Of::Frame;
        charge
    }

    /// Counts `bytes` of `class` a read from disk takes, which ends as a whole frame of `frame` bytes.
    pub fn charge_read(self: &Arc<Self>, class: Class, bytes: u64, frame: u64) -> Charge {
        self.frames.coming.fetch_add(frame, Ordering::Relaxed);
        let mut charge = self.charge(class, bytes);
        charge.of = Of::Read(frame);
        charge
    }
}

/// A cache of textures that found no room for one more frame, waiting until the limits leave it that. Only the limit
/// that holds it back counts, and small steps add up: the figure the system gives moves a little all the time, and a
/// preview at rest must not be drawn for that.
#[derive(Clone, Copy, Debug)]
pub struct Full {
    /// held beside the textures when it was full
    others: u64,
    /// the layers held then: beside them the whole frames have a limit of their own
    layers: u64,
    /// the least it could fill to since
    least: u64,
    frame: u64,
}

impl Full {
    /// Taken before the frame of `frame` bytes is tried, so that no growth after it is missed.
    pub fn new(ledger: &Ledger, frame: u64) -> Self {
        let others = ledger.used().saturating_sub(ledger.textures());
        let layers = ledger.textures().saturating_sub(ledger.frames());
        let mut full = Self {
            others,
            layers,
            least: 0,
            frame,
        };
        full.least = full.fills(ledger);
        full
    }

    fn fills(&self, ledger: &Ledger) -> u64 {
        let whole = (self.others + self.layers).saturating_add(ledger.frames_most());
        ledger.fills_beside(self.others).min(whole)
    }

    /// Whether one more frame fits than at the least so far.
    pub fn grew(&mut self, ledger: &Ledger) -> bool {
        let now = self.fills(ledger);
        self.least = self.least.min(now);
        now - self.least >= self.frame.max(1)
    }
}

/// Room set aside in a [`Ledger`] while this lives ([`Ledger::set_aside`]).
#[derive(Debug)]
pub struct Aside {
    ledger: Arc<Ledger>,
    bytes: u64,
}

impl Drop for Aside {
    fn drop(&mut self) {
        self.ledger.aside.fetch_sub(self.bytes, Ordering::Relaxed);
        self.ledger.released();
    }
}

/// What a [`Charge`] is counted as beside its class.
#[derive(Clone, Copy, Debug)]
enum Of {
    Memory,
    Texture,
    Frame,
    /// what is read ends as a whole frame of so many bytes
    Read(u64),
}

/// Bytes counted in a [`Ledger`] while this lives.
#[derive(Debug)]
pub struct Charge {
    ledger: Arc<Ledger>,
    class: Class,
    uncovered: u64,
    bytes: u64,
    of: Of,
}

impl Charge {
    pub fn bytes(&self) -> u64 {
        self.bytes
    }
}

impl Drop for Charge {
    fn drop(&mut self) {
        self.ledger
            .uncovered
            .fetch_sub(self.uncovered, Ordering::Relaxed);
        self.ledger.by_class[self.class as usize].fetch_sub(self.bytes, Ordering::Relaxed);
        let frames = &self.ledger.frames;
        match self.of {
            Of::Frame => _ = frames.held.fetch_sub(self.bytes, Ordering::Relaxed),
            Of::Read(frame) => _ = frames.coming.fetch_sub(frame, Ordering::Relaxed),
            Of::Memory | Of::Texture => {}
        }
        if matches!(self.of, Of::Texture | Of::Frame) {
            // said to have gone before it is no longer held, so no reader misses it in both
            let textures = &self.ledger.textures;
            textures.gone.fetch_add(self.bytes, Ordering::Relaxed);
            textures.held.fetch_sub(self.bytes, Ordering::Relaxed);
        }
        self.ledger.used.fetch_sub(self.bytes, Ordering::Release);
        self.ledger.released();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_charge_counts_until_dropped_and_the_peak_stays() {
        let ledger = Arc::new(Ledger::new(100));
        let a = ledger.charge(Class::Ahead, 60);
        let b = ledger.charge(Class::Ahead, 60);
        assert_eq!(ledger.used(), 120);
        assert!(ledger.over());
        drop(a);
        assert_eq!(ledger.used(), 60);
        assert!(!ledger.over());
        assert_eq!(ledger.peak(), 120);
        ledger.reset_peak();
        assert_eq!(ledger.peak(), 60);
        drop(b);
        assert_eq!(ledger.used(), 0);
    }

    #[test]
    fn past_the_budget_the_lowest_class_holding_anything_gives_back_first() {
        let ledger = Arc::new(Ledger::new(100));
        let ahead = ledger.charge(Class::Ahead, 70);
        let later = ledger.charge(Class::Later, 50);
        assert!(ledger.sheds(Class::Later, 0));
        assert!(!ledger.sheds(Class::Ahead, 0));
        assert_eq!(
            (ledger.held(Class::Ahead), ledger.held(Class::Later)),
            (70, 50)
        );
        assert!(
            ledger.room_for(Class::Ahead, 30),
            "what the cache holds is room"
        );
        assert!(!ledger.room_for(Class::Later, 1));
        drop(later);
        assert!(!ledger.over());
        assert!(!ledger.sheds(Class::Ahead, 30));
        assert!(ledger.sheds(Class::Ahead, 31));
        drop(ahead);
        assert_eq!(ledger.held(Class::Ahead), 0);
    }
}
