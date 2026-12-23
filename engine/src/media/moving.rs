//! Clips moved to the file a preview would open for them now, once their proxy is made or another is chosen
//! (`proxy.rs`). A reader keeps the file it opened: a film opened before its proxies were ready read its originals,
//! and held their larger pictures, until it was closed (#2402).
//!
//! One clip at a time, while the preview rests ([`Media::rest`]): its new reader opens and decodes the frame shown
//! beside the old one, then takes its place, so the picture never goes blank and at most one clip has two decoders.

use std::sync::mpsc::{Receiver, TryRecvError};

use super::ahead::Reader;
use super::{Clip, Error, Media, Source, Stream};

/// The new reader of a clip.
enum Next {
    Opening(Receiver<Result<Reader, Error>>),
    /// open, the frame its clip shows asked for
    Decoding(Box<Reader>),
}

#[derive(Default)]
pub(super) struct Moves {
    /// clips to look at, whose file may have changed
    waiting: Vec<Stream>,
    now: Option<(Stream, Next)>,
}

impl Moves {
    pub fn busy(&self) -> bool {
        self.now.is_some()
    }

    /// Media goes: a reader still opening is waited for, as `Media::opening`'s are.
    pub fn end(&mut self) {
        if let Some((_, Next::Opening(opening))) = self.now.take() {
            let _ = opening.recv();
        }
    }
}

impl Media {
    /// A proxy of `src` was made (or, with None, another proxy is wanted for every clip): the clips open now move to
    /// the file they would open if opened now, as the preview rests.
    pub(crate) fn proxies_changed(&mut self, src: Option<&str>) {
        let path = src.map(|s| self.path(s));
        let hit = |key: &&Stream| path.as_ref().is_none_or(|p| *p == self.path(&key.src));
        let clips: Vec<Stream> = self.clips.keys().filter(hit).cloned().collect();
        // one whose choice may be out of date is opened again
        if let Some((key, _)) = &self.moves.now
            && clips.contains(key)
        {
            let (_, next) = self.moves.now.take().unwrap();
            match next {
                Next::Opening(opening) => self.opened_late(opening),
                Next::Decoding(mut reader) => reader.stop(&mut self.retiring),
            }
        }
        self.moves.waiting.retain(|k| !clips.contains(k));
        self.moves.waiting.extend(clips);
    }

    /// A reader nobody waits for any more: let go once it has opened, on a thread that `Media` joins.
    fn opened_late(&mut self, opening: Receiver<Result<Reader, Error>>) {
        let gone = move || drop(opening.recv());
        if let Ok(thread) = crate::parallel::spawn("moga-open".into(), gone) {
            self.retiring.push(thread);
        }
    }

    /// The preview rests: takes the next step of moving clips ([`Media::proxies_changed`]). Whether a clip moved: the
    /// pictures of its old file can go. More is to come while [`Media::redraw_when_ready`] listens.
    pub fn rest(&mut self) -> bool {
        let mut moved = false;
        loop {
            let Some((key, next)) = self.moves.now.take() else {
                let Some(key) = self.moves.waiting.pop() else {
                    return moved;
                };
                self.open_next(key);
                continue;
            };
            // closed, or opened again, since
            let Some(Ok(Clip {
                decoder: Source::Ahead(old),
                last: Some((index, _)),
                ..
            })) = self.clips.get(&key)
            else {
                match next {
                    Next::Opening(opening) => self.opened_late(opening),
                    Next::Decoding(mut reader) => reader.stop(&mut self.retiring),
                }
                continue;
            };
            let index = *index;
            let mut reader = match next {
                Next::Opening(opening) => match opening.try_recv() {
                    Err(TryRecvError::Empty) => {
                        self.moves.now = Some((key, Next::Opening(opening)));
                        return moved;
                    }
                    // what the clip reads now still draws it
                    Err(TryRecvError::Disconnected) | Ok(Err(_)) => continue,
                    Ok(Ok(mut reader)) => {
                        if reader.file() == old.file() {
                            reader.stop(&mut self.retiring);
                            continue;
                        }
                        Box::new(reader)
                    }
                },
                Next::Decoding(reader) => reader,
            };
            match reader.only(index) {
                None => {
                    self.moves.now = Some((key, Next::Decoding(reader)));
                    return moved;
                }
                Some(Err(_)) => reader.stop(&mut self.retiring),
                Some(Ok(picture)) => {
                    let Some(Ok(clip)) = self.clips.get_mut(&key) else {
                        continue;
                    };
                    clip.last = Some((index, picture));
                    // the same frames at the same times: a proxy is chosen by that (proxy.rs `select`)
                    clip.plans.clear();
                    if let Source::Ahead(mut old) =
                        std::mem::replace(&mut clip.decoder, Source::Ahead(reader))
                    {
                        old.stop(&mut self.retiring);
                    }
                    moved = true;
                }
            }
        }
    }

    /// Opens `key`'s clip again beside the one open. One that shows nothing yet has nothing to keep: it is closed, and
    /// opens when it is wanted.
    fn open_next(&mut self, key: Stream) {
        let Some(Ok(Clip {
            decoder: Source::Ahead(old),
            last,
            ..
        })) = self.clips.get_mut(&key)
        else {
            return;
        };
        // not a file: baked frames the host named
        if old.file().is_none() {
            return;
        }
        if last.is_none() {
            old.stop(&mut self.retiring);
            self.clips.remove(&key);
            return;
        }
        if let Some(opening) = self.open_beside(&key, false) {
            self.moves.now = Some((key, Next::Opening(opening)));
        }
    }
}
