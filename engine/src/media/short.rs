//! An export on a computer that runs short of memory (#3091). One frame can show any number of files, and each open
//! clip holds a decoder and a few frames, whatever the budget. So before an export opens a file it asks what the system
//! has left ([`crate::memory::left`]), and does with less in steps:
//!
//! 1. below [`ROOMY`] nothing more is read ahead, and clips read ahead that no recent frame drew are closed. A clip
//!    opened moments ago does not hold all it will yet, so [`ROOMY`] is counted for each of those as well;
//! 2. still below it, a clip not open is opened for this frame alone, and closed once its picture is decoded. Such an
//!    export is slow, as each of its frames seeks, but it holds one decoder more, however many clips the frame shows;
//! 3. below [`TIGHT`] open clips are closed, one by one until there is that much again, and no more than are left then
//!    may stay open until there has been room for a while. When the system refuses a decoder memory, whatever it said
//!    was left, half of them are: only the decoder knows what opening it takes for a moment;
//! 4. with none left to close and under [`LEAST`], or refused again, the frame is not drawn, and the export ends
//!    saying which file did not fit ([`Media::short`]), while it still can: the system ends a process without a word.

use super::places::Start;
use super::{Clip, Error, Media, Pace, Source, Stream, err};

/// With this much left a clip is opened to stay: more than the frames and decoder of a clip of 8K hold.
const ROOMY: u64 = 768 << 20;
/// Under this clips are closed: a decoder opened for one frame, that frame and what drawing it takes would not fit. On
/// Windows opening a clip of 4K takes over 500 MB for a moment.
const TIGHT: u64 = if cfg!(windows) { 640 << 20 } else { LEAST };
/// Under this nothing is opened at all, though no clip is open: between the two a small one may still fit.
const LEAST: u64 = 256 << 20;
/// Frames drawn after a clip was opened by which it holds all it will: its decoder's pictures and those read ahead.
const GROWN: u64 = 2;
/// Frames in a row with room after which an export that had to close clips may keep more open again.
const SOON: u64 = 24;
/// The same at most, when what it then opened did not fit time and again.
const LATE: u64 = 40 * SOON;

/// How many files a message names before it only counts them.
const NAMED: usize = 3;

/// The clips an export may keep open.
#[derive(Default)]
pub(super) struct Kept {
    /// at which frame each clip still growing was opened
    growing: Vec<u64>,
    /// no more than this many, once memory ran out with more
    most: Option<usize>,
    /// the last frame without room for one more, while `most` holds
    full: u64,
    /// how many frames with room it takes to let go of `most`
    wait: u64,
    /// at which frame it was let go of last
    freed: u64,
}

impl Kept {
    /// Memory ran out at `frame`: no more than `most` clips from here on. When it ran out soon after more were let in,
    /// they were too many, so the next try waits twice as long; later than that, something else took the memory.
    fn no_more_than(&mut self, most: usize, frame: u64) {
        if self.most.is_none() {
            let soon = self.wait > 0 && frame - self.freed <= self.wait;
            self.wait = if soon {
                (self.wait * 2).min(LATE)
            } else {
                SOON
            };
        }
        self.most = Some(most);
        self.full = frame;
    }

    /// Lets more clips stay open again once there has been room for one, and some to spare, for long enough.
    fn has_left(&mut self, left: u64, frame: u64) {
        if self.most.is_none() {
            return;
        }
        if left < ROOMY + TIGHT {
            self.full = frame;
        } else if frame - self.full >= self.wait {
            self.most = None;
            self.freed = frame;
        }
    }
}

/// Whether a clip about to be opened may stay open.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Room {
    Stay,
    Once,
}

impl Media {
    /// Whether an export has the memory to open one more file and keep it open. Those still opening on their threads,
    /// and those opened moments ago, do not hold all of theirs yet, so they are counted here.
    pub(super) fn reads_ahead(&self) -> bool {
        if self.pace != Pace::Every {
            return true;
        }
        if self.kept.most.is_some_and(|most| self.open_clips() >= most) {
            return false;
        }
        let growing = self.kept.growing.iter();
        let growing = growing.filter(|&&at| at + GROWN > self.frame).count();
        let coming = ROOMY * (1 + self.opening.len() + growing) as u64;
        (self.left)().is_none_or(|left| left >= coming)
    }

