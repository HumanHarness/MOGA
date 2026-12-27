//! `<Html>` pages on the native preview: the engine draws no browser itself here, so each frame it draws names the
//! pages it wanted (`Session::handed`, engine/src/outside/handed.rs), and those are drawn by the server's page server
//! (`POST /api/pages`, server/pages.ts: `moga-gpu --pages`, CEF off screen) and handed back, as the engine page in a
//! web view has them drawn (runtime/engine-serve.ts `askPages`). The same pixels on every desktop, with a GPU or
//! without one: CEF paints them in software on Linux and Windows.
//!
//! Never waited for, as on the web: a frame is drawn with the page frames that have come, and drawn again when the
//! ones it lacked land. One ask is out at a time, on a thread of its own, so the render thread never blocks on the
//! server; playing, the pages are asked for ahead of the playhead ([`AHEAD`]), so a page is loaded and drawn before
//! its first frame is due.
//!
//! Each page goes ahead on its own ([`Stream`]): playing, an ask names, for every page, the next film frames that lack
//! it ([`STEPS`]), and each comes as soon as it is drawn, so pages are drawn one frame after another and not one a draw
//! of the view. The page server passes over the frames a slow page would give when they are no longer on screen. A
//! page's placements go together, as they share a browser, which would step back and forth between two frames.
//!
//! What is shown and what is kept are apart. Any picture of the right size that is newer than the one shown is shown:
//! a page slower than the film is late but moves, and a page that fails takes nothing from the others. A frame is kept
//! only when every page of it came at its own time, with its own values, of the files the composition was loaded with
//! ([`Delivery::complete`]).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, TryRecvError, channel};
use std::time::{Duration, Instant};

use moga_gpu::memory::{Charge, Class, Ledger};
use moga_gpu::outside::handed::{Handed, Wanted};
use nsh_gpu::GpuWaker;
use serde_json::json;

/// How long the page server may take over one frame of each page (ms): playing, about a frame's time, as the web's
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

/// How many film frames of a page one ask names, playing. One a draw of the view gave a page no more frames than the
/// film has, however quick it is: it never got ahead again after a slow one. An ask lasts half as long as these are
/// shown for, so a page that is through with its own is asked for more while it still has some.
// sched: ahead via ledger
const STEPS: usize = 8;

/// How long pages that need nothing drawn go unasked, playing. The page server ends its browser after 30 s without an
/// ask (server/pages.ts `PAGE_IDLE_MS`), and a film played from its kept frames asks for none: an edit made then waited
/// for a browser to start and its pages to load.
const WARM: Duration = Duration::from_secs(15);

/// How long an ask waits for its answer. The server gives a page process that says nothing up before this
/// (server/pages.ts `ANSWER_MS`): this is for a server that does not answer either.
const ANSWERED: Duration = Duration::from_secs(90);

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
    /// the page server itself failed (it stopped, did not answer, Chromium did not download): asked again after a wait
    Failed(String),
}

/// One ask, as the thread that asks takes it.
struct Asked {
    origin: String,
    demands: Vec<Demand>,
    budget: u64,
    /// how many times in a row the page server failed before it
    failures: u32,
    /// several film frames of each page, answered one by one: for how long each demand's is still on screen (ms)
    gone: Option<Vec<f64>>,
    /// set when nothing more of such an ask is wanted
    stop: Arc<AtomicBool>,
}

/// What came of an ask, or (`more`) of a part of it.
struct Told {
    demands: Vec<Demand>,
    answer: Answer,
    alone: Option<Alone>,
    /// the ask goes on: more of its frames may come
    more: bool,
    /// the film frames of the same page passed over before this one
    passed: Vec<i64>,
}

/// A page server that failed: how many times in a row, and until when it is left alone. The thread that asks sets it
/// and wakes the view by it, so the woken view is never too early to ask.
#[derive(Clone, Copy)]
struct Alone {
    times: u32,
    until: Instant,
}

/// How long the page server is left alone after failing `times` in a row: a second, twice as long each time, a minute
/// at most. A page process that ends is started again by the next ask, and a download that failed is tried again.
fn left_alone(times: u32) -> Duration {
    Duration::from_secs(1 << times.saturating_sub(1).min(6)).min(Duration::from_secs(60))
}

/// What is asked of one page: its placements in one film frame.
struct Demand {
    generation: u64,
    film: i64,
    idle: bool,
    persistent: bool,
    /// asked for only so that the page stays open ([`Pages::keep_warm`]): its pictures are not used
    warming: bool,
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

