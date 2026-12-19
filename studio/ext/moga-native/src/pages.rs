//! `<Html>` pages on the native preview: the engine draws no browser itself here, so each frame it draws names the
//! pages it wanted (`Session::handed`, engine/src/outside/handed.rs), and those are drawn by the server's page server
//! (`POST /api/pages`, server/pages.ts: `moga-gpu --pages`, CEF off screen) and handed back, as the engine page in a
//! web view has them drawn (runtime/engine-serve.ts `askPages`). The same pixels on every desktop, with a GPU or
//! without one: CEF paints them in software on Linux and Windows.
//!
//! Never waited for, as on the web: a frame is drawn with the page frames that have come, and drawn again when the
//! ones it lacked land. One ask is out at a time, on a thread of its own, so the render thread never blocks on the
//! server; playing, the pages are asked for the next film frame, so they land in time to be shown with it.

use std::collections::HashSet;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::time::Duration;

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

/// The pages asked of the page server, a thread of its own asking.
pub(crate) struct Pages {
    asks: Sender<(String, Vec<Wanted>, u64)>,
    answers: Receiver<Answer>,
    /// an ask is out
    busy: bool,
    /// why the page server failed, once it has: nothing more is asked of it
    failed: Option<String>,
    /// the still frame last asked for, and how many times
    still: (i64, u32),
    /// what was said to the Studio already (a page's src and its error), said once
    said: HashSet<String>,
}

impl Pages {
    pub(crate) fn new(waker: Option<GpuWaker>) -> Option<Self> {
        let (asks, asked) = channel::<(String, Vec<Wanted>, u64)>();
        let (answer, answers) = channel();
        // sched: exempt one thread that only waits on the page server's answers (its drawing is that process's, one
        // ask at a time), as the loader thread waits on the server's sources
        std::thread::Builder::new()
            .name("moga-stage pages".into())
            .spawn(move || {
                while let Ok((origin, wanted, budget)) = asked.recv() {
                    let got = ask(&origin, &wanted, budget);
                    if matches!(got, Answer::Waiting) {
                        std::thread::sleep(Duration::from_secs(1));
                    }
                    if answer.send(got).is_err() {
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
            failed: None,
            still: (i64::MIN, 0),
            said: HashSet::new(),
        })
    }

    /// Hands in the page frames that came since the last frame drawn, and says each page that could not be drawn
    /// (`unplayable`, as the engine page says it: studio/features/stage-page.ts `unplayable`).
    pub(crate) fn take(
        &mut self,
        handed: &std::cell::RefCell<Handed>,
        events: &mut Vec<(&'static str, serde_json::Value)>,
    ) {
        loop {
            let got = match self.answers.try_recv() {
                Ok(got) => got,
                Err(TryRecvError::Empty | TryRecvError::Disconnected) => return,
            };
            self.busy = false;
            match got {
                Answer::Drawn { pages, errors } => {
                    let mut handed = handed.borrow_mut();
                    for p in pages {
                        if let Err(e) = handed.hand(&p.key, p.frame, p.width, p.height, p.rgba) {
                            log::warn!("stage: page {e}");
                        }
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

    /// Asks for the pages the frame just drawn wanted (`wanted`, `Handed::take_wanted`) unless an ask is out: playing,
    /// each for the film frame after (`fps`), so it lands in time for it; resting, those still owed their frame, again
    /// until they give it or [`STILL_TRIES`] run out.
    pub(crate) fn want(&mut self, origin: &str, wanted: Vec<Wanted>, film: i64, playing: bool) {
        if self.busy || self.failed.is_some() || origin.is_empty() || wanted.is_empty() {
            return;
        }
        let list: Vec<Wanted> = if playing {
            self.still = (i64::MIN, 0);
            wanted
                .into_iter()
                .map(|w| Wanted {
                    t: w.t + 1.0 / w.fps.max(1.0),
                    frame: w.frame + 1,
                    owed: true,
                    // the names this frame's page is kept under are not the next one's
                    names: vec![],
                    ..w
                })
                .collect()
        } else {
            if !wanted.iter().any(|w| w.owed) {
                return;
            }
            if self.still.0 != film {
                self.still = (film, 0);
            }
            if self.still.1 >= STILL_TRIES {
                return;
            }
            self.still.1 += 1;
            wanted
        };
        let budget = if playing {
            PLAYING_BUDGET
        } else {
            RESTING_BUDGET
        };
        if self.asks.send((origin.to_owned(), list, budget)).is_ok() {
            self.busy = true;
        }
    }

    /// A composition loaded again: a page server that failed is asked again, and each failure is said again.
    pub(crate) fn reset(&mut self) {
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

/// The page server's frames for `wanted` (server/pages.ts): `[u32 LE n][n bytes JSON][u32 LE m][m bytes RGBA]`, the
/// JSON naming where in the bytes each page's frame is.
fn ask(origin: &str, wanted: &[Wanted], budget: u64) -> Answer {
    let body = json!({ "pages": wanted, "budget": budget });
    let bytes = match ureq::post(format!("{origin}/api/pages"))
        .send_json(body)
        .and_then(|mut r| r.body_mut().with_config().limit(u64::MAX).read_to_vec())
    {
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
            let px = rgba
                .get(p.offset..p.offset + p.len)
                .ok_or("a page past the bytes")?;
            Ok(Page {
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
}
