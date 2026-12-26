//! A clip decoded ahead of the frames asked for, on threads of its own (docs/decisions/media.md#preview).
//!
//! The caller hands the reader the frames it will want next, in order; workers take them one by one, taking up a newer
//! list as soon as one comes, and hand each picture back with how long it took. The caller keeps the ones that came
//! back until it moves past them. A video clip has one worker, which opens the decoder and is the only one to use it
//! (a decoder decodes forward from where it is, and Media Foundation's objects must stay on their thread); frames that
//! decode on their own ([`Frames`], baked preview frames) have several, each with a decoder of its own, so a 4K frame
//! that takes 30 ms on one thread still arrives every 16 ms.

use crate::clock::Instant;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};

use crate::memory::{Aside, Charge, Class, Ledger};

use super::places::Start;
use super::{Backend, Decoder, Error, Frames, Picture, Timing, err};

/// Sequential range of the native readers, in source frames ([`Reader::live`]).
const FORWARD: usize = 48;

/// Catch-ups a reader remembers the time of ([`Reader::catch_up_lead`]).
const CATCH_UPS: usize = 8;
/// Frames a reader sets room aside for: the one it waits on, the one it shows, and those the last draws still hold
/// beside that one. On 16 tracks of 4K those were the most held past the budget, about two a track (BEAR-PC), and
/// leaving out the one shown left every reader holding a frame it had no room for, the frame it waits on each time past
/// the budget (formal/play-ledger, NoShown).
const OWN: usize = 2 + super::HELD_BY_DRAWS;

/// One notification for a paused draw, shared by all its readers. A reply can arrive
/// between sampling a clip and finding out that the draw used an older picture.
#[derive(Default)]
pub(super) struct Arrivals(Mutex<SinceDraw>);

#[derive(Default)]
enum SinceDraw {
    #[default]
    Quiet,
    Arrived,
    Waiting(Box<dyn FnOnce() + Send>),
}

impl Arrivals {
    pub fn reset(&self) {
        *self.0.lock().unwrap() = SinceDraw::Quiet;
    }

    pub fn listen(&self, wake: impl FnOnce() + Send + 'static) {
        let mut state = self.0.lock().unwrap();
        if matches!(*state, SinceDraw::Arrived) {
            // told once: a frame shown from the cache begins no new draw, and would be woken for the same one for ever
            *state = SinceDraw::Quiet;
            drop(state);
            wake();
        } else {
            *state = SinceDraw::Waiting(Box::new(wake));
        }
    }

    pub fn notify(&self) {
        let last = std::mem::replace(&mut *self.0.lock().unwrap(), SinceDraw::Arrived);
        if let SinceDraw::Waiting(wake) = last {
            wake();
        }
    }
}

/// The frames wanted next, shared by the workers.
#[derive(Default)]
struct Queue {
    frames: Vec<usize>,
    at: usize,
    /// frames taken and not yet let go by the caller: decoding, or back and kept
    taken: HashSet<usize>,
    /// the frame the playhead waits on: decoded with [`Decoder::urgent`]
    urgent: Option<usize>,
    /// frames pinned for a coming cut ([`Reader::pin`])
    pinned: HashSet<usize>,
    /// whether the clip is on screen (it has shown a frame): its frames are due before a coming cut's
    shown: bool,
    /// The frame being decoded, when a jump may give it up ([`Decoder::gives_up_on_jumps`]). Several workers share one
    /// flag and decode single frames: never set.
    decoding: Option<usize>,
    /// how many of its workers wait for a turn, and what each is counted with in [`Turns`] ([`Wanted::rank`])
    waiting: usize,
    waits: Option<Wait>,
    /// when the cut its pinned frames are for comes; none while it has none
    cut: Option<Instant>,
    /// whether the decoder waiting for a turn is the video engine's
    engine: bool,
    /// whether a worker counted in `waiting` kept its place as it gave its turn back ([`Wanted::stays`])
    stays: bool,
    stop: bool,
}

impl Queue {
    /// The next frame no worker has taken; None when there is none, or the reader is gone.
    fn next(&mut self) -> Option<usize> {
        if self.stop {
            return None;
        }
        while let Some(&i) = self.frames.get(self.at) {
            if !self.taken.contains(&i) {
                return Some(i);
            }
            self.at += 1;
        }
        None
    }

    /// What a worker waits for a turn with; None when no frame is wanted.
    fn wait(&mut self) -> Option<Wait> {
        let i = self.next()?;
        let due = self.due(i);
        let cut = self.cut.filter(|_| due == Due::Coming);
        Some(Wait { due, cut })
    }

    fn due(&self, i: usize) -> Due {
        if self.urgent == Some(i) {
            Due::Now
        } else if self.shown && !self.pinned.contains(&i) {
            Due::OnScreen
        } else {
            Due::Coming
        }
    }
}

struct Wanted {
    arrivals: Arc<Arrivals>,
    /// where its workers take turns with other readers' ([`Turns`])
    turns: Arc<Turns>,
    /// where each frame asked for is counted, from when it is asked for until the last hold on it goes
    /// ([`crate::memory`], [`Reader::ask`])
    ledger: Arc<Ledger>,
    queue: Mutex<Queue>,
    more: Condvar,
    /// set as the reader goes, or as the playhead jumps away: the frame being decoded is no longer wanted
    /// ([`Decoder::cancel_with`]). Written with the queue locked, so it always speaks of `Queue::decoding`.
    cancel: Arc<AtomicBool>,
}

impl Wanted {
    fn new(arrivals: Arc<Arrivals>, turns: Arc<Turns>, ledger: Arc<Ledger>) -> Arc<Self> {
        Arc::new(Self {
            arrivals,
            turns,
            ledger,
            queue: Mutex::default(),
            more: Condvar::new(),
            cancel: Arc::default(),
        })
    }

    /// Waits until a frame is wanted. False once the reader is dropped.
    fn wait(&self) -> bool {
        let mut q = self.queue.lock().unwrap();
        q.decoding = None;
        while !q.stop && q.next().is_none() {
            q = self.more.wait(q).unwrap();
        }
        !q.stop
    }

    /// Counts its waiting workers among those `taken` knows of with what they would take now, which it answers: None
    /// when nothing is wanted any more. Also whether that moved any.
    fn rank(&self, taken: &mut Taken) -> (Option<Wait>, bool) {
        let mut q = self.queue.lock().unwrap();
        let now = q.wait();
        let moved = q.waiting > 0 && q.waits != now;
        if moved {
            taken.uncount(self.id(), &q, q.waiting);
        }
        q.waits = now;
        if moved {
            taken.count(self.id(), &q, q.waiting);
        }
        (now, moved)
    }

    /// One worker more waits for a turn, its decoder the video `engine`'s or not.
    fn joins(&self, taken: &mut Taken, engine: bool) {
        let mut q = self.queue.lock().unwrap();
        q.engine = engine;
        if !std::mem::take(&mut q.stays) {
            q.waiting += 1;
            taken.count(self.id(), &q, 1);
        }
    }

