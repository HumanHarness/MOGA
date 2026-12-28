//! An export on a computer that runs short of memory (#3091). One frame can show any number of files, and each open
//! clip holds a decoder and a few frames, whatever the budget. So before an export opens a file it asks what the system
//! has left ([`crate::memory::left`]), and does with less in steps:
//!
//! 1. below [`ROOMY`] nothing more is read ahead, and clips read ahead that no recent frame drew are closed;
//! 2. still below it, a clip not open is opened for this frame alone, and closed once its picture is decoded. Such an
//!    export is slow, as each of its frames seeks, but it holds one decoder more, however many clips the frame shows;
//! 3. below [`LEAST`] the frame is not drawn, and the export ends saying which file did not fit ([`Media::short`]),
//!    while it still can: the system ends a process without a word.

use super::{Clip, Error, Media, Pace, Source, err};

/// With this much left a clip is opened to stay: more than the frames and decoder of a clip of 8K hold.
const ROOMY: u64 = 768 << 20;
/// Under this nothing more is opened: a decoder, its frame and what drawing it takes would not fit.
const LEAST: u64 = 256 << 20;

/// Whether a clip about to be opened may stay open.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Room {
    Stay,
    Once,
}

impl Media {
    /// Whether an export has the memory to open one more file and keep it open. Those still opening on their threads
    /// do not hold theirs yet, so they are counted here.
    pub(super) fn reads_ahead(&self) -> bool {
        let coming = ROOMY * (1 + self.opening.len() as u64);
        self.pace != Pace::Every || (self.left)().is_none_or(|left| left >= coming)
    }

    /// Makes room to open `src` for the frame an export draws; Err, kept for [`Media::short`], when there is none.
    pub(super) fn make_room(&mut self, src: &str) -> Result<Room, Error> {
        if self.pace != Pace::Every {
            return Ok(Room::Stay);
        }
        if let Some(why) = &self.short {
            return Err(err(why.clone()));
        }
        if self.reads_ahead() {
            return Ok(Room::Stay);
        }
        self.close_ahead();
        let Some(left) = (self.left)().filter(|left| *left < ROOMY) else {
            return Ok(Room::Stay);
        };
        if left >= LEAST {
            return Ok(Room::Once);
        }
        let why = format!(
            "not enough memory for all this frame shows: {src} did not fit after {} other videos and pictures ({} MB left on this computer)",
            self.shown_files.saturating_sub(1),
            left >> 20,
        );
        self.short = Some(why.clone());
        Err(err(why))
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
        for thread in retiring.drain(..) {
            let _ = thread.join();
        }
        #[cfg(windows)]
        super::windows::free_closed();
    }
}
