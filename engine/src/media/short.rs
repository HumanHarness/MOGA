//! An export on a computer that runs short of memory (#3091). One frame can show any number of files, and each open
//! clip holds a decoder and a few frames, whatever the budget. So before an export opens a file it asks what the system
//! has left ([`crate::memory::left`]), and does with less in steps:
//!
//! 1. below [`ROOMY`] nothing more is read ahead, and clips read ahead that no recent frame drew are closed. A clip
//!    opened moments ago does not hold all it will yet, so [`ROOMY`] is counted for each of those as well;
//! 2. still below it, a clip not open is opened for this frame alone, and closed once its picture is decoded. Such an
//!    export is slow, as each of its frames seeks, but it holds one decoder more, however many clips the frame shows;
//! 3. below [`LEAST`] half the open clips are closed, again and again if need be, and no more than are left then may
//!    stay open from there on;
//! 4. with none left to close, the frame is not drawn, and the export ends saying which file did not fit
//!    ([`Media::short`]), while it still can: the system ends a process without a word.

use super::{Clip, Error, Media, Pace, Source, err};

/// With this much left a clip is opened to stay: more than the frames and decoder of a clip of 8K hold.
const ROOMY: u64 = 768 << 20;
/// Under this nothing more is opened: a decoder, its frame and what drawing it takes would not fit.
const LEAST: u64 = 256 << 20;
/// Frames drawn after a clip was opened by which it holds all it will: its decoder's pictures and those read ahead.
const GROWN: u64 = 2;

/// The clips an export may keep open.
#[derive(Default)]
pub(super) struct Kept {
    /// at which frame each clip still growing was opened
    growing: Vec<u64>,
    /// no more than this many, once memory ran out with more
    most: Option<usize>,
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
            if left >= LEAST {
                return Ok(Room::Once);
            }
            if self.close_half() {
                continue;
            }
            let why = format!(
                "not enough memory for all this frame shows: {src} did not fit after {} other videos and pictures ({} MB left on this computer)",
                self.shown_files.saturating_sub(1),
                left >> 20,
            );
            self.short = Some(why.clone());
            return Err(err(why));
        }
    }

    /// Before an export draws a frame: the clips it keeps open may have grown, or another program may have.
    pub(super) fn keep_what_fits(&mut self) {
        if self.open_clips() > 1 && (self.left)().is_some_and(|left| left < LEAST) {
            self.close_ahead();
            if (self.left)().is_some_and(|left| left < LEAST) {
                self.close_half();
            }
        }
    }

    /// Closes half the open clips, or the only one, and keeps no more open from here on; false when none is. Those the
    /// frame has already drawn go first: it has their pictures, while the others' are decoded and wait.
    fn close_half(&mut self) -> bool {
        let frame = self.frame;
        let mut open: Vec<_> = self
            .clips
            .iter()
            .filter_map(|(key, clip)| Some((clip.as_ref().ok()?.drawn != frame, key.clone())))
            .collect();
        if open.is_empty() {
            return false;
        }
        open.sort_by_key(|(waits, _)| *waits);
        let most = open.len() / 2;
        self.kept.most = Some(most);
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
