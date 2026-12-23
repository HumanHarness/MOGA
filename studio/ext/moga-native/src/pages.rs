//! `<Html>` pages on the native preview: the engine draws no browser itself here, so each frame it draws names the
//! pages it wanted (`Session::handed`, engine/src/outside/handed.rs), and those are drawn by the server's page server
//! (`POST /api/pages`, server/pages.ts: `moga-gpu --pages`, CEF off screen) and handed back, as the engine page in a
//! web view has them drawn (runtime/engine-serve.ts `askPages`). The same pixels on every desktop, with a GPU or
//! without one: CEF paints them in software on Linux and Windows.
//!
//! Never waited for, as on the web: a frame is drawn with the page frames that have come, and drawn again when the
//! ones it lacked land. One ask is out at a time, on a thread of its own, so the render thread never blocks on the
//! server; playing, the pages are asked for ahead of the playhead ([`AHEAD`]), the first film frame lacking them
//! first, so a page is loaded and drawn before its first frame is due.
//!
//! What is shown and what is kept are apart. Any picture of the right size that is newer than the one shown is shown:
//! a page slower than the film is late but moves, and a page that fails takes nothing from the others. A frame is kept
//! only when every page of it came at its own time, with its own values, of the files the composition was loaded with
//! ([`Delivery::complete`]).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, TryRecvError, channel};
use std::time::{Duration, Instant};

use moga_gpu::memory::{Charge, Class, Ledger};
use moga_gpu::outside::handed::{Handed, Wanted};
use nsh_gpu::GpuWaker;
use serde_json::json;

/// How long the page server may take over the pages of one ask (ms): playing, about a frame's time, as the web's
/// engine page asks; resting, long enough for a page that is still loading to give its frame.
// sched: exempt a time the page server is given to draw, as the engine page gives it, not a resource held here
const PLAYING_BUDGET: u64 = 12;
// sched: exempt the same, resting
const RESTING_BUDGET: u64 = 120;

/// How many times a still frame asks again for pages that have not given its frame yet (a page still loading): then
/// it shows what came, as the web's engine page does.
const STILL_TRIES: u32 = 100;

/// How many film frames past the playhead pages are asked for, playing. A page's first answer takes the browser's
/// start and the page's load (650 ms on a Mac mini, 20 frames at 30 fps), so they start well before it is shown.
// sched: ahead via ledger
const AHEAD: i64 = 256;

/// How long the page server is left alone after an answer that did not come (it took too long, or the connection
/// broke): twice as long each time, and once these are spent it counts as failed.
// sched: exempt waits between asks, not a resource held here
const RETRIES: [Duration; 3] = [
    Duration::from_secs(1),
    Duration::from_secs(2),
    Duration::from_secs(4),
];

/// How long a composition that loads waits for the hashes of its pages' folders, all together: it is drawn without the
/// ones that take longer (a large video beside a page), and their pages' frames are not kept until a load finds them.
pub(crate) const FOLDERS_LIMIT: Duration = Duration::from_millis(500);

/// One page frame as the page server drew it: RGBA, straight alpha.
struct Page {
    version: Option<String>,
    key: String,
    frame: i64,
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

/// What an ask came back with.
enum Answer {
    /// the frames drawn, and the pages that could not be, with why (by key: `src#n`)
    Drawn {
        pages: Vec<Page>,
        errors: Vec<(String, String)>,
    },
    /// the page server cannot draw yet (the desktop's Chromium still downloading): asked again after a second
    Waiting,
    /// no answer came, for this reason: asked again after a while
    Late(String, Duration),
    /// the page server itself failed: no page is asked again until another composition loads
    Failed(String),
}

struct Demand {
    generation: u64,
    film: i64,
    idle: bool,
    persistent: bool,
    wanted: Vec<Wanted>,
    _charge: Charge,
}

struct Delivery {
    demand: Demand,
    pages: Vec<Page>,
    /// the pages that could not be drawn (by key)
    failed: Vec<String>,
}

impl Delivery {
    fn matches(&self, generation: u64, film: i64, wanted: &[Wanted]) -> bool {
        let d = &self.demand;
        generation == d.generation && film == d.film && same(&d.wanted, wanted)
    }

    /// every page came at its frame, or failed: asking again brings nothing more
    fn settled(&self) -> bool {
        self.demand
            .wanted
            .iter()
            .all(|w| self.failed.contains(&w.key) || self.pages.iter().any(|p| exact(p, w)))
    }

    /// what came at its frame is of the files the composition was loaded with
    fn versioned(&self) -> bool {
        self.demand.persistent
            && self.demand.wanted.iter().all(|w| {
                local(&w.src)
                    && self
                        .pages
                        .iter()
                        .filter(|p| exact(p, w))
                        .all(|p| p.version.is_some() && p.version.as_ref() == w.names.first())
            })
    }

    /// the film frame drawn with these may be kept
    fn complete(&self) -> bool {
        self.failed.is_empty() && !self.pages.is_empty() && self.settled() && self.versioned()
    }
}

fn same(requested: &[Wanted], wanted: &[Wanted]) -> bool {
    requested.len() == wanted.len()
        && requested.iter().zip(wanted).all(|(a, b)| {
            a.key == b.key
                && a.src == b.src
                && a.duration == b.duration
                && a.params == b.params
                && a.frame == b.frame
                && a.t == b.t
                && a.fps == b.fps
                && a.css == b.css
                && a.scale == b.scale
                && a.width == b.width
                && a.height == b.height
                && a.state == b.state
        })
}

fn exact(p: &Page, w: &Wanted) -> bool {
    p.key == w.key
        && p.frame >= 0
        && p.frame == w.frame
        && (p.width, p.height) == (w.width, w.height)
}

fn local(src: &str) -> bool {
    !src.is_empty()
        && !src.starts_with('/')
        && !src.contains([':', '?', '#', '\\'])
        && !src.split('/').any(|part| part == "..")
}

/// A cheap exclusion test for the common case. A nested clock, trim or
/// expression still goes through the engine's real layout for each sample.
#[derive(Default)]
pub(crate) struct Plan {
    ranges: Vec<std::ops::Range<i64>>,
    sources: Vec<String>,
}

impl Plan {
    pub(crate) fn new(comp: &moga_gpu::format::Comp) -> Self {
        use moga_gpu::format::{Kind, Node, Param, Value};
        fn visit(nodes: &[Node], plan: &mut Plan, nested: bool, fps: f64, end: i64) {
            for n in nodes {
                if n.kind == Kind::Html {
                    if let Some(Param::Fixed(Value::Str(src))) = n.props.get("src")
                        && local(src)
                    {
                        plan.sources.push(src.clone());
                    }
                    let span = match (nested, n.props.get("start"), n.props.get("duration")) {
                        (
                            false,
                            Some(Param::Fixed(Value::Num(start))),
                            Some(Param::Fixed(Value::Num(duration))),
                        ) => {
                            ((start * fps).floor() as i64).saturating_sub(1)
                                ..(((start + duration) * fps).ceil() as i64).saturating_add(1)
                        }
                        _ => 0..end,
                    };
                    plan.ranges.push(span);
                }
                visit(&n.children, plan, true, fps, end);
            }
        }
        let mut plan = Self::default();
        visit(&comp.nodes, &mut plan, false, comp.fps, comp.frames());
        plan.sources.sort();
        plan.sources.dedup();
        plan
    }