    /// Pictures shown before their film frame are worse than the ones before them: those at their frame wait for it.
    fn early(mut self) -> Self {
        let wanted = &self.demand.wanted;
        self.pages.retain(|p| !wanted.iter().any(|w| exact(p, w)));
        self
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

    /// Whether the pages of `wanted` are the project's own, named by its composition.
    pub(crate) fn holds(&self, wanted: &[Wanted]) -> bool {
        wanted
            .iter()
            .all(|w| self.sources.binary_search(&w.src).is_ok())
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

/// A layout's pages, each with its placements, in the layout's order.
fn by_page(wanted: &[Wanted]) -> Vec<(&str, Vec<Wanted>)> {
    let mut out: Vec<(&str, Vec<Wanted>)> = vec![];
    for w in wanted {
        match out.iter_mut().find(|(src, _)| *src == w.src) {
            Some((_, of)) => of.push(w.clone()),
            None => out.push((&w.src, vec![w.clone()])),
        }
    }
    out
}

/// One page's answers.
struct Stream {
    /// whole answers for film frames past the playhead, each holding its charge until it is shown or dropped
    ahead: BTreeMap<i64, Delivery>,
    /// answers in a row that lacked a placement
    lacking: u32,
    /// the page server names no version for it (it reads the network or the clock): it is not asked for early
    live: bool,
    /// what came since the last draw, playing
    came: Vec<Delivery>,
    ready: Option<Delivery>,
    /// pictures of a film frame gone by, or of a page still on its way to one: shown until better ones come
    late: Option<Delivery>,
    /// the last film frame pictures were shown of
    newest: i64,
    /// film frames asked for in this generation that it failed at: nothing more comes of asking again
    spent: HashSet<i64>,
    held: Option<Demand>,
}

impl Default for Stream {
    fn default() -> Self {
        Self {
            ahead: BTreeMap::new(),
            lacking: 0,
            live: false,
            came: vec![],
            ready: None,
            late: None,
            newest: i64::MIN,
            spent: HashSet::new(),
            held: None,
        }
    }
}

impl Stream {
    /// [`Pages::follow`], for one page: `back` when the playhead is not further on than it was.
    fn follow(&mut self, film: i64, playing: bool, back: bool) -> bool {
        if self.held.as_ref().is_some_and(|d| d.film != film) {
            self.held = None;
        }
        let mut came = std::mem::take(&mut self.came);
        // a film played round again starts over without a seek
        if !playing || back {
            // what came for the frame it stops at is still to be shown
            let here = |r: &Delivery| !r.demand.idle && r.demand.film == film;
            for answer in came.drain(..).chain(self.ahead.remove(&film)) {
                // one to fill with waits until the frame shown is kept, so it never keeps that frame's own out
                let stays = |r: &Delivery| here(r) || r.demand.idle && !here(&answer);
                if !self.ready.as_ref().is_some_and(stays) {
                    self.ready = Some(answer);
                }
            }
            self.ahead.clear();
            // the rest of them may have given their good pages back
            let shown =
                self.newest == film || self.ready.as_ref().is_some_and(|r| r.demand.film == film);
            self.spent.retain(|&f| !playing && f == film && shown);
            if back {
                self.newest = i64::MIN;
                self.late = None;
            }
        }
        if !playing {
            return false;
        }
        self.ahead.retain(|&f, _| f >= film);
        let mut more = false;
        for answer in self.ready.take().into_iter().chain(came) {
            if answer.demand.idle {
                continue;
            }
            let target = answer.demand.film;
            let settled = answer.settled();
            if settled {
                self.lacking = 0;
                self.live |= !answer.versioned();
                more |= !self.live;
            } else {
                self.lacking = self.lacking.saturating_add(1);
                more |= self.lacking < STILL_TRIES;
            }
            if settled && target > film && answer.versioned() {
                self.ahead.insert(target, answer);
            } else if settled && target >= film {
                if (self.ready.as_ref()).is_none_or(|r| r.demand.film >= target) {
                    self.ready = Some(answer);
                }
            } else if target <= film + 1 && target >= self.newest {
                let answer = if target > film {
                    answer.early()
                } else {
                    answer
                };
                let newer = (self.late.as_ref()).is_none_or(|l| l.demand.film <= target);
                if !answer.pages.is_empty() && newer {
                    self.late = Some(answer);
                }
            }
        }
        more
    }

    fn has(&self, film: i64) -> bool {
        let shown = self.held.as_ref().is_some_and(|d| d.film == film);
        let came = |r: &Delivery| r.demand.film == film && r.settled();
        shown || self.ahead.contains_key(&film) || self.ready.as_ref().is_some_and(came)
    }

    /// Pictures came that the film frame shown was drawn without.
    fn arrived(&self, film: i64) -> bool {
        self.late.is_some()
            || self
                .ready
                .as_ref()
                .is_some_and(|r| !r.demand.idle && r.demand.film == film && !r.pages.is_empty())
    }

    /// [`Pages::install`], for one page's placements.
    fn install(
        &mut self,
        generation: u64,
        handed: &mut Handed,
        film: i64,
        wanted: &[Wanted],
        idle: bool,
    ) -> bool {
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
                d.film == film && d.generation == generation && same(&d.wanted, wanted)
            })
    }
}

/// What is next to do for the pages ahead of the playhead ([`Pages::upcoming`]).
#[derive(Debug, Default)]
pub(crate) struct Upcoming {
    /// the pages to ask for, each its placements in a film frame that lacks it, the frames of a page in order
    pub(crate) asks: Vec<(i64, Vec<Wanted>)>,
    /// the film frame whose layout ([`Pages::laid`]) would say more
    pub(crate) layout: Option<i64>,
}

/// The pages asked of the page server, a thread of its own asking.
pub(crate) struct Pages {
    asks: Sender<Asked>,
    answers: Receiver<Told>,
    /// an ask is out
    busy: bool,
    /// ends the last ask, if it is of several film frames
    stop: Arc<AtomicBool>,
    wake: Option<GpuWaker>,
    waiting: Option<std::sync::Arc<moga_gpu::memory::RoomWake>>,
    generation: u64,
    /// each page's answers, by its source
    streams: BTreeMap<String, Stream>,
    /// the pages of the film frames past the playhead, laid out once
    layouts: BTreeMap<i64, Vec<Wanted>>,
    playhead: i64,
    /// the playhead jumped to the frame it is at: that frame was never asked for ahead
    landed: bool,
    folders: HashMap<String, u128>,
    cursor: Option<(i64, i64)>,
    attempts: u32,
    failed: Option<Alone>,
    /// what counts the memory the pages hold: the process's
    ledger: std::sync::Arc<Ledger>,
    /// what a film frame of the last ask ahead of the playhead took of the ledger
    ahead_bytes: u64,
    /// the still frame last asked for, and how many times
    still: (i64, u32),
    /// when the page server last gave what it was asked
    warm: Option<Instant>,
    /// the pages it is asked for to stay open, until it gives them, and how many times
    warming: Option<(Vec<Wanted>, u32)>,
    /// what was said to the Studio already (a page's src and its error), said once
    said: HashSet<(String, String)>,
    /// the pages that failed before the last load and have not since: one that draws now is said to (`playable`)
    lost: HashSet<String>,
}

impl Pages {
    pub(crate) fn new(waker: Option<GpuWaker>) -> Option<Self> {
        let (asks, asked) = channel::<Asked>();
        let (answer, answers) = channel();
        let wake = waker.clone();
        // sched: exempt one thread that only waits on the page server's answers (its drawing is that process's, one
        // ask at a time), as the loader thread waits on the server's sources
        std::thread::Builder::new()
            .name("moga-stage pages".into())
            .spawn(move || {
                let mut next = asked.recv().ok();
                while let Some(one) = next {
                    let mut one = one;
                    let got = ask(&mut one, &mut |told| {
                        let heard = answer.send(told).is_ok();
                        if let Some(waker) = &waker {
                            waker.wake();
                        }
                        heard
                    });
                    let alone = matches!(got, Answer::Failed(_)).then(|| {
                        let times = one.failures + 1;
                        let until = Instant::now() + left_alone(times);
                        Alone { times, until }
                    });
                    if matches!(got, Answer::Waiting) {
                        std::thread::sleep(Duration::from_secs(1));
                    }
                    let told = Told {
                        demands: one.demands,
                        answer: got,
                        alone,
                        more: false,
                        passed: vec![],
                    };
                    if answer.send(told).is_err() {
                        return;
                    }
                    if let Some(waker) = &waker {
                        waker.wake();
                    }
                    // a view at rest draws nothing by itself: woken once more when the server may be asked again
                    next = if let Some(Alone { until, .. }) = alone {
                        match asked.recv_timeout(until.saturating_duration_since(Instant::now())) {
                            Ok(ask) => Some(ask),
                            Err(RecvTimeoutError::Disconnected) => None,
                            Err(RecvTimeoutError::Timeout) => {
                                if let Some(waker) = &waker {
                                    waker.wake();
                                }
                                asked.recv().ok()
                            }
                        }
                    } else {
                        asked.recv().ok()
                    };
                }
            })
            .ok()?;
        Some(Self {
            asks,
            answers,
            busy: false,
            stop: Default::default(),
            wake,
            waiting: None,
            generation: 0,
            streams: BTreeMap::new(),
            layouts: BTreeMap::new(),
            playhead: i64::MAX,
            landed: true,
            folders: Default::default(),
            cursor: None,
            attempts: 0,
            failed: None,
            ledger: Ledger::shared(),
            ahead_bytes: 0,
            still: (i64::MIN, 0),
            warm: None,
            warming: None,
            said: HashSet::new(),
            lost: HashSet::new(),
        })
    }

