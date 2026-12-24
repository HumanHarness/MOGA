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
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, TryRecvError, channel};
use std::time::{Duration, Instant};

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
    /// the page server itself failed (it stopped, Chromium did not download): asked again after a wait
    Failed(String),
}

/// One ask, as the thread that asks takes it.
struct Asked {
    origin: String,
    wanted: Vec<Wanted>,
    budget: u64,
    /// how many times in a row the page server failed before it
    failures: u32,
}

/// A page server that failed: how many times in a row, and until when it is left alone. The thread that asks sets it
/// and wakes the view by it, so the woken view is never too early to ask.
#[derive(Clone, Copy)]
struct Alone {
    times: u32,
    until: Instant,
}

/// The pages asked of the page server, a thread of its own asking.
pub(crate) struct Pages {
    asks: Sender<Asked>,
    answers: Receiver<(Answer, Option<Alone>)>,
    /// an ask is out
    busy: bool,
    failed: Option<Alone>,
    /// the still frame last asked for, and how many times
    still: (i64, u32),
    /// what was said to the Studio already (a page's src and its error), said once
    said: HashSet<String>,
}

/// How long an ask waits for its answer. The server gives a page process that says nothing up before this
/// (server/pages.ts `ANSWER_MS`): this is for a server that does not answer either.
const ANSWERED: Duration = Duration::from_secs(90);

/// How long the page server is left alone after failing `times` in a row: a second, twice as long each time, a minute
/// at most. A page process that ends is started again by the next ask, and a download that failed is tried again.
fn left_alone(times: u32) -> Duration {
    Duration::from_secs(1 << times.saturating_sub(1).min(6)).min(Duration::from_secs(60))
}

impl Pages {
    pub(crate) fn new(waker: Option<GpuWaker>) -> Option<Self> {
        let (asks, asked) = channel::<Asked>();
        let (answer, answers) = channel();
        // sched: exempt one thread that only waits on the page server's answers (its drawing is that process's, one
        // ask at a time), as the loader thread waits on the server's sources
        std::thread::Builder::new()
            .name("moga-stage pages".into())
            .spawn(move || {
                let mut next = asked.recv().ok();
                while let Some(one) = next {
                    let got = ask(&one.origin, &one.wanted, one.budget);
                    let alone = matches!(got, Answer::Failed(_)).then(|| {
                        let times = one.failures + 1;
                        let until = Instant::now() + left_alone(times);
                        Alone { times, until }
                    });
                    if matches!(got, Answer::Waiting) {
                        std::thread::sleep(Duration::from_secs(1));
                    }
                    if answer.send((got, alone)).is_err() {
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
            let (got, alone) = match self.answers.try_recv() {
                Ok(got) => got,
                Err(TryRecvError::Empty | TryRecvError::Disconnected) => return,
            };
            self.busy = false;
            self.failed = alone;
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

    /// Asks for the pages the frame just drawn wanted (`wanted`, `Handed::take_wanted`) unless an ask is out: playing,
    /// each for the film frame after (`fps`), so it lands in time for it; resting, those still owed their frame, again
    /// until they give it or [`STILL_TRIES`] run out.
    pub(crate) fn want(&mut self, origin: &str, wanted: Vec<Wanted>, film: i64, playing: bool) {
        let alone = self.failed.is_some_and(|a| Instant::now() < a.until);
        if self.busy || alone || origin.is_empty() || wanted.is_empty() {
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
        let ask = Asked {
            origin: origin.to_owned(),
            wanted: list,
            budget,
            failures: self.failed.map_or(0, |a| a.times),
        };
        if self.asks.send(ask).is_ok() {
            self.busy = true;
        }
    }

    /// A composition loaded again: a page server that failed is asked at once, and each failure is said again.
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
        .config()
        .timeout_global(Some(ANSWERED))
        .build()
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

    /// A page server that fails `failures` times, then draws: how each ask was answered.
    fn failing(failures: usize) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", server.local_addr().unwrap());
        let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = asked.clone();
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
                let _ = s.read_exact(&mut vec![0; len]);
                let n = count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let answer = if n < failures {
                    framed(json!({ "error": "it stopped" }), &[])
                } else {
                    framed(
                        json!({ "pages": [{ "key": "a.html#0", "frame": 3, "width": 1, "height": 1, "offset": 0, "len": 4 }] }),
                        &[9; 4],
                    )
                };
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: {}\r\n\r\n",
                    answer.len()
                );
                let _ = s.write_all(&answer);
            }
        });
        (origin, asked)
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
        let handed = std::cell::RefCell::new(Handed::default());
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
            pages.take(&handed, &mut events);
            pages.want(&origin, wanted(), 3, false);
            draws += 1;
            assert!(
                woken.recv_timeout(Duration::from_secs(20)).is_ok(),
                "never woken"
            );
            if draws == 1 {
                // a view busy drawing comes to the failure late, and is in time for the next wake
                std::thread::sleep(Duration::from_millis(100));
            }
            pages.take(&handed, &mut events);
        }
        assert!(
            began.elapsed() >= left_alone(1) && draws < 6,
            "{draws} draws"
        );
        assert_eq!(events.len(), 1, "said once: {events:?}");
        assert!(left_alone(3) > left_alone(2) && left_alone(40) == left_alone(30));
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
