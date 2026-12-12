//! A clip decoded ahead of the frames asked for, on threads of its own (docs/decisions/media.md#preview).
//!
//! The caller hands the reader the frames it will want next, in order; workers take them one by one, taking up a newer
//! list as soon as one comes, and hand each picture back with how long it took. The caller keeps the ones that came
//! back until it moves past them. A video clip has one worker, which opens the decoder and is the only one to use it
//! (a decoder decodes forward from where it is, and Media Foundation's objects must stay on their thread); frames that
//! decode on their own ([`Frames`], baked preview frames) have several, each with a decoder of its own, so a 4K frame
//! that takes 30 ms on one thread still arrives every 16 ms.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Instant;

use super::{Backend, Decoder, Error, Frames, Picture, Timing, err};

/// The frames wanted next, shared by the workers.
#[derive(Default)]
struct Queue {
    frames: Vec<usize>,
    at: usize,
    /// frames taken since the caller last let some go
    taken: HashSet<usize>,
    stop: bool,
}

#[derive(Default)]
struct Wanted {
    queue: Mutex<Queue>,
    more: Condvar,
}

impl Wanted {
    /// The next frame to decode, waiting for one; None once the reader is dropped.
    fn take(&self) -> Option<usize> {
        let mut q = self.queue.lock().unwrap();
        loop {
            if q.stop {
                return None;
            }
            while let Some(&i) = q.frames.get(q.at) {
                q.at += 1;
                if q.taken.insert(i) {
                    return Some(i);
                }
            }
            q = self.more.wait(q).unwrap();
        }
    }
}

/// One decoded frame, and how long it took in milliseconds.
type Read = (usize, Result<Picture, Error>, f64);

/// A worker's loop: take a frame, decode it, hand it back.
fn work(mut decoder: Box<dyn Decoder>, wanted: &Wanted, put: &Sender<Read>) {
    while let Some(i) = wanted.take() {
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

pub(super) struct Reader {
    wanted: Arc<Wanted>,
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
    /// how many frames decode at once
    pub workers: usize,
}

impl Drop for Reader {
    fn drop(&mut self) {
        self.wanted.queue.lock().unwrap().stop = true;
        self.wanted.more.notify_all();
    }
}

impl Reader {
    fn new(
        wanted: Arc<Wanted>,
        read: Receiver<Read>,
        timing: Timing,
        backend: Option<&'static str>,
        workers: usize,
    ) -> Self {
        Self {
            wanted,
            read,
            timing,
            backend,
            ready: BTreeMap::new(),
            failed: HashMap::new(),
            asked: Vec::new(),
            high: None,
            read_ms: 0.0,
            workers,
        }
    }

    /// A video clip: one worker, which opens it.
    pub fn open(backend: Arc<dyn Backend>, path: PathBuf) -> Result<Self, Error> {
        let wanted = Arc::new(Wanted::default());
        let (put, read) = channel::<Read>();
        let (opened, open) = channel::<Result<(Timing, Option<&'static str>), Error>>();
        let w = wanted.clone();
        std::thread::Builder::new()
            .name("moga-decode".into())
            .spawn(move || match backend.open_clip(&path) {
                Ok(d) => {
                    let _ = opened.send(Ok((d.timing().clone(), d.backend())));
                    work(d, &w, &put);
                }
                Err(e) => {
                    let _ = opened.send(Err(e));
                }
            })
            .map_err(|e| err(format!("decode thread: {e}")))?;
        let (timing, backend) = open
            .recv()
            .map_err(|_| err("the decode thread ended before opening the clip"))??;
        Ok(Self::new(wanted, read, timing, backend, 1))
    }

    /// Frames that decode on their own: `frames.workers()` workers, each with a decoder of its own.
    pub fn frames(frames: Arc<dyn Frames>) -> Result<Self, Error> {
        let wanted = Arc::new(Wanted::default());
        let (put, read) = channel::<Read>();
        let n = frames.workers().max(1);
        for k in 0..n {
            let (f, w, put) = (frames.clone(), wanted.clone(), put.clone());
            std::thread::Builder::new()
                .name(format!("moga-decode-{k}"))
                .spawn(move || work(f.decoder(), &w, &put))
                .map_err(|e| err(format!("decode thread: {e}")))?;
        }
        Ok(Self::new(wanted, read, frames.timing().clone(), None, n))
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
        // one at or below the highest that came back, and not kept, was let go: it must be decoded again
        let forget = frames.iter().any(|&i| self.high.is_some_and(|h| i <= h));
        if frames != self.asked || forget {
            self.asked.clone_from(&frames);
            let mut q = self.wanted.queue.lock().unwrap();
            if forget {
                q.taken.clear();
            }
            q.frames = frames;
            q.at = 0;
            drop(q);
            self.wanted.more.notify_all();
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
                .map_err(|_| err("the decode threads ended"))?;
            self.take(r);
        }
    }

    /// Frame `index` if it has come back, else the latest one before it that has (its place held while the reader
    /// catches up), with which frame it is, and `next` asked for. None when nothing at or before it is ready: the
    /// caller waits with [`Self::frame`].
    pub fn frame_now(
        &mut self,
        index: usize,
        next: impl IntoIterator<Item = usize>,
    ) -> Option<(usize, Arc<Picture>)> {
        self.drain();
        let (&at, p) = self.ready.range(..=index).next_back()?;
        let p = p.clone();
        self.ready = self.ready.split_off(&at);
        self.failed.retain(|&i, _| i >= at);
        self.ask(next);
        Some((at, p))
    }
}