    /// Collect the latest delivery for layout validation. Report pages that could not be drawn
    /// (`unplayable`, as the engine page says it: studio/features/stage-page.ts `unplayable`), and those drawn after all
    /// (`playable`).
    pub(crate) fn take(
        &mut self,
        playing: bool,
        events: &mut Vec<(&'static str, serde_json::Value)>,
    ) {
        loop {
            let Told {
                demands,
                answer: got,
                alone,
                more,
                passed,
            } = match self.answers.try_recv() {
                Ok(told) => told,
                Err(TryRecvError::Empty | TryRecvError::Disconnected) => return,
            };
            self.busy = more;
            self.failed = alone;
            if demands.iter().any(|d| d.warming) {
                self.warmed(&demands, &got);
                continue;
            }
            if matches!(got, Answer::Drawn { .. }) {
                self.warm = Some(Instant::now());
            }
            let idle = demands.iter().any(|d| d.idle);
            if demands.iter().any(|d| d.generation != self.generation) || (playing && idle) {
                log::trace!("page answers discarded, asked for in another generation or at rest");
                continue;
            }
            match got {
                Answer::Drawn { mut pages, errors } => {
                    self.mended(&pages, &errors, events);
                    let deliveries: Vec<Delivery> = demands
                        .into_iter()
                        .map(|demand| {
                            let own = |key: &str| demand.wanted.iter().any(|w| w.key == key);
                            let (mine, others) = std::mem::take(&mut pages)
                                .into_iter()
                                .partition(|p: &Page| own(&p.key));
                            pages = others;
                            let failed = errors.iter().map(|(key, _)| key.clone());
                            Delivery {
                                failed: failed.filter(|key| own(key)).collect(),
                                pages: mine,
                                demand,
                            }
                        })
                        .collect();
                    // a frame that is not to be kept is not filled
                    if idle && !deliveries.iter().all(Delivery::complete) {
                        self.attempts += 1;
                        if self.attempts >= STILL_TRIES || deliveries.iter().all(Delivery::settled)
                        {
                            self.advance();
                        }
                    } else {
                        for delivery in deliveries {
                            let Some(first) = delivery.demand.wanted.first() else {
                                continue;
                            };
                            let stream = self.streams.entry(first.src.clone()).or_default();
                            if !idle && delivery.settled() && !delivery.failed.is_empty() {
                                stream.spent.insert(delivery.demand.film);
                            }
                            // the page is past them: asked for them again, it would go back
                            stream.spent.extend(&passed);
                            if idle {
                                stream.ready = Some(delivery);
                            } else {
                                stream.came.push(delivery);
                            }
                        }
                    }
                    for (key, error) in errors {
                        let src = key.split('#').next().unwrap_or_default().to_owned();
                        self.say(src, error, events);
                    }
                }
                // a download takes as long as it takes: it is not one of the still frame's tries
                Answer::Waiting => {
                    self.still.1 = self.still.1.saturating_sub(1);
                }
                Answer::Failed(error) => {
                    self.still.1 = self.still.1.saturating_sub(1);
                    self.say(String::new(), error, events);
                }
            }
        }
    }

    /// Moves to the film frame due now: what is behind it is dropped, and what came for it is made ready. True when
    /// an answer came that leaves another to ask for at once: the next frame, or the same one from a page that is
    /// still loading or drawing (it goes on only while it is asked, `Cef::pump`, for the ask's whole budget).
    pub(crate) fn follow(&mut self, film: i64, playing: bool) -> bool {
        let back = film < self.playhead;
        if !playing || back {
            self.layouts.clear();
            self.landed = true;
        } else if film > self.playhead {
            self.landed = false;
        }
        if !playing || back {
            self.stop.store(true, Ordering::Relaxed);
        }
        self.playhead = film;
        self.layouts.retain(|&f, _| f >= film);
        let mut more = false;
        for stream in self.streams.values_mut() {
            more |= stream.follow(film, playing, back);
        }
        if !playing {
            return false;
        }
        // the clips come first: the farthest pages give their room back, asked for again once there is some. The
        // next frame's stays, as it is what the person is about to see.
        let ledger = self.ledger.clone();
        while !ledger.room_beside(Class::Ahead, 0) {
            let last = |s: &Stream| s.ahead.last_key_value().map(|(&f, _)| f);
            let Some(far) = (self.streams.values_mut())
                .filter(|s| last(s).is_some_and(|f| f > film + 1))
                .max_by_key(|s| last(s))
            else {
                break;
            };
            if let Some((f, _)) = far.ahead.pop_last() {
                far.spent.remove(&f);
            }
        }
        for stream in self.streams.values_mut() {
            if let Some(answer) = stream.ahead.remove(&film) {
                stream.ready = Some(answer);
            }
        }
        more
    }

    /// The pages to ask for, playing: each at the first [`STEPS`] film frames within [`AHEAD`] that have neither its
    /// pictures nor a kept picture of the whole (`kept`). A page no version names stays one frame ahead, as nothing says its pictures
    /// are still right. What a film frame holds is known once it is laid out ([`Pages::laid`]).
    pub(crate) fn upcoming(
        &self,
        plan: &Plan,
        ends: i64,
        persistent: bool,
        kept: impl Fn(i64) -> bool,
    ) -> Upcoming {
        let film = self.playhead;
        let from = if self.landed { film } else { film + 1 };
        let window = if persistent && !plan.sources.is_empty() {
            AHEAD
        } else {
            1
        };
        let mut next = Upcoming::default();
        let mut found: HashMap<&str, usize> = HashMap::new();
        let through = |found: &HashMap<&str, usize>, src: &str| {
            found.get(src).is_some_and(|&n| n >= STEPS)
                || self.streams.get(src).is_some_and(|s| s.live)
        };
        let mut bytes = 0u64;
        for f in from..ends.min(film + 1 + window) {
            let ahead = f > film + 1;
            // each page has its frames: a later one says nothing more
            if ahead && plan.sources.iter().all(|src| through(&found, src)) {
                break;
            }
            if !plan.includes(f) || kept(f) {
                continue;
            }
            let Some(layout) = self.layouts.get(&f) else {
                // full as it is, a layout would only be thrown away: the last ask's size says so without one
                if !ahead || self.room_ahead(bytes.saturating_add(self.ahead_bytes)) {
                    next.layout = Some(f);
                }
                break;
            };
            for (src, wanted) in by_page(layout) {
                let stream = self.streams.get(src);
                if (ahead && through(&found, src))
                    || stream.is_some_and(|s| s.has(f) || s.spent.contains(&f))
                {
                    continue;
                }
                let size = size_of(&wanted).unwrap_or(u64::MAX);
                if ahead && !self.room_ahead(bytes.saturating_add(size)) {
                    return next;
                }
                bytes = bytes.saturating_add(size);
                if let Some(w) = layout.iter().find(|w| w.src == src) {
                    *found.entry(&w.src).or_default() += 1;
                }
                next.asks.push((f, wanted));
            }
        }
        next
    }

    /// The pages of film frame `film`, as it will be drawn.
    pub(crate) fn laid(&mut self, film: i64, wanted: Vec<Wanted>) {
        self.layouts.insert(film, wanted);
    }

    /// Whether `bytes` more may be held for film frames past the next.
    fn room_ahead(&self, bytes: u64) -> bool {
        let ledger = self.ledger.clone();
        let used: u64 = (self.streams.values())
            .flat_map(|s| s.ahead.values())
            .map(|r| r.demand._charge.bytes())
            .sum();
        ledger.room_beside(Class::Ahead, bytes)
            && used.saturating_add(bytes) <= ledger.budget() / moga_gpu::frame_cache::HEADROOM
    }

    /// Pictures came that the film frame shown was drawn without.
    pub(crate) fn arrived(&self, film: i64) -> bool {
        self.streams.values().any(|s| s.arrived(film))
    }

    /// Bind a delivery to the actual layout before the renderer can upload any pixels.
    pub(crate) fn install(
        &mut self,
        handed: &mut Handed,
        film: i64,
        wanted: &[Wanted],
        idle: bool,
    ) -> bool {
        if !idle {
            // a page this frame does not show has nowhere to show what came late
            for (src, stream) in &mut self.streams {
                if !wanted.iter().any(|w| w.src == *src) {
                    stream.late = None;
                }
            }
        }
        let mut whole = true;
        for (src, own) in by_page(wanted) {
            whole &= (self.streams.get_mut(src))
                .is_some_and(|s| s.install(self.generation, handed, film, &own, idle));
        }
        whole
    }

    pub(crate) fn available(&self) -> bool {
        !self.busy && self.failed.is_none_or(|a| Instant::now() >= a.until)
    }

    /// An ask is out: the next one's film frames may be laid out meanwhile.
    pub(crate) fn busy(&self) -> bool {
        self.busy
    }

    /// Asks for the pages of one film frame, at rest: the frame shown, or (`idle`) one to fill the cache with.
    pub(crate) fn want(
        &mut self,
        origin: &str,
        wanted: Vec<Wanted>,
        film: i64,
        idle: bool,
        persistent: bool,
    ) {
        if !self.available() || origin.is_empty() || wanted.is_empty() {
            return;
        }
        let ledger = self.ledger.clone();
        let class = if idle { Class::Later } else { Class::Now };
        if !idle {
            if self.still.0 != film {
                self.still = (film, 0);
            }
            if self.still.1 >= STILL_TRIES {
                return;
            }
        }
        let spent = |src: &str| {
            let stream = self.streams.get(src);
            !idle && stream.is_some_and(|s| s.spent.contains(&film))
        };
        let pages: Vec<_> = (by_page(&wanted).into_iter())
            .filter(|(src, _)| !spent(src))
            .map(|(_, own)| (film, own))
            .collect();
        let Some(bytes) = size_of(pages.iter().flat_map(|(_, own)| own)) else {
            return;
        };
        // resting, a page larger than the budget waits below for the budget to grow
        if bytes == 0 || (bytes > ledger.budget() && idle) {
            return;
        }
        // A live request supersedes an idle reservation, including its wake.
        self.waiting = None;
        if !ledger.room_for(class, bytes) {
            if let Some(wake) = self.wake.clone() {
                self.waiting = Some(ledger.wake_for(class, bytes, move || wake.wake()));
            }
            return;
        }
        let demands: Vec<_> = pages
            .into_iter()
            .map(|(film, own)| self.demand(film, own, class, idle, persistent))
            .collect();
        if idle && demands.iter().any(|d| !d.persistent) {
            return;
        }
        if !idle {
            self.still.1 += 1;
        }
        let budget = if idle { PLAYING_BUDGET } else { RESTING_BUDGET };
        self.send(origin, demands, budget, None);
    }

    /// Asks for the pages of [`Pages::upcoming`], playing: the film is `at` this frame (and a part of it) now, `fps`
    /// of them a second. `persistent`: whether a page's pictures may be kept.
    pub(crate) fn want_ahead(
        &mut self,
        origin: &str,
        asks: Vec<(i64, Vec<Wanted>)>,
        (at, fps): (f64, f64),
        persistent: impl Fn(&[Wanted]) -> bool,
    ) {
        if !self.available() || origin.is_empty() {
            return;
        }
        self.waiting = None;
        let ledger = self.ledger.clone();
        let (mut demands, mut gone) = (vec![], vec![]);
        let (mut bytes_asked, mut films) = (0, HashSet::new());
        for (film, wanted) in asks {
            let ahead = film > self.playhead + 1;
            let class = if ahead { Class::Ahead } else { Class::Now };
            let persistent = persistent(&wanted);
            let Some(bytes) = size_of(&wanted).filter(|&b| b > 0 && b <= ledger.budget()) else {
                continue;
            };
            bytes_asked += bytes;
            films.insert(film);
            if ledger.room_for(class, bytes) && (persistent || !ahead) {
                demands.push(self.demand(film, wanted, class, false, persistent));
                gone.push((film as f64 + 1.0 - at) * 1000.0 / fps);
            }
        }
        self.ahead_bytes = bytes_asked / films.len().max(1) as u64;
        if !demands.is_empty() {
            let budget = (STEPS as f64 / 2.0 * 1000.0 / fps) as u64;
            self.send(origin, demands, budget.max(PLAYING_BUDGET), Some(gone));
        }
    }

    /// Playing a film that asks for no page, as its frames are kept: its pages (`layout`, of the frame shown) are asked
    /// for now and then all the same, so an edit finds them open.
    pub(crate) fn keep_warm(&mut self, origin: &str, layout: impl FnOnce() -> Vec<Wanted>) {
        if !self.available() || origin.is_empty() {
            return;
        }
        if self.warming.is_none() {
            if self.warm.is_some_and(|at| at.elapsed() < WARM) {
                return;
            }
            self.warming = Some((layout(), 0));
        }
        let wanted = self.warming.as_ref().map_or(vec![], |(w, _)| w.clone());
        let room = |b: &u64| *b > 0 && self.ledger.room_for(Class::Later, *b);
        if size_of(&wanted).filter(room).is_none() {
            self.warming = None;
            self.warm = Some(Instant::now());
            return;
        }
        // not kept, and so not read back either: that would open no browser
        let mut demand = self.demand(self.playhead, wanted, Class::Later, false, false);
        demand.warming = true;
        self.send(origin, vec![demand], PLAYING_BUDGET, None);
    }

    /// An answer to [`Pages::keep_warm`]: asked again until every page has given its frame, as a page loads only while
    /// it is asked.
    fn warmed(&mut self, demands: &[Demand], got: &Answer) {
        let done = match got {
            Answer::Drawn { pages, errors } => demands.iter().flat_map(|d| &d.wanted).all(|w| {
                pages.iter().any(|p| exact(p, w)) || errors.iter().any(|(key, _)| *key == w.key)
            }),
            Answer::Waiting => return,
            Answer::Failed(_) => true,
        };
        if let Some((_, tries)) = &mut self.warming {
            *tries += 1;
            if done || *tries >= STILL_TRIES {
                self.warming = None;
                self.warm = Some(Instant::now());
            }
        }
    }

    fn demand(
        &self,
        film: i64,
        mut wanted: Vec<Wanted>,
        class: Class,
        idle: bool,
        persistent: bool,
    ) -> Demand {
        let persistent = persistent
            && wanted.iter_mut().all(|w| {
                let hash = self.folders.get(&w.src);
                if let Some(hash) = hash {
                    w.names = vec![preview_name(w, *hash)];
                }
                hash.is_some()
            });
        Demand {
            generation: self.generation,
            film,
            idle,
            persistent,
            warming: false,
            _charge: self.ledger.charge(class, size_of(&wanted).unwrap_or(0)),
            wanted,
        }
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

    /// The film's frames have other names now: those the fill was done with are owed under them.
    pub(crate) fn walk_again(&mut self) {
        self.cursor = None;
        self.attempts = 0;
    }

    /// Use precisely the versions that were included in the whole-frame key.
    pub(crate) fn bind(&mut self, folders: &HashMap<String, u128>) {
        self.cancel();
        self.folders.clone_from(folders);
    }

    fn send(&mut self, origin: &str, demands: Vec<Demand>, budget: u64, gone: Option<Vec<f64>>) {
        self.stop = Default::default();
        let ask = Asked {
            origin: origin.to_owned(),
            demands,
            budget,
            failures: self.failed.map_or(0, |a| a.times),
            gone,
            stop: self.stop.clone(),
        };
        self.busy = self.asks.send(ask).is_ok();
    }

    pub(crate) fn cancel(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        self.waiting = None;
        self.generation = self.generation.wrapping_add(1);
        self.streams.clear();
        self.layouts.clear();
        self.warming = None;
        self.playhead = i64::MAX;
        self.landed = true;
        self.walk_again();
        self.still = (i64::MIN, 0);
    }

    /// A composition loaded again: a page server that failed is asked at once, and each failure is said again.
    pub(crate) fn reset(&mut self) {
        self.cancel();
        self.failed = None;
        self.lost.extend(self.said.drain().map(|(src, _)| src));
        self.still = (i64::MIN, 0);
    }

    /// The pages drawn that failed before this load, and the page server itself, which answers again: what was said of
    /// them is over.
    fn mended(
        &mut self,
        pages: &[Page],
        errors: &[(String, String)],
        events: &mut Vec<(&'static str, serde_json::Value)>,
    ) {
        let src = |key: &str| key.split('#').next().unwrap_or_default().to_owned();
        let failed: HashSet<String> = errors.iter().map(|(key, _)| src(key)).collect();
        for drawn in pages.iter().map(|p| src(&p.key)) {
            if !failed.contains(&drawn) && self.lost.remove(&drawn) {
                events.push(("playable", json!({ "src": drawn })));
            }
        }
        let known = self.said.len();
        self.said.retain(|(src, _)| !src.is_empty());
        if self.lost.remove("") || self.said.len() < known {
            events.push(("playable", json!({ "src": "" })));
        }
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
        self.lost.remove(&src);
        if self.said.insert((src.clone(), error.clone())) {
            events.push((
                "unplayable",
                json!({ "src": src, "message": error, "html": true, "failed": true }),
            ));
        }
    }
}

/// The bytes the pictures of `wanted` take, as the page server sends them and as they are held.
fn size_of<'a>(wanted: impl IntoIterator<Item = &'a Wanted>) -> Option<u64> {
    wanted.into_iter().try_fold(0u64, |sum, w| {
        sum.checked_add((w.width as u64 * w.height as u64).checked_mul(8)?)
    })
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

/// The page server's frames for what `one` asks (server/pages.ts). Asked for several film frames of each page, those
/// that came are told one by one (`tell`, false when nobody hears it) and leave `one.demands`, which keeps what the last
/// answer, returned, is of.
fn ask(one: &mut Asked, tell: &mut dyn FnMut(Told) -> bool) -> Answer {
    let demands = &one.demands;
    let wanted: Vec<_> = demands.iter().flat_map(|d| &d.wanted).collect();
    let bytes: u64 = demands.iter().map(|d| d._charge.bytes()).sum();
    let limit = bytes.saturating_add(1024 * 1024);
    let first = demands.first();
    let gone = one.gone.as_ref().map(|gone| {
        (demands.iter().zip(gone))
            .flat_map(|(d, &gone)| std::iter::repeat_n(gone, d.wanted.len()))
            .collect::<Vec<f64>>()
    });
    let body = json!({
        "pages": wanted,
        "decimals": wanted.iter().map(|w| w.decimals()).collect::<Vec<_>>(),
        "budget": one.budget, "gone": gone, "sequence": demands.iter().any(|d| d.persistent),
        "generation": first.map(|d| d.generation), "film": demands.iter().map(|d| d.film).min(),
        "idle": first.is_some_and(|d| d.idle)
    });
    let mut got = match ureq::post(format!("{}/api/pages", one.origin))
        .config()
        .timeout_global(Some(ANSWERED))
        .build()
        .send_json(body)
    {
        Ok(got) => got,
        Err(e) => return Answer::Failed(format!("the page server: {e}")),
    };
    let from = &mut got.body_mut().as_reader();
    // dropped before its end, the connection closes, and the server tells the page server to stop
    let answer = if gone.is_some() {
        read_ahead(from, limit, &mut one.demands, &one.stop, tell)
    } else {
        read(from, limit).map(|message| message.answer)
    };
    answer.unwrap_or_else(|e| Answer::Failed(format!("the page server's answer: {e}")))
}

/// Reads the answers to an ask of several film frames of each page, until its last. Each demand that settles is told
/// and leaves `demands`; the page's before it go too, as the page server passed over them. What is left for the answer
/// returned: of each page not through, the frame it was at, with the older pictures it gave.
fn read_ahead(
    from: &mut impl Read,
    limit: u64,
    demands: &mut Vec<Demand>,
    stop: &AtomicBool,
    tell: &mut dyn FnMut(Told) -> bool,
) -> Result<Answer, String> {
    // each with the place of its first picture in the ask
    let mut place = 0;
    let mut left: Vec<(usize, Demand)> = (demands.drain(..))
        .map(|d| {
            let at = place;
            place += d.wanted.len();
            (at, d)
        })
        .collect();
    let mut came: BTreeMap<usize, Page> = BTreeMap::new();
    let mut failed: BTreeMap<usize, (String, String)> = BTreeMap::new();
    let nothing = || Answer::Drawn {
        pages: vec![],
        errors: vec![],
    };
    loop {
        if stop.load(Ordering::Relaxed) {
            return Ok(nothing());
        }
        let message = read(from, limit)?;
        let Answer::Drawn { pages, errors } = message.answer else {
            return Ok(message.answer);
        };
        let (places, failures) = message.at;
        came.extend(places.into_iter().zip(pages));
        failed.extend(failures.into_iter().zip(errors));
        let settled = |(at, d): &(usize, Demand)| {
            (d.wanted.iter().enumerate()).all(|(i, w)| {
                failed.contains_key(&(at + i)) || came.get(&(at + i)).is_some_and(|p| exact(p, w))
            })
        };
        let done: Vec<usize> = left.iter().filter(|d| settled(d)).map(|d| d.0).collect();
        for at in done {
            let Some(n) = left.iter().position(|d| d.0 == at) else {
                continue;
            };
            let (_, demand) = left.remove(n);
            let mut passed = vec![];
            left.retain(|(other, d)| {
                let before = *other < at && d.wanted[0].src == demand.wanted[0].src;
                if before {
                    passed.push(d.film);
                }
                !before
            });
            let own = at..at + demand.wanted.len();
            let told = Told {
                answer: Answer::Drawn {
                    pages: own.clone().filter_map(|i| came.remove(&i)).collect(),
                    errors: own.filter_map(|i| failed.remove(&i)).collect(),
                },
                demands: vec![demand],
                alone: None,
                more: true,
                passed,
            };
            if !tell(told) {
                return Ok(nothing());
            }
        }
        if message.last {
            break;
        }
    }
    let (mut pages, mut errors) = (vec![], vec![]);
    for (at, d) in left {
        if (demands.iter()).any(|other| other.wanted[0].src == d.wanted[0].src) {
            continue;
        }
        let own = at..at + d.wanted.len();
        pages.extend(own.clone().filter_map(|i| came.remove(&i)));
        errors.extend(own.filter_map(|i| failed.remove(&i)));
        demands.push(d);
    }
    Ok(Answer::Drawn { pages, errors })
}

#[derive(serde::Deserialize)]
struct Head {
    error: Option<String>,
    waiting: Option<String>,
    #[serde(default)]
    pages: Vec<Placed>,
    #[serde(default)]
    errors: Vec<Failed>,
    #[serde(default)]
    last: bool,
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
    /// its place in the ask, of an ask answered in parts
    #[serde(default)]
    at: usize,
}

#[derive(serde::Deserialize)]
struct Failed {
    key: String,
    error: String,
    #[serde(default)]
    at: usize,
}

/// One message of the page server.
struct Message {
    answer: Answer,
    /// the places in the ask of the answer's pages, and of its errors
    at: (Vec<usize>, Vec<usize>),
    /// nothing more comes of an ask answered in parts
    last: bool,
}

/// Reads one message of the page server: `[u32 LE n][n bytes JSON][u32 LE m][m bytes RGBA]`, the JSON naming where in the
/// bytes each page's frame is.
fn read(from: &mut impl Read, limit: u64) -> Result<Message, String> {
    let mut part = || -> Result<Vec<u8>, String> {
        let mut len = [0; 4];
        from.read_exact(&mut len).map_err(|e| e.to_string())?;
        let len = u32::from_le_bytes(len) as u64;
        if len > limit {
            return Err("too long".into());
        }
        let mut bytes = vec![];
        let got = (from.by_ref().take(len))
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        (got as u64 == len)
            .then_some(bytes)
            .ok_or("cut short".into())
    };
    let head: Head = serde_json::from_slice(&part()?).map_err(|e| e.to_string())?;
    let rgba = part()?;
    let whole = |answer| Message {
        answer,
        at: Default::default(),
        last: true,
    };
    if let Some(error) = head.error {
        return Ok(whole(Answer::Failed(error)));
    }
    if head.waiting.is_some() {
        return Ok(whole(Answer::Waiting));
    }
    let at = (
        head.pages.iter().map(|p| p.at).collect(),
        head.errors.iter().map(|e| e.at).collect(),
    );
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
    let errors = head.errors.into_iter().map(|e| (e.key, e.error)).collect();
    Ok(Message {
        answer: Answer::Drawn { pages, errors },
        at,
        last: head.last,
    })
}

#[cfg(test)]
pub(crate) use tests::{late, serving};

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

    fn parse(mut bytes: &[u8]) -> Result<Answer, String> {
        read(&mut bytes, 1 << 20).map(|message| message.answer)
    }

    /// All of an answer, or its last part.
    fn told(demands: Vec<Demand>, answer: Answer, alone: Option<Alone>) -> Told {
        Told {
            demands,
            answer,
            alone,
            more: false,
            passed: vec![],
        }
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
                warming: false,
                wanted,
                _charge: ledger.charge(Class::Now, 16),
            },
        }
    }