    fn open_clips(&self) -> usize {
        self.opening.len() + self.clips.values().filter(|c| c.is_ok()).count()
    }

    /// Makes room to open `src` for the frame an export draws; Err, kept for [`Media::short`], when there is none.
    pub(super) fn make_room(&mut self, src: &str) -> Result<Room, Error> {
        if self.pace != Pace::Every {
            return Ok(Room::Stay);
        }
        if let Some(why) = &self.short {
            return Err(err(why.clone()));
        }
        if !self.reads_ahead() {
            self.close_ahead();
            if !self.reads_ahead() {
                return self.room_for_one(src);
            }
        }
        let frame = self.frame;
        self.kept.growing.retain(|at| at + GROWN > frame);
        self.kept.growing.push(frame);
        Ok(Room::Stay)
    }

    fn room_for_one(&mut self, src: &str) -> Result<Room, Error> {
        loop {
            let left = (self.left)().unwrap_or(u64::MAX);
            if left >= TIGHT {
                return Ok(Room::Once);
            }
            if self.close_down_to(self.open_clips().saturating_sub(1)) {
                continue;
            }
            if left >= LEAST {
                return Ok(Room::Once);
            }
            return Err(self.did_not_fit(src));
        }
    }

    fn did_not_fit(&mut self, src: &str) -> Error {
        let why = format!(
            "not enough memory for all this frame shows: {src} did not fit after {} other videos and pictures ({} MB left on this computer)",
            self.shown_files.len().saturating_sub(1),
            (self.left)().unwrap_or(0) >> 20,
        );
        self.short = Some(why.clone());
        err(why)
    }

    /// The system refused the decoder of `key` memory: closes it and half the other clips, for it to be opened again.
    /// Err once there was nothing to close.
    pub(super) fn after_refusal(&mut self, key: &Stream) -> Result<(), Error> {
        let open = self.clips.get(key).is_some_and(|clip| clip.is_ok());
        if let Some(Ok(Clip {
            decoder: Source::Ahead(mut reader),
            ..
        })) = self.clips.remove(key)
        {
            reader.stop(&mut self.retiring);
        }
        self.close_ahead();
        if self.close_down_to(self.open_clips() / 2) {
            return Ok(());
        }
        if open {
            self.kept.no_more_than(0, self.frame);
            return Ok(());
        }
        Err(self.did_not_fit(&key.src))
    }

    /// Before an export draws a frame: the clips it keeps open may have grown, or another program may have taken
    /// memory or given it back.
    pub(super) fn keep_what_fits(&mut self) {
        let Some(left) = (self.left)() else {
            return;
        };
        self.kept.has_left(left, self.frame);
        if self.open_clips() > 1 && left < TIGHT {
            self.close_ahead();
            while self.open_clips() > 1
                && (self.left)().is_some_and(|left| left < TIGHT)
                && self.close_down_to(self.open_clips() - 1)
            {}
        }
    }

    /// Closes open clips until `most` are left, and keeps no more open for now; false with none to close. Those the
    /// frame has already drawn go first: it has their pictures, while the others' are decoded and wait.
    fn close_down_to(&mut self, most: usize) -> bool {
        let frame = self.frame;
        let mut open: Vec<_> = self
            .clips
            .iter()
            .filter_map(|(key, clip)| Some((clip.as_ref().ok()?.drawn != frame, key.clone())))
            .collect();
        if open.len() <= most {
            return false;
        }
        open.sort_by_key(|(waits, _)| *waits);
        self.kept.no_more_than(most, frame);
        for (_, key) in open.drain(..open.len() - most) {
            if let Some(Ok(Clip {
                decoder: Source::Ahead(mut reader),
                ..
            })) = self.clips.remove(&key)
            {
                reader.stop(&mut self.retiring);
            }
        }
        self.finish_closing();
        true
    }

