//! A clip decoded ahead of the frames asked for, on a thread of its own (docs/decisions/media.md#preview).
//!
//! The decoder is opened and used only on that thread, so a decoder that must stay on one thread (Media Foundation's
//! COM objects) never moves. The caller hands it the frames it will want next, in order; it decodes them one by one,
//! taking up a newer list as soon as one comes, and hands each picture back with how long it took. The caller keeps
//! the ones that came back until it moves past them.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::time::Instant;

use super::{Backend, Error, Picture, Timing, err};

/// What the thread is asked: the frames wanted next, in order (replacing the last list), and whether frames it already
/// handed back may be wanted again (the caller went back and let them go).
struct Ask {
    frames: Vec<usize>,
    forget: bool,
}

/// One decoded frame, and how long it took in milliseconds.
type Read = (usize, Result<Picture, Error>, f64);

pub(super) struct Reader {
    ask: Sender<Ask>,
    read: Receiver<Read>,
    timing: Timing,
    backend: Option<&'static str>,
    /// frames that came back, until the caller moves past them
    ready: BTreeMap<usize, Arc<Picture>>,
    failed: HashMap<usize, Error>,
    /// the list asked for last, so an unchanged one is not sent again
    asked: Vec<usize>,
    /// the highest frame that came back: one at or below it that is not ready was let go
    high: Option<usize>,
    /// how long a frame takes to decode, in milliseconds: a moving average, 0.8 of the old and 0.2 of the newest, as
    /// the stage's read-ahead keeps it (runtime/preview-frames.ts)
    pub read_ms: f64,
}

impl Reader {
    pub fn open(backend: Arc<dyn Backend>, path: PathBuf) -> Result<Self, Error> {
        let (ask, asks) = channel::<Ask>();
        let (put, read) = channel::<Read>();
        let (opened, open) = channel::<Result<(Timing, Option<&'static str>), Error>>();
        std::thread::Builder::new()
            .name("moga-decode".into())
            .spawn(move || {
                let mut decoder = match backend.open_clip(&path) {
                    Ok(d) => {
                        let _ = opened.send(Ok((d.timing().clone(), d.backend())));
                        d
                    }
                    Err(e) => {
                        let _ = opened.send(Err(e));
                        return;
                    }
                };
                // frames handed back since the caller last let some go
                let mut sent = HashSet::new();
                // the caller dropping its end ends the thread
                while let Ok(first) = asks.recv() {
                    let mut list = first;
                    let mut at = 0;
                    loop {
                        // a newer list replaces this one at once
                        loop {
                            match asks.try_recv() {
                                Ok(newer) => {
                                    list = newer;
                                    at = 0;
                                }
                                Err(TryRecvError::Empty) => break,
                                Err(TryRecvError::Disconnected) => return,
                            }
                        }
                        if list.forget {
                            sent.clear();
                            list.forget = false;
                        }
                        let Some(&i) = list.frames.get(at) else { break };
                        at += 1;
                        if !sent.insert(i) {
                            continue;
                        }
                        let t = Instant::now();
                        let got = decoder.frame(i);
                        if put
                            .send((i, got, t.elapsed().as_secs_f64() * 1000.0))
                            .is_err()
                        {
                            return;
                        }
                    }
                }
            })
            .map_err(|e| err(format!("decode thread: {e}")))?;
        let (timing, backend) = open
            .recv()
            .map_err(|_| err("the decode thread ended before opening the clip"))??;
        Ok(Self {
            ask,
            read,
            timing,
            backend,
            ready: BTreeMap::new(),
            failed: HashMap::new(),
            asked: Vec::new(),
            high: None,
            read_ms: 0.0,
        })
    }

    pub fn timing(&self) -> &Timing {
        &self.timing
    }

    pub fn backend(&self) -> Option<&'static str> {
        self.backend
    }

    fn take(&mut self, (i, got, ms): Read) {
        self.read_ms = if self.high.is_none() {
            ms
        } else {
            0.8 * self.read_ms + 0.2 * ms
        };
        self.high = Some(self.high.map_or(i, |h| h.max(i)));
        match got {
            Ok(p) => {
                self.ready.insert(i, Arc::new(p));
            }
            Err(e) => {
                self.failed.insert(i, e);
            }
        }
    }

    /// Takes in what came back since.
    fn drain(&mut self) {
        while let Ok(r) = self.read.try_recv() {
            self.take(r);
        }
    }

    /// Asks for `frames`, in order, leaving out the ones already back.
    fn ask(&mut self, frames: impl IntoIterator<Item = usize>) {
        let frames: Vec<usize> = frames
            .into_iter()
            .filter(|i| !self.ready.contains_key(i) && !self.failed.contains_key(i))
            .collect();
        // one at or below the highest that came back, and not kept, was let go: the thread must decode it again
        let forget = frames.iter().any(|&i| self.high.is_some_and(|h| i <= h));
        if frames != self.asked || forget {
            self.asked.clone_from(&frames);
            let _ = self.ask.send(Ask { frames, forget });
        }
    }

    /// Frame `index`, decoding it first if it has not come back, with `next` (the frames wanted after it) asked for
    /// behind it. Frames before `index` are let go.
    pub fn frame(
        &mut self,
        index: usize,
        next: impl IntoIterator<Item = usize>,
    ) -> Result<Arc<Picture>, Error> {
        self.drain();
        self.ready = self.ready.split_off(&index);
        self.failed.retain(|&i, _| i >= index);
        self.ask(std::iter::once(index).chain(next));
        loop {
            if let Some(p) = self.ready.get(&index) {
                return Ok(p.clone());
            }
            if let Some(e) = self.failed.remove(&index) {
                return Err(e);
            }
            let r = self
                .read
                .recv()
                .map_err(|_| err("the decode thread ended"))?;
            self.take(r);
        }
    }

    /// Frame `index` if it has come back, else the latest one before it that has (its place held while the reader
    /// catches up), with which frame it is, and `next` asked for. None when nothing before it is ready: the caller waits with [`Self::frame`].
    pub fn frame_now(
        &mut self,
        index: usize,
        next: impl IntoIterator<Item = usize>,
    ) -> Option<(usize, Arc<Picture>)> {
        self.drain();
        if let Some(p) = self.ready.get(&index) {
            let p = p.clone();
            self.ready = self.ready.split_off(&index);
            self.ask(next);
            return Some((index, p));
        }
        let (&held, p) = self.ready.range(..index).next_back()?;
        let p = p.clone();
        self.ready = self.ready.split_off(&held);
        self.ask(next);
        Some((held, p))
    }
}
