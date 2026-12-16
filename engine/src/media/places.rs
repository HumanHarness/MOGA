//! The process's places on the hardware video decoder, sized from what it measures rather than a fixed count (#1656).
//!
//! A fixed count fits no machine and no footage: six 4K clips already saturate an RTX 3090's NVDEC (about 140 frames a
//! second, #1565), while twenty 720p proxies decode on it with room to spare, and a clip turned away decodes in
//! software, about 10 cores for one 4K clip. So the places follow two measurements, after EffectCraft's per-comp CPU or
//! GPU choice (`storytold/effectcraft`, `crates/render/src/auto.rs`):
//!
//! - **Video memory** bounds them: a place keeps the frames its clip holds only while the adapter's budget has room for
//!   them ([`Place::fit`]). That is the machine's own limit, not a setting.
//! - **Throughput** caps them. Every frame the hardware decodes is timed ([`Places::decoding`]), and counted per frame
//!   decoding on it at once, as EffectCraft counts a frame's time: `n` frames in flight that each take `ms` are `n /
//!   ms` frames a millisecond. That rate is averaged by `n`, following a faster frame quickly and a slower one
//!   gradually ([`UP`], [`DOWN`]), one frame counting at most twice the average (one stall does not flip the cap).
//!   Places are added while one more frame in flight raised the rate by [`MARGIN`]; past where it stopped rising,
//!   another place only spreads the same frames thinner (six 4K clips on 12 places: 33% of frames on time fell to 11%,
//!   #1565). While places are refused, one more is tried every [`WINDOW`] drawn frames, so the cap follows the footage
//!   and the machine as they change. Nothing is measured yet at the start, so the climb starts from [`START`].
//!
//! A place is taken before its clip's reader is opened, so clips opening at once never make more decoders than the
//! places allow (the first version made readers first and dropped those it had no place for, #1656).

use std::sync::Mutex;
use std::time::Instant;

/// Drawn frames between tries of one place past the cap, while places are refused (EffectCraft re-measures every 48).
pub const WINDOW: u32 = 48;
/// One more frame in flight is worth a place only if it raised the frames decoded a second by this much.
pub const MARGIN: f64 = 1.05;
/// Weight of a frame faster than the average, and of one slower (as EffectCraft's `ALPHA_DOWN` and `ALPHA`).
pub const UP: f64 = 0.5;
pub const DOWN: f64 = 0.3;
/// Places given before anything is measured: the fixed count this replaces (six clips was what BEAR-PC's 4K films
/// had), so a film starts no worse than before and the climb goes on from there.
pub const START: usize = 6;

/// A clip's place on the hardware decoder, given back when dropped.
pub struct Place {
    places: &'static Places,
    bytes: u64,
}

impl Place {
    /// Whether the adapter's video memory has room for the `bytes` the clip keeps, given its usage and budget (None
    /// when it cannot say); if so, the place stands for them from now on. Asked once the clip's reader is open and
    /// its size known.
    pub fn fit(&mut self, bytes: u64, memory: Option<(u64, u64)>) -> bool {
        let mut s = self.places.state.lock().unwrap();
        if memory.is_some_and(|(used, budget)| used.saturating_add(bytes) > budget) {
            s.refused = true;
            return false;
        }
        s.bytes += bytes;
        self.bytes += bytes;
        true
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let mut s = self.places.state.lock().unwrap();
        s.held -= 1;
        s.bytes -= self.bytes;
    }
}

/// A frame decoding on the hardware ([`Places::decoding`]): timed when done ([`Decoding::done`]).
pub struct Decoding {
    places: &'static Places,
    /// frames decoding at once when it started, itself included
    with: usize,
    start: Instant,
    done: bool,
}

impl Decoding {
    /// It came out: its time counts.
    pub fn done(mut self) {
        self.done = true;
        let ms = self.start.elapsed().as_secs_f64() * 1e3;
        self.places.finished(self.with, Some(ms));
    }
}

impl Drop for Decoding {
    fn drop(&mut self) {
        if !self.done {
            self.places.finished(self.with, None);
        }
    }
}

/// The places of one hardware decoder (the process's: one GPU decodes every clip).
#[derive(Default)]
pub struct Places {
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    held: usize,
    /// video memory the held places stand for, in bytes
    bytes: u64,
    /// frames decoding on the hardware now
    running: usize,
    /// frames decoded a millisecond, averaged, by frames decoding at once (index 0 unused)
    rates: Vec<Option<f64>>,
    /// a place was refused since the last window
    refused: bool,
    drawn: u32,
    /// trying one place past the cap in this window
    probing: bool,
}

impl State {
    /// The most places throughput supports: the fewest past which one more frame in flight did not raise it by
    /// [`MARGIN`]. While it still rose with every count measured, one more than measured (still climbing), and at least
    /// [`START`].
    fn cap(&self) -> usize {
        let rate = |n: usize| self.rates.get(n).copied().flatten();
        let mut cap = 1;
        loop {
            match (rate(cap), rate(cap + 1)) {
                (Some(r), Some(next)) if next < r * MARGIN => {
                    return cap + usize::from(self.probing);
                }
                (_, Some(_)) => cap += 1,
                // not measured past here: climb to it
                (_, None) => return (cap + 1).max(START),
            }
        }
    }

    fn record(&mut self, n: usize, rate: f64) {
        if self.rates.len() <= n {
            self.rates.resize(n + 1, None);
        }
        let avg = &mut self.rates[n];
        *avg = Some(match *avg {
            None => rate,
            Some(a) if rate > a => a + (rate.min(2.0 * a) - a) * UP,
            Some(a) => a + (rate - a) * DOWN,
        });
    }
}

static PLACES: std::sync::OnceLock<Places> = std::sync::OnceLock::new();