    /// What the one page asked for in these tests.
    const A: &str = "media/a.html";

    fn stream(pages: &mut Pages) -> &mut Stream {
        pages.streams.entry(A.into()).or_default()
    }

    /// The asks ahead of the playhead, every film frame needed for them laid out by `layout`.
    fn asks(
        pages: &mut Pages,
        plan: &Plan,
        ends: i64,
        persistent: bool,
        kept: impl Fn(i64) -> bool,
        layout: impl Fn(i64) -> Vec<Wanted>,
    ) -> Vec<(i64, Vec<Wanted>)> {
        loop {
            let next = pages.upcoming(plan, ends, persistent, &kept);
            let Some(f) = next.layout else {
                return next.asks;
            };
            assert!(plan.includes(f) && f >= pages.playhead);
            pages.laid(f, layout(f));
        }
    }

    /// The film frame the one page is asked for.
    fn upcoming(
        pages: &mut Pages,
        plan: &Plan,
        persistent: bool,
        kept: impl Fn(i64) -> bool,
    ) -> Option<i64> {
        let asks = asks(pages, plan, 100, persistent, kept, |f| layout(f, 2));
        assert!(asks.len() <= STEPS && asks.is_sorted_by(|a, b| a.0 < b.0));
        asks.first().map(|(f, _)| *f)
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
            tx.send(told(
                vec![delivery.demand],
                Answer::Drawn {
                    pages: delivery.pages,
                    errors: vec![],
                },
                None,
            ))
            .unwrap();
            pages.take(playing, &mut Vec::new());
            assert!(pages.available());
            assert_eq!(stream(&mut pages).ready.is_some(), accept);
            assert_eq!(pages.install(&mut handed, 90, &wanted, true), accept);
            assert_eq!(ledger.used(), 0);
        }
    }