    pub(crate) fn empty(&self) -> bool {
        self.ranges.is_empty()
    }
    pub(crate) fn includes(&self, film: i64) -> bool {
        self.ranges.iter().any(|r| r.contains(&film))
    }
    pub(crate) fn sources(&self) -> &[String] {
        &self.sources
    }
    pub(crate) fn eligible(&self, jobs: &[moga_gpu::OutsideJob]) -> bool {
        !jobs.is_empty()
            && jobs
                .iter()
                .all(|j| self.sources.binary_search(&j.src).is_ok())
    }

    fn offset(&self, start: i64, at: i64, end: i64) -> Option<i64> {
        // Offset into [start, end), then [0, start). Skip gaps without waking the view.
        self.ranges
            .iter()
            .flat_map(|r| {
                let a = r.start.max(0).min(end);
                let b = r.end.max(0).min(end);
                [
                    (a.max(start) - start)..(b - start),
                    (end - start + a)..(end - start + b.min(start)),
                ]
            })
            .filter_map(|r| {
                let next = r.start.max(at);
                (next < r.end).then_some(next)
            })
            .min()
    }
}

/// The pages asked of the page server, a thread of its own asking.
pub(crate) struct Pages {
    asks: Sender<(String, Demand, u64)>,
    answers: Receiver<(Demand, Answer)>,
    /// an ask is out
    busy: bool,
    wake: Option<GpuWaker>,
    waiting: Option<std::sync::Arc<moga_gpu::memory::RoomWake>>,
    generation: u64,
    /// whole answers for film frames past the playhead, each holding its charge until it is shown or dropped
    ahead: BTreeMap<i64, Delivery>,
    /// film frames past the playhead whose layout has no page
    bare: HashSet<i64>,
    playhead: i64,
    /// the playhead jumped to the frame it is at: that frame was never asked for ahead
    landed: bool,
    /// answers in a row that lacked a page
    lacking: u32,
    /// the page server names no version for a page (it reads the network or the clock): none is asked for early
    live: bool,
    ready: Option<Delivery>,
    /// pictures of a film frame gone by, or of a page still on its way to one: shown until better ones come
    late: Option<Delivery>,
    /// the last film frame pictures were shown of
    newest: i64,
    /// film frames asked for in this generation that a page failed at: nothing more comes of asking again
    spent: HashSet<i64>,
    held: Option<Demand>,
    folders: HashMap<String, u128>,
    cursor: Option<(i64, i64)>,
    attempts: u32,
    /// why the page server failed, once it has: nothing more is asked of it
    failed: Option<String>,
    /// it did not answer, and is left alone until then
    resting: Option<Instant>,
    /// what the last ask ahead of the playhead took of the ledger
    ahead_bytes: u64,
    /// the still frame last asked for, and how many times
    still: (i64, u32),
    /// what was said to the Studio already (a page's src and its error), said once
    said: HashSet<String>,
}

impl Pages {
    pub(crate) fn new(waker: Option<GpuWaker>) -> Option<Self> {
        let (asks, asked) = channel::<(String, Demand, u64)>();
        let (answer, answers) = channel();
        let wake = waker.clone();
        // sched: exempt one thread that only waits on the page server's answers (its drawing is that process's, one
        // ask at a time), as the loader thread waits on the server's sources
        std::thread::Builder::new()
            .name("moga-stage pages".into())
            .spawn(move || {
                let mut late = 0;
                // the view is to be woken once the page server may be asked again
                let mut due: Option<Instant> = None;
                loop {
                    let next = match due {
                        Some(at) => {
                            match asked.recv_timeout(at.saturating_duration_since(Instant::now())) {
                                Err(RecvTimeoutError::Timeout) => {
                                    due = None;
                                    if let Some(waker) = &waker {
                                        waker.wake();
                                    }
                                    continue;
                                }
                                Err(RecvTimeoutError::Disconnected) => return,
                                Ok(next) => next,
                            }
                        }
                        None => match asked.recv() {
                            Ok(next) => next,
                            Err(_) => return,
                        },
                    };
                    due = None;
                    let (origin, wanted, budget) = next;
                    let got = again(ask(&origin, &wanted, budget), &mut late);
                    match &got {
                        Answer::Waiting => std::thread::sleep(Duration::from_secs(1)),
                        Answer::Late(_, rest) => due = Some(Instant::now() + *rest),
                        Answer::Drawn { .. } | Answer::Failed(_) => {}
                    }
                    if answer.send((wanted, got)).is_err() {
                        return;
                    }
                    if let Some(waker) = &waker {
                        waker.wake();
                    }
                }
            })
            .ok()?;
        Some(Self {
            asks,
            answers,
            busy: false,
            wake,
            waiting: None,
            generation: 0,
            ahead: BTreeMap::new(),
            bare: HashSet::new(),
            playhead: i64::MAX,
            landed: true,
            lacking: 0,
            live: false,
            ready: None,
            late: None,
            newest: i64::MIN,
            spent: HashSet::new(),
            held: None,
            folders: Default::default(),
            cursor: None,
            attempts: 0,
            failed: None,
            resting: None,
            ahead_bytes: 0,
            still: (i64::MIN, 0),
            said: HashSet::new(),
        })
    }