/// The process's places.
pub fn places() -> &'static Places {
    PLACES.get_or_init(Places::default)
}

impl Places {
    /// A place, taken before the clip's reader is opened, when throughput allows one more ([`Place::fit`] then checks
    /// its frames against video memory). `extra` places past the cap are given to clips read ahead for a coming cut, as
    /// the clips they replace are about to let go of theirs.
    pub fn take(&'static self, extra: usize) -> Option<Place> {
        let mut s = self.state.lock().unwrap();
        if s.held >= s.cap() + extra {
            s.refused = true;
            return None;
        }
        s.held += 1;
        Some(Place {
            places: self,
            bytes: 0,
        })
    }

    /// Whether a place would be given now (asked before anything is opened for one).
    pub fn room(&self, extra: usize) -> bool {
        let s = self.state.lock().unwrap();
        s.held < s.cap() + extra
    }

    /// A frame starts decoding on the hardware.
    pub fn decoding(&'static self) -> Decoding {
        let mut s = self.state.lock().unwrap();
        s.running += 1;
        Decoding {
            places: self,
            with: s.running,
            start: Instant::now(),
            done: false,
        }
    }

    fn finished(&self, with: usize, ms: Option<f64>) {
        let mut s = self.state.lock().unwrap();
        s.running -= 1;
        if let Some(ms) = ms.filter(|&ms| ms > 0.0) {
            s.record(with, with as f64 / ms);
        }
    }

    /// A frame drawn: every [`WINDOW`] of them, while places were refused, one more is tried for the next window.
    pub fn drawn(&self) {
        let mut s = self.state.lock().unwrap();
        s.drawn += 1;
        if s.drawn < WINDOW {
            return;
        }
        s.drawn = 0;
        s.probing = std::mem::take(&mut s.refused);
    }

    /// Places held now (for tests and reports).
    pub fn held(&self) -> usize {
        self.state.lock().unwrap().held
    }

    /// The cap throughput sets now (for tests and reports).
    pub fn cap(&self) -> usize {
        self.state.lock().unwrap().cap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn leaked() -> &'static Places {
        Box::leak(Box::new(Places::default()))
    }

    /// A decoder that gives each frame `ms(n)` with `n` decoding at once: frames timed so at every count up to `top`.
    fn measured(p: &Places, top: usize, ms: impl Fn(usize) -> f64) {
        let mut s = p.state.lock().unwrap();
        for n in 1..=top {
            for _ in 0..8 {
                s.record(n, n as f64 / ms(n));
            }
        }
    }

    fn cap_without_probe(p: &Places) -> usize {
        let mut s = p.state.lock().unwrap();
        let probing = std::mem::take(&mut s.probing);
        let cap = s.cap();
        s.probing = probing;
        cap
    }

    #[test]
    fn places_climb_while_throughput_rises_and_stop_where_it_saturates() {
        // an RTX 3090's NVDEC on 4K: 30 frames a second a stream up to about 140 in all
        let p = leaked();
        measured(p, 8, |n| 1000.0 / (140.0 / n as f64).min(30.0));
        // 4 give 120, 5 give 140 (+17%), 6 give 140 (no rise): the cap is 5
        assert_eq!(cap_without_probe(p), 5);
    }

    #[test]
    fn small_clips_keep_climbing_as_long_as_each_place_adds_frames() {
        // 720p proxies: every stream keeps its 30 frames a second, far past six
        let p = leaked();
        measured(p, 12, |_| 1000.0 / 30.0);
        assert_eq!(p.cap(), 13);
    }

    #[test]
    fn before_anything_is_measured_the_places_are_the_old_count() {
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
    fn one_slow_frame_moves_the_average_by_at_most_its_weight() {
        let mut s = State::default();
        s.record(3, 100.0);
        // a stall
        s.record(3, 0.0);
        assert_eq!(s.rates[3], Some(70.0));
        // a burst counts at most twice the average
        s.record(3, 1000.0);
        assert_eq!(s.rates[3], Some(70.0 + (140.0 - 70.0) * UP));
    }

    #[test]
    fn a_frame_counts_per_frame_decoding_alongside_it() {
        let p = leaked();
        let a = p.decoding();
        let b = p.decoding();
        assert_eq!((a.with, b.with), (1, 2));
        drop(a);
        b.done();
        let s = p.state.lock().unwrap();
        assert_eq!(s.running, 0);
        // the one dropped unfinished is not counted; the other is, at two in flight
        assert!(s.rates.get(1).copied().flatten().is_none());
        assert!(s.rates[2].is_some());
    }

    #[test]
    fn video_memory_bounds_the_places_whatever_throughput_allows() {
        let p = leaked();
        const GB: u64 = 1 << 30;
        let mut a = p.take(0).unwrap();
        assert!(a.fit(GB, Some((5 * GB, 6 * GB))));
        let mut b = p.take(0).unwrap();
        assert!(!b.fit(GB, Some((6 * GB, 6 * GB))));
        drop((a, b));
        let s = p.state.lock().unwrap();
        assert_eq!((s.held, s.bytes), (0, 0));
    }

    #[test]
    fn while_places_are_refused_one_more_is_tried_each_window() {
        let p = leaked();
        // saturated at 2 frames in flight
        measured(p, 3, |n| 1000.0 / (120.0 / n as f64).min(60.0));
        assert_eq!(p.cap(), 2);
        let held = [p.take(0).unwrap(), p.take(0).unwrap()];
        assert!(p.take(0).is_none());
        for _ in 0..WINDOW {
            p.drawn();
        }
        assert_eq!(p.cap(), 3);
        // a window with none refused stops trying
        for _ in 0..WINDOW {
            p.drawn();
        }
        assert_eq!(p.cap(), 2);
        drop(held);
    }
}
