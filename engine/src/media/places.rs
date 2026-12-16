//! The process's places on the hardware video decoder, sized from what it measures rather than a fixed count (#1656).
//!
//! A fixed count fits no machine and no footage: six 4K clips already saturate an RTX 3090's NVDEC (about 140 frames a
//! second, #1565), while twenty 720p proxies decode on it with room to spare, and a clip turned away decodes in
//! software, about 10 cores for one 4K clip. So the places follow two measurements, after EffectCraft's per-comp CPU or
//! GPU choice (`storytold/effectcraft`, `crates/render/src/auto.rs`):
//!
//! - **Video memory** bounds them: a place is given only while the adapter's budget holds the frames the clip keeps
//!   ([`Places::take`]'s `memory`). That is the machine's own limit, not a setting.
//! - **Throughput** caps them: the frames the hardware decodes a second are measured over windows of [`WINDOW`] drawn
//!   frames, by the number of places held during the window, as a running average that follows a faster window
//!   quickly and a slower one gradually ([`UP`], [`DOWN`]), each window counting at most twice the average (one
//!   stalled window does not flip the cap). Places are added while one more raised throughput by [`MARGIN`]; past
//!   where it stopped rising, another place only spreads the same frames thinner (six 4K clips on 12 places: 33% of
//!   frames on time fell to 11%, #1565). While places are refused, one more is tried for a window every
//!   [`REPROBE`] windows, so the cap follows the footage and the machine as they change.
//!
//! Windows only count while the decoder had more asked of it than it was given (a place was refused) and the places
//! held stayed the same: a window where clips simply asked for less says nothing about what it could do.

use std::sync::Mutex;
use std::time::Instant;

/// Drawn frames a measurement window spans (EffectCraft re-measures every 48 frames).
pub const WINDOW: u32 = 48;
/// One more place is kept only if it raised the frames decoded a second by this much.
pub const MARGIN: f64 = 1.05;
/// Weight of a window faster than the average, and of one slower (as EffectCraft's `ALPHA_DOWN` and `ALPHA`).
pub const UP: f64 = 0.5;
pub const DOWN: f64 = 0.3;
/// Windows between tries of one place past the cap, while places are refused.
pub const REPROBE: u32 = 1;
/// Places given before anything is measured: the fixed count this replaces (six clips and the three cuts read ahead
/// for them were what BEAR-PC's 4K films had), so a film starts no worse than before and the climb goes on from there.
pub const START: usize = 6;

/// A clip's place on the hardware decoder, given back when dropped.
pub struct Place {
    places: &'static Places,
    bytes: u64,
}

impl Drop for Place {
    fn drop(&mut self) {
        let mut s = self.places.state.lock().unwrap();
        s.held -= 1;
        s.bytes -= self.bytes;
        s.window.low = s.window.low.min(s.held);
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
    /// frames decoded a second, averaged, by places held through a window (index 0 unused)
    rates: Vec<Option<f64>>,
    window: Window,
    /// windows since one place past the cap was last tried
    since_probe: u32,
    /// trying one place past the cap in this window
    probing: bool,
}

#[derive(Default)]
struct Window {
    start: Option<Instant>,
    frames: u64,
    drawn: u32,
    /// the fewest and most places held during it
    low: usize,
    high: usize,
    /// a place was refused during it
    refused: bool,
}

impl State {
    /// The most places throughput supports: the fewest past which one more did not raise it by [`MARGIN`]. While it
    /// still rose with every place measured, one more than measured (still climbing), and at least [`START`].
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
    /// A place for a clip whose frames take `bytes` of video memory, when there is room: `memory` gives the adapter's
    /// usage and budget in bytes (None when it cannot say: throughput alone bounds it then). `extra` places past the
    /// cap are given to clips read ahead for a coming cut, as the clips they replace are about to let go of theirs.
    pub fn take(
        &'static self,
        bytes: u64,
        memory: Option<(u64, u64)>,
        extra: usize,
    ) -> Option<Place> {
        let mut s = self.state.lock().unwrap();
        let fits = memory.is_none_or(|(used, budget)| used.saturating_add(bytes) <= budget);
        if !fits || s.held >= s.cap() + extra {
            s.window.refused = true;
            return None;
        }
        s.held += 1;
        s.bytes += bytes;
        s.window.high = s.window.high.max(s.held);
        Some(Place {
            places: self,
            bytes,
        })
    }

    /// Whether a place would be given now, memory aside (asked before a reader is opened for it).
    pub fn room(&self, extra: usize) -> bool {
        let s = self.state.lock().unwrap();
        s.held < s.cap() + extra
    }

    /// One frame decoded on the hardware.
    pub fn decoded(&self) {
        self.state.lock().unwrap().window.frames += 1;
    }

    /// A frame drawn: every [`WINDOW`] of them, the window's throughput is recorded and the cap moves.
    pub fn drawn(&self) {
        self.drawn_at(Instant::now());
    }

