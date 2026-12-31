//! How evenly a play's film frames reached the screen (#2226), logged when it stops: the gaps between new film frames
//! on screen, how far each frame lands from an even cadence, the film frames real time skipped, and the times the
//! sound was moved to the picture (#2227). A frame's time is when NSH says it is shown (`GpuFrame::shown_at`), else
//! when it was drawn. Logged at info under `moga_native`: the runners' logger shows it with
//! `RUST_LOG=moga_native=info`; the macOS development host (`nsh run`, `nsh test`) passes only `nsh` and `js` at
//! info, so it is not shown there.
//!
//! `stage play: 1800 frames over 60.0 s at 30.000 fps (33.3 ms): on screen every 27.8/34.7/34.7 ms (p50/p95/max),
//! off an even cadence by 6.9 ms (p5 to p95) and 6.9 ms (all), 0 skipped, 0 with a late page, sound moved 0 times`
//!
//! A frame has a late page when a web page of it was still at an earlier frame, or not there, for as long as the frame
//! was on screen (#3203).
//!
//! The cadence is a straight line fitted through the frames' times by their film frame, so a clock that runs a
//! little fast or slow (the sound card's) does not count. On a display whose refresh is no multiple of the film's
//! rate, an even play still lands up to one refresh off it (30 fps at 144 Hz: frames 4 and 5 refreshes apart), so a
//! spread of one refresh is the best a play can do; a frame that missed its refresh adds one more.
//!
//! A second line says where the play's draws came from, each source by itself ([`Sources`], #2378):
//!
//! `stage draws: 1740 from the frame cache, 60 drawn (60 kept, 0 given back), 120 layers reused,
//! 2 layers drawn, disk 0 read and 58 written, 412 MiB held`

use std::time::Instant;

use moga_gpu::frame_cache::CacheStats;
use moga_gpu::layer_cache::LayerStats;

/// What the caches have done since they were made: two of these, at a play's start and its end, say where its draws
/// came from.
#[derive(Clone, Copy)]
pub struct Sources {
    pub frames: CacheStats,
    pub layers: LayerStats,
}

impl Sources {
    /// The line for what was drawn since `start`, with `held` bytes in the memory ledger now. A cache made anew
    /// meanwhile counts from 0 again, so its share is at least 0.
    pub fn since(&self, start: &Sources, held: u64) -> String {
        let (f, f0, l, l0) = (&self.frames, &start.frames, &self.layers, &start.layers);
        let n = |now: u64, then: u64| now.saturating_sub(then);
        format!(
            "stage draws: {} from the frame cache, {} drawn ({} kept, {} given back), {} layers reused, {} layers drawn, disk {} read \
             and {} written, {} MiB held",
            n(f.hits, f0.hits),
            n(f.misses, f0.misses),
            n(f.kept, f0.kept),
            n(f.evicted, f0.evicted),
            n(l.reused, l0.reused),
            n(l.kept + l.unkept, l0.kept + l0.unkept),
            n(f.disk.read, f0.disk.read),
            n(f.disk.written, f0.disk.written),
            held >> 20,
        )
    }
}

/// One play's tally.
#[derive(Default)]
pub struct PlayStats {
    /// the last new film frame, and when it was shown
    last: Option<(i64, Instant)>,
    /// seconds between consecutive film frames on screen
    gaps: Vec<f64>,
    /// each new film frame, and when it was shown (seconds since the first)
    shown: Vec<(i64, f64)>,
    /// film frames real time skipped
    skipped: u64,
    /// the film frame drawn last, while a page of it is not at its time
    waits: Option<i64>,
    /// film frames that went with a page still late
    late: u64,
    began: Option<Instant>,
}

impl PlayStats {
    /// Film frame `film` is new on screen at `at`.
    pub fn shown(&mut self, film: i64, at: Instant) {
        let began = *self.began.get_or_insert(at);
        if let Some((last, then)) = self.last {
            if film == last + 1 {
                self.gaps
                    .push(at.saturating_duration_since(then).as_secs_f64());
            } else if film > last + 1 {
                self.skipped += (film - last - 1) as u64;
            }
        }
        self.shown
            .push((film, at.saturating_duration_since(began).as_secs_f64()));
        self.last = Some((film, at));
    }

    /// Film frame `film` was drawn, with every page of it at its time (`whole`) or not.
    pub fn pages(&mut self, film: i64, whole: bool) {
        if self.waits.is_some_and(|f| f != film) {
            self.late += 1;
        }
        self.waits = (!whole).then_some(film);
    }

