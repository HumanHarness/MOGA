//! Whether a clip reading on to a coming cut's frame lets the clips on screen have the video engine in between (#1542).
//!
//! The video engine decodes frames in the order they are asked for, whichever clip they are of. A clip that reads on from
//! a key frame asks for as many as its decoder has textures, some 19, and a clip on screen gets its next frame after all
//! of them: 110 ms at 4K on an RTX 3090. With a few of them asked for at a time the clip on screen is on time, but the
//! one reading on takes about a third longer, and a film of short cuts has no such time to give: a cut every quarter of
//! a second came late twice as often. So a clip gives way only while its own cut, and those of the clips waiting behind
//! it, will still be met at the pace it has.

use crate::clock::Instant;
use std::time::Duration;

/// Frames a clip that gives way has in the video engine at once. With 4 frames of 4K the clip on screen was never late and
/// the one reading on no slower than with 1 or 2 (RTX 3090).
pub(crate) const QUEUED: usize = 4;

/// Frames a read is not judged by: the first takes some 40 ms to come through the decoder, and the next few about half as
/// long again as those after them.
const START: usize = 2 * QUEUED;

/// What the reads of clips of one size took lately, in seconds: their first [`START`] frames, and each one after them.
/// Every read tells it as it ends, one that hurried too, so it follows what else the engine has to do.
#[derive(Clone, Copy)]
pub(crate) struct Lately {
    start: f64,
    frame: f64,
    /// how many frames the longest of them had
    longest: f64,
}

/// One read of a coming cut's frame, by the frames it passes over.
#[derive(Default)]
pub(crate) struct Pace {
    /// when it was first asked
    began: Option<Instant>,
    /// when it was first asked with [`START`] frames decoded, and how many were. The start is paid once a read: counted to
    /// each frame left, it made every read hurry.
    since: Option<(Instant, usize)>,
    /// it has no time to give any more, and takes the engine until its frame is there
    hurries: bool,
}

impl Pace {
    /// Whether it may go on giving way, asked after each frame passed over: `done` are decoded and `left` are still to
    /// be, its own frame among them. `cuts`: when its cut comes and then those known to come after it, each taken to need
    /// a read like this one, and the longest there was lately once: they do not say how far they read, and short reads that
    /// gave way with time for their like made the long one after them late.
    ///
    /// It may while each of them will be met, and while such a read takes no longer than there is from one cut to the
    /// next. With cuts closer than that the reads live on the time gained before them, and giving that away made the
    /// cuts late that were not known yet. It goes by what reads took `lately`, which counts as [`START`] frames of its own,
    /// so a few quick or slow ones do not decide; the first read of all goes by its own once it has some. Once it has no
    /// time to give it never gives way again: it would fill the engine by turns.
    pub(crate) fn gives_way(
        &mut self,
        now: Instant,
        done: usize,
        left: usize,
        lately: Option<Lately>,
        cuts: impl IntoIterator<Item = Instant>,
    ) -> bool {
        if self.hurries {
            return false;
        }
        let began = *self.began.get_or_insert(now);
        if done >= START {
            self.since.get_or_insert((now, done));
        }
        let after = (done + left).saturating_sub(START) as f64;
        let (needs, read) = match (self.since, lately) {
            (None, None) => return true,
            (None, Some(l)) => {
                let read = l.start + l.frame * after;
                (read - (now - began).as_secs_f64(), read)
            }
            (Some((since, start)), _) => {
                let (took, timed) = ((now - since).as_secs_f64(), done - start);
                let frame = match lately {
                    Some(l) => (took + l.frame * START as f64) / (timed + START) as f64,
                    None if timed < QUEUED => return true,
                    None => took / timed as f64,
                };
                let read = (since - began).as_secs_f64() + frame * after;
                (frame * left as f64, read)
            }
        };
        let long = lately.map_or(read, |l| {
            read.max(l.start + l.frame * (l.longest - START as f64))
        });
        let (read, long) = (Duration::from_secs_f64(read), Duration::from_secs_f64(long));
        let mut there = now + Duration::from_secs_f64(needs.max(0.0));
        let mut last = None;
        self.hurries = cuts.into_iter().any(|cut| {
            let more = last.map_or(Duration::ZERO, |_| long - read);
            let late = there + more > cut || last.is_some_and(|last| last + read > cut);
            there += read;
            last = Some(cut);
            late
        });
        !self.hurries
    }

