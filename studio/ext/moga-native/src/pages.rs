//! `<Html>` pages on the native preview: the engine draws no browser itself here, so each frame it draws names the
//! pages it wanted (`Session::handed`, engine/src/outside/handed.rs), and those are drawn by the server's page server
//! (`POST /api/pages`, server/pages.ts: `moga-gpu --pages`, CEF off screen) and handed back, as the engine page in a
//! web view has them drawn (runtime/engine-serve.ts `askPages`). The same pixels on every desktop, with a GPU or
//! without one: CEF paints them in software on Linux and Windows.
//!
//! Never waited for, as on the web: a frame is drawn with the page frames that have come, and drawn again when the
//! ones it lacked land. One ask is out at a time, on a thread of its own, so the render thread never blocks on the
//! server; playing, the pages are asked for the next film frame, so they land in time to be shown with it.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::time::Duration;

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
}

impl Delivery {
    fn matches(&self, generation: u64, film: i64, wanted: &[Wanted]) -> bool {
        let d = &self.demand;
        generation == d.generation && film == d.film && same(&d.wanted, wanted)
    }

    fn complete(&self) -> bool {
        self.demand.persistent
            && !self.pages.is_empty()
            && self.pages.len() == self.demand.wanted.len()
            && self.demand.wanted.iter().all(|w| {
                local(&w.src)
                    && self.pages.iter().any(|p| {
                        exact(p, w) && p.version.is_some() && p.version.as_ref() == w.names.first()
                    })
            })
    }
}