    /// Collect the latest delivery for layout validation. Report pages that could not be drawn
    /// (`unplayable`, as the engine page says it: studio/features/stage-page.ts `unplayable`).
    pub(crate) fn take(
        &mut self,
        playing: bool,
        events: &mut Vec<(&'static str, serde_json::Value)>,
    ) {
        loop {
            let (demand, got) = match self.answers.try_recv() {
                Ok(got) => got,
                Err(TryRecvError::Empty | TryRecvError::Disconnected) => return,
            };
            self.busy = false;
            if demand.generation != self.generation || (playing && demand.idle) {
                log::trace!(
                    "page discarded generation={} film={}",
                    demand.generation,
                    demand.film
                );
                continue;
            }
            match got {
                Answer::Drawn { pages, errors } => {
                    let delivery = Delivery {
                        demand,
                        pages,
                        failed: errors.iter().map(|(key, _)| key.clone()).collect(),
                    };
                    if !delivery.demand.idle {
                        if delivery.settled() && !delivery.failed.is_empty() {
                            self.spent.insert(delivery.demand.film);
                        }
                        self.ready = Some(delivery);
                    } else if delivery.complete() {
                        self.ready = Some(delivery);
                    } else {
                        // a frame that is not to be kept is not filled
                        self.attempts += 1;
                        if self.attempts >= STILL_TRIES || delivery.settled() {
                            self.advance();
                        }
                    }
                    for (key, error) in errors {
                        let src = key.split('#').next().unwrap_or_default().to_owned();
                        self.say(src, error, events);
                    }
                }
                Answer::Waiting => {}
                Answer::Late(error, rest) => {
                    log::warn!("stage: html pages: {error}; asked again in {rest:?}");
                    self.resting = Some(Instant::now() + rest);
                }
                Answer::Failed(error) => {
                    self.say(String::new(), error.clone(), events);
                    self.failed = Some(error);
                }
            }
        }
    }

    /// Moves to the film frame due now: what is behind it is dropped, and what came for it is made ready. True when
    /// an answer came that leaves another to ask for at once: the next frame, or the same one from a page that is
    /// still loading or drawing (it goes on only while it is asked, `Cef::pump`, for the ask's whole budget).
    pub(crate) fn follow(&mut self, film: i64, playing: bool) -> bool {
        if self.held.as_ref().is_some_and(|d| d.film != film) {
            self.held = None;
        }
        // a film played round again starts over without a seek
        if !playing || film < self.playhead {
            // what came for the frame it stops at is still to be shown
            if self.ready.is_none() {
                self.ready = self.ahead.remove(&film);
            }
            self.ahead.clear();
            self.bare.clear();
            self.landed = true;
            // the rest of them may have given their good pages back
            let shown =
                self.newest == film || self.ready.as_ref().is_some_and(|r| r.demand.film == film);
            self.spent.retain(|&f| !playing && f == film && shown);
            if film < self.playhead {
                self.newest = i64::MIN;
                self.late = None;
            }
        } else if film > self.playhead {
            self.landed = false;
        }
        self.playhead = film;
        if !playing {
            return false;
        }
        self.ahead.retain(|&f, _| f >= film);
        self.bare.retain(|&f| f >= film);
        let mut more = false;
        if let Some(answer) = self.ready.take()
            && !answer.demand.idle
        {
            let target = answer.demand.film;
            let settled = answer.settled();
            if settled {
                self.lacking = 0;
                self.live |= !answer.versioned();
                more = !self.live;
            } else {
                self.lacking = self.lacking.saturating_add(1);
                more = self.lacking < STILL_TRIES;
            }
            if settled && target > film && answer.versioned() {
                self.ahead.insert(target, answer);
            } else if settled && target >= film {
                self.ready = Some(answer);
            } else if target <= film + 1 && target >= self.newest && !answer.pages.is_empty() {
                self.late = Some(answer);
            }
        }
        // the clips come first: the farthest pages give their room back, asked for again once there is some. The
        // next frame's stays, as it is what the person is about to see.
        let ledger = Ledger::shared();
        while self
            .ahead
            .last_key_value()
            .is_some_and(|(&f, _)| f > film + 1)
            && !ledger.room_beside(Class::Ahead, 0)
        {
            if let Some((f, _)) = self.ahead.pop_last() {
                self.spent.remove(&f);
            }
        }
        if let Some(answer) = self.ahead.remove(&film) {
            self.ready = Some(answer);
        }
        more
    }

    /// The next film frame to ask pages for, playing: the first within [`AHEAD`] that has neither its pages nor a
    /// kept picture (`kept`). Pages no version names stay one frame ahead, as nothing says they are still right.
    pub(crate) fn upcoming(
        &mut self,
        plan: &Plan,
        ends: i64,
        persistent: bool,
        kept: impl Fn(i64) -> bool,
    ) -> Option<i64> {
        let film = self.playhead;
        let from = if self.landed { film } else { film + 1 };
        let window = if persistent && !self.live && !plan.sources.is_empty() {
            AHEAD
        } else {
            1
        };
        (from..ends.min(film + 1 + window))
            .find(|&f| {
                plan.includes(f)
                    && !self.bare.contains(&f)
                    && !self.spent.contains(&f)
                    && !self.has(f)
                    && !kept(f)
            })
            // full as it is, a layout would only be thrown away: the last ask's size says so without one
            .filter(|&f| f <= film + 1 || self.room_ahead(self.ahead_bytes))
    }

    /// Whether `bytes` more may be held for film frames past the next.
    fn room_ahead(&self, bytes: u64) -> bool {
        let ledger = Ledger::shared();
        let used: u64 = self.ahead.values().map(|r| r.demand._charge.bytes()).sum();
        ledger.room_beside(Class::Ahead, bytes)
            && used.saturating_add(bytes) <= ledger.budget() / moga_gpu::frame_cache::HEADROOM
    }

    fn has(&self, film: i64) -> bool {
        let shown = self.held.as_ref().is_some_and(|d| d.film == film);
        let came = |r: &Delivery| r.demand.film == film && r.settled();
        shown || self.ahead.contains_key(&film) || self.ready.as_ref().is_some_and(came)
    }

    /// Pictures came that the film frame shown was drawn without.
    pub(crate) fn arrived(&self, film: i64) -> bool {
        self.late.is_some()
            || self
                .ready
                .as_ref()
                .is_some_and(|r| !r.demand.idle && r.demand.film == film && !r.pages.is_empty())
    }

    /// The layout of film frame `film` has no page.
    pub(crate) fn bare(&mut self, film: i64) {
        self.bare.insert(film);
    }

    /// Bind a delivery to the actual layout before the renderer can upload any pixels.
    pub(crate) fn install(
        &mut self,
        handed: &mut Handed,
        film: i64,
        wanted: &[Wanted],
        idle: bool,
    ) -> bool {
        let generation = self.generation;
        if self.ready.as_ref().is_some_and(|r| r.demand.idle == idle)
            && let Some(r) = self.ready.take()
        {
            if r.matches(generation, film, wanted) {
                let complete = r.complete();
                for p in r.pages {
                    log::trace!(
                        "page film={film} generation={generation} key={} frame={} version={:?} idle={idle}",
                        p.key,
                        p.frame,
                        p.version
                    );
                    let at = wanted.iter().any(|w| exact(&p, w)).then_some(p.frame);
                    hand(handed, wanted, p, at);
                }
                if !idle {
                    self.newest = film;
                    self.late = None;
                    self.held = complete.then_some(r.demand);
                }
                return complete;
            }
            if !idle && r.demand.film >= self.newest && self.late.is_none() {
                self.late = Some(r);
            }
        }
        // Not of this frame, and never taken for it: a page's own time may be the same at both.
        if !idle
            && let Some(r) = self.late.take()
            && r.demand.generation == generation
        {
            self.newest = r.demand.film.min(film);
            for p in r.pages {
                hand(handed, wanted, p, None);
            }
            return false;
        }
        !idle
            && self.held.as_ref().is_some_and(|d| {
                d.film == film && d.generation == self.generation && same(&d.wanted, wanted)
            })
    }

    pub(crate) fn available(&self) -> bool {
        !self.busy
            && self.failed.is_none()
            && self.resting.is_none_or(|until| Instant::now() >= until)
    }

    pub(crate) fn want(
        &mut self,
        origin: &str,
        mut wanted: Vec<Wanted>,
        film: i64,
        playing: bool,
        idle: bool,
        persistent: bool,
    ) {
        if !self.available() || origin.is_empty() || wanted.is_empty() {
            return;
        }
        if !playing && !idle {
            if self.still.0 != film {
                self.still = (film, 0);
            }
            if self.still.1 >= STILL_TRIES || self.spent.contains(&film) {
                return;
            }
        }
        let ledger = Ledger::shared();
        let ahead = playing && film > self.playhead + 1;
        let class = if idle {
            Class::Later
        } else if ahead {
            Class::Ahead
        } else {
            Class::Now
        };
        let Some(bytes) = wanted.iter().try_fold(0u64, |sum, w| {
            sum.checked_add((w.width as u64 * w.height as u64).checked_mul(8)?)
        }) else {
            return;
        };
        // resting, a page larger than the budget waits below for the budget to grow
        if bytes == 0 || (bytes > ledger.budget() && (playing || idle)) {
            return;
        }
        if ahead {
            self.ahead_bytes = bytes;
            if !persistent || !self.room_ahead(bytes) {
                return;
            }
        }
        // A live request supersedes an idle reservation, including its wake.
        self.waiting = None;
        if !ledger.room_for(class, bytes) {
            if !playing && let Some(wake) = self.wake.clone() {
                self.waiting = Some(ledger.wake_for(class, bytes, move || wake.wake()));
            }
            return;
        }
        let persistent = persistent
            && wanted.iter_mut().all(|w| {
                if let Some(hash) = self.folders.get(&w.src) {
                    w.names = vec![preview_name(w, *hash)];
                    true
                } else {
                    false
                }
            });
        if idle && !persistent {
            return;
        }
        if !idle && !playing {
            self.still.1 += 1;
        }
        let demand = Demand {
            generation: self.generation,
            film,
            idle,
            persistent,
            wanted,
            _charge: ledger.charge(class, bytes),
        };
        let budget = if playing || idle {
            PLAYING_BUDGET
        } else {
            RESTING_BUDGET
        };
        self.busy = self.asks.send((origin.to_owned(), demand, budget)).is_ok();
    }

    pub(crate) fn idle_ready(&self) -> bool {
        self.available() && self.waiting.as_ref().is_none_or(|w| w.ready())
    }

    pub(crate) fn next(&mut self, plan: &Plan, film: i64, ends: i64) -> Option<i64> {
        if ends <= 0 || !self.idle_ready() {
            return None;
        }
        let (start, n) = self.cursor.get_or_insert((film, 0));
        *n = plan.offset(*start, *n, ends)?;
        Some((*start + *n) % ends)
    }

    pub(crate) fn advance(&mut self) {
        if let Some((_, n)) = &mut self.cursor {
            *n += 1;
        }
        self.attempts = 0;
    }

    /// Use precisely the versions that were included in the whole-frame key.
    pub(crate) fn bind(&mut self, folders: &HashMap<String, u128>) {
        self.cancel();
        self.folders.clone_from(folders);
    }

    pub(crate) fn cancel(&mut self) {
        self.waiting = None;
        self.generation = self.generation.wrapping_add(1);
        self.ahead.clear();
        self.bare.clear();
        self.playhead = i64::MAX;
        self.landed = true;
        self.lacking = 0;
        self.live = false;
        self.ready = None;
        self.late = None;
        self.newest = i64::MIN;
        self.spent.clear();
        self.held = None;
        self.cursor = None;
        self.attempts = 0;
        self.still = (i64::MIN, 0);
    }

    /// A composition loaded again: a page server that failed is asked again, and each failure is said again.
    pub(crate) fn reset(&mut self) {
        self.cancel();
        self.failed = None;
        self.resting = None;
        self.said.clear();
        self.still = (i64::MIN, 0);
    }

    fn say(
        &mut self,
        src: String,
        error: String,
        events: &mut Vec<(&'static str, serde_json::Value)>,
    ) {
        log::warn!(
            "stage: html {}: {error}",
            if src.is_empty() { "pages" } else { &src }
        );
        if self.said.insert(format!("{src}\n{error}")) {
            events.push((
                "unplayable",
                json!({ "src": src, "message": error, "html": true, "failed": true }),
            ));
        }
    }
}

/// A picture for `wanted`'s page of the same name and size, at its frame `at`, or (None) at one that is not the one
/// wanted.
fn hand(handed: &mut Handed, wanted: &[Wanted], p: Page, at: Option<i64>) {
    let shows = |w: &Wanted| w.key == p.key && (w.width, w.height) == (p.width, p.height);
    if wanted.iter().any(shows)
        && let Err(e) = handed.hand(&p.key, at.unwrap_or(-1), p.width, p.height, p.rgba)
    {
        log::warn!("stage: page {e}");
    }
}

/// An answer, with one that did not come counted: `late` in a row so far.
fn again(got: Answer, late: &mut usize) -> Answer {
    match got {
        Answer::Late(error, _) => match RETRIES.get(*late) {
            Some(rest) => {
                *late += 1;
                Answer::Late(error, *rest)
            }
            None => {
                *late = 0;
                Answer::Failed(error)
            }
        },
        got => {
            *late = 0;
            got
        }
    }
}

/// The hash of a page's folder, as the server has it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Folder {
    Hash(u128),
    /// it has none (no such page in the project), or did not say
    None,
    /// not in the time given: the server goes on, and has it for whoever asks later
    Later,
}

pub(crate) fn folder(origin: &str, src: &str, limit: Duration) -> Folder {
    let got = ureq::get(format!("{origin}/api/page-folder"))
        .query("src", src)
        .config()
        .timeout_global(Some(limit.max(Duration::from_millis(1))))
        .build()
        .call()
        .and_then(|mut r| r.body_mut().read_json::<serde_json::Value>());
    match got {
        Ok(hash) => hash["hash"]
            .as_str()
            .and_then(|h| u128::from_str_radix(h, 16).ok())
            .map_or(Folder::None, Folder::Hash),
        Err(ureq::Error::Timeout(_)) => Folder::Later,
        Err(_) => Folder::None,
    }
}

fn preview_name(w: &Wanted, folder: u128) -> String {
    moga_gpu::outside::preview_name(&w.preview_request(), folder)
}

/// The page server's frames for `wanted` (server/pages.ts): `[u32 LE n][n bytes JSON][u32 LE m][m bytes RGBA]`, the
/// JSON naming where in the bytes each page's frame is.
fn ask(origin: &str, demand: &Demand, budget: u64) -> Answer {
    let body = json!({
        "pages": demand.wanted,
        "decimals": demand.wanted.iter().map(Wanted::decimals).collect::<Vec<_>>(),
        "budget": budget, "sequence": demand.persistent,
        "generation": demand.generation, "film": demand.film, "idle": demand.idle
    });
    let bytes = match ureq::post(format!("{origin}/api/pages"))
        .config()
        .timeout_global(Some(moga_gpu::outside::PROMISE_LIMIT))
        .build()
        .send_json(body)
        .and_then(|mut r| {
            r.body_mut()
                .with_config()
                .limit(demand._charge.bytes().saturating_add(1024 * 1024))
                .read_to_vec()
        }) {
        Ok(bytes) => bytes,
        Err(e) => return Answer::Late(format!("the page server: {e}"), Duration::ZERO),
    };
    match parse(&bytes) {
        Ok(answer) => answer,
        Err(e) => Answer::Failed(format!("the page server's answer: {e}")),
    }
}

#[derive(serde::Deserialize)]
struct Head {
    error: Option<String>,
    waiting: Option<String>,
    #[serde(default)]
    pages: Vec<Placed>,
    #[serde(default)]
    errors: Vec<Failed>,
}

#[derive(serde::Deserialize)]
struct Placed {
    version: Option<String>,
    key: String,
    frame: i64,
    width: u32,
    height: u32,
    offset: usize,
    len: usize,
}

#[derive(serde::Deserialize)]
struct Failed {
    key: String,
    error: String,
}

/// An answer of the page server, read.
fn parse(bytes: &[u8]) -> Result<Answer, String> {
    let part = |at: usize| -> Result<(&[u8], usize), String> {
        let len = bytes
            .get(at..at + 4)
            .ok_or("cut short")?
            .try_into()
            .map(u32::from_le_bytes)
            .map_err(|_| "cut short")? as usize;
        let body = bytes.get(at + 4..at + 4 + len).ok_or("cut short")?;
        Ok((body, at + 4 + len))
    };
    let (json, next) = part(0)?;
    let head: Head = serde_json::from_slice(json).map_err(|e| e.to_string())?;
    if let Some(error) = head.error {
        return Ok(Answer::Failed(error));
    }
    if head.waiting.is_some() {
        return Ok(Answer::Waiting);
    }
    let (rgba, _) = part(next)?;
    let pages = head
        .pages
        .into_iter()
        .map(|p| {
            if p.width == 0
                || p.height == 0
                || (p.width as usize)
                    .checked_mul(p.height as usize)
                    .and_then(|n| n.checked_mul(4))
                    != Some(p.len)
            {
                return Err("bad page dimensions".into());
            }
            let px = rgba
                .get(p.offset..p.offset.checked_add(p.len).ok_or("bad page offset")?)
                .ok_or("a page past the bytes")?;
            Ok(Page {
                version: p.version,
                key: p.key,
                frame: p.frame,
                width: p.width,
                height: p.height,
                rgba: px.to_vec(),
            })
        })
        .collect::<Result<_, String>>()?;
    Ok(Answer::Drawn {
        pages,
        errors: head.errors.into_iter().map(|e| (e.key, e.error)).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn framed(head: serde_json::Value, bytes: &[u8]) -> Vec<u8> {
        let j = serde_json::to_vec(&head).unwrap();
        let mut out = (j.len() as u32).to_le_bytes().to_vec();
        out.extend(j);
        out.extend((bytes.len() as u32).to_le_bytes());
        out.extend(bytes);
        out
    }

    #[test]
    fn an_answer_names_where_each_page_frame_is() {
        let px: Vec<u8> = (0..24).collect();
        let bytes = framed(
            json!({ "pages": [
                { "key": "a.html#0", "frame": 3, "width": 1, "height": 2, "offset": 0, "len": 8 },
                { "key": "b.html#0", "frame": 4, "width": 2, "height": 2, "offset": 8, "len": 16 },
            ], "errors": [{ "key": "c.html#1", "error": "threw" }] }),
            &px,
        );
        let Ok(Answer::Drawn { pages, errors }) = parse(&bytes) else {
            panic!("drawn")
        };
        assert_eq!(pages.len(), 2);
        assert_eq!((pages[1].key.as_str(), pages[1].frame), ("b.html#0", 4));
        assert_eq!(pages[1].rgba, px[8..24]);
        assert_eq!(errors, vec![("c.html#1".to_owned(), "threw".to_owned())]);
    }

    #[test]
    fn a_server_waiting_or_failing_is_told_apart() {
        assert!(matches!(
            parse(&framed(json!({ "waiting": "downloading" }), &[])),
            Ok(Answer::Waiting)
        ));
        assert!(
            matches!(parse(&framed(json!({ "error": "no CEF" }), &[])), Ok(Answer::Failed(e)) if e == "no CEF")
        );
        assert!(parse(&[1, 0]).is_err());
        let past = framed(
            json!({ "pages": [{ "key": "a#0", "frame": 0, "width": 1, "height": 1, "offset": 4, "len": 4 }] }),
            &[0; 4],
        );
        assert!(parse(&past).is_err());
    }
    #[test]
    fn a_truncated_capture_is_not_a_transparent_page() {
        for (offset, len) in [(0, 0), (0, 3), (usize::MAX, 4)] {
            let bad = framed(
                json!({"pages":[{"key":"p#0","frame":0,"width":1,"height":1,"offset":offset,"len":len}]}),
                &[0; 4],
            );
            assert!(parse(&bad).is_err());
        }
        let clear = framed(
            json!({"pages":[{"key":"p#0","frame":0,"width":1,"height":1,"offset":0,"len":4}]}),
            &[0; 4],
        );
        assert!(parse(&clear).is_ok());
    }
    fn demand_pair(ledger: &std::sync::Arc<Ledger>) -> Delivery {
        let mut wanted: Vec<Wanted> = (0..2)
            .map(|i| {
                serde_json::from_value(json!({
                    "key":format!("media/a.html#{i}"),"src":"media/a.html","t":i as f64/30.0,
                    "fps":30,"frame":i,"css":[1,1],"width":1,"height":1,"scale":1,
                    "duration":2,"params":[],"owed":true,"state":{"mode":"preview","i":i}
                }))
                .unwrap()
            })
            .collect();
        for w in &mut wanted {
            w.names = vec![preview_name(w, 42)];
        }
        let pages = wanted
            .iter()
            .map(|w| Page {
                version: w.names.first().cloned(),
                key: w.key.clone(),
                frame: w.frame,
                width: 1,
                height: 1,
                rgba: vec![0; 4],
            })
            .collect();
        Delivery {
            pages,
            failed: vec![],
            demand: Demand {
                generation: 3,
                film: 90,
                persistent: true,
                idle: false,
                wanted,
                _charge: ledger.charge(Class::Now, 16),
            },
        }
    }

    #[test]
    fn an_interrupted_pair_is_discarded_before_the_next_pair_can_be_installed() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let (tx, rx) = channel();
        pages.answers = rx;
        pages.generation = 3;
        let mut handed = Handed::default();
        for (seek, playing, accept) in [
            (true, false, false),
            (false, true, false),
            (false, false, true),
        ] {
            let mut delivery = demand_pair(&ledger);
            delivery.demand.generation = pages.generation;
            delivery.demand.idle = true;
            let wanted = delivery.demand.wanted.clone();
            pages.busy = true;
            if seek {
                pages.cancel();
            }
            tx.send((
                delivery.demand,
                Answer::Drawn {
                    pages: delivery.pages,
                    errors: vec![],
                },
            ))
            .unwrap();
            pages.take(playing, &mut Vec::new());
            assert!(pages.available());
            assert_eq!(pages.ready.is_some(), accept);
            assert_eq!(pages.install(&mut handed, 90, &wanted, true), accept);
            assert_eq!(ledger.used(), 0);
        }
    }

    /// The pages of one run answered in order, as the page server would.
    fn answered(pages: &mut Pages, ledger: &std::sync::Arc<Ledger>, film: i64, now: i64) -> bool {
        let mut r = demand_pair(ledger);
        r.demand.film = film;
        r.demand.generation = pages.generation;
        pages.ready = Some(r);
        pages.follow(now, true)
    }

    fn run_of(range: std::ops::Range<i64>) -> Plan {
        Plan {
            ranges: std::iter::once(range).collect(),
            sources: vec!["media/a.html".into()],
        }
    }

    #[test]
    fn pages_are_ready_before_their_first_frame_and_dropped_on_a_seek() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let plan = run_of(90..95);
        pages.follow(2, true);
        assert_eq!(pages.upcoming(&plan, 100, false, |_| false), None);
        for n in 90..95 {
            assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(n));
            assert!(answered(&mut pages, &ledger, n, n - 88));
        }
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), None);
        let layout = demand_pair(&ledger).demand.wanted;
        for n in 90..93 {
            pages.follow(n, true);
            assert!(pages.arrived(n));
            assert!(pages.install(&mut Handed::default(), n, &layout, false));
        }
        assert_eq!(pages.ahead.len(), 2);
        pages.cancel();
        assert!(!pages.arrived(93));
        assert_eq!(ledger.used(), 0);
        // a jump into the run asks for the frame it lands on, while it is shown
        pages.follow(91, true);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(91));
        pages.follow(92, true);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(93));
        pages.cancel();
        pages.follow(91, true);
        assert!(answered(&mut pages, &ledger, 91, 91));
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(92));
    }

    #[test]
    fn a_page_a_picture_behind_is_asked_again_for_the_same_frame() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let plan = run_of(90..95);
        pages.follow(85, true);
        for n in 0..STILL_TRIES + 2 {
            assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(90));
            let mut r = demand_pair(&ledger);
            r.demand.film = 90;
            r.pages[1].frame = -1;
            r.pages[1].version = None;
            pages.ready = Some(r);
            // a page that never comes is asked once a film frame, not as fast as it answers
            assert_eq!(pages.follow(85, true), n + 1 < STILL_TRIES);
        }
        assert!(answered(&mut pages, &ledger, 90, 85));
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(91));
    }

    #[test]
    fn no_page_frame_is_passed_over() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let plan = run_of(90..95);
        pages.follow(80, true);
        for n in [90, 91, 92] {
            answered(&mut pages, &ledger, n, 80);
        }
        // the ledger took one back while the next was drawn
        pages.ahead.pop_last();
        answered(&mut pages, &ledger, 93, 80);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(92));
        // a kept picture given up again needs its page after all
        assert_eq!(pages.upcoming(&plan, 100, true, |f| f == 92), Some(94));
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(92));
        // a layout with no page is not asked for twice
        pages.bare(92);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(94));
        // played round again without a seek
        pages.follow(94, true);
        pages.follow(0, true);
        assert_eq!(ledger.used(), 0);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(90));
    }

    #[test]
    fn pages_with_no_version_are_kept_for_the_very_next_frame() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let plan = Plan {
            sources: vec![],
            ..run_of(90..95)
        };
        pages.follow(88, true);
        pages.follow(89, true);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), Some(90));
        let mut r = demand_pair(&ledger);
        r.demand.film = 90;
        r.demand.persistent = false;
        let layout = r.demand.wanted.clone();
        pages.generation = r.demand.generation;
        pages.ready = Some(r);
        // whole, but nothing says it may be kept: no other is asked for until the playhead moves
        assert!(!pages.follow(89, true));
        assert!(pages.live);
        assert_eq!(pages.upcoming(&plan, 100, true, |_| false), None);
        pages.follow(90, true);
        assert!(pages.arrived(90));
        let mut handed = Handed::default();
        assert!(!pages.install(&mut handed, 90, &layout, false));
        assert!(pages.ready.is_none());
        assert_eq!(ledger.used(), 0);
    }

    #[test]
    fn every_page_needs_its_own_time_version_and_generation() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut seed = 2385u64;
        let mut seen = [0; 12];
        for _ in 0..2048 {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            let action = ((seed >> 32) % 12) as usize;
            seen[action] += 1;
            let mut r = demand_pair(&ledger);
            let mut layout = r.demand.wanted.clone();
            let mut epoch = 3;
            let mut film = 90;
            match action {
                0 => r.pages.reverse(),
                1 => {
                    r.pages.pop();
                }
                2 => r.pages[1].frame = -1,
                3 => r.pages[1].version = Some(preview_name(&layout[1], 43)),
                4 => epoch += 1,
                5 => film += 1,
                6 => layout[1].state["mode"] = json!("export"),
                7 => layout[1].t += 0.00001,
                8 => r.pages[1].width = 2,
                9 => r.demand.persistent = false,
                10 => r.demand.wanted[0].src = "https://example.invalid".into(),
                _ => r.pages[0].version = None,
            }
            assert_eq!(
                r.matches(epoch, film, &layout) && r.complete(),
                action == 0,
                "action {action}"
            );
            drop(r);
            assert_eq!(ledger.used(), 0);
        }
        assert!(seen.into_iter().all(|n| n > 0));
    }

    #[test]
    fn seek_replaces_idle_work_and_close_releases_the_delivery() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let plan = Plan {
            ranges: std::iter::once(0..4).collect(),
            sources: vec![],
        };
        assert_eq!(pages.next(&plan, 2, 4), Some(2));
        for f in [3, 0, 1] {
            pages.advance();
            assert_eq!(pages.next(&plan, 2, 4), Some(f));
        }
        pages.advance();
        assert_eq!(pages.next(&plan, 2, 4), None);
        pages.ready = Some(demand_pair(&ledger));
        pages.cancel();
        assert_eq!(pages.next(&plan, 0, 4), Some(0));
        assert_eq!(ledger.used(), 0);
        pages.ready = Some(demand_pair(&ledger));
        drop(pages);
        assert_eq!(ledger.used(), 0);
    }
    #[test]
    fn a_short_page_does_not_schedule_the_entire_film() {
        let src = r#"export default <Composition id="film" width={640} height={360} fps={30} duration={60}>
        <Html id="title" src="pages/title.html" w={100} h={80} start={29} duration={2}/>
        <Html id="copy" src="pages/title.html" w={100} h={80} start={29} duration={2}/>
        </Composition>;"#;
        let comp = moga_gpu::format::compile(src).comp.unwrap();
        let plan = Plan::new(&comp);
        assert_eq!(plan.sources(), ["pages/title.html"]);
        let mut pages = Pages::new(None).unwrap();
        let mut visited = vec![];
        while let Some(f) = pages.next(&plan, 900, 1800) {
            visited.push(f);
            pages.advance();
        }
        assert_eq!(visited[0], 900);
        visited.sort_unstable();
        assert_eq!(visited, (869..931).collect::<Vec<_>>());
        for remote in [
            "https://example.invalid/a.html",
            "//example.invalid",
            "../a.html",
            "data:text/html,",
            "media/a.html?x=1",
        ] {
            assert!(!local(remote));
        }
    }

    #[test]
    fn pressure_wakes_once_and_a_seek_retires_the_waiter() {
        let ledger = std::sync::Arc::new(Ledger::new(16));
        let mut pages = Pages::new(None).unwrap();
        for cancel in [false, true, false] {
            let busy = ledger.charge(Class::Now, 16);
            let (tx, rx) = channel();
            pages.waiting = Some(ledger.wake_for(Class::Later, 8, move || {
                let _ = tx.send(());
            }));
            assert!(!pages.idle_ready());
            if cancel {
                pages.cancel();
            }
            drop(busy);
            assert_eq!(rx.try_recv().is_ok(), !cancel);
            assert!(pages.idle_ready());
            drop(ledger.charge(Class::Now, 8));
            assert!(rx.try_recv().is_err());
        }
        assert_eq!(ledger.used(), 0);
    }

    /// A page server the test answers for: what was asked of it, and where its answers go.
    struct Server {
        asked: Receiver<(String, Demand, u64)>,
        answer: Sender<(Demand, Answer)>,
    }

    fn served() -> (Pages, Server) {
        let mut pages = Pages::new(None).unwrap();
        let (asks, asked) = channel();
        let (answer, answers) = channel();
        pages.asks = asks;
        pages.answers = answers;
        pages.bind(&std::iter::once(("media/a.html".to_owned(), 42)).collect());
        (pages, Server { asked, answer })
    }

    impl Server {
        /// Answers the ask that is out: `at(i)` is what page `i` gives, Some(exact) for a picture and None for a
        /// failure.
        fn give(&self, demand: Demand, at: impl Fn(usize) -> Option<bool>) {
            let (mut pages, mut errors) = (vec![], vec![]);
            for (i, w) in demand.wanted.iter().enumerate() {
                let Some(exact) = at(i) else {
                    errors.push((w.key.clone(), "threw".to_owned()));
                    continue;
                };
                pages.push(Page {
                    version: exact.then(|| w.names.first().cloned()).flatten(),
                    key: w.key.clone(),
                    frame: if exact { w.frame } else { -1 },
                    width: w.width,
                    height: w.height,
                    rgba: vec![0; (w.width * w.height * 4) as usize],
                });
            }
            self.answer
                .send((demand, Answer::Drawn { pages, errors }))
                .unwrap();
        }
    }

    /// The layout of film frame `film`: `n` placements of one page, each at a time of its own.
    fn layout(film: i64, n: i64) -> Vec<Wanted> {
        (0..n)
            .map(|i| {
                let frame = film + 7 * i;
                serde_json::from_value(json!({
                    "key":format!("media/a.html#{i}"),"src":"media/a.html","t":frame as f64/30.0,
                    "fps":30,"frame":frame,"css":[1,1],"width":1,"height":1,"scale":1,
                    "duration":99,"params":[],"owed":true,"state":{"i":i}
                }))
                .unwrap()
            })
            .collect()
    }

    #[test]
    fn a_failed_page_leaves_the_others_shown_and_is_not_asked_again() {
        let (mut pages, server) = served();
        let two = layout(90, 2);
        pages.follow(90, false);
        pages.want("o", two.clone(), 90, false, false, true);
        let (_, demand, _) = server.asked.try_recv().unwrap();
        server.give(demand, |i| (i == 0).then_some(true));
        let mut events = vec![];
        pages.take(false, &mut events);
        assert_eq!(events.len(), 1, "said once: {events:?}");
        assert_eq!(events[0].1["src"], "media/a.html");
        pages.follow(90, false);
        assert!(pages.arrived(90), "the good page is shown");
        let mut handed = Handed::default();
        assert!(!pages.install(&mut handed, 90, &two, false), "nor kept");
        assert!(handed.has("media/a.html#0") && !handed.has("media/a.html#1"));
        // asked again it would only fail again, and be said again
        pages.want("o", two.clone(), 90, false, false, true);
        assert!(server.asked.try_recv().is_err());
        // the files changed, or the composition loaded again: it may draw now
        pages.reset();
        pages.follow(90, false);
        pages.want("o", two, 90, false, false, true);
        assert!(server.asked.try_recv().is_ok());
    }

    #[test]
    fn a_late_picture_is_shown_until_a_newer_one_and_never_kept() {
        let (mut pages, server) = served();
        let mut handed = Handed::default();
        pages.follow(90, true);
        pages.want("o", layout(90, 2), 90, true, false, true);
        let (_, demand, _) = server.asked.try_recv().unwrap();
        // one page is there, the other a picture behind, and by now the film is a frame on
        server.give(demand, |i| Some(i == 0));
        pages.take(true, &mut vec![]);
        pages.follow(91, true);
        assert!(pages.arrived(91));
        assert!(!pages.install(&mut handed, 91, &layout(91, 2), false));
        assert!(handed.has("media/a.html#0") && handed.has("media/a.html#1"));
        assert!(!pages.arrived(91), "shown once");
        // one of a frame before what is shown is not shown over it
        pages.want("o", layout(93, 2), 93, true, false, true);
        let (_, demand, _) = server.asked.try_recv().unwrap();
        pages.newest = 94;
        server.give(demand, |_| Some(false));
        pages.take(true, &mut vec![]);
        pages.follow(95, true);
        assert!(!pages.arrived(95));
    }

    #[test]
    fn a_page_server_that_does_not_answer_is_left_alone_longer_each_time_then_given_up() {
        let mut late = 0;
        for rest in RETRIES {
            let got = again(Answer::Late("lost".into(), Duration::ZERO), &mut late);
            assert!(matches!(got, Answer::Late(_, r) if r == rest));
        }
        // one that answers in between starts the count over
        let mut midway = 2;
        again(Answer::Waiting, &mut midway);
        assert_eq!(midway, 0);
        let got = again(Answer::Late("lost".into(), Duration::ZERO), &mut late);
        assert!(matches!(got, Answer::Failed(_)));

        let (mut pages, server) = served();
        let rest = Duration::from_millis(30);
        for got in [
            Answer::Late("lost".into(), rest),
            Answer::Failed("lost".into()),
        ] {
            pages.want("o", layout(90, 1), 90, false, false, true);
            let (_, demand, _) = server.asked.try_recv().unwrap();
            let gives_up = matches!(got, Answer::Failed(_));
            server.answer.send((demand, got)).unwrap();
            pages.take(false, &mut vec![]);
            assert!(!pages.available());
            std::thread::sleep(rest);
            assert_eq!(pages.available(), !gives_up);
        }
        pages.reset();
        assert!(pages.available());
        // a still frame whose page never comes is asked for a number of times, not for ever
        let mut asks = 0;
        for _ in 0..STILL_TRIES + 5 {
            pages.want("o", layout(90, 1), 90, false, false, true);
            if let Ok((_, demand, _)) = server.asked.try_recv() {
                asks += 1;
                server.give(demand, |_| Some(false));
                pages.take(false, &mut vec![]);
                pages.follow(90, false);
                pages.install(&mut Handed::default(), 90, &layout(90, 1), false);
            }
        }
        assert_eq!(asks, STILL_TRIES);
    }

    #[test]
    fn what_a_page_held_is_given_back_once_the_playhead_leaves_it() {
        let ledger = Ledger::shared();
        let before = ledger.used();
        let (mut pages, server) = served();
        for playing in [false, true] {
            pages.follow(90, playing);
            pages.want("o", layout(90, 2), 90, playing, false, true);
            assert_eq!(ledger.used() - before, 16);
            let (_, demand, _) = server.asked.try_recv().unwrap();
            server.give(demand, |_| Some(true));
            pages.take(playing, &mut vec![]);
            pages.follow(90, playing);
            assert!(pages.install(&mut Handed::default(), 90, &layout(90, 2), false));
            // the frame shown is not asked for again
            assert_eq!(ledger.used() - before, 16);
            pages.follow(120, playing);
            assert_eq!(ledger.used(), before, "playing {playing}");
        }
    }

    /// Any order of playing, stopping, seeking, edits, pages that come, come late or fail, and answers that never come:
    /// a film frame counts as whole only with every page of it, at its own time, asked for since the last edit; one a
    /// page failed at is not asked for again while it plays on; and nothing is held once the pages are let go.
    /// formal/page-cache/Sequence.tla models the same.
    #[test]
    fn random_playing_seeking_and_answers_never_take_a_frame_that_is_not_whole() {
        let ledger = Ledger::shared();
        let before = ledger.used();
        const ENDS: i64 = 40;
        let (mut wholes, mut lates, mut fails, mut drops) = (0, 0, 0, 0);
        for seed in 0..400u64 {
            let mut s = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
            let mut r = |n: u64| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                (s >> 20) % n
            };
            let (mut pages, server) = served();
            let plan = run_of(5..30);
            let mut out: Option<Demand> = None;
            let (mut film, mut playing) = (0i64, false);
            // the film frames answered with every page, by the generation they were asked in
            let mut came: HashSet<(i64, u64)> = HashSet::new();
            let mut failed: HashSet<i64> = HashSet::new();
            for step in 0..200 {
                match r(12) {
                    0 => {
                        film = r(ENDS as u64) as i64;
                        failed.clear();
                        // a jump, as the stage makes it
                        pages.cancel();
                    }
                    1 => {
                        playing = !playing;
                        failed.clear();
                    }
                    2 => {
                        failed.clear();
                        pages.bind(&std::iter::once(("media/a.html".to_owned(), 42)).collect());
                    }
                    3..=7 => {
                        if let Some(d) = out.take() {
                            let fate = r(8);
                            let (at, of) = (d.film, d.generation == pages.generation);
                            if !of {
                                drops += 1;
                            } else if fate > 2 {
                                came.insert((at, d.generation));
                            }
                            match fate {
                                0 => {
                                    fails += 1;
                                    if of && playing && at > film {
                                        failed.insert(at);
                                    }
                                    server.give(d, |i| (i == 0).then_some(true));
                                }
                                1 => {
                                    lates += 1;
                                    server.give(d, |i| Some(i == 0));
                                }
                                2 => server.answer.send((d, Answer::Waiting)).unwrap(),
                                _ => server.give(d, |_| Some(true)),
                            }
                        }
                    }
                    _ if playing => {
                        film += 1;
                        if film >= ENDS {
                            film = 0;
                            failed.clear();
                        }
                    }
                    _ => {}
                }
                // one draw of the stage
                pages.take(playing, &mut vec![]);
                pages.follow(film, playing);
                let on = plan.includes(film);
                let shown = layout(film, 2);
                let whole = on && pages.install(&mut Handed::default(), film, &shown, false);
                if whole {
                    wholes += 1;
                    assert!(
                        came.contains(&(film, pages.generation)),
                        "seed {seed} step {step}: film {film} taken for whole"
                    );
                }
                if pages.available() {
                    let ask = if playing {
                        pages.upcoming(&plan, ENDS, true, |_| false)
                    } else {
                        // a page shown whole is not owed
                        (on && !whole).then_some(film)
                    };
                    if let Some(f) = ask {
                        assert!(plan.includes(f) && f >= film, "seed {seed} step {step}");
                        assert!(
                            !(playing && f > film && failed.contains(&f)),
                            "seed {seed} step {step}: {f} asked again after it failed"
                        );
                        pages.want("o", layout(f, 2), f, playing, false, true);
                    }
                }
                if let Ok((_, demand, _)) = server.asked.try_recv() {
                    assert!(out.is_none(), "seed {seed} step {step}: two asks out");
                    out = Some(demand);
                }
            }
            drop(out);
            pages.cancel();
            pages.take(false, &mut vec![]);
            assert_eq!(ledger.used(), before, "seed {seed}");
        }
        assert!(
            wholes > 1000 && lates > 500 && fails > 500 && drops > 100,
            "{wholes} {lates} {fails} {drops}"
        );
    }
}