    /// Why the frame being drawn is not whole: there was no memory for a file it shows.
    pub(crate) fn short(&self) -> Option<&str> {
        self.short.as_deref()
    }

    /// The GPU had no memory for the frame an export drew: closes every clip, and has those of the next draw, the same
    /// frame's again, open in software. After it the GPU's own figure says again which may decode there.
    pub fn leave_gpu(&mut self) {
        for (_, opening) in self.opening.drain() {
            if let Ok(Ok(mut reader)) = opening.recv() {
                reader.stop(&mut self.retiring);
            }
        }
        for (_, clip) in self.clips.drain() {
            if let Ok(Clip {
                decoder: Source::Ahead(mut reader),
                ..
            }) = clip
            {
                reader.stop(&mut self.retiring);
            }
        }
        self.finish_closing();
        self.off_gpu = Some(self.frame + 1);
    }

    /// Where a clip the frame shows decodes as it is opened.
    pub(super) fn start(&self) -> Start {
        if self.off_gpu == Some(self.frame) {
            Start::Software
        } else {
            Start::Asks
        }
    }

    /// The videos and pictures the frame drawn last shows, in words: how many, and the first few by name.
    pub fn shows(&self) -> String {
        let mut files = self.shown_files.clone();
        files.sort_unstable();
        files.dedup();
        let more = files.len().saturating_sub(NAMED);
        files.truncate(NAMED);
        let named = files.join(", ");
        match more {
            0 => named,
            _ => format!(
                "{} videos and pictures: {named} and {more} more",
                more + NAMED
            ),
        }
    }

    /// Closes the clips that none of the last frames drew, and waits until their decoders are gone.
    fn close_ahead(&mut self) {
        for (_, opening) in self.opening.drain() {
            if let Ok(Ok(mut reader)) = opening.recv() {
                reader.stop(&mut self.retiring);
            }
        }
        let (frame, retiring) = (self.frame, &mut self.retiring);
        self.clips.retain(|_, clip| {
            let Ok(Clip { drawn, decoder, .. }) = clip else {
                return true;
            };
            // the GPU may still draw from the frames of the last two
            if *drawn + 2 >= frame {
                return true;
            }
            if let Source::Ahead(reader) = decoder {
                reader.stop(retiring);
            }
            false
        });
        self.finish_closing();
    }

    /// Waits until the decoders of the clips closed are gone, and what they held with them.
    pub(super) fn finish_closing(&mut self) {
        for thread in self.retiring.drain(..) {
            let _ = thread.join();
        }
        #[cfg(windows)]
        super::windows::free_closed_now();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Frames of 5,000 before which an export lets more clips in again, where memory runs out by `out(frame, freed)`.
    fn tries(out: impl Fn(u64, u64) -> bool) -> Vec<u64> {
        let mut kept = Kept::default();
        kept.no_more_than(4, 0);
        let mut tries = vec![];
        for frame in 1..5_000 {
            kept.has_left(4 * ROOMY, frame);
            if kept.most.is_none() && kept.freed == frame {
                tries.push(frame);
            }
            if out(frame, kept.freed) {
                kept.no_more_than(4, frame);
            }
        }
        tries
    }

    #[test]
    fn clips_that_never_fit_are_tried_ever_less_and_a_moment_without_memory_is_soon_over() {
        let never_fit = tries(|frame, freed| frame == freed + GROWN);
        let gaps: Vec<_> = never_fit.windows(2).map(|w| w[1] - w[0]).collect();
        assert!(
            gaps.is_sorted() && gaps[0] < gaps[gaps.len() - 1],
            "{gaps:?}"
        );
        assert!(never_fit.len() < 12, "{never_fit:?}");

        let another_program = tries(|frame, _| frame % 500 == 0);
        assert_eq!(another_program.len(), 10);
        assert!(
            another_program[1..].iter().all(|at| at % 500 < 2 * SOON),
            "{another_program:?}"
        );
    }
}