    fn drawn_at(&self, now: Instant) {
        let mut s = self.state.lock().unwrap();
        let start = *s.window.start.get_or_insert(now);
        s.window.drawn += 1;
        if s.window.drawn < WINDOW {
            return;
        }
        let w = std::mem::take(&mut s.window);
        let secs = now.duration_since(start).as_secs_f64();
        // held steady through it, and asked more of than it was given
        if w.low == w.high && w.high > 0 && secs > 0.0 && w.refused {
            s.record(w.high, w.frames as f64 / secs);
        }
        s.probing = false;
        if w.refused {
            s.since_probe += 1;
            if s.since_probe >= REPROBE {
                s.since_probe = 0;
                s.probing = true;
            }
        }
        s.window = Window {
            start: Some(now),
            low: s.held,
            high: s.held,
            ..Window::default()
        };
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
    use std::time::Duration;

    fn leaked() -> &'static Places {
        Box::leak(Box::new(Places::default()))
    }

    /// Holds `n` places through one window in which the hardware decodes `fps` frames a second (and a place is
    /// refused, as clips ask for more).
    fn window(p: &'static Places, held: &mut Vec<Place>, n: usize, fps: f64, now: &mut Instant) {
        held.truncate(n);
        while held.len() < n {
            held.push(p.take(0, None, 0).expect("a place within the cap"));
        }
        {
            // held steady through the window, and a clip asked for one more
            let mut s = p.state.lock().unwrap();
            s.window.low = n;
            s.window.high = n;
            s.window.refused = true;
        }
        let step = Duration::from_millis(1000 / 60);
        let frames = (fps * step.as_secs_f64() * f64::from(WINDOW)).round() as u64;
        p.state.lock().unwrap().window.frames += frames;
        for _ in 0..WINDOW {
            *now += step;
            p.drawn_at(*now);
        }
    }

    #[test]
    fn places_climb_while_throughput_rises_and_stop_where_it_saturates() {
        // a decoder that gives 30 frames a second a clip up to 140 in all (six 4K clips on an RTX 3090)
        let p = leaked();
        let mut held = Vec::new();
        let mut now = Instant::now();
        p.drawn_at(now);
        for n in 1..=8 {
            let cap = p.cap();
            if n > cap {
                break;
            }
            window(p, &mut held, n, (30.0 * n as f64).min(140.0), &mut now);
        }
        // 4 places give 120, 5 give 140 (+17%), 6 give 140 (no rise): the cap stays at 5
        assert_eq!(p.state.lock().unwrap().cap_without_probe(), 5);
    }

    #[test]
    fn small_clips_keep_climbing_as_long_as_each_place_adds_frames() {
        // 720p proxies: every place adds 30 frames a second, far past six
        let p = leaked();
        let mut held = Vec::new();
        let mut now = Instant::now();
        p.drawn_at(now);
        for n in 1..=12 {
            window(p, &mut held, n, 30.0 * n as f64, &mut now);
        }
        assert!(p.cap() > 12, "cap {}", p.cap());
    }

    #[test]
    fn a_window_with_no_more_asked_says_nothing_about_what_the_decoder_can_do() {
        let p = leaked();
        let mut now = Instant::now();
        p.drawn_at(now);
        let held = [p.take(0, None, 0).unwrap(), p.take(0, None, 0).unwrap()];
        // two windows with two places held and none refused: nothing recorded
        for _ in 0..2 * WINDOW {
            now += Duration::from_millis(16);
            p.state.lock().unwrap().window.frames += 1;
            p.drawn_at(now);
        }
        assert!(p.state.lock().unwrap().rates.iter().all(|r| r.is_none()));
        drop(held);
    }

    #[test]
    fn one_slow_window_moves_the_average_by_at_most_its_weight() {
        let mut s = State::default();
        s.record(3, 100.0);
        // a stall: 0 frames
        s.record(3, 0.0);
        assert_eq!(s.rates[3], Some(70.0));
        // a burst counts at most twice the average
        s.record(3, 1000.0);
        assert_eq!(s.rates[3], Some(70.0 + (140.0 - 70.0) * UP));
    }

    #[test]
    fn video_memory_bounds_the_places_whatever_throughput_allows() {
        let p = leaked();
        const GB: u64 = 1 << 30;
        let a = p.take(GB, Some((5 * GB, 6 * GB)), 0);
        assert!(a.is_some());
        assert!(p.take(GB, Some((6 * GB, 6 * GB)), 0).is_none());
        drop(a);
        assert_eq!(p.held(), 0);
    }

    #[test]
    fn while_places_are_refused_one_more_is_tried_after_the_cap() {
        let p = leaked();
        let mut held = Vec::new();
        let mut now = Instant::now();
        p.drawn_at(now);
        for n in 1..=3 {
            window(p, &mut held, n, (60.0 * n as f64).min(120.0), &mut now);
        }
        // 1: 60, 2: 120, 3: 120: cap 2, and with a place refused the next window tries 3
        assert_eq!(p.state.lock().unwrap().cap_without_probe(), 2);
        assert_eq!(p.cap(), 3);
    }

    impl State {
        fn cap_without_probe(&self) -> usize {
            let probing = self.probing;
            let s = State {
                probing: false,
                rates: self.rates.clone(),
                ..State::default()
            };
            let _ = probing;
            s.cap()
        }
    }
}