fn same(requested: &[Wanted], wanted: &[Wanted]) -> bool {
    requested.len() == wanted.len()
        && requested.iter().zip(wanted).all(|(a, b)| {
            a.key == b.key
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

pub(crate) fn local(src: &str) -> bool {
    (src.starts_with("media/") || src.starts_with("sites/"))
        && !src.starts_with('/')
        && !src.contains([':', '?', '#', '\\'])
        && !src.split('/').any(|part| part == "..")
}

/// The pages asked of the page server, a thread of its own asking.
pub(crate) struct Pages {
    asks: Sender<(String, Demand, u64)>,
    answers: Receiver<(Demand, Answer)>,
    /// an ask is out
    busy: bool,
    generation: u64,
    ready: Option<Delivery>,
    held: Option<Demand>,
    cursor: Option<(i64, i64)>,
    attempts: u32,
    /// why the page server failed, once it has: nothing more is asked of it
    failed: Option<String>,
    /// the still frame last asked for, and how many times
    still: (i64, u32),
    /// what was said to the Studio already (a page's src and its error), said once
    said: HashSet<String>,
}

impl Pages {
    pub(crate) fn new(waker: Option<GpuWaker>) -> Option<Self> {
        let (asks, asked) = channel::<(String, Demand, u64)>();
        let (answer, answers) = channel();
        // sched: exempt one thread that only waits on the page server's answers (its drawing is that process's, one
        // ask at a time), as the loader thread waits on the server's sources
        std::thread::Builder::new()
            .name("moga-stage pages".into())
            .spawn(move || {
                let mut generation = None;
                let mut folders = HashMap::new();
                while let Ok((origin, mut wanted, budget)) = asked.recv() {
                    if generation != Some(wanted.generation) {
                        folders.clear();
                        generation = Some(wanted.generation);
                    }
                    if wanted.persistent {
                        for page in &mut wanted.wanted {
                            if !local(&page.src) {
                                continue;
                            }
                            let hash = folders
                                .entry(page.src.clone())
                                .or_insert_with(|| folder(&origin, &page.src));
                            if let Some(folder) = *hash {
                                page.names = vec![preview_name(page, folder)];
                            }
                        }
                    }
                    let got = ask(&origin, &wanted, budget);
                    if matches!(got, Answer::Waiting) {
                        std::thread::sleep(Duration::from_secs(1));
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
            generation: 0,
            ready: None,
            held: None,
            cursor: None,
            attempts: 0,
            failed: None,
            still: (i64::MIN, 0),
            said: HashSet::new(),
        })
    }

    /// Hands in the page frames that came since the last frame drawn, and says each page that could not be drawn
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
                    if errors.is_empty() {
                        let delivery = Delivery { demand, pages };
                        if delivery.demand.idle && !delivery.complete() {
                            self.attempts += 1;
                            if self.attempts >= STILL_TRIES {
                                self.advance();
                            }
                        } else {
                            self.ready = Some(delivery);
                        }
                    } else if demand.idle {
                        self.advance();
                    }
                    for (key, error) in errors {
                        let src = key.split('#').next().unwrap_or_default().to_owned();
                        self.say(src, error, events);
                    }
                }
                Answer::Waiting => {}
                Answer::Failed(error) => {
                    self.say(String::new(), error.clone(), events);
                    self.failed = Some(error);
                }
            }
        }
    }

    /// Bind a delivery to the actual layout before the renderer can upload any pixels.
    pub(crate) fn install(
        &mut self,
        handed: &mut Handed,
        film: i64,
        wanted: &[Wanted],
        idle: bool,
    ) -> bool {
        if self.ready.as_ref().is_some_and(|r| r.demand.idle == idle)
            && let Some(r) = self.ready.take()
            && r.matches(self.generation, film, wanted)
        {
            let complete = r.complete();
            for p in r.pages {
                if r.demand.wanted.iter().any(|w| {
                    exact(&p, w) && (p.version.is_none() || p.version.as_ref() == w.names.first())
                }) {
                    log::trace!(
                        "page film={film} generation={} key={} frame={} version={:?} idle={idle}",
                        self.generation,
                        p.key,
                        p.frame,
                        p.version
                    );
                    let _ = handed.hand(&p.key, p.frame, p.width, p.height, p.rgba);
                }
            }
            if !idle {
                self.held = complete.then_some(r.demand);
            }
            return complete;
        }
        !idle
            && self.held.as_ref().is_some_and(|d| {
                d.film == film && d.generation == self.generation && same(&d.wanted, wanted)
            })
    }

    pub(crate) fn available(&self) -> bool {
        !self.busy && self.failed.is_none()
    }

    pub(crate) fn want(
        &mut self,
        origin: &str,
        wanted: Vec<Wanted>,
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
            if self.still.1 >= STILL_TRIES {
                return;
            }
            self.still.1 += 1;
        }
        let ledger = Ledger::shared();
        let class = if idle { Class::Later } else { Class::Now };
        let Some(bytes) = wanted.iter().try_fold(0u64, |sum, w| {
            sum.checked_add((w.width as u64 * w.height as u64).checked_mul(8)?)
        }) else {
            return;
        };
        if bytes == 0 || !ledger.room_for(class, bytes) {
            return;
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

    pub(crate) fn next(&mut self, film: i64, ends: i64) -> Option<i64> {
        if ends <= 0 || !self.available() {
            return None;
        }
        let (start, n) = *self.cursor.get_or_insert((film, 0));
        (n < ends).then(|| (start + n) % ends)
    }

    pub(crate) fn advance(&mut self) {
        if let Some((_, n)) = &mut self.cursor {
            *n += 1;
        }
        self.attempts = 0;
    }

    pub(crate) fn cancel(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        self.ready = None;
        self.held = None;
        self.cursor = None;
        self.attempts = 0;
        self.still = (i64::MIN, 0);
    }

    /// A composition loaded again: a page server that failed is asked again, and each failure is said again.
    pub(crate) fn reset(&mut self) {
        self.cancel();
        self.failed = None;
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

fn folder(origin: &str, src: &str) -> Option<u128> {
    let hash = ureq::get(format!("{origin}/api/page-folder"))
        .query("src", src)
        .call()
        .ok()?
        .body_mut()
        .read_json::<serde_json::Value>()
        .ok()?;
    u128::from_str_radix(hash["hash"].as_str()?, 16).ok()
}

fn preview_name(w: &Wanted, folder: u128) -> String {
    use moga_gpu::outside::{Mode, Request, frame_name};
    frame_name(
        &Request {
            src: &w.src,
            t: w.t,
            fps: w.fps,
            css: w.css,
            scale: w.scale,
            params: &w.params,
            duration: w.duration,
            mode: Mode::Preview {
                budget: Duration::ZERO,
            },
        },
        folder,
        false,
    )
}

/// The page server's frames for `wanted` (server/pages.ts): `[u32 LE n][n bytes JSON][u32 LE m][m bytes RGBA]`, the
/// JSON naming where in the bytes each page's frame is.
fn ask(origin: &str, demand: &Demand, budget: u64) -> Answer {
    let body = json!({ "pages": demand.wanted, "budget": budget, "sequence": demand.persistent });
    let bytes = match ureq::post(format!("{origin}/api/pages"))
        .send_json(body)
        .and_then(|mut r| {
            r.body_mut()
                .with_config()
                .limit(demand._charge.bytes().saturating_add(1024 * 1024))
                .read_to_vec()
        }) {
        Ok(bytes) => bytes,
        Err(e) => return Answer::Failed(format!("the page server: {e}")),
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
        assert_eq!(pages.next(2, 4), Some(2));
        for f in [3, 0, 1] {
            pages.advance();
            assert_eq!(pages.next(2, 4), Some(f));
        }
        pages.advance();
        assert_eq!(pages.next(2, 4), None);
        pages.ready = Some(demand_pair(&ledger));
        pages.cancel();
        assert_eq!(pages.next(0, 4), Some(0));
        assert_eq!(ledger.used(), 0);
        pages.ready = Some(demand_pair(&ledger));
        drop(pages);
        assert_eq!(ledger.used(), 0);
    }
}
