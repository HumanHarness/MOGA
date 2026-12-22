//! One ledger for the memory the preview keeps to play: the frames its video readers decode ahead and hold, and (as
//! they come) the pages' frames and whole frames it keeps. Each part takes from it as it holds memory and gives back
//! as it lets go, from any thread, so the parts share one budget rather than each counting on all of it.
//!
//! The budget is meant to be the preview's share of MOGA's one memory account (the person's cap in Settings, else half
//! the machine: `ops/memory.ts`), which the process owning that account hands this one (#2102,
//! `docs/decisions/resources.md`) through [`Ledger::set_budget`]. Until then, and in a player with no Studio around
//! it (`moga-play`, a standalone export), it is [`DEFAULT_BUDGET`].
//!
//! Each charge has a priority [`Class`]. Past the budget, holders of the lowest class holding anything give back
//! first ([`Ledger::sheds`]); a higher class never waits on a lower one.
//!
//! A frame is counted at its decoded size wherever it lives (its pixels, a staging buffer, a decoder's surface), from
//! the moment it is decoded until the last hold on it goes ([`Charge`] travels with the picture). The budget bounds
//! what is read ahead; what is held past it (frames still ahead after a jump back) is shed.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};

/// What this process holds, said to the device's other MOGA processes, and its budget sized to what they leave.
#[cfg(any(target_os = "macos", target_os = "linux", windows))]
pub mod device;

/// The budget of a ledger nobody sized: what the video readers held ahead before there was a ledger.
// sched: ahead via ledger
pub const DEFAULT_BUDGET: u64 = 1 << 30;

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
    /// room set aside for one frame of each reader playing ([`Ledger::set_aside`])
    aside: AtomicU64,
    #[cfg(not(target_arch = "wasm32"))]
    waiting: std::sync::Mutex<Vec<std::sync::Weak<RoomWake>>>,
}

impl Default for Ledger {
    fn default() -> Self {
        Self::new(DEFAULT_BUDGET)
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
            aside: AtomicU64::new(0),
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

    /// Charges made beyond the current allowance stay separate until their own drop.
    pub fn uncovered(&self) -> u64 {
        self.uncovered.load(Ordering::Relaxed)
    }

    /// Bytes held now.
    pub fn used(&self) -> u64 {
        self.used.load(Ordering::Relaxed)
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
        }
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

/// Bytes counted in a [`Ledger`] while this lives.
#[derive(Debug)]
pub struct Charge {
    ledger: Arc<Ledger>,
    class: Class,
    uncovered: u64,
    bytes: u64,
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
        self.ledger.used.fetch_sub(self.bytes, Ordering::Relaxed);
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