    /// Its worker gives back the engine's turn for a coming cut and waits for the next one from now on, if that cut
    /// has frames left to read: not only once it has handed its frame over, when another cut's clip has the turn.
    fn stays(&self, taken: &mut Taken) {
        let mut q = self.queue.lock().unwrap();
        let now = q.wait();
        if now.is_some_and(|w| w.due == Due::Coming) {
            q.waits = now;
            q.waiting += 1;
            q.stays = true;
            taken.count(self.id(), &q, 1);
        }
    }

    /// One worker fewer waits for a turn: it has one, or nothing is wanted.
    fn leaves(&self, taken: &mut Taken) {
        let mut q = self.queue.lock().unwrap();
        q.waiting -= 1;
        taken.uncount(self.id(), &q, 1);
    }

    /// Tells this reader from the others that wait for a turn.
    fn id(&self) -> usize {
        std::ptr::from_ref(self) as usize
    }

    /// The next frame to decode, and whether the playhead waits on it: what the reader wants most now, which may not
    /// be what it wanted when its worker began to wait for a turn. None when another worker took the last one.
    fn take(&self, gives_up: bool) -> Option<(usize, bool)> {
        let mut q = self.queue.lock().unwrap();
        let i = q.next()?;
        q.at += 1;
        q.taken.insert(i);
        if gives_up {
            q.decoding = Some(i);
            self.cancel.store(false, Ordering::Relaxed);
        }
        Some((i, q.due(i) == Due::Now))
    }

    /// What is wanted changed: the workers waiting for a frame look again, and those waiting for a turn wait on with
    /// what the reader wants now. That is counted here, not by the worker once it runs again: a turn coming free
    /// meanwhile would go by what was wanted before.
    fn changed(&self) {
        self.more.notify_all();
        let mut q = self.queue.lock().unwrap();
        let now = q.wait();
        // a play asks with every frame drawn, and most asks change nothing for a worker waiting its turn
        let moved = q.waiting > 0 && q.waits != now;
        drop(q);
        if moved {
            self.turns.rank(self);
        }
    }

    /// Nothing more is wanted, the frame being decoded neither.
    fn stop(&self) {
        let mut q = self.queue.lock().unwrap();
        q.stop = true;
        self.cancel.store(true, Ordering::Relaxed);
        drop(q);
        self.changed();
    }

    /// Whether frame `i` was given up for a jump: it may be asked for again.
    fn gave_up(&self, i: usize) -> bool {
        let mut q = self.queue.lock().unwrap();
        let given_up = !q.stop && q.decoding == Some(i) && self.cancel.load(Ordering::Relaxed);
        if given_up {
            q.taken.remove(&i);
        }
        given_up
    }
}

/// When a frame a worker takes is due, most pressing first: the playhead waits on it, a clip on screen shows it next,
/// or a coming cut shows it.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub(super) enum Due {
    Now,
    OnScreen,
    Coming,
}

/// What a worker waits for a turn with: when its frame is due and, for a coming cut's, when that cut comes (none said:
/// before any that is).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Wait {
    due: Due,
    cut: Option<Instant>,
}

/// The decoders of every reader in the process take turns here (#1542). Each reader decodes on its own threads, and
/// before this nothing chose between them: eight tracks cutting between 4K files had some 40 decoders queued in one
/// hardware decoder at once (Mac mini, AVFoundation), each seeking from a key frame to its cut, and none came back in
/// time. As many decode at once as the computer has cores, and a frame starts only while no frame due sooner waits, so
/// what the playhead waits on goes first, then what clips on screen show next, then coming cuts. A reader waits with
/// what it wants now, not with what it wanted when it began to wait: a clip the playhead jumps to while it waits for a
/// coming cut's frame goes first from then on, and one that is closed waits no more
/// (`formal/frame-supply/DecodeTurns.tla`).
///
/// On the video engine ([`super::Decoder::on_engine`]) coming cuts decode one at a time. It decodes one frame after
/// another whatever is asked of it, so eight 4K clips opened for a loop's start put eight frames before each one of the
/// clip on screen, which came after 74 to 132 ms and not under 1 (BEAR-PC, #1542). One at a time, the clip on screen
/// waits behind one of them at most. The cut that comes first goes first: a clip can need 60 frames decoded from a key
/// frame for its cut, a third of a second of the engine, and behind those of later cuts it came late. It keeps its
/// place from one frame to the next, or a later cut's clip took the turn while it handed a frame over. In software each
/// clip has cores of its own.
///
/// One set is shared by
/// every backend decoding on the computer's own hardware ([`Turns::shared`], [`super::Backend::turns`]).
pub struct Turns {
    state: Mutex<Taken>,
    free: Condvar,
    cap: usize,
}

static TURNS: std::sync::OnceLock<Arc<Turns>> = std::sync::OnceLock::new();

#[derive(Default)]
struct Taken {
    /// the workers waiting for a turn, by when the frame each wants is due
    waits: [usize; 3],
    /// frames decoding now
    turns: usize,
    /// the reader of the coming cut's among them that is on the video engine, and when its cut comes
    coming: Option<(usize, Option<Instant>)>,
    /// cuts known to come whose clips are not open yet, or have no place to be ([`Turns::expect`])
    expected: HashMap<u64, Instant>,
    /// the readers waiting for that one, by when their cuts come
    cuts: BTreeSet<(Option<Instant>, usize)>,
}

impl Taken {
    /// `workers` more of the reader `id` wait with what its queue says.
    fn count(&mut self, id: usize, q: &Queue, workers: usize) {
        let Some(wait) = q.waits else { return };
        self.waits[wait.due as usize] += workers;
        if q.engine && wait.due == Due::Coming {
            self.cuts.insert((wait.cut, id));
        }
    }

    /// `workers` fewer do. A decoder on the engine is its reader's only one.
    fn uncount(&mut self, id: usize, q: &Queue, workers: usize) {
        let Some(wait) = q.waits else { return };
        self.waits[wait.due as usize] -= workers;
        self.cuts.remove(&(wait.cut, id));
    }
}

/// A turn to decode a frame, given back when dropped; whose it is, where it is the video engine's one for a coming cut.
struct Turn<'a>(&'a Turns, Option<&'a Wanted>);

impl Turns {
    /// Turns for `cap` frames decoding at once.
    pub fn new(cap: usize) -> Arc<Self> {
        Arc::new(Turns {
            state: Mutex::default(),
            free: Condvar::new(),
            cap: cap.max(1),
        })
    }

    /// The process's turns, as many as the computer has cores.
    pub fn shared() -> Arc<Turns> {
        TURNS
            .get_or_init(|| Turns::new(crate::parallel::available()))
            .clone()
    }