    /// The play stopped: its line, at `fps`, with the sound's moves (None when it had no sound). None for a play
    /// that showed fewer than three frames. The tally starts again.
    pub fn stopped(&mut self, fps: f64, sound_moves: Option<u64>) -> Option<String> {
        let stats = std::mem::take(self);
        let (Some(began), Some((_, end))) = (stats.began, stats.last) else {
            return None;
        };
        if stats.gaps.is_empty() || stats.shown.len() < 3 {
            return None;
        }
        let per = 1.0 / fps.max(1.0);
        let mut gaps = stats.gaps;
        gaps.sort_by(f64::total_cmp);
        let mut off = off_cadence(&stats.shown);
        off.sort_by(f64::total_cmp);
        let q = |v: &[f64], q: f64| v[((v.len() - 1) as f64 * q).round() as usize] * 1000.0;
        Some(format!(
            "stage play: {} frames over {:.1} s at {fps:.3} fps ({:.1} ms): on screen every {:.1}/{:.1}/{:.1} ms \
             (p50/p95/max), off an even cadence by {:.1} ms (p5 to p95) and {:.1} ms (all), {} skipped, {} with a late page, \
             sound moved {}",
            stats.shown.len(),
            end.saturating_duration_since(began).as_secs_f64(),
            per * 1000.0,
            q(&gaps, 0.5),
            q(&gaps, 0.95),
            q(&gaps, 1.0),
            q(&off, 0.95) - q(&off, 0.05),
            q(&off, 1.0) - q(&off, 0.0),
            stats.skipped,
            stats.late + u64::from(stats.waits.is_some()),
            sound_moves.map_or("(no sound)".to_owned(), |n| format!("{n} times")),
        ))
    }
}

/// How far each frame's time is from the straight line fitted through `(film, time)` by least squares (seconds).
fn off_cadence(shown: &[(i64, f64)]) -> Vec<f64> {
    let n = shown.len() as f64;
    let (mx, my) = shown
        .iter()
        .fold((0.0, 0.0), |(x, y), (f, t)| (x + *f as f64 / n, y + t / n));
    let (sxy, sxx) = shown.iter().fold((0.0, 0.0), |(sxy, sxx), (f, t)| {
        let dx = *f as f64 - mx;
        (sxy + dx * (t - my), sxx + dx * dx)
    });
    let slope = if sxx > 0.0 { sxy / sxx } else { 0.0 };
    shown
        .iter()
        .map(|(f, t)| t - (my + slope * (*f as f64 - mx)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// 30 fps at 144 Hz, played evenly: frames land 4 and 5 refreshes apart, within one refresh of an even cadence;
    /// a frame that missed its refresh is one more refresh off, and a skipped frame is counted.
    #[test]
    fn a_play_is_told_by_its_cadence_on_screen() {
        let refresh = 1.0 / 144.0;
        let start = Instant::now();
        let play = |late: Option<i64>| {
            let mut stats = PlayStats::default();
            for film in 0..300i64 {
                if film == 200 {
                    continue;
                }
                // the first refresh at or after the frame is due, 1.001 × the film's rate (a card a little fast)
                let due = film as f64 / 30.0 / 1.001;
                let mut at = (due / refresh).ceil() * refresh;
                if late == Some(film) {
                    at += refresh;
                }
                stats.shown(film, start + Duration::from_secs_f64(at));
            }
            stats.stopped(30.0, Some(0)).unwrap()
        };
        let even = play(None);
        assert!(even.contains("299 frames"), "{even}");
        assert!(even.contains("1 skipped"), "{even}");
        assert!(even.contains("sound moved 0 times"), "{even}");
        let all = |line: &str| -> f64 {
            let (_, rest) = line.split_once("(p5 to p95) and ").unwrap();
            rest.split(' ').next().unwrap().parse().unwrap()
        };
        assert!(all(&even) <= 7.0, "{even}");
        let late = play(Some(100));
        assert!(all(&late) > 9.0, "{late}");
        assert!(PlayStats::default().stopped(30.0, None).is_none());
    }

    /// A page that came while its frame was still on screen is not late; one that never did is, to the last frame.
    #[test]
    fn a_play_counts_the_frames_a_page_was_late_for() {
        let start = Instant::now();
        let mut stats = PlayStats::default();
        for film in 0..10 {
            stats.shown(film, start + Duration::from_millis(33 * film as u64));
            stats.pages(film, ![3, 4, 6, 9].contains(&film));
            if film == 4 {
                stats.pages(film, true);
            }
        }
        let line = stats.stopped(30.0, None).unwrap();
        assert!(line.contains(", 3 with a late page,"), "{line}");
    }
}