    /// Its frame is there, the last of `frames`.
    pub(crate) fn ends(&self, now: Instant, frames: usize, lately: &mut Option<Lately>) {
        let Some(began) = self.began.filter(|_| frames >= START + QUEUED) else {
            return;
        };
        let (start, frame) = match (self.since, *lately) {
            (Some((since, done)), _) => (
                (since - began).as_secs_f64(),
                (now - since).as_secs_f64() / (frames - done) as f64,
            ),
            // one that hurried from the beginning was not told when its start was over
            (None, Some(l)) => (
                l.start,
                ((now - began).as_secs_f64() - l.start).max(0.0) / (frames - START) as f64,
            ),
            (None, None) => return,
        };
        let was = lately.unwrap_or(Lately {
            start,
            frame,
            longest: frames as f64,
        });
        *lately = Some(Lately {
            start: 0.8 * was.start + 0.2 * start,
            frame: 0.8 * was.frame + 0.2 * frame,
            longest: (0.8 * was.longest + 0.2 * frames as f64).max(frames as f64),
        });
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    /// What a clip reading on does about the others.
    #[derive(Clone, Copy, PartialEq)]
    enum Gives {
        Never,
        Always,
        InTime,
    }

    /// A film on a video engine of its own time, in milliseconds: a clip on screen that shows a frame every 33 ms and
    /// reads up to 4 ahead, and cuts, each with the frames its clip reads on from a key frame. The clips read one after
    /// another in the order of their cuts, each known a second and a half before and open from the time said last, and the
    /// first frame of each takes a while longer to come through. Frames late on screen, and cuts late.
    fn play(cuts: &[(f64, usize, f64)], frame: f64, gives: Gives) -> (usize, usize) {
        const TEXTURES: usize = 19;
        const FIRST: f64 = 40.0;
        let start = Instant::now();
        let at = |ms: f64| start + Duration::from_secs_f64(ms.max(0.0) / 1000.0);
        let end = cuts.last().unwrap().0;
        let (mut free, mut t) = (0.0f64, 0.0f64);
        // the clip on screen: the frame it reads, and when the last one it asked for is there
        let (mut shown, mut asked, mut late) = (0usize, None::<f64>, 0usize);
        let mut unread: Vec<_> = cuts.to_vec();
        let mut reading = None;
        let mut missed = 0;
        // when the last frame asked for by the clip reading on comes through
        let mut last = 0.0f64;
        // when each of its frames in the engine is done, how many it has asked for, and its pace
        let mut queue = VecDeque::<f64>::new();
        let (mut sent, mut pace, mut lately) = (0, Pace::default(), None);
        while !unread.is_empty() || (shown as f64) * 33.3 < end {
            if asked.is_some_and(|there| there <= t) {
                late += usize::from(asked.take().unwrap() > shown as f64 * 33.3 + 133.0);
                shown += 1;
            }
            if asked.is_none() && shown as f64 * 33.3 <= t {
                free = free.max(t) + frame;
                asked = Some(free);
            }
            // it hears of several frames at once now and then
            while t % 20.0 < 10.0 && queue.front().is_some_and(|&there| there <= t) {
                queue.pop_front();
            }
            if reading.is_none() {
                reading = unread.iter().position(|c| c.2 <= t);
            }
            if let Some(k) = reading {
                let (cut, needs, _) = unread[k];
                if sent == needs {
                    if queue.is_empty() {
                        missed += usize::from(t > cut);
                        pace.ends(at(t), needs, &mut lately);
                        unread.remove(k);
                        reading = None;
                        (sent, pace) = (0, Pace::default());
                    }
                } else {
                    let done = sent - queue.len();
                    let others = unread.iter().enumerate().filter(|c| c.0 != k).map(|c| c.1);
                    let known =
                        std::iter::once(&unread[k]).chain(others.take_while(|c| c.0 - 1500.0 <= t));
                    let short = match gives {
                        Gives::Never => false,
                        Gives::Always => true,
                        Gives::InTime => pace.gives_way(
                            at(t),
                            done,
                            needs - done,
                            lately,
                            known.map(|c| at(c.0)),
                        ),
                    };
                    while sent < needs && queue.len() < if short { QUEUED } else { TEXTURES } {
                        // a frame handed over one by one costs the engine a little more
                        free = free.max(t) + frame + if short { frame / 6.0 } else { 0.0 };
                        last = free.max(match sent {
                            0 => free + FIRST,
                            1..START => last + frame * 1.5,
                            _ => last + frame,
                        });
                        queue.push_back(last);
                        sent += 1;
                    }
                }
            }
            t += 0.5;
        }
        (late, missed)
    }

    /// Films of random cuts: giving way while there is time keeps the clip on screen on time far more often than never
    /// giving way. Few cuts are late for it, only in films that ask for all the engine has; always giving way makes many
    /// late.
    #[test]
    fn a_clip_gives_way_only_with_time_to_spare() {
        let mut sums = [(0, 0); 3];
        let mut slow = [0; 3];
        for seed in 1..=60u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x % n
            };
            // the last kind has far cuts first, then close ones
            let (every, then) = [
                (250.0, 250.0),
                (500.0, 500.0),
                (1000.0, 1000.0),
                (500.0, 250.0),
            ][random(4) as usize];
            let mut at = 1000.0;
            let cuts: Vec<_> = (1..=12)
                .map(|k| {
                    at += if k <= 6 { every } else { then };
                    (at, 20 + random(40) as usize, at - 1500.0)
                })
                .collect();
            let frame = 4.0 + random(30) as f64 / 10.0;
            for (k, gives) in [Gives::Never, Gives::Always, Gives::InTime]
                .into_iter()
                .enumerate()
            {
                let (late, missed) = play(&cuts, frame, gives);
                sums[k] = (sums[k].0 + late, sums[k].1 + missed);
                slow[k] += if every == 1000.0 { late } else { 0 };
            }
        }
        let [never, always, in_time] = sums;
        assert!(slow[2] * 10 < slow[0], "a cut a second: {slow:?}");
        assert!(in_time.0 * 5 < never.0 * 4, "{in_time:?} {never:?}");
        assert!(in_time.1 * 8 < always.1, "{in_time:?} {always:?}");
        assert!(always.1 > never.1, "{always:?} {never:?}");
    }

    /// The film measured on an RTX 3090 (#1542): a cut every quarter of a second, short reads and long ones by turns, which
    /// ask for nearly all the engine has. The short ones gave way with time to spare for their like, and the long ones came
    /// late.
    #[test]
    fn a_short_read_leaves_the_long_ones_their_time() {
        for frame in [4.0, 4.5, 5.0, 5.5, 6.0, 6.5] {
            for open in [600.0, 900.0, 1500.0] {
                let mut at = 1500.0;
                let cuts = [39, 60, 21, 42, 3, 24, 45, 6, 27, 48, 9, 30].map(|frames| {
                    at += 250.0;
                    (at, frames, at - open)
                });
                let (_, never) = play(&cuts, frame, Gives::Never);
                let (_, in_time) = play(&cuts, frame, Gives::InTime);
                assert!(
                    in_time <= never,
                    "{frame} ms a frame, open {open} ms ahead: {in_time} late, {never} if it never gives way"
                );
            }
        }
    }
}