    /// A turn for the frame `reader` wants most, by when that is due while it waits; `engine`: its decoder is the video
    /// engine's. None once it wants nothing.
    fn take<'a>(&'a self, reader: &'a Wanted, engine: bool) -> Option<Turn<'a>> {
        let mut s = self.state.lock().unwrap();
        reader.joins(&mut s, engine);
        loop {
            let (wait, moved) = reader.rank(&mut s);
            if moved {
                // those behind it may go before it now
                self.free.notify_all();
            }
            let Some(Wait { due, cut }) = wait else {
                reader.leaves(&mut s);
                return None;
            };
            let coming = engine && due == Due::Coming;
            if s.turns < self.cap
                && (!coming || s.coming.is_none() && s.cuts.first() == Some(&(cut, reader.id())))
                && s.waits[..due as usize].iter().all(|&n| n == 0)
            {
                reader.leaves(&mut s);
                s.turns += 1;
                if coming {
                    s.coming = Some((reader.id(), cut));
                }
                if s.turns < self.cap {
                    self.free.notify_all();
                }
                return Some(Turn(self, coming.then_some(reader)));
            }
            s = self.free.wait(s).unwrap();
        }
    }

    /// A cut comes whose clip, `key`, waits for no turn yet as it is not open; None: it is now. What a clip reading on
    /// has to leave time for ([`Way`]).
    pub(super) fn expect(&self, key: u64, cut: Option<Instant>) {
        let mut s = self.state.lock().unwrap();
        // one whose clip was let go before it opened is taken back by nobody
        let now = Instant::now();
        s.expected.retain(|_, cut| *cut > now);
        match cut {
            Some(cut) => s.expected.insert(key, cut),
            None => s.expected.remove(&key),
        };
    }

    /// Moves `reader`'s waiting workers to where what it wants now belongs. Called with its queue not locked.
    fn rank(&self, reader: &Wanted) {
        if reader.rank(&mut self.state.lock().unwrap()).1 {
            self.free.notify_all();
        }
    }
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        let mut s = self.0.state.lock().unwrap();
        s.turns -= 1;
        if let Some(reader) = self.1 {
            s.coming = None;
            reader.stays(&mut s);
        }
        drop(s);
        self.0.free.notify_all();
    }
}

/// What a decoder on the video engine asks, between the frames it passes over, whether it lets the clips on screen have
/// the engine in between ([`Decoder::gives_way`], [`super::pace`]).
pub struct Way(Arc<Wanted>);

impl Way {
    /// When the cut it decodes a frame for comes, then those of the clips that wait for the engine or are not open yet. None when it
    /// decodes for no coming cut, or the playhead waits on it by now, or one of the cuts does not say when it comes.
    #[cfg_attr(
        not(any(windows, test)),
        expect(dead_code, reason = "asked by Media Foundation's decoder")
    )]
    pub(super) fn cuts(&self) -> Option<Vec<Instant>> {
        let mut s = self.0.turns.state.lock().unwrap();
        let (_, own) = s.coming.filter(|(id, _)| *id == self.0.id())?;
        let q = self.0.queue.lock().unwrap();
        if q.urgent.is_some_and(|i| q.taken.contains(&i)) {
            return None;
        }
        let now = Instant::now();
        s.expected.retain(|_, cut| *cut > now);
        let waiting = s.cuts.iter().map(|(cut, _)| *cut);
        let mut cuts: Vec<Instant> = waiting
            .chain(s.expected.values().copied().map(Some))
            .collect::<Option<_>>()?;
        cuts.sort_unstable();
        cuts.insert(0, own?);
        Some(cuts)
    }
}

/// One decoded frame, and how long it took in milliseconds.
type Read = (usize, Result<Picture, Error>, f64);

/// A worker's loop: take a frame, decode it, hand it back.
fn work(mut decoder: Box<dyn Decoder>, wanted: &Arc<Wanted>, put: &Sender<Read>, alone: bool) {
    decoder.cancel_with(wanted.cancel.clone());
    decoder.gives_way(Way(wanted.clone()));
    while wanted.wait() {
        let Some(turn) = wanted.turns.take(wanted, decoder.on_engine()) else {
            continue;
        };
        let Some((i, urgent)) = wanted.take(alone && decoder.gives_up_on_jumps()) else {
            continue;
        };
        if !alone {
            // the reader's other workers wait on for what is left
            wanted.changed();
        }
        let t = Instant::now();
        let got = if urgent {
            super::cpu::raised(|| decoder.urgent(i))
        } else {
            decoder.frame(i)
        };
        drop(turn);
        // The playhead jumped away: no answer, so the frame is neither shown nor remembered as failed.
        if matches!(&got, Err(e) if e.cancelled()) && wanted.gave_up(i) {
            continue;
        }
        let ms = t.elapsed().as_secs_f64() * 1000.0;
        // here, below the drawing, rather than on the drawing thread as it uploads it
        #[cfg(not(target_arch = "wasm32"))]
        let got = got.map(|mut pic| {
            super::staging::stage(&mut pic);
            pic
        });
        if put.send((i, got, ms)).is_err() {
            return;
        }
        wanted.arrivals.notify();
    }
}

pub(super) struct Reader {
    wanted: Arc<Wanted>,
    read: Receiver<Read>,
    timing: Timing,
    backend: Option<&'static str>,
    /// the file a video clip is read from: its own, or a proxy of it
    file: Option<PathBuf>,
    /// frames that came back, until the caller moves past them
    ready: BTreeMap<usize, Arc<Picture>>,
    failed: HashMap<usize, Error>,
    /// the list asked for last, so an unchanged one is not sent again
    asked: Vec<usize>,
    /// whether anything has come back yet
    started: bool,
    /// whether it has shown a frame, as the workers were last told ([`Due`])
    shown: bool,
    /// Last request and the first frame after a jump. A late reply from before the jump cannot fill it.
    live: Option<(usize, usize)>,
    /// The first frame of the forward run the decoder was last sent on: a clip in view plays on from here or later.
    /// A clip that came into view late was sent on to the clock ([`Reader::enter`]); asking next for the frame after
    /// the one it came in at would send its decoder back to a key frame (#1564).
    forward: usize,
    previous: Option<usize>,
    /// the frames asked for last, before the pinned ones are added
    base: Vec<usize>,
    /// frames a coming cut will show ([`Reader::pin`]): asked for behind the others, and kept until shown
    pinned: Vec<usize>,
    /// whether the frames pinned were all ahead of the one shown when they were pinned: a cut further on in the clip
    pinned_ahead: bool,
    /// The cued opening pictures stay in the same cache while this reader is visible.
    opening: Vec<usize>,
    /// how long a frame takes to decode, in milliseconds: a moving average, 0.8 of the old and 0.2 of the newest
    pub read_ms: f64,
    /// how many frames decode at once
    pub workers: usize,
    /// Room in the ledger held for each frame asked for and not back yet, at the size of the last one back
    /// ([`Reader::ask`]).
    reserved: HashMap<usize, Charge>,
    /// a frame's decoded size, as the last one back: 0 until one is
    frame_bytes: u64,
    /// the room this reader's one frame always asked for keeps in the ledger, once its size is known
    aside: Option<Aside>,
    /// The frame a catch-up sent the decoder to and when ([`Reader::live`]), until it comes back.
    catching: Option<(usize, Instant)>,
    /// How long the last catch-ups took until their frame was back, in milliseconds, oldest first
    /// ([`Reader::catch_up_lead`]).
    catch_ups: std::collections::VecDeque<f64>,
    /// the decode threads, joined when the reader goes: a clip's decoder is freed before anything it uses (a shared
    /// hardware device, the libraries themselves as the process exits)
    threads: Vec<std::thread::JoinHandle<()>>,
}

