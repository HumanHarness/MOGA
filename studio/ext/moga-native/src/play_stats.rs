//! How evenly a play's film frames reached the screen (#2226), logged when it stops: the gaps between new film frames
//! on screen against the film's frame time, the film frames real time skipped, and the times the sound was moved to
//! the picture (#2227). A frame's time is when NSH says it is shown (`GpuFrame::shown_at`), else when it was drawn.
//!
//! `stage play: 1800 frames over 60.0 s at 30 fps (33.3 ms): on screen every 33.3/33.4/50.0 ms (p50/p95/max),
//! 2 off by a display frame or more, 0 skipped, sound moved 0 times`

use std::time::Instant;

/// A gap this far from the film's frame time is a frame shown a display frame early or late (one display frame is
/// 6.9 ms at 144 Hz, 16.7 ms at 60 Hz).
const OFF: f64 = 0.005;

/// One play's tally.
#[derive(Default)]
pub struct PlayStats {
    /// the last new film frame, and when it was shown
    last: Option<(i64, Instant)>,
    /// seconds between consecutive film frames on screen
    gaps: Vec<f64>,
    /// film frames real time skipped
    skipped: u64,
    frames: u64,
    began: Option<Instant>,
}

impl PlayStats {
    /// Film frame `film` is new on screen at `at`.
    pub fn shown(&mut self, film: i64, at: Instant) {
        self.began.get_or_insert(at);
        self.frames += 1;
        if let Some((last, then)) = self.last {
            if film == last + 1 {
                self.gaps
                    .push(at.saturating_duration_since(then).as_secs_f64());
            } else if film > last + 1 {
                self.skipped += (film - last - 1) as u64;
            }
        }
        self.last = Some((film, at));
    }

    /// The play stopped: its line, at `fps`, with the sound's moves (None when it had no sound). None for a play
    /// that showed fewer than two frames. The tally starts again.
    pub fn stopped(&mut self, fps: f64, sound_moves: Option<u64>) -> Option<String> {
        let stats = std::mem::take(self);
        let (Some(began), Some((_, end))) = (stats.began, stats.last) else {
            return None;
        };
        if stats.gaps.is_empty() {
            return None;
        }
        let per = 1.0 / fps.max(1.0);
        let mut gaps = stats.gaps;
        gaps.sort_by(f64::total_cmp);
        let at = |q: f64| gaps[((gaps.len() - 1) as f64 * q).round() as usize] * 1000.0;
        let off = gaps.iter().filter(|g| (*g - per).abs() > OFF).count();
        Some(format!(
            "stage play: {} frames over {:.1} s at {fps:.3} fps ({:.1} ms): on screen every {:.1}/{:.1}/{:.1} ms \
             (p50/p95/max), {off} off by a display frame or more, {} skipped, sound moved {}",
            stats.frames,
            end.saturating_duration_since(began).as_secs_f64(),
            per * 1000.0,
            at(0.5),
            at(0.95),
            at(1.0),
            stats.skipped,
            sound_moves.map_or("(no sound)".to_owned(), |n| format!("{n} times")),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn a_play_is_told_by_its_gaps_on_screen() {
        let mut stats = PlayStats::default();
        let start = Instant::now();
        for film in 0..30 {
            // every third frame a display frame (16.7 ms) late, and frame 20 skipped
            if film == 20 {
                continue;
            }
            let late = if film % 3 == 0 { 0.0167 } else { 0.0 };
            stats.shown(
                film,
                start + Duration::from_secs_f64(film as f64 / 30.0 + late),
            );
        }
        let line = stats.stopped(30.0, Some(0)).unwrap();
        assert!(line.contains("29 frames"), "{line}");
        assert!(line.contains("1 skipped"), "{line}");
        assert!(line.contains("sound moved 0 times"), "{line}");
        assert!(stats.stopped(30.0, None).is_none());
    }
}