    /// The pages of one run answered in order, as the page server would.
    fn answered(pages: &mut Pages, ledger: &std::sync::Arc<Ledger>, film: i64, now: i64) -> bool {
        let mut r = demand_pair(ledger);
        r.demand.film = film;
        r.demand.generation = pages.generation;
        stream(pages).ready = Some(r);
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
        assert_eq!(upcoming(&mut pages, &plan, false, |_| false), None);
        for n in 90..95 {
            assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(n));
            assert!(answered(&mut pages, &ledger, n, n - 88));
        }
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), None);
        let layout = demand_pair(&ledger).demand.wanted;
        for n in 90..93 {
            pages.follow(n, true);
            assert!(pages.arrived(n));
            assert!(pages.install(&mut Handed::default(), n, &layout, false));
        }
        assert_eq!(stream(&mut pages).ahead.len(), 2);
        pages.cancel();
        assert!(!pages.arrived(93));
        assert_eq!(ledger.used(), 0);
        // a jump into the run asks for the frame it lands on, while it is shown
        pages.follow(91, true);
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(91));
        pages.follow(92, true);
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(93));
        pages.cancel();
        pages.follow(91, true);
        assert!(answered(&mut pages, &ledger, 91, 91));
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(92));
    }

    #[test]
    fn a_page_a_picture_behind_is_asked_again_for_the_same_frame() {
        let ledger = std::sync::Arc::new(Ledger::new(1024));
        let mut pages = Pages::new(None).unwrap();
        let plan = run_of(90..95);
        pages.follow(85, true);
        for n in 0..STILL_TRIES + 2 {
            assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(90));
            let mut r = demand_pair(&ledger);
            r.demand.film = 90;
            r.pages[1].frame = -1;
            r.pages[1].version = None;
            stream(&mut pages).ready = Some(r);
            // a page that never comes is asked once a film frame, not as fast as it answers
            assert_eq!(pages.follow(85, true), n + 1 < STILL_TRIES);
        }
        assert!(answered(&mut pages, &ledger, 90, 85));
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(91));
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
        stream(&mut pages).ahead.pop_last();
        answered(&mut pages, &ledger, 93, 80);
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(92));
        // a kept picture given up again needs its page after all
        assert_eq!(upcoming(&mut pages, &plan, true, |f| f == 92), Some(94));
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(92));
        // a layout with no page is not asked for twice
        pages.laid(92, vec![]);
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(94));
        // played round again without a seek
        pages.follow(94, true);
        pages.follow(0, true);
        assert_eq!(ledger.used(), 0);
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(90));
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
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), Some(90));
        let mut r = demand_pair(&ledger);
        r.demand.film = 90;
        r.demand.persistent = false;
        let layout = r.demand.wanted.clone();
        pages.generation = r.demand.generation;
        stream(&mut pages).ready = Some(r);
        // whole, but nothing says it may be kept: no other is asked for until the playhead moves
        assert!(!pages.follow(89, true));
        assert!(stream(&mut pages).live);
        assert_eq!(upcoming(&mut pages, &plan, true, |_| false), None);
        pages.follow(90, true);
        assert!(pages.arrived(90));
        let mut handed = Handed::default();
        assert!(!pages.install(&mut handed, 90, &layout, false));
        assert!(stream(&mut pages).ready.is_none());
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
        stream(&mut pages).ready = Some(demand_pair(&ledger));
        pages.cancel();
        assert_eq!(pages.next(&plan, 0, 4), Some(0));
        assert_eq!(ledger.used(), 0);
        stream(&mut pages).ready = Some(demand_pair(&ledger));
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
        asked: Receiver<Asked>,
        answer: Sender<Told>,
    }

    fn served() -> (Pages, Server) {
        let mut pages = Pages::new(None).unwrap();
        // its own: the tests that run beside this one count in the process's
        pages.ledger = std::sync::Arc::new(Ledger::new(Ledger::shared().budget()));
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
        fn give(&self, asked: Asked, at: impl Fn(usize) -> Option<bool>) {
            for told in gives(asked, at, |_| false) {
                self.answer.send(told).unwrap();
            }
        }
    }

    /// The messages of the page server to `asked`, as the thread that asks tells them ([`Server::give`]). Asked for
    /// several film frames, a page gives one after another, passing over those at the places `passes` names, until one
    /// where it gives a picture that is not of it.
    fn gives(
        mut asked: Asked,
        at: impl Fn(usize) -> Option<bool>,
        passes: impl Fn(usize) -> bool,
    ) -> Vec<Told> {
        let message = |own: &[(usize, &Wanted)], last: bool| {
            let (mut pages, mut errors, mut bytes) = (vec![], vec![], 0);
            for &(i, w) in own {
                let Some(exact) = at(i) else {
                    errors.push(json!({ "key": w.key, "error": "threw", "at": i }));
                    continue;
                };
                let len = w.width as usize * w.height as usize * 4;
                pages.push(json!({
                    "key": w.key, "frame": if exact { w.frame } else { -1 }, "at": i,
                    "version": w.names.first().filter(|_| exact),
                    "width": w.width, "height": w.height, "offset": bytes, "len": len,
                }));
                bytes += len;
            }
            framed(
                json!({ "pages": pages, "errors": errors, "last": last }),
                &vec![0; bytes],
            )
        };
        let mut place = 0;
        let mut steps = vec![];
        for d in &asked.demands {
            let own: Vec<_> = (d.wanted.iter().enumerate())
                .map(|(i, w)| (place + i, w))
                .collect();
            place += own.len();
            steps.push(own);
        }
        if asked.gone.is_none() {
            let bytes = message(&steps.concat(), true);
            let answer = parse(&bytes).unwrap();
            return vec![told(asked.demands, answer, None)];
        }
        let mut bytes = vec![];
        let mut stuck: HashSet<&str> = HashSet::new();
        for own in &steps {
            let src = own[0].1.src.as_str();
            if stuck.contains(src) || passes(own[0].0) {
                continue;
            }
            if own.iter().any(|&(i, _)| at(i) == Some(false)) {
                stuck.insert(src);
            }
            bytes.extend(message(own, false));
        }
        bytes.extend(message(&[], true));
        let mut out = vec![];
        let (stop, limit) = (asked.stop.clone(), 1 << 20);
        let tell = &mut |told| {
            out.push(told);
            true
        };
        let answer = read_ahead(&mut &bytes[..], limit, &mut asked.demands, &stop, tell).unwrap();
        out.push(told(asked.demands, answer, None));
        out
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
        pages.want("o", two.clone(), 90, false, true);
        let demand = server.asked.try_recv().unwrap();
        server.give(demand, |i| (i == 0).then_some(true));
        let mut events = vec![];
        pages.take(false, &mut events);
        assert_eq!(events.len(), 1, "said once: {events:?}");
        assert_eq!(events[0].1["src"], "media/a.html");
        let failed = events[0].clone();
        pages.follow(90, false);
        assert!(pages.arrived(90), "the good page is shown");
        let mut handed = Handed::default();
        assert!(!pages.install(&mut handed, 90, &two, false), "nor kept");
        assert!(handed.has("media/a.html#0") && !handed.has("media/a.html#1"));
        // asked again it would only fail again, and be said again
        pages.want("o", two.clone(), 90, false, true);
        assert!(server.asked.try_recv().is_err());
        // the files changed, or the composition loaded again: it may draw now
        pages.reset();
        pages.follow(90, false);
        pages.want("o", two.clone(), 90, false, true);
        let demand = server.asked.try_recv().unwrap();
        // it fails there too: said again, and not as drawn
        server.give(demand, |i| (i == 0).then_some(true));
        pages.take(false, &mut events);
        assert_eq!(events, [failed.clone(), failed.clone()]);
        // mended: said to be drawn, once, and the page that never failed is not
        pages.reset();
        pages.follow(90, false);
        pages.want("o", two, 90, false, true);
        let demand = server.asked.try_recv().unwrap();
        server.give(demand, |_| Some(true));
        pages.take(false, &mut events);
        assert_eq!(
            events[2..],
            [("playable", json!({ "src": "media/a.html" }))]
        );
    }

    #[test]
    fn a_late_picture_is_shown_until_a_newer_one_and_never_kept() {
        let (mut pages, server) = served();
        let mut handed = Handed::default();
        pages.follow(90, true);
        pages.want_ahead("o", vec![(90, layout(90, 2))], (90.0, 30.0), |_| true);
        let demand = server.asked.try_recv().unwrap();
        // one page is there, the other a picture behind, and by now the film is a frame on
        server.give(demand, |i| Some(i == 0));
        pages.take(true, &mut vec![]);
        pages.follow(91, true);
        assert!(pages.arrived(91));
        assert!(!pages.install(&mut handed, 91, &layout(91, 2), false));
        assert!(handed.has("media/a.html#0") && handed.has("media/a.html#1"));
        assert!(!pages.arrived(91), "shown once");
        // one of a frame before what is shown is not shown over it
        pages.want_ahead("o", vec![(93, layout(93, 2))], (93.0, 30.0), |_| true);
        let demand = server.asked.try_recv().unwrap();
        stream(&mut pages).newest = 94;
        server.give(demand, |_| Some(false));
        pages.take(true, &mut vec![]);
        pages.follow(95, true);
        assert!(!pages.arrived(95));
    }

    /// Pages at film frame 0 with a late picture for it.
    pub(crate) fn late() -> Pages {
        let (mut pages, server) = served();
        pages.follow(0, true);
        pages.want_ahead("o", vec![(0, layout(0, 1))], (0.0, 30.0), |_| true);
        server.give(server.asked.try_recv().unwrap(), |_| Some(false));
        pages.take(true, &mut vec![]);
        pages.follow(0, true);
        assert!(pages.arrived(0));
        pages
    }

    /// Where a page server answers each ask, its body, with what `answer` makes of it.
    fn answering(mut answer: impl FnMut(serde_json::Value) -> Vec<u8> + Send + 'static) -> String {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", server.local_addr().unwrap());
        std::thread::spawn(move || {
            for s in server.incoming() {
                let mut s = s.unwrap();
                let mut head = Vec::new();
                let mut byte = [0];
                while !head.ends_with(b"\r\n\r\n") && s.read(&mut byte).unwrap_or(0) == 1 {
                    head.push(byte[0]);
                }
                let head = String::from_utf8(head).unwrap().to_lowercase();
                let len = head
                    .split("content-length: ")
                    .nth(1)
                    .and_then(|l| l.split("\r\n").next()?.parse().ok())
                    .unwrap_or(0);
                let mut body = vec![0; len];
                let _ = s.read_exact(&mut body);
                let answer = answer(serde_json::from_slice(&body).unwrap_or_default());
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: {}\r\n\r\n",
                    answer.len()
                );
                let _ = s.write_all(&answer);
            }
        });
        origin
    }

    /// A page server that fails `failures` times, then draws: how each ask was answered.
    fn failing(failures: usize) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = asked.clone();
        let origin = answering(move |_| {
            if count.fetch_add(1, std::sync::atomic::Ordering::SeqCst) < failures {
                return framed(json!({ "error": "it stopped" }), &[]);
            }
            framed(
                json!({ "pages": [{ "key": "a.html#0", "frame": 3, "width": 1, "height": 1, "offset": 0, "len": 4 }] }),
                &[9; 4],
            )
        });
        (origin, asked)
    }

    /// A page server that gives every page asked for at its own frame, once `giving` is told which that is. Of frames
    /// kept on disk it has none.
    pub(crate) fn serving(mut giving: impl FnMut(i64) + Send + 'static) -> String {
        answering(move |asked| {
            let (mut pages, mut px) = (vec![], vec![]);
            let Some(asked) = asked["pages"].as_array() else {
                return vec![];
            };
            for w in asked {
                giving(w["frame"].as_i64().unwrap());
                let len =
                    (w["width"].as_u64().unwrap() * w["height"].as_u64().unwrap() * 4) as usize;
                pages.push(json!({
                    "key": w["key"], "frame": w["frame"], "version": w["names"][0],
                    "width": w["width"], "height": w["height"], "offset": px.len(), "len": len,
                }));
                // each its own, so that no two film frames are one picture
                let n = w["frame"].as_i64().unwrap() as u8 + 1;
                px.extend([n.wrapping_mul(8), n, 0, 255].iter().cycle().take(len));
            }
            framed(json!({ "pages": pages }), &px)
        })
    }

    /// A page process that stopped is started by the next ask, so one failure does not leave a page blank until
    /// another composition loads: a resting view is woken to ask again, and is not asking all the while.
    #[test]
    fn a_page_server_that_failed_is_asked_again_after_a_wait() {
        let (origin, asked) = failing(1);
        let (wake, woken) = channel();
        let mut pages = Pages::new(Some(GpuWaker::new(move || {
            let _ = wake.send(());
        })))
        .unwrap();
        let wanted = || -> Vec<Wanted> {
            serde_json::from_value(json!([{
                "key": "a.html#0", "src": "a.html", "frame": 3, "t": 0.1, "fps": 30.0, "duration": 1.0,
                "css": [1, 1], "width": 1, "height": 1, "scale": 1.0, "params": [], "owed": true
            }]))
            .unwrap()
        };
        let mut events = vec![];
        let began = Instant::now();
        let mut draws = 0;
        while asked.load(std::sync::atomic::Ordering::SeqCst) < 2 || pages.busy {
            pages.take(false, &mut events);
            pages.want(&origin, wanted(), 3, false, true);
            draws += 1;
            assert!(
                woken.recv_timeout(Duration::from_secs(20)).is_ok(),
                "never woken"
            );
            if draws == 1 {
                // a view busy drawing comes to the failure late, and is in time for the next wake
                std::thread::sleep(Duration::from_millis(100));
            }
            pages.take(false, &mut events);
        }
        assert!(
            began.elapsed() >= left_alone(1) && draws < 6,
            "{draws} draws"
        );
        // said once, and that it is over once it answers again
        let said: Vec<_> = events.iter().map(|(name, _)| *name).collect();
        assert_eq!(said, ["unplayable", "playable"], "{events:?}");
        assert!(left_alone(3) > left_alone(2) && left_alone(40) == left_alone(30));
    }

    #[test]
    fn a_page_that_never_gives_its_frame_is_not_asked_for_ever() {
        let (mut pages, server) = served();
        // a still frame whose page never comes is asked for a number of times, not for ever
        let mut asks = 0;
        for _ in 0..STILL_TRIES + 5 {
            pages.want("o", layout(90, 1), 90, false, true);
            if let Ok(demand) = server.asked.try_recv() {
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
        let (mut pages, server) = served();
        let ledger = pages.ledger.clone();
        for playing in [false, true] {
            pages.follow(90, playing);
            if playing {
                pages.want_ahead("o", vec![(90, layout(90, 2))], (90.0, 30.0), |_| true);
            } else {
                pages.want("o", layout(90, 2), 90, false, true);
            }
            assert_eq!(ledger.used(), 16);
            let demand = server.asked.try_recv().unwrap();
            server.give(demand, |_| Some(true));
            pages.take(playing, &mut vec![]);
            pages.follow(90, playing);
            assert!(pages.install(&mut Handed::default(), 90, &layout(90, 2), false));
            // the frame shown is not asked for again
            assert_eq!(ledger.used(), 16);
            pages.follow(120, playing);
            assert_eq!(ledger.used(), 0, "playing {playing}");
        }
    }

    const B: &str = "media/b.html";

    /// The layout of film frame `film`: two placements of one page, and another page.
    fn two_pages(film: i64) -> Vec<Wanted> {
        let mut wanted = layout(film, 3);
        wanted[2].key = format!("{B}#0");
        wanted[2].src = B.into();
        wanted
    }

    fn two_sources(range: std::ops::Range<i64>) -> Plan {
        Plan {
            sources: vec![A.into(), B.into()],
            ..run_of(range)
        }
    }

    fn bind_both(pages: &mut Pages) {
        pages.bind(&[A, B].map(|src| (src.to_owned(), 42)).into());
    }

    /// A page slower than the film is asked for the frame due next, over and over; the others go on past it, and are
    /// there at their own frames.
    #[test]
    fn a_slow_page_does_not_hold_the_others_back() {
        let (mut pages, server) = served();
        bind_both(&mut pages);
        let plan = two_sources(0..90);
        let mut handed = Handed::default();
        for film in 0..60 {
            pages.follow(film, true);
            pages.install(&mut handed, film, &two_pages(film), false);
            // two answers a film frame: enough for a page to get ahead
            let mut there = false;
            for _ in 0..2 {
                let next = asks(&mut pages, &plan, 90, true, |_| false, two_pages);
                pages.want_ahead("o", next, (film as f64, 30.0), |_| true);
                let demands = server.asked.try_recv().expect("the slow page's ask");
                let of = |src: &str| demands.demands.iter().find(|d| d.wanted[0].src == src);
                let due = of(B).expect("the slow page").film;
                assert!((film..=film + 1).contains(&due), "{due} at {film}");
                if let Some(quick) = of(A) {
                    assert_eq!(quick.wanted.len(), 2, "its placements go together");
                }
                let quick: Vec<_> = (demands.demands.iter().flat_map(|d| &d.wanted))
                    .map(|w| w.src == A)
                    .collect();
                server.give(demands, |i| Some(quick[i]));
                // one draw of the stage
                pages.take(true, &mut vec![]);
                pages.follow(film, true);
                let shown = two_pages(film);
                there = pages.streams.get_mut(A).is_some_and(|s| {
                    s.install(pages.generation, &mut handed, film, &shown[..2], false)
                });
                assert!(!pages.install(&mut handed, film, &shown, false));
            }
            assert!(there, "film {film}");
        }
        let ahead = pages.streams[A].ahead.len();
        assert!(ahead > 20, "{ahead} ahead");
    }

    /// A film played from its kept frames, stopped, sought and edited in any order, its page server answering whole,
    /// late or not at all: its pages are asked for as soon as they have gone unasked for a while, again until they come
    /// and then not before that while is over; at rest they are not; and what comes is never shown.
    /// formal/page-cache/PageWarm.tla models the same.
    #[test]
    fn a_film_played_from_kept_frames_keeps_its_pages_open() {
        let (mut warmed, mut again) = (0, 0);
        for seed in 1..200u64 {
            let mut s = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
            let mut r = |n: u64| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                (s >> 20) % n
            };
            let (mut pages, server) = served();
            let ledger = pages.ledger.clone();
            let mut out: Option<Asked> = None;
            let (mut film, mut playing) = (0, false);
            for step in 0..200 {
                match r(8) {
                    0 => playing = !playing,
                    1 => {
                        film = r(40) as i64;
                        pages.cancel();
                    }
                    // the while goes by
                    2 => pages.warm = pages.warm.and_then(|at| at.checked_sub(WARM)),
                    3..=5 => {
                        if let Some(asked) = out.take() {
                            match r(5) {
                                0 => {
                                    let alone = Alone {
                                        times: 1,
                                        until: Instant::now(),
                                    };
                                    let failed = Answer::Failed("it stopped".into());
                                    let _ = server.answer.send(told(
                                        asked.demands,
                                        failed,
                                        Some(alone),
                                    ));
                                }
                                1 => {
                                    let _ = server.answer.send(told(
                                        asked.demands,
                                        Answer::Waiting,
                                        None,
                                    ));
                                }
                                2 => server.give(asked, |i| Some(i == 0)),
                                _ => server.give(asked, |_| Some(true)),
                            }
                        }
                    }
                    _ => film += i64::from(playing),
                }
                // one draw of the stage, its frame kept
                pages.take(playing, &mut vec![]);
                pages.follow(film, playing);
                assert!(!pages.arrived(film), "seed {seed} step {step}: shown");
                let cold =
                    pages.warming.is_some() || pages.warm.is_none_or(|at| at.elapsed() >= WARM);
                let free = pages.available();
                again += u32::from(free && playing && pages.warming.is_some());
                if playing {
                    pages.keep_warm("o", || layout(film, 2));
                }
                let asked = server.asked.try_recv().ok();
                assert_eq!(
                    asked.is_some(),
                    playing && free && cold,
                    "seed {seed} step {step}"
                );
                if let Some(asked) = asked {
                    warmed += 1;
                    assert!(out.is_none(), "seed {seed} step {step}: two asks out");
                    out = Some(asked);
                }
            }
            drop(out);
            pages.cancel();
            pages.take(false, &mut vec![]);
            assert_eq!(ledger.used(), 0, "seed {seed}");
        }
        assert!(warmed > 1000 && again > 300, "{warmed} {again}");
    }

    /// Any order of playing, stopping, seeking, edits, pages that come, come late or fail, and answers that never come,
    /// each page's answers apart from the other's: a film frame counts as whole only with every page of it, at its own
    /// time, asked for since the last edit; one a page failed at is not asked of it again while it plays on; a page is
    /// asked for the first frame it lacks, whatever the other gave; and nothing is held once the pages are let go.
    /// formal/page-cache/Sequence.tla and Apart.tla model the same.
    #[test]
    fn random_playing_seeking_and_answers_never_take_a_frame_that_is_not_whole() {
        const ENDS: i64 = 40;
        let (mut wholes, mut lates, mut fails, mut drops, mut apart) = (0, 0, 0, 0, 0);
        let (mut skips, mut cuts) = (0, 0);
        for seed in 0..400u64 {
            let mut s = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
            let mut r = |n: u64| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                (s >> 20) % n
            };
            let (mut pages, server) = served();
            let ledger = pages.ledger.clone();
            bind_both(&mut pages);
            let plan = two_sources(5..30);
            let mut out: Option<Asked> = None;
            // what the page server still has to say to the ask that is out
            let mut parts: (std::collections::VecDeque<Told>, Arc<AtomicBool>) = Default::default();
            let (mut film, mut playing) = (0i64, false);
            // the film frames each page answered in whole, by the generation they were asked in
            let mut came: HashSet<(String, i64, u64)> = HashSet::new();
            let mut failed: HashSet<(String, i64)> = HashSet::new();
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
                        bind_both(&mut pages);
                    }
                    3..=7 => {
                        if let Some(asked) = out.take() {
                            if r(8) == 0 {
                                // the page server is not ready, or failed and may be asked again by now
                                let alone = (r(2) == 0).then(|| Alone {
                                    times: 1,
                                    until: Instant::now(),
                                });
                                let got = match alone {
                                    Some(_) => Answer::Failed("it stopped".into()),
                                    None => Answer::Waiting,
                                };
                                server.answer.send(told(asked.demands, got, alone)).unwrap();
                            } else {
                                // each page's own fate, a film frame at a time: what each of its placements gives
                                let (mut fates, mut passes) = (vec![], vec![]);
                                for d in &asked.demands {
                                    let last = d.wanted.len() - 1;
                                    let fate = r(10);
                                    fates.extend((0..=last).map(|i| match fate {
                                        0 if i == last => None,
                                        1 if i == last => Some(false),
                                        _ => Some(true),
                                    }));
                                    passes.extend((0..=last).map(|_| fate == 2));
                                }
                                parts.1 = asked.stop.clone();
                                parts.0 = gives(asked, |i| fates[i], |i| passes[i]).into();
                            }
                        }
                        // some of it now, the rest on later draws
                        for _ in 0..r(5) {
                            if parts.1.load(Ordering::Relaxed) && parts.0.len() > 1 {
                                // nobody wants the rest
                                parts.0.clear();
                                let nothing = Answer::Drawn {
                                    pages: vec![],
                                    errors: vec![],
                                };
                                parts.0.push_back(told(vec![], nothing, None));
                                cuts += 1;
                            }
                            let Some(told) = parts.0.pop_front() else {
                                break;
                            };
                            let of = told
                                .demands
                                .iter()
                                .all(|d| d.generation == pages.generation);
                            drops += u32::from(!of);
                            let Answer::Drawn { pages: got, errors } = &told.answer else {
                                panic!("drawn")
                            };
                            for d in &told.demands {
                                let src = d.wanted[0].src.clone();
                                let threw =
                                    |w: &Wanted| errors.iter().any(|(key, _)| *key == w.key);
                                let here = |w: &Wanted| got.iter().any(|p| exact(p, w));
                                let mut gone = told.passed.clone();
                                skips += gone.len();
                                if d.wanted.iter().all(here) {
                                    came.insert((src.clone(), d.film, d.generation));
                                } else if d.wanted.iter().any(threw) {
                                    fails += 1;
                                    gone.push(d.film);
                                } else {
                                    lates += 1;
                                }
                                if of && playing {
                                    let ahead = gone.into_iter().filter(|&f| f > film);
                                    failed.extend(ahead.map(|f| (src.clone(), f)));
                                }
                            }
                            server.answer.send(told).unwrap();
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
                let shown = two_pages(film);
                let whole = on && pages.install(&mut Handed::default(), film, &shown, false);
                if whole {
                    wholes += 1;
                    for src in [A, B] {
                        assert!(
                            came.contains(&(src.into(), film, pages.generation)),
                            "seed {seed} step {step}: {src} of film {film} taken for whole"
                        );
                    }
                }
                if pages.available() {
                    if playing {
                        let next = asks(&mut pages, &plan, ENDS, true, |_| false, two_pages);
                        for (n, (f, own)) in next.iter().enumerate() {
                            let src = own[0].src.clone();
                            assert!(plan.includes(*f) && *f >= film, "seed {seed} step {step}");
                            // every frame before it has come or failed, or is asked for before it: none is passed over
                            let stream = pages.streams.get(&src);
                            let before = |g: i64| {
                                (next[..n].iter()).any(|(other, o)| *other == g && o[0].src == src)
                            };
                            for g in (film + 1..*f).filter(|&g| plan.includes(g)) {
                                assert!(
                                    before(g)
                                        || stream.is_some_and(|s| s.has(g) || s.spent.contains(&g)),
                                    "seed {seed} step {step}: {src} passed over {g} for {f}"
                                );
                            }
                            assert!(!before(*f), "seed {seed} step {step}: {f} twice");
                            assert!(
                                *f == film || !failed.contains(&(src, *f)),
                                "seed {seed} step {step}: {f} asked again after it failed"
                            );
                        }
                        let of = |src: &str| -> Vec<i64> {
                            (next.iter().filter(|(_, own)| own[0].src == src))
                                .map(|(f, _)| *f)
                                .collect()
                        };
                        let (a, b) = (of(A), of(B));
                        if !a.is_empty() && !b.is_empty() {
                            // the film frames asked of one page and not of the other
                            apart += a.iter().filter(|f| !b.contains(f)).count();
                            apart += b.iter().filter(|f| !a.contains(f)).count();
                        }
                        pages.want_ahead("o", next, (film as f64, 30.0), |_| true);
                    } else if on && !whole {
                        // a page shown whole is not owed
                        pages.want("o", shown, film, false, true);
                    }
                }
                if let Ok(asked) = server.asked.try_recv() {
                    let free = out.is_none() && parts.0.is_empty();
                    assert!(free, "seed {seed} step {step}: two asks out");
                    out = Some(asked);
                }
            }
            drop((out, parts));
            pages.cancel();
            pages.take(false, &mut vec![]);
            assert_eq!(ledger.used(), 0, "seed {seed}");
        }
        assert!(skips > 500 && cuts > 100, "{skips} {cuts}");
        assert!(
            wholes > 1000 && lates > 500 && fails > 500 && drops > 100 && apart > 1000,
            "{wholes} {lates} {fails} {drops} {apart}"
        );
    }
}