impl Drop for Reader {
    fn drop(&mut self) {
        self.wanted.stop();
        for t in self.threads.drain(..) {
            let _ = t.join();
        }
    }
}

impl Reader {
    /// Release the queue and pictures now. The last decode and device teardown can finish
    /// off the drawing thread. Media still joins every outstanding worker at shutdown.
    pub fn stop(&mut self, retiring: &mut Vec<std::thread::JoinHandle<()>>) {
        self.wanted.stop();
        retiring.append(&mut self.threads);
    }

    fn new(
        wanted: Arc<Wanted>,
        read: Receiver<Read>,
        timing: Timing,
        backend: Option<&'static str>,
        threads: Vec<std::thread::JoinHandle<()>>,
    ) -> Self {
        let workers = threads.len();
        Self {
            wanted,
            read,
            timing,
            backend,
            file: None,
            ready: BTreeMap::new(),
            failed: HashMap::new(),
            asked: Vec::new(),
            started: false,
            shown: false,
            live: None,
            forward: 0,
            previous: None,
            pinned: Vec::new(),
            pinned_ahead: false,
            opening: Vec::new(),
            base: Vec::new(),
            read_ms: 0.0,
            workers,
            reserved: HashMap::new(),
            frame_bytes: 0,
            aside: None,
            catching: None,
            catch_ups: std::collections::VecDeque::new(),
            threads,
        }
    }

