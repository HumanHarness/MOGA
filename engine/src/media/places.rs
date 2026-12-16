//! The process's places on the hardware video decoder, sized from how busy the decoder is rather than a fixed count
//! (#1656).
//!
//! A fixed count fits no machine and no footage: six 4K clips already saturate an RTX 3090's NVDEC (about 140 frames a
//! second, #1565), while eight 720p proxies keep it about 20% busy, and a clip turned away decodes in software, about
//! 10 cores for one 4K clip. So the places follow two measurements of the machine itself:
//!
//! - **Video memory** bounds them: a clip takes a place only while the adapter's budget has room for the frames it
//!   keeps ([`fits`]).
//! - **The decoder's busy share** caps them: the backend samples the decode engine's utilization once a second
//!   ([`Places::busy`], all processes on that engine: the GPU engine counters on Windows, NVML's decoder utilization
//!   for libav's NVDEC on Linux). While it has room ([`ROOM`]) and a clip was turned away for want
//!   of a place, the cap rises by one; while it is saturated ([`FULL`], [`FULL_FOR`] samples in a row) it falls by one,
//!   never below [`START`]. Past saturation another place only spreads the same frames thinner (six 4K clips on 12
//!   places: 33% of frames on time fell to 11%, #1565), and below it a clip turned away pays a software decode for
//!   nothing.
//!
//! The busy share says how much of the decoder is used, whatever the footage asks for; throughput does not: 720p clips
//! ask for fewer frames than the decoder gives, so their frames a second stop rising long before it is full. Timing
//! each decode measures the source reader's queue, not the decoder: a frame decoded ahead comes out in 0.05 ms. Both
//! were tried and capped the places at 1–3 on BEAR-PC (#1656).
//!
//! A place is taken before its clip's reader is opened, so clips opening at once never make more decoders than the
//! places allow.

use std::sync::Mutex;

/// Places before anything is sampled, and the fewest a saturated decoder falls to: the fixed count this replaces (six
/// clips was what BEAR-PC's 4K films had), so a film plays no worse than before.
pub const START: usize = 6;
/// Busy share under which the decoder has room for one more clip.
pub const ROOM: f64 = 0.85;
/// Busy share from which the decoder is saturated.
pub const FULL: f64 = 0.97;
/// Saturated samples in a row before the cap falls by one: a cut's seek leaves the engine idle for a moment, so one
/// sample is not enough to tell.
pub const FULL_FOR: u32 = 2;

/// Whether the adapter's video memory has room for the `bytes` a clip keeps, given its usage and budget (None when it
/// cannot say). Asked once the clip's reader is open and its size known.
pub fn fits(bytes: u64, memory: Option<(u64, u64)>) -> bool {
    memory.is_none_or(|(used, budget)| used.saturating_add(bytes) <= budget)
}

/// A clip's place on the hardware decoder, given back when dropped.
pub struct Place {
    places: &'static Places,
}

impl Drop for Place {
    fn drop(&mut self) {
        self.places.state.lock().unwrap().held -= 1;
    }
}

/// The places of one hardware decoder (the process's: one GPU decodes every clip).
pub struct Places {
    state: Mutex<State>,
}

impl Default for Places {
    fn default() -> Self {
        Places {
            state: Mutex::new(State {
                held: 0,
                cap: START,
                refused: false,
                full: 0,
            }),
        }
    }
}

struct State {
    held: usize,
    /// places the decoder's busy share allows now
    cap: usize,
    /// a clip was turned away at the cap since the last sample
    refused: bool,
    /// saturated samples in a row
    full: u32,
}

static PLACES: std::sync::OnceLock<Places> = std::sync::OnceLock::new();

/// The process's places.
pub fn places() -> &'static Places {
    PLACES.get_or_init(Places::default)
}

