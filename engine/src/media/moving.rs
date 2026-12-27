//! Clips moved to the file a preview would open for them now, once their proxy is made or another is chosen
//! (`proxy.rs`). A reader keeps the file it opened: a film opened before its proxies were ready read its originals,
//! and held their larger pictures, until it was closed (#2402).
//!
//! One clip at a time, while the preview rests ([`Media::rest`]): its new reader opens and decodes the frame shown
//! beside the old one, then takes its place, so the picture never goes blank and at most one clip has two decoders.

use std::sync::mpsc::{Receiver, TryRecvError};

use super::ahead::Reader;
use super::places::Start;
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
    /// answers, or closes, once the decoder a clip moved from has ended
    leaving: Option<Receiver<()>>,
}

impl Moves {
    pub fn busy(&self) -> bool {
        self.now.is_some() || self.leaving.is_some()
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
        // one still opening may have chosen its file before the proxy was there
        let open = self.clips.keys().chain(self.opening.keys());
        let clips: Vec<Stream> = open.filter(hit).cloned().collect();
        // one whose choice may be out of date is opened again
        self.forget_moves(|key| clips.contains(key));
        self.moves.waiting.extend(clips);
    }

    /// These clips move no more: they were closed, and open as they are to be when next wanted.
    pub(super) fn forget_moves(&mut self, hit: impl Fn(&Stream) -> bool) {
        self.moves.waiting.retain(|key| !hit(key));
        if let Some((_, next)) = self.moves.now.take_if(|(key, _)| hit(key)) {
            self.let_go(next);
        }
    }

    /// The preview plays: a clip half moved starts over at the next rest, so none plays with two decoders.
    pub fn play(&mut self) {
        if let Some((key, next)) = self.moves.now.take() {
            self.let_go(next);
            self.moves.waiting.push(key);
        }
    }

    fn let_go(&mut self, next: Next) {
        match next {
            Next::Opening(opening) => self.opened_late(opening),
            Next::Decoding(mut reader) => reader.stop(&mut self.retiring),
        }
    }

    /// A reader nobody waits for any more: let go once it has opened, on a thread that `Media` joins.
    fn opened_late(&mut self, opening: Receiver<Result<Reader, Error>>) {
        let gone = move || drop(opening.recv());
        if let Ok(thread) = crate::parallel::spawn("moga-open".into(), gone) {
            self.retiring.push(thread);
        }
    }

    /// The preview rests: takes the next step of moving clips ([`Media::proxies_changed`]). Whether a clip moved and its
    /// old decoder ended: the textures of its old file can go. More is to come while [`Media::redraw_when_ready`] listens.
    ///
    /// `drawn` is whether the clips drew the frame shown (it was not found in the cache). While one of them still owes
    /// its frame nothing moves: the reader it has now is the one asked for it, and the draw it wakes comes back here.
    pub fn rest(&mut self, drawn: bool) -> bool {
        if drawn && (self.timely.behind > 0 || self.timely.waiting > 0) {
            return false;
        }
        let mut moved = false;
        if let Some(leaving) = &self.moves.leaving {
            // the next clip waits, so there are two decoders at most
            if matches!(leaving.try_recv(), Err(TryRecvError::Empty)) {
                return false;
            }
            self.moves.leaving = None;
            moved = true;
        }
        loop {
            let Some((key, next)) = self.moves.now.take() else {
                // one still opening is looked at once it is open
                let open = |key: &Stream| !self.opening.contains_key(key);
                let Some(i) = self.moves.waiting.iter().rposition(open) else {
                    return moved;
                };
                let key = self.moves.waiting.swap_remove(i);
                self.open_next(key);
                continue;
            };
            // closed since, or it shows nothing now: looked at anew
            let Some(Ok(Clip {
                decoder: Source::Ahead(old),
                last: Some((index, _)),
                ..
            })) = self.clips.get(&key)
            else {
                self.let_go(next);
                self.moves.waiting.push(key);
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
                        self.leave(&mut old);
                    }
                    if self.moves.leaving.is_some() {
                        return moved;
                    }
                    moved = true;
                }
            }
        }
    }

    /// Stops the reader a clip moved from and has the preview woken once its decoder is gone. Its frames on the GPU are
    /// the decoder's, held until then, and a preview at rest draws nothing that would let go of them later.
    fn leave(&mut self, old: &mut Reader) {
        let mut threads = vec![];
        old.stop(&mut threads);
        let (gone, leaving) = std::sync::mpsc::channel();
        let arrivals = self.arrivals.clone();
        let wait = move || {
            for thread in threads {
                let _ = thread.join();
            }
            let _ = gone.send(());
            arrivals.notify();
        };
        if let Ok(thread) = crate::parallel::spawn("moga-close".into(), wait) {
            self.retiring.push(thread);
            self.moves.leaving = Some(leaving);
        }
    }

    /// Opens `key`'s clip again beside the one open. One that shows nothing has nothing to keep: it is closed, and
    /// opens when it is wanted. So is one that could not be opened: its proxy may be.
    fn open_next(&mut self, key: Stream) {
        if let Some(Err(_)) = self.clips.get(&key) {
            self.clips.remove(&key);
            return;
        }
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
        if let Some(opening) = self.open_beside(&key, Start::Asks) {
            self.moves.now = Some((key, Next::Opening(opening)));
        }
    }
}