    /// A video clip: one worker, which opens it.
    pub fn open(
        backend: Arc<dyn Backend>,
        path: PathBuf,
        colour: Option<crate::colour::Source>,
        project: Option<PathBuf>,
        start: Start,
        arrivals: Arc<Arrivals>,
        ledger: Arc<Ledger>,
    ) -> Result<Self, Error> {
        let wanted = Wanted::new(arrivals, backend.turns(), ledger);
        let (put, read) = channel::<Read>();
        let (opened, open) =
            channel::<Result<(Timing, Option<&'static str>, u64, PathBuf), Error>>();
        let w = wanted.clone();
        let thread = crate::parallel::spawn("moga-decode".into(), move || {
            // below the drawing thread, with every thread a decoder starts from here (`cpu`)
            super::cpu::lower();
            let start = if project.is_some() {
                start
            } else {
                Start::Asks
            };
            let ahead = !matches!(start, Start::Asks);
            let start = std::cell::Cell::new(start);
            let open = |file: &std::path::Path| {
                // a proxy that would not open gave its place back: its original asks for one again
                let again = || backend.places()?.take_ahead();
                match start.take() {
                    Start::Software => {
                        start.set(Start::Software);
                        backend.open_preroll(file, colour, Start::Software)
                    }
                    Start::With(place) => backend.open_preroll(file, colour, Start::With(place)),
                    Start::Asks => match ahead.then(again).flatten() {
                        Some(place) => backend.open_preroll(file, colour, Start::With(place)),
                        None => backend.open_clip(file, colour),
                    },
                }
            };
            // something waits on it opening: the drawing, or a cut soon due
            let opening =
                super::cpu::raised(|| super::proxy::select(project.as_deref(), &path, open));
            match opening {
                Ok(super::proxy::Opened {
                    decoder: mut d,
                    timing,
                    file,
                    pin: _pin,
                }) => {
                    if project.is_some() {
                        d.start_preview();
                    }
                    let _ = opened.send(Ok((timing, d.backend(), d.frame_bytes(), file)));
                    work(d, &w, &put, true);
                }
                Err(e) => {
                    let _ = opened.send(Err(e));
                }
            }
        })
        .map_err(|e| err(format!("decode thread: {e}")))?;
        let (timing, backend, bytes, file) = open
            .recv()
            .map_err(|_| err("the decode thread ended before opening the clip"))??;
        let mut reader = Self::new(wanted, read, timing, backend, vec![thread]);
        reader.file = Some(file);
        reader.frame_bytes = bytes;
        Ok(reader)
    }

    /// Frames that decode on their own: `frames.workers()` workers, each with a decoder of its own.
    pub fn frames(
        frames: Arc<dyn Frames>,
        arrivals: Arc<Arrivals>,
        ledger: Arc<Ledger>,
    ) -> Result<Self, Error> {
        let wanted = Wanted::new(arrivals, Turns::shared(), ledger);
        let (put, read) = channel::<Read>();
        let threads = (0..frames.workers().max(1))
            .map(|k| {
                let (f, w, put) = (frames.clone(), wanted.clone(), put.clone());
                let alone = frames.workers() <= 1;
                crate::parallel::spawn(format!("moga-decode-{k}"), move || {
                    super::cpu::lower();
                    work(f.decoder(), &w, &put, alone)
                })
                .map_err(|e| err(format!("decode thread: {e}")))
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self::new(
            wanted,
            read,
            frames.timing().clone(),
            None,
            threads,
        ))
    }

    pub fn file(&self) -> Option<&std::path::Path> {
        self.file.as_deref()
    }

    /// Frame `index` alone, asked for and not waited for: None until it is back.
    pub fn only(&mut self, index: usize) -> Option<Result<Arc<Picture>, Error>> {
        self.drain();
        self.let_go(index);
        // said first: a worker takes the frame up as soon as it is asked for
        self.urge(index);
        self.ask([index]);
        match self.failed.remove(&index) {
            Some(e) => Some(Err(e)),
            None => self.ready.get(&index).cloned().map(Ok),
        }
    }

    pub fn timing(&self) -> &Timing {
        &self.timing
    }

    pub fn backend(&self) -> Option<&'static str> {
        self.backend
    }

    fn take(&mut self, (i, got, ms): Read) {
        // A seek or a decode through intervening frames says nothing about the cost of the next frame.
        if got.is_ok() && (self.workers > 1 || self.previous.is_some_and(|j| i == j + 1)) {
            self.read_ms = if self.started {
                0.8 * self.read_ms + 0.2 * ms
            } else {
                ms
            };
            self.started = true;
        }
        self.previous = got.is_ok().then_some(i);
        // the room held for it goes, and the frame itself is counted, at its decoded size wherever it lives (pixels,
        // a staging buffer, a decoder's surface), until the last hold on it goes
        self.reserved.remove(&i);
        match got {
            Ok(mut p) => {
                let bytes = p.layout.bytes(p.width, p.height) as u64;
                self.sized(bytes);
                p.charge = Some(self.wanted.ledger.charge(Class::Ahead, bytes));
                self.ready.insert(i, Arc::new(p));
            }
            Err(e) => {
                self.failed.insert(i, e);
            }
        }
    }

    /// Its frames take `bytes` each: sets aside the room it always has.
    fn sized(&mut self, bytes: u64) {
        if self.aside.is_some() && self.frame_bytes == bytes {
            return;
        }
        self.aside = Some(self.wanted.ledger.set_aside(OWN as u64 * bytes));
        self.frame_bytes = bytes;
    }

    /// Lets go of the frames before `at`: a worker decodes them again if they are asked for again. Frames still
    /// decoding stay taken, so going back never decodes one twice at once.
    fn let_go(&mut self, at: usize) {
        let kept = self.ready.split_off(&at);
        let mut gone = std::mem::replace(&mut self.ready, kept);
        for i in self.pinned.iter().chain(&self.opening) {
            if let Some(p) = gone.remove(i) {
                self.ready.insert(*i, p);
            }
        }
        let failed: Vec<usize> = self.failed.keys().copied().filter(|&i| i < at).collect();
        if gone.is_empty() && failed.is_empty() {
            return;
        }
        for i in &failed {
            self.failed.remove(i);
        }
        let mut q = self.wanted.queue.lock().unwrap();
        for i in gone.keys().chain(&failed) {
            q.taken.remove(i);
        }
        drop(q);
        // let the pictures go outside the lock: their buffers go back to a pool
        drop(gone);
    }

    /// Past the ledger's budget: lets go of the frames held that are not about to be asked for (`frames`), but the one
    /// shown (`at`). A jump back leaves the frames read ahead of where it left; they would stay until the playhead
    /// passed them again.
    fn shed(&mut self, frames: &[usize], at: usize) {
        let keep: HashSet<usize> = frames
            .iter()
            .chain(&self.pinned)
            .chain(&self.opening)
            .copied()
            .chain([at])
            .collect();
        let gone: Vec<usize> = self
            .ready
            .keys()
            .copied()
            .filter(|i| !keep.contains(i))
            .collect();
        if gone.is_empty() {
            return;
        }
        let pictures: Vec<Arc<Picture>> =
            gone.iter().filter_map(|i| self.ready.remove(i)).collect();
        let mut q = self.wanted.queue.lock().unwrap();
        for i in &gone {
            q.taken.remove(i);
        }
        drop(q);
        // let the pictures go outside the lock: their buffers go back to a pool
        drop(pictures);
    }

    /// The frames it holds decoded, in order.
    #[cfg(test)]
    pub(super) fn held(&self) -> Vec<usize> {
        self.ready.keys().copied().collect()
    }

    /// The playhead waits on frame `index`: when a worker takes it, it decodes it as fast as it can.
    pub fn urge(&mut self, index: usize) {
        let before = self.wanted.queue.lock().unwrap().urgent.replace(index);
        if before != Some(index) {
            self.wanted.changed();
        }
    }

    /// Frames a coming cut will show (replacing the ones pinned before): decoded behind the ones asked for, and kept
    /// until one of them is shown, so the cut does not wait on a seek. `cut`: when it comes ([`Turns`]).
    pub fn pin(&mut self, frames: Vec<usize>, cut: Instant) {
        if frames != self.pinned {
            self.wanted.queue.lock().unwrap().cut = Some(cut);
            // where the clock had the clip last; pinned before anything was shown (a clip's opening frames), they
            // are ahead too, and a clip that falls behind from its start passes them without showing one
            let due = self.live.map(|(index, _)| index);
            self.pinned_ahead = due.is_none_or(|at| frames.iter().all(|&i| i > at));
            self.pinned = frames;
            self.ask(self.base.clone());
        }
    }

    /// Keep the first draw available at a loop boundary. Leave room for at
    /// least one forward read within this reader's current share of the cache.
    pub fn live_depth(&mut self, first: bool, budget: usize) -> usize {
        if first {
            self.opening.clone_from(&self.pinned);
        }
        self.opening.truncate(budget.saturating_sub(1));
        budget - self.opening.len()
    }

    /// The frames pinned for a coming cut.
    pub fn pinned(&self) -> &[usize] {
        &self.pinned
    }

    /// A frame was shown: pins for the cut that showed it are done.
    fn shown(&mut self, index: usize) {
        // a clip that fell behind can play past a cut's frames further on without showing any: held to the end, they
        // kept their room
        let passed =
            self.pinned_ahead && self.pinned.iter().max().is_some_and(|&last| index > last);
        if self.pinned.contains(&index) || passed {
            self.pinned.clear();
        }
    }

    /// Waits until the frames pinned for a coming cut have come back (or failed), or until `until`: a player cueing
    /// the playhead before its clock starts. Whether they all came.
    pub fn settle(&mut self, until: Instant) -> bool {
        loop {
            self.drain();
            if self
                .pinned
                .iter()
                .all(|i| self.ready.contains_key(i) || self.failed.contains_key(i))
            {
                return true;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            match self.read.recv_timeout(left) {
                Ok(r) => self.take(r),
                Err(_) => return false,
            }
        }
    }

    /// After a jump: gives up the frame being decoded when nothing asks for it now. Reaching it can take a whole
    /// group of pictures from its key frame, and the frame jumped to would wait behind that. Only a jump does this:
    /// playing on, a late frame still shows.
    fn give_up_passed(&self) {
        let q = self.wanted.queue.lock().unwrap();
        if let Some(i) = q.decoding
            && !q.frames.contains(&i)
        {
            self.wanted.cancel.store(true, Ordering::Relaxed);
        }
    }

    /// Takes in what came back since.
    fn drain(&mut self) {
        while let Ok(r) = self.read.try_recv() {
            self.take(r);
        }
    }

    /// Asks for `frames`, in order, leaving out the ones already back.
    pub fn ask(&mut self, frames: impl IntoIterator<Item = usize>) {
        self.base = frames.into_iter().collect();
        let mut seen = HashSet::new();
        let mut frames: Vec<usize> = self
            .base
            .iter()
            .chain(&self.pinned)
            .copied()
            .filter(|i| seen.insert(*i))
            .collect();
        let next = frames.first().copied();
        frames.retain(|i| !self.ready.contains_key(i) && !self.failed.contains_key(i));
        // whatever is held: the next frame it shows, or the next of a coming cut's; before it has shown any, as many
        // as it has room of its own for
        let first = frames.first().copied();
        let waits = first == next || first.is_some_and(|i| self.pinned.contains(&i));
        let own = if self.live.is_none() {
            OWN.saturating_sub(self.ready.len())
        } else {
            0
        };
        self.reserve(&mut frames, own.max(usize::from(waits)));
        let shown = self.live.is_some();
        if frames != self.asked || shown != self.shown {
            self.asked.clone_from(&frames);
            self.shown = shown;
            let mut q = self.wanted.queue.lock().unwrap();
            q.frames = frames;
            q.at = 0;
            q.pinned = self.pinned.iter().copied().collect();
            q.shown = shown;
            drop(q);
            self.wanted.changed();
        }
    }

    /// Holds room in the ledger for each of `frames` (asked for, not back) as it is asked for, so that readers asking
    /// at once never each count on the same room; the frames past what the budget holds are not asked for yet. The
    /// first `own` are asked for whatever is held, in the room the reader set aside for itself ([`Ledger::set_aside`]):
    /// a clip never stands still for want of memory, and one not shown yet has the frames of its cut read before it.
    /// On screen that is the next frame it shows and no more: with that one back, nothing waits on the one after it,
    /// and asked for as well it went past the budget (#2995). Room held for frames no longer asked for and not being
    /// decoded goes back.
    /// Counting a frame only once it was decoded let 16 readers of 4K, each behind, ask for the same room: 30 % past
    /// the budget on BEAR-PC.
    fn reserve(&mut self, frames: &mut Vec<usize>, own: usize) {
        let ledger = self.wanted.ledger.clone();
        {
            let q = self.wanted.queue.lock().unwrap();
            self.reserved.retain(|i, _| {
                frames.contains(i) || (q.taken.contains(i) && !self.ready.contains_key(i))
            });
        }
        let each = self.frame_bytes;
        if each == 0 {
            return;
        }
        let mut full = false;
        let mut k = 0;
        frames.retain(|&i| {
            let own = k < own;
            k += 1;
            if self.reserved.contains_key(&i) {
                return true;
            }
            // the frames of its own fit in the room it set aside; every other frame, a coming
            // cut's included, waits for room beside every reader's (16 readers each pinning four 4K frames as a
            // looping play came round took the ledger 50–90 % past its budget, BEAR-PC)
            full = full || (!own && !ledger.room_beside(Class::Ahead, each));
            if full && !own {
                return false;
            }
            self.reserved.insert(i, ledger.charge(Class::Ahead, each));
            true
        });
    }

    /// How far ahead of the clock a catch-up sends the decoder, in source frames: where the clock will be when one of
    /// the faster of its last catch-ups ends (the lower quartile). One that lands early holds the picture before
    /// until the clock reaches it, a freeze; one that lands a little late plays on from a few frames behind. Sending
    /// it by their average landed most catch-ups on the clock but held each about 0.3 s longer (16 tracks of 4K,
    /// BEAR-PC): their time varies from 0.13 to 1.8 s.
    fn catch_up_lead(&self) -> usize {
        let mut ms: Vec<f64> = self.catch_ups.iter().copied().collect();
        if ms.is_empty() {
            return 0;
        }
        ms.sort_by(f64::total_cmp);
        let quartile = ms[(ms.len() - 1) / 4];
        (quartile / 1000.0 * self.timing.rate()).ceil() as usize
    }

    /// Frame `index`, decoding it first if it has not come back, with `next` (the frames wanted after it) asked for
    /// behind it. Frames before `index` are let go.
    pub fn frame(
        &mut self,
        index: usize,
        next: impl IntoIterator<Item = usize>,
    ) -> Result<Arc<Picture>, Error> {
        self.live = Some((index, index));
        self.drain();
        self.let_go(index);
        if !self.ready.contains_key(&index) {
            self.urge(index);
        }
        self.ask(std::iter::once(index).chain(next));
        loop {
            if let Some(p) = self.ready.get(&index) {
                let p = p.clone();
                self.shown(index);
                return Ok(p);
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

    /// A clip coming into view in a real-time preview ([`super::Media::set_real_time`]): the latest frame back from
    /// `first` (the frame it came into view at) to `index` (the frame drawn now), else None at once (an error once
    /// `first` failed to decode). Nothing waits:
    /// `first` is decoded as fast as it can be, with `next` asked for behind it, and a later draw takes it up.
    pub fn enter(
        &mut self,
        first: usize,
        index: usize,
        next: impl IntoIterator<Item = usize>,
    ) -> Result<Option<(usize, Arc<Picture>)>, Error> {
        self.drain();
        // a clip shows nothing from before where it came in, except its opening kept for a play going round: a
        // round whose first draws came a few frames late (the drawing thread busy as the loop turned) found none of
        // its opening in range, and 16 tracks of 4K all waited on seeks at once (200–430 frames drawn without their
        // clips, about half the runs, BEAR-PC)
        let ready = self
            .ready
            .range(first..=index)
            .next_back()
            .or_else(|| {
                self.ready
                    .range(first.saturating_sub(FORWARD)..first)
                    .rev()
                    .find(|(i, _)| self.opening.contains(i))
            })
            .map(|(&i, p)| (i, p.clone()));
        if let Some((i, _)) = &ready {
            self.live = Some((index, *i));
            self.shown(*i);
            self.let_go(*i);
            // the decoder reads on from here, not from where a run elsewhere in the clip ended: a play going round
            // to a clip's opening kept from the round before asked on from the clip's end, and the clip stayed on
            // its opening (about 20 s on 16 tracks of 4K, BEAR-PC). A run this entry started (a late first frame,
            // sent on to the clock) is kept.
            if self.forward <= *i || self.forward > *i + FORWARD {
                self.forward = *i + 1;
            }
            // and what that run left held far on is not read on to: it would hold its room until the clock got there
            let far: Vec<usize> = self
                .ready
                .range(*i + FORWARD + 1..)
                .map(|(&f, _)| f)
                .filter(|f| !self.pinned.contains(f) && !self.opening.contains(f))
                .collect();
            if !far.is_empty() {
                let mut q = self.wanted.queue.lock().unwrap();
                for f in &far {
                    q.taken.remove(f);
                }
                drop(q);
                for f in far {
                    self.ready.remove(&f);
                }
            }
            return Ok(ready);
        }
        if let Some(e) = self.failed.remove(&first) {
            return Err(e);
        }
        let next: Vec<usize> = next.into_iter().collect();
        self.forward = next.first().copied().unwrap_or(first + 1);
        self.urge(first);
        self.ask(std::iter::once(first).chain(next));
        Ok(None)
    }

    /// Keep the decoder moving forward from the picture it reached. A worker that falls behind
    /// still returns each picture it decodes. Chasing the clock on every read would instead spend
    /// the whole read decoding intervening pictures and throwing them away.
    pub fn live(
        &mut self,
        index: usize,
        plan: &[usize],
        held: &(usize, Arc<Picture>),
        depth: usize,
    ) -> (usize, Arc<Picture>) {
        self.drain();
        let (due, mut first) = self.live.unwrap_or((held.0, held.0));
        let jumped = index < due || index > due + FORWARD;
        if jumped {
            // a jump: the decoder's forward run is elsewhere in the clip now. Without this, a jump back onto
            // pictures still held (the cued opening) asked on from the old run, and the picture stayed put
            // until the clock reached it (#1632)
            first = index;
            self.forward = index;
        }
        // a catch-up lands ahead of the clock (below): until the clock reaches it the picture before stays
        let ready = (first <= index)
            .then(|| self.ready.range(first..=index).next_back())
            .flatten()
            .map(|(&i, p)| (i, p.clone()));
        let at = ready.as_ref().map_or(first, |p| p.0);
        if ready.is_some() {
            self.shown(at);
            self.let_go(at);
        }
        if jumped {
            // the catch-up in flight is not what the decoder does now: timing it would count the jump in
            self.catching = None;
        }
        // only a frame that came back ends a catch-up (`at` is the target itself while nothing is back)
        if let Some((target, since)) = self.catching
            && (self.ready.contains_key(&target) || ready.as_ref().is_some_and(|r| r.0 >= target))
        {
            if self.catch_ups.len() == CATCH_UPS {
                self.catch_ups.pop_front();
            }
            self.catch_ups
                .push_back(since.elapsed().as_secs_f64() * 1000.0);
            self.catching = None;
        }
        // Rejoin the clock only once per full forward run, never while the last seek is in flight.
        let catch_up = index > at + FORWARD && at >= first + FORWARD;
        if catch_up {
            // Where the clock will be once the decoder is back from its seek, not where it is now: rejoining at
            // the clock left a track that cannot keep up still about 25 frames behind after a 0.9 s hold (16 tracks
            // of 4K, BEAR-PC), so it fell behind again sooner.
            let lead = self.catch_up_lead();
            let target = index + lead.min(FORWARD);
            first = plan[plan.partition_point(|&i| i < target).min(plan.len() - 1)].max(index);
            self.catching = Some((first, Instant::now()));
        }
        self.live = Some((index, first));
        let from = if ready.is_none() || catch_up {
            self.urge(first);
            first
        } else if self.workers > 1 {
            // Independent baked pictures have no intervening frames to decode.
            index.max(at + 1)
        } else {
            (at + 1).max(self.forward)
        };
        self.forward = from;
        let start = plan.partition_point(|&i| i < from);
        let mut previous = None;
        let frames: Vec<usize> = plan[start..]
            .iter()
            .copied()
            .filter(|&i| previous.replace(i) != Some(i))
            .take(depth)
            .collect();
        // a frame still being decoded when a play went round comes back after `enter` let the rest of that run go:
        // far past what is read from here, it would hold its room until the clock got there (11 frames of 16 tracks
        // of 4K held 2 s and more, taking the ledger 2–5 % past its budget, BEAR-PC)
        let reach = index.max(from) + FORWARD;
        let far = |i: &usize| {
            !frames.contains(i) && !self.pinned.contains(i) && !self.opening.contains(i)
        };
        if self.ready.range(reach + 1..).any(|(i, _)| far(i)) {
            let keep: Vec<usize> = frames
                .iter()
                .copied()
                .chain(self.ready.range(..=reach).map(|(&i, _)| i))
                .collect();
            self.shed(&keep, at);
        }
        // before they are asked for: what is still held from before (frames ahead of where a jump back left) makes
        // room for them rather than going past the budget with them
        let each = held.1.layout.bytes(held.1.width, held.1.height).max(1) as u64;
        let missing = frames
            .iter()
            .filter(|i| !self.ready.contains_key(i) && !self.reserved.contains_key(i))
            .count();
        if self
            .wanted
            .ledger
            .sheds(Class::Ahead, missing as u64 * each)
        {
            self.shed(&frames, at);
        }
        // asks for as many as the budget holds ([`Reader::reserve`])
        self.ask(frames);
        if jumped {
            self.give_up_passed();
        }
        ready.unwrap_or_else(|| held.clone())
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use std::time::Duration;

    /// Readers with one worker each, sharing one turn, that say which reader's frame they decode.
    struct Rig {
        turns: Arc<Turns>,
        readers: Vec<Arc<Wanted>>,
        picks: Receiver<(usize, usize, bool)>,
        workers: Vec<std::thread::JoinHandle<()>>,
    }

    impl Rig {
        fn new(readers: usize) -> Self {
            Self::of(readers, false)
        }

        /// The same with every decoder on the video engine.
        fn on_engine(readers: usize) -> Self {
            Self::of(readers, true)
        }

        fn of(readers: usize, engine: bool) -> Self {
            let turns = Turns::new(1);
            let (tell, picks) = channel();
            let readers: Vec<_> = (0..readers)
                .map(|_| {
                    let ledger = Arc::new(Ledger::new(1 << 30));
                    Wanted::new(Arc::default(), turns.clone(), ledger)
                })
                .collect();
            let workers = readers
                .iter()
                .cloned()
                .enumerate()
                .map(|(r, wanted)| {
                    let tell = tell.clone();
                    std::thread::spawn(move || {
                        while wanted.wait() {
                            let Some(_turn) = wanted.turns.take(&wanted, engine) else {
                                continue;
                            };
                            let Some((i, urgent)) = wanted.take(true) else {
                                continue;
                            };
                            let _ = tell.send((r, i, urgent));
                        }
                    })
                })
                .collect();
            Self {
                turns,
                readers,
                picks,
                workers,
            }
        }

        /// A reader of no worker that wants a frame now: for the one turn to be taken.
        fn other(&self) -> Arc<Wanted> {
            let ledger = Arc::new(Ledger::new(1 << 30));
            let other = Wanted::new(Arc::default(), self.turns.clone(), ledger);
            other.queue.lock().unwrap().frames = vec![0];
            other
        }

        /// Asks `reader` for one frame, due as given.
        fn want(&self, reader: usize, frame: usize, due: Due) {
            let mut q = self.readers[reader].queue.lock().unwrap();
            q.frames = vec![frame];
            q.at = 0;
            q.shown = due == Due::OnScreen;
            q.urgent = (due == Due::Now).then_some(frame);
            drop(q);
            self.readers[reader].changed();
        }

        /// Until the workers wait for a turn with `due` each: the counts by class.
        fn settled(&self, due: impl Iterator<Item = Due>) {
            let mut counts = [0; 3];
            due.for_each(|d| counts[d as usize] += 1);
            let deadline = Instant::now() + Duration::from_secs(20);
            while self.turns.state.lock().unwrap().waits != counts {
                assert!(Instant::now() < deadline, "{counts:?} never waited");
                std::thread::sleep(Duration::from_millis(1));
            }
        }
    }

    impl Drop for Rig {
        fn drop(&mut self) {
            self.readers.iter().for_each(|r| r.stop());
            for w in self.workers.drain(..) {
                let _ = w.join();
            }
        }
    }

    /// The walk of `formal/frame-supply/DecodeTurns.tla`: while every worker waits for the one turn, what each reader
    /// wants moves at random. When the turn comes free the frames go in the order they are due then, and each reader's
    /// worker decodes the frame wanted then.
    #[test]
    fn decode_turns_monkey_goes_by_what_is_wanted_now() {
        for seed in 1..=60u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                (x % n) as usize
            };
            let rig = Rig::new(5);
            let other = rig.other();
            let busy = rig.turns.take(&other, false).unwrap();
            let mut wants = [(0, Due::Coming); 5];
            for step in 0..30 {
                let r = if step < 5 { step } else { random(5) };
                wants[r] = (step, [Due::Now, Due::OnScreen, Due::Coming][random(3)]);
                rig.want(r, step, wants[r].1);
                if random(4) == 0 && step >= 5 {
                    rig.settled(wants.iter().map(|w| w.1));
                }
            }
            rig.settled(wants.iter().map(|w| w.1));
            drop(busy);
            let got: Vec<_> = (0..5)
                .map(|_| rig.picks.recv_timeout(Duration::from_secs(20)).unwrap())
                .collect();
            for &(r, frame, urgent) in &got {
                assert_eq!((frame, urgent), (wants[r].0, wants[r].1 == Due::Now));
            }
            let order: Vec<Due> = got.iter().map(|g| wants[g.0].1).collect();
            assert!(order.is_sorted(), "seed {seed}: {order:?}");
        }
    }

    /// A decoder reading on for a coming cut is told when that cut and those behind it come, and no more once the
    /// playhead waits on its frame, when it has to hurry.
    #[test]
    fn a_decoder_hears_when_the_cuts_it_holds_up_come() {
        let rig = Rig::on_engine(2);
        let start = Instant::now();
        let cut = |s: u64| start + Duration::from_secs(s);
        let first = rig.other();
        first.queue.lock().unwrap().cut = Some(cut(1));
        let turn = rig.turns.take(&first, true).unwrap();
        first.take(false).unwrap();
        for (r, s) in [(0, 3), (1, 2)] {
            rig.readers[r].queue.lock().unwrap().cut = Some(cut(s));
            rig.want(r, 7, Due::Coming);
        }
        rig.settled([Due::Coming, Due::Coming].into_iter());
        let way = Way(first.clone());
        assert_eq!(way.cuts(), Some(vec![cut(1), cut(2), cut(3)]));
        assert_eq!(Way(rig.readers[0].clone()).cuts(), None, "it only waits");
        rig.turns.expect(9, Some(cut(3) - Duration::from_millis(1)));
        assert_eq!(way.cuts().unwrap().len(), 4, "one not open yet");
        rig.turns.expect(9, None);
        assert_eq!(way.cuts().unwrap().len(), 3);
        first.queue.lock().unwrap().urgent = Some(0);
        assert_eq!(way.cuts(), None, "the playhead waits on it");
        drop(turn);
    }

    /// #1542: with turns to spare, clips on the video engine decode for coming cuts one at a time, whatever the others do:
    /// those on screen and those in software go on beside it. Every frame asked for is decoded.
    #[test]
    fn coming_cuts_take_the_video_engine_one_at_a_time() {
        for seed in 1..=20u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x % n
            };
            let turns = Turns::new(4);
            // frames of a coming cut on the engine now, the most at once, and the most frames at once
            let seen = Arc::new(Mutex::new((0usize, 0usize, 0usize, 0usize)));
            let clips: Vec<_> = (0..8)
                .map(|_| {
                    let ledger = Arc::new(Ledger::new(1 << 30));
                    let wanted = Wanted::new(Arc::default(), turns.clone(), ledger);
                    let (engine, shown) = (random(3) > 0, random(3) == 0);
                    {
                        let mut q = wanted.queue.lock().unwrap();
                        q.frames = (0..6).collect();
                        q.shown = shown;
                    }
                    let (wait, seen) = (random(3), seen.clone());
                    std::thread::spawn(move || {
                        for frame in 0..6 {
                            let turn = wanted.turns.take(&wanted, engine).unwrap();
                            assert_eq!(wanted.take(false), Some((frame, false)));
                            let coming = usize::from(engine && !shown);
                            {
                                let mut s = seen.lock().unwrap();
                                *s = (
                                    s.0 + coming,
                                    s.1.max(s.0 + coming),
                                    s.2 + 1,
                                    s.3.max(s.2 + 1),
                                );
                            }
                            std::thread::sleep(Duration::from_millis(wait));
                            {
                                let mut s = seen.lock().unwrap();
                                s.0 -= coming;
                                s.2 -= 1;
                            }
                            drop(turn);
                        }
                        engine && !shown
                    })
                })
                .collect();
            let any = clips.into_iter().any(|c| c.join().unwrap());
            let (_, coming, _, all) = *seen.lock().unwrap();
            assert_eq!(coming, usize::from(any), "seed {seed}");
            assert!(all <= 4, "seed {seed}: {all} at once");
        }
    }

    /// #1542: cuts waiting for the video engine get it in the order they come, whichever waited first, and as they stand
    /// when it comes free: some are put off, some come sooner, some clips are closed.
    #[test]
    fn the_soonest_cut_takes_the_video_engine_first() {
        for seed in 1..=60u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x % n
            };
            let rig = Rig::on_engine(5);
            let other = rig.other();
            other.queue.lock().unwrap().urgent = None;
            let busy = rig.turns.take(&other, true).unwrap();
            let start = Instant::now();
            let mut cuts = [None; 5];
            for step in 0..20 {
                let r = if step < 5 { step } else { random(5) as usize };
                cuts[r] = (random(8) > 0).then(|| start + Duration::from_millis(random(2000)));
                rig.readers[r].queue.lock().unwrap().cut = cuts[r];
                rig.want(r, step, Due::Coming);
                if random(3) == 0 && step >= 5 {
                    rig.settled([Due::Coming; 5].into_iter());
                }
            }
            rig.settled([Due::Coming; 5].into_iter());
            let closed = random(5) as usize;
            rig.readers[closed].stop();
            rig.settled([Due::Coming; 4].into_iter());
            // no clip that reads on
            other.stop();
            drop(busy);
            let got: Vec<_> = (0..4)
                .map(|_| rig.picks.recv_timeout(Duration::from_secs(20)).unwrap().0)
                .collect();
            assert!(!got.contains(&closed), "seed {seed}");
            assert!(
                got.iter().map(|&r| cuts[r]).is_sorted(),
                "seed {seed}: {got:?} of {cuts:?}"
            );
            assert!(
                rig.turns.state.lock().unwrap().cuts.is_empty(),
                "seed {seed}"
            );
        }
    }