impl Places {
    /// A place, taken before the clip's reader is opened ([`fits`] then checks its frames against video memory).
    /// `extra` places past the cap are given to clips read ahead for a coming cut, as the clips they replace are about
    /// to let go of theirs.
    pub fn take(&'static self, extra: usize) -> Option<Place> {
        let mut s = self.state.lock().unwrap();
        if s.held >= s.cap + extra {
            s.refused = true;
            return None;
        }
        s.held += 1;
        Some(Place { places: self })
    }

    /// Whether a place would be given now (asked before anything is opened for one).
    pub fn room(&self, extra: usize) -> bool {
        let s = self.state.lock().unwrap();
        s.held < s.cap + extra
    }

    /// A sample of the decode engine's busy share, 0 to 1, over the second before it.
    pub fn busy(&self, share: f64) {
        let mut s = self.state.lock().unwrap();
        let refused = std::mem::take(&mut s.refused);
        if share >= FULL {
            s.full += 1;
            if s.full >= FULL_FOR {
                s.full = 0;
                s.cap = (s.cap - 1).max(START);
            }
            return;
        }
        s.full = 0;
        if share < ROOM && refused {
            s.cap += 1;
        }
    }

    /// Places held now (for tests and reports).
    pub fn held(&self) -> usize {
        self.state.lock().unwrap().held
    }

    /// The cap the decoder's busy share sets now (for tests and reports).
    pub fn cap(&self) -> usize {
        self.state.lock().unwrap().cap
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn leaked() -> &'static Places {
        Box::leak(Box::new(Places::default()))
    }

    #[test]
    fn before_anything_is_sampled_the_places_are_the_old_count() {
        let p = leaked();
        let held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        assert!(p.take(0).is_none());
        // a cut read ahead may take one past them
        let ahead = p.take(1);
        assert!(ahead.is_some());
        drop((held, ahead));
        assert_eq!(p.held(), 0);
    }

    #[test]
    fn a_decoder_with_room_gives_a_place_to_each_clip_turned_away() {
        // eight 720p proxies keep an RTX 3090's NVDEC about 20% busy
        let p = leaked();
        let mut held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        for _ in 0..2 {
            assert!(p.take(0).is_none());
            p.busy(0.2);
            held.push(p.take(0).unwrap());
        }
        assert_eq!(p.cap(), START + 2);
        // none turned away: the cap stays
        p.busy(0.2);
        assert_eq!(p.cap(), START + 2);
    }

    #[test]
    fn a_saturated_decoder_takes_no_more_and_falls_back_to_the_old_count() {
        let p = leaked();
        let mut held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        for _ in 0..3 {
            assert!(p.take(0).is_none());
            p.busy(0.5);
            held.push(p.take(0).unwrap());
        }
        assert_eq!(p.cap(), START + 3);
        // six 4K clips: the engine at 98–100% between cuts
        p.busy(0.99);
        assert_eq!(p.cap(), START + 3);
        p.busy(0.99);
        assert_eq!(p.cap(), START + 2);
        for _ in 0..10 {
            p.busy(1.0);
        }
        assert_eq!(p.cap(), START);
    }

    #[test]
    fn a_moment_idle_at_a_cut_does_not_count_as_room_without_a_clip_turned_away() {
        let p = leaked();
        p.busy(0.99);
        // a seek leaves the engine idle for a moment: the run of saturated samples starts again
        p.busy(0.6);
        p.busy(0.99);
        assert_eq!(p.cap(), START);
        assert_eq!(p.state.lock().unwrap().full, 1);
    }

    #[test]
    fn between_room_and_saturated_the_cap_holds() {
        let p = leaked();
        let _held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        assert!(p.take(0).is_none());
        p.busy(0.9);
        assert_eq!(p.cap(), START);
    }

    #[test]
    fn video_memory_bounds_a_place_whatever_the_decoder_allows() {
        const GB: u64 = 1 << 30;
        assert!(fits(GB, Some((5 * GB, 6 * GB))));
        assert!(!fits(GB, Some((6 * GB, 6 * GB))));
        assert!(fits(GB, None));
    }
}