    /// #1542: a clip reading a coming cut's frames hands each over between two turns, and a later cut's clip does not get
    /// the engine meanwhile. It does once the first has read them, or is closed.
    #[test]
    fn a_coming_cut_is_read_through_before_a_later_one() {
        for closed in [false, true] {
            let turns = Turns::new(4);
            let start = Instant::now();
            let clip = |after: u64| {
                let ledger = Arc::new(Ledger::new(1 << 30));
                let wanted = Wanted::new(Arc::default(), turns.clone(), ledger);
                let mut q = wanted.queue.lock().unwrap();
                q.frames = (0..4).collect();
                q.cut = Some(start + Duration::from_secs(after));
                drop(q);
                wanted
            };
            let (first, later) = (clip(1), clip(2));
            let turn = first.turns.take(&first, true).unwrap();
            let (tell, got) = channel();
            let worker = std::thread::spawn({
                let later = later.clone();
                move || {
                    let _turn = later.turns.take(&later, true).unwrap();
                    let _ = tell.send(());
                }
            });
            first.take(false);
            drop(turn);
            for _ in 1..4 {
                assert!(got.recv_timeout(Duration::from_millis(20)).is_err());
                if closed {
                    first.stop();
                    break;
                }
                let turn = first.turns.take(&first, true).unwrap();
                first.take(false);
                drop(turn);
            }
            assert!(got.recv_timeout(Duration::from_secs(20)).is_ok());
            worker.join().unwrap();
        }
    }

    /// A clip closed while its decoder waits for a turn ends at once: the drawing thread joins it.
    #[test]
    fn a_closed_clip_does_not_wait_for_its_turn() {
        let rig = Rig::new(1);
        let turns = rig.turns.clone();
        let other = rig.other();
        let busy = turns.take(&other, false).unwrap();
        rig.want(0, 0, Due::Coming);
        rig.settled([Due::Coming].into_iter());
        let (done, ended) = channel();
        std::thread::spawn(move || {
            drop(rig);
            let _ = done.send(());
        });
        assert!(ended.recv_timeout(Duration::from_secs(20)).is_ok());
        drop(busy);
    }
}
