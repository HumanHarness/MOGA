//! The preview drawn natively by MOGA's engine (#1499, prototype): a GPU view (`moga/stage`, nsh-gpu) whose renderer
//! compiles the composition's engine source and draws it with the engine's `Renderer` on the Studio's own wgpu device,
//! straight into the view's frame (an IOSurface on macOS, shown by the window server without a copy). It replaces the
//! engine page in a web view (`runtime/engine-stage.html`, the engine as Wasm over WebGPU); the Studio speaks to it
//! with props, and it answers with events (`studio/features/native-stage.tsx`).
//!
//! Props: `load`, the Studio's load (its number, a space, then the URL of `/api/engine-source` for what is shown: its
//! answer names the files, the runtime folder whose faces the stage uses and the project folder clips are opened
//! from), each fetched and answered with `loaded` or `error`; `t`, the time shown while paused, in
//! seconds; `plays`, how many plays the Studio asked, each starting the clock again from `t` (the same `t` too, so a
//! play from where the last one started plays from there again); `playing`; `held`, `t` is where a pause took the film as far as the Studio heard: the frame
//! drawn last is held, and `shown` says which it is; `request`, the Studio's frame request (studio/features/frame-owed.ts); `follow`, the ids whose
//! boxes each frame drawn while playing answers; `realTime`, the Studio's choice of how it plays, or null for the
//! composition's own (real time for a track composition, exact for a layer composition: #1534); `blendModes`, true once
//! the Studio opened a menu of blend modes, so the shader of those that read what is under them is made ahead (as it
//! is for a film that has one) where that holds up no frame; `asks`, requests of the engine protocol (engine/src/protocol.rs:
//! `boxes`, `hit`, `values`, `shown` …) as `[{ id, ask }]`, each answered once; `tune` `{ over, url, asWritten }`, values
//! tuned and not yet written, drawn in place of the source's own: set in the compiled composition when they can be
//! (`Comp::tune`, the next frame draws them), else compiled (`url`: the load's source fetched with them); `view`
//! `{ x, y, width, height }`, where the whole frame is in the view as shares of its width and height (the Studio's
//! preview canvas draws only the part of a zoomed or moved frame inside its body: studio/features/preview-view.ts), or
//! null to fit it whole; `viewpoint` `{ n, view: { eye, axes, lens } | null }`, the Studio's viewpoint (#1769: a
//! point of view that is not in the document), drawn, measured and hit from in place of the composition's cameras
//! (none: they film), set again on each composition loaded or tuned, its number `n` said with every `answer` and
//! `time` (`viewpoint`) so the Studio takes no box measured from another, and told with `viewpoint` `{ n }` once a frame
//! is drawn from it. Events: `loaded`
//! `{ width, height, fps, rate, duration, pickable, locked, codeLayers, tracks }` (`tracks`: its videos are on tracks) once a source is drawn, `error` `{ message }` when one cannot be,
//! `shown` `{ request, t }` once a frame is drawn for a request, `time` `{ t, plays, boxes? }` each film frame drawn while
//! playing (at the composition's rate, not the display's), `waiting` `{ waiting }` when exact playing starts or stops
//! falling behind the clock for a frame not drawn in time or running slower than its rate, paced by what its frames cost (what mutes its sound while it waits), `answer` `{ id, answer }` or `{ id, error }`, `tuned` `{}` or `{ error }` once a tune is drawn or cannot be, `unplayable` `{ src, message, html, failed }` for an `<Html>` page the page server could not draw (or the page server itself, `src` empty: crate::pages), and `ended` `{ plays }`.
//!
//! The engine's protocol `Session` keeps what the web's engine worker keeps (the composition, its faces and clips,
//! solo and hide), so a request is answered here as it is there: one protocol on every platform (docs/decisions/web.md,
//! rule 1).
//!
//! A source is fetched and compiled, and its faces read, on a thread of its own (`Loader`), one at a time and the newest
//! of those asked, so the render thread keeps drawing the frame before until it lands, and wakes the view when it has.
//! The same source again keeps what is drawn, compiled once. Playing, the view runs on the display's clock (#2226:
//! `GpuRenderer::animating`): each display frame shows the film frame due when it reaches the screen
//! (`GpuFrame::shown_at`, #2225), and one that falls in the film frame already shown keeps it on screen
//! (`GpuFrame::keep`), drawing and presenting nothing; a timer thread waking the view instead missed display frames
//! by its lateness (about 15.6 ms on Windows), which made the film judder. Playing in real time with sound, the film's
//! time is the sound card's (#2227: `Speaker::heard`), so the sound plays on by itself and the picture follows it;
//! without sound, and playing exact, it is the display's. The frame is drawn at the view's size in pixels, the
//! composition where `view` puts it, or fitted and centred, as moga-play draws it into its window.

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, TryRecvError, channel};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use moga_gpu::changed::{Files, Fingerprint, Frames, files_named};
use moga_gpu::format::{self, Comp};
use moga_gpu::frame_cache::disk::{DiskSlot, Store};
use moga_gpu::frame_cache::{FrameCache, Place, Target, painted_whole};
use moga_gpu::gpu::{Making, Renderer};
use moga_gpu::media::files_read;
use moga_gpu::outside::handed::{Handed, HandedRenderer};
use moga_gpu::playback::{FrameCosts, Heavy, PREROLL, Playback, REST, frame_on};
use moga_gpu::protocol::{At, RateIn, Request, Session, Step, tune_in_place};
use moga_gpu::scene::page_part;
use moga_gpu::time::Rate;

use crate::sound::Speaker;
use nsh_core::JsonValue;
use nsh_gpu::{GpuContext, GpuFrame, GpuRenderer, GpuWaker, wgpu};
use serde_json::json;

/// Where the whole frame is in the view (`view`): its top left and width, as shares of the view's width and height
/// (its height follows from the film's).
#[derive(serde::Deserialize, Clone, Copy, PartialEq, Debug)]
struct Placed {
    x: f64,
    y: f64,
    width: f64,
}

/// The view's pixels, and how its frames are drawn: fewer pixels when the preview is set to a lower resolution, and
/// `still` when its motion blur is off.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Sizes {
    view: (u32, u32),
    drawn: (u32, u32),
    /// web pages are drawn at one part in this many of their size
    pages: u32,
    still: bool,
}

impl Sizes {
    /// Every pixel of the view drawn.
    #[cfg(test)]
    fn whole(view: (u32, u32)) -> Self {
        Sizes {
            view,
            drawn: view,
            pages: 1,
            still: false,
        }
    }

    /// The picked resolution is a share of the composition's own pixels (`scale`). A view that shows it smaller than
    /// that already draws no more pixels than were picked. Full draws every pixel of the view, zoomed in too. Pages are
    /// painted no larger than either needs.
    fn of(film: (f64, f64), view: (u32, u32), placed: Option<Placed>, scale: Option<f64>) -> Self {
        let shown = placing(film, (f64::from(view.0), f64::from(view.1)), placed)[0];
        let share = scale.map_or(1.0, |scale| scale / shown);
        let drawn = if share < 1.0 {
            let part = |n: u32| ((f64::from(n) * share).ceil() as u32).clamp(1, n.max(1));
            (part(view.0), part(view.1))
        } else {
            view
        };
        Sizes {
            view,
            drawn,
            pages: page_part(shown * share.min(1.0)),
            still: false,
        }
    }
}

/// Where a frame is drawn, as the frame cache finds it ([`FrameCache::show_place`]): the film frame, the view's size,
/// the pixels drawn and whether still, where the Studio puts the frame in it, and the viewpoint it is drawn from ([`Seen::from`]). What
/// the composition is, the cache's edits count.
fn place_of(film: i64, sizes: Sizes, placed: Option<Placed>, seen_from: u64) -> Place {
    let mut h = DefaultHasher::new();
    (film, sizes, seen_from).hash(&mut h);
    placed
        .map(|p| [p.x, p.y, p.width].map(f64::to_bits))
        .hash(&mut h);
    Place {
        at: h.finish(),
        film,
    }
}

/// Ask once per pause and place. Otherwise each wake would ask again for any disk hits
/// that did not fit in memory.
#[derive(Default)]
struct PausedRead(Option<u128>);

impl PausedRead {
    fn window(
        &mut self,
        paused: Option<u128>,
        film: i64,
        fps: f64,
        ends: i64,
    ) -> std::ops::RangeInclusive<i64> {
        let first = match paused {
            None => film + 1,
            Some(_) if paused == self.0 => ends,
            Some(_) => film,
        };
        self.0 = paused;
        first..=(film + (fps * PREROLL).ceil() as i64).min(ends - 1)
    }
}

/// The matrix that draws a frame of `film` (width, height) into a view of `view` pixels: where `placed` says, or fitted
/// and centred.
fn placing(film: (f64, f64), view: (f64, f64), placed: Option<Placed>) -> [f64; 6] {
    let (w, h) = view;
    match placed {
        Some(p) if film.0 > 0.0 => {
            let k = p.width * w / film.0;
            [k, 0.0, 0.0, k, p.x * w, p.y * h]
        }
        _ => {
            let k = (w / film.0).min(h / film.1);
            [
                k,
                0.0,
                0.0,
                k,
                (w - film.0 * k) / 2.0,
                (h - film.1 * k) / 2.0,
            ]
        }
    }
}

/// The film frame last drawn while playing, at the view's sizes and place, with what it drew: None when it came from
/// the frame cache, which shows it again by its place.
type Last = (i64, Sizes, Option<Placed>, Option<moga_gpu::Prims>);

/// A picture on the screen, as the frame cache names it: its place, which has the view's size, and its stamp.
#[derive(PartialEq)]
struct Picture {
    frame: u128,
    stamp: String,
    format: wgpu::TextureFormat,
}

/// What `/api/engine-source` answers (server/http.ts).
#[derive(serde::Deserialize)]
struct Source {
    entry: Option<String>,
    /// the language its words are drawn in, when not the one it is written in
    lang: Option<String>,
    #[serde(default)]
    files: HashMap<String, String>,
    /// the server's runtime folder: the stage's faces (`stage.html`'s stylesheets) and the packs'
    runtime: Option<String>,
    /// the project's folder: its own faces, and the clips and pictures the composition names
    dir: Option<String>,
    /// each element the Studio can pick, by id, with the group it is in (ops/engine-preview.ts `pickable`)
    pickable: Option<JsonValue>,
    /// the elements a click on the frame passes, locked themselves or by what holds them; absent when none is
    #[serde(default)]
    locked: Vec<String>,
    /// its `Html` elements: what a region circled on them is about; absent when it has none
    #[serde(default, rename = "codeLayers")]
    code_layers: Vec<String>,
    /// the project's working colour space, BT.709's linear RGB to its own (docs/decisions/colour.md#project-colour);
    /// absent or null on the built-in path
    #[serde(default)]
    working: Option<[[f64; 3]; 3]>,
    /// this computer's monitor view, the display and view of the project's colour configuration the preview draws
    /// through (ops/colour-views.ts previewView); absent or null for MOGA's own output
    #[serde(default, rename = "monitorView")]
    monitor_view: Option<DisplayView>,
    skipped: Option<String>,
    error: Option<String>,
}

#[derive(serde::Deserialize, Clone)]
struct DisplayView {
    display: String,
    view: String,
}

/// A source compiled, with the faces it may use and the folder its clips are opened from: what the loader thread
/// hands the render thread, which makes the session (the engine's painter holds decoders, which stay on the thread
/// that opened them).
struct Compiled {
    comp: Comp,
    faces: moga_gpu::fonts::Used,
    dir: String,
    pickable: JsonValue,
    locked: Vec<String>,
    code_layers: Vec<String>,
    sounds: Vec<moga_gpu::mix::Sound>,
    /// what is done to their mix as a whole (docs/decisions/media.md#loudness)
    master: moga_gpu::sounds::Master,
    working: moga_gpu::colour::Working,
    view: Option<DisplayView>,
    /// the file each clip is read from as it opens: its own or a proxy
    read: moga_gpu::media::Read,
    /// when the loader's steps were done
    steps: Option<crate::open_stats::Loaded>,
}

/// A source drawn: the engine's session holding it, with its faces and clips.
struct Loaded {
    session: Session,
    rate: RateIn,
    /// its videos are on tracks (`<Video track>`): it plays in real time unless the Studio says otherwise
    tracks: bool,
    /// its project has a colour configuration
    config: bool,
}

/// Whether a composition's videos are on tracks: the converter writes `track` on every video of a track composition
/// (`engine/convert-core.ts`), and only on theirs.
fn on_tracks(nodes: &[format::Node]) -> bool {
    nodes.iter().any(|n| {
        (n.kind == format::Kind::Video
            && matches!(n.props.get("track"), Some(format::Param::Fixed(format::Value::Str(t))) if !t.is_empty()))
            || on_tracks(&n.children)
    })
}

impl Compiled {
    /// The session for it, on the render thread: its faces registered (the loader read them) and its clips opened
    /// from the project's folder, against the clock.
    fn open(self, real_time: Option<bool>) -> Result<Loaded, String> {
        let tracks = on_tracks(&self.comp.nodes);
        // the page's faces, never the device's: what the stage, the web version and an export draw with
        let mut session = Session::new(false);
        session.painter.media = Some(
            moga_gpu::media::Media::new(moga_gpu::media::native(), self.dir)
                .told(self.read)
                // a frame not decoded in time is skipped, the one before held
                .pace(moga_gpu::media::Pace::Live),
        );
        let mut config = false;
        if let Some(media) = &mut session.painter.media {
            media.set_real_time(real_time.unwrap_or(tracks));
            config = media.has_colour_config();
        }
        self.faces.register(&mut session.painter);
        session.painter.working = self.working;
        if let Some(v) = &self.view {
            // found in the config the project's moga.json names (the session's media reads it); a view it lacks draws
            // MOGA's own output, and the Studio's view chip says the view is lost
            let ask = Request::View {
                display: Some(v.display.clone()),
                view: Some(v.view.clone()),
            };
            if let Err(e) = session.answer(ask, None) {
                log::warn!("display view {} / {}: {e}", v.display, v.view);
            }
        }
        let rate = RateIn {
            num: self.comp.rate.num,
            den: self.comp.rate.den,
        };
        session.comp = Some(self.comp);
        Ok(Loaded {
            session,
            rate,
            tracks,
            config,
        })
    }
}

/// What the loader answers a load or a tune with.
enum Fetched {
    Loading(Option<u64>, String),
    /// the source compiled, by its hash (0 for one loaded with values tuned), and the versions of the files it names
    /// ([`Stamped`]), which it opens
    Compiled(u64, Box<Compiled>, Files),
    /// the source drawn with values tuned and not yet written (or with none any more, `over` false): its composition, the
    /// faces it may use, and the tune it answers (`Stage::tunes`)
    Tuned {
        comp: Box<Comp>,
        faces: Vec<moga_gpu::fonts::Face>,
        over: bool,
        seq: u64,
    },
    /// a tune that did not compile, and the tune it answers: what is drawn stays
    Untuned(String, u64),
    /// what else of the project any frame may show ([`Stamped`]): its fonts, and its pages with the hash of each one's
    /// folder. Asked with each load
    Stamp(String, HashMap<String, u128>),
    /// the same source as the one compiled before it (by its hash): nothing compiled again
    Unchanged(u64),
    Failed(String),
}

/// Fetches and compiles the sources asked for, one at a time, on a thread of its own: a load asked while one compiles
/// waits for it, and of those waiting only the newest is fetched. A source the same as the last one compiled is not compiled
/// again (the Studio loads the same URL again for its own reasons, and a TSX composition's compile takes as much memory
/// as the composition many times over: two at once held 65 MB more at their peak).
struct Loader {
    asks: Sender<Ask>,
    answers: Receiver<(u64, Fetched)>,
}

/// What the loader is asked.
enum Ask {
    /// a load's URL; `tuned` when it carries values tuned and not yet written, so its source is no base for a tune
    Load {
        seq: u64,
        url: String,
        tuned: bool,
        drawn: u64,
        stamp: String,
        media: Files,
        strip: Option<u64>,
    },
    /// values tuned on what was loaded last (`tune`), with the tune's number (`Stage::tunes`)
    Tune(Tune, u64),
}

/// Values tuned and not yet written, on what was loaded last: `over` by element id and prop (null: none any more),
/// `url` the load's own with them, `as_written` when the load is a TSX composition as written (not the converter's).
#[derive(serde::Deserialize, Clone)]
struct Tune {
    over: Option<JsonValue>,
    url: String,
    #[serde(rename = "asWritten", default)]
    as_written: bool,
}

/// The source last loaded with nothing tuned, with the spans the engine can edit in it: a tune of a value written
/// there as itself is set in place and compiled again here, in milliseconds, as the engine page does
/// (runtime/engine-tune.ts); any other is loaded again with the tune, which the server converts.
struct Untuned {
    entry: String,
    lang: Option<String>,
    files: HashMap<String, String>,
    editable: Vec<format::Editable>,
    faces: Vec<moga_gpu::fonts::Face>,
}

impl Loader {
    fn new(waker: Option<GpuWaker>) -> Option<Self> {
        let (asks, asked) = channel::<Ask>();
        let (answer, answers) = channel();
        std::thread::Builder::new()
            .name("moga-stage-load".into())
            .spawn(move || {
                // A newer load may supersede a compilation before the stage opens it.
                // Reuse only a source and file stamp the stage actually drew.
                let mut last = 0;
                let mut untuned: Option<Untuned> = None;
                // the fonts' stylesheets, which hardly change from one load to the next
                let mut sheets = moga_gpu::fonts::Sheets::default();
                // the files the composition compiled last names ([`files_named`]): None, every file
                let mut named: Option<Vec<String>> = None;
                let mut plan = crate::pages::Plan::default();
                // those files as told last
                let mut stamped = Stamped::default();
                let mut project: Option<String> = None;
                // the load whose pages' folders were still being hashed when it was drawn, and when to ask again
                let mut late: Option<(u64, Duration)> = None;
                // ends once the stage lets its loader go
                loop {
                    let first = match late {
                        None => match asked.recv() {
                            Ok(first) => first,
                            Err(_) => return,
                        },
                        Some((seq, wait)) => match asked.recv_timeout(wait) {
                            Ok(first) => first,
                            Err(RecvTimeoutError::Disconnected) => return,
                            Err(RecvTimeoutError::Timeout) => {
                                let Some(origin) = &project else {
                                    late = None;
                                    continue;
                                };
                                let now = stamp(origin, named.as_deref(), &plan);
                                late = now.late.then(|| (seq, (wait * 2).min(FOLDERS_MOST)));
                                // not its clips and pictures: one replaced since is drawn once a load opens it
                                if now.stamp != stamped.stamp {
                                    stamped.stamp = now.stamp;
                                    let told = Fetched::Stamp(stamped.stamp.clone(), now.folders);
                                    if answer.send((seq, told)).is_err() {
                                        return;
                                    }
                                    if let Some(waker) = &waker {
                                        waker.wake();
                                    }
                                }
                                continue;
                            }
                        },
                    };
                    // of those waiting, the newest load and the newest tune after it: a tune before a load is of
                    // what that load replaces
                    let (mut load, mut tune) = (None, None);
                    for ask in std::iter::once(first).chain(asked.try_iter()) {
                        match ask {
                            Ask::Load {
                                seq,
                                url,
                                tuned,
                                drawn,
                                stamp,
                                media,
                                strip,
                            } => {
                                load = Some((seq, url, tuned, drawn, (stamp, media), strip));
                                tune = None;
                            }
                            Ask::Tune(t, seq) => tune = Some((t, seq)),
                        }
                    }
                    let mut answered = vec![];
                    // A load already compiling can finish after the next one was requested.
                    let load_seq = load.as_ref().map_or(0, |(seq, ..)| *seq);
                    if let Some((_, url, tuned, drawn, (stamp_shown, media_shown), strip)) = load {
                        let origin = url
                            .split_once("/api/engine-source")
                            .map(|(o, _)| o.to_owned());
                        if project != origin {
                            last = 0;
                            untuned = None;
                            project = origin.clone();
                        }
                        answered.push(Fetched::Loading(strip, origin.clone().unwrap_or_default()));
                        let mut stamp_now = None;
                        let begun = Instant::now();
                        let mut read = begun;
                        let mut drawn = match fetch(&url) {
                            Ok(body) => {
                                read = Instant::now();
                                let hash = hash_of(&body);
                                // the same source naming files that stand as they did: nothing to open again. A file
                                // it names replaced is opened again (a new `Media`), as the clips already open read
                                // on from the file they opened, and drew the old clip again under the new version
                                let same = hash == last
                                    && hash == drawn
                                    && stamp_shown == stamped.stamp
                                    && media_shown == stamped.media
                                    && !tuned
                                    && {
                                        let now = origin
                                            .as_deref()
                                            .map(|o| stamp(o, named.as_deref(), &plan))
                                            .unwrap_or_default();
                                        let same = now.stamp == stamped.stamp
                                            && now.media == stamped.media;
                                        stamp_now = Some(now);
                                        same
                                    };
                                if same {
                                    Fetched::Unchanged(hash)
                                } else {
                                    stamp_now = None;
                                    match compile(&body, &mut sheets) {
                                        Ok((compiled, base)) => {
                                            last = if tuned { 0 } else { hash };
                                            untuned = (!tuned).then_some(base);
                                            named = files_named(&compiled.comp);
                                            plan = crate::pages::Plan::new(&compiled.comp);
                                            Fetched::Compiled(
                                                last,
                                                Box::new(compiled),
                                                Files::new(),
                                            )
                                        }
                                        Err(message) => Fetched::Failed(message),
                                    }
                                }
                            }
                            Err(message) => Fetched::Failed(message),
                        };
                        // the files it names as they are now, before it is drawn: frames are kept under them
                        let compiled_at = Instant::now();
                        if let Some(origin) = &origin {
                            let mut now =
                                stamp_now.unwrap_or_else(|| stamp(origin, named.as_deref(), &plan));
                            late = now.late.then_some((load_seq, FOLDERS_AGAIN));
                            let folders = std::mem::take(&mut now.folders);
                            answered.push(Fetched::Stamp(now.stamp.clone(), folders));
                            if let Fetched::Compiled(_, _, media) = &mut drawn {
                                media.clone_from(&now.media);
                            }
                            stamped = now;
                        }
                        if let Fetched::Compiled(_, compiled, _) = &mut drawn {
                            compiled.steps = Some(crate::open_stats::Loaded {
                                asked: begun,
                                read,
                                compiled: compiled_at,
                                told: Instant::now(),
                            });
                        }
                        answered.push(drawn);
                    }
                    if let Some((t, seq)) = tune {
                        last = 0;
                        answered.push(retune(&t, seq, untuned.as_ref(), &mut sheets));
                    }
                    for fetched in answered {
                        if answer.send((load_seq, fetched)).is_err() {
                            return;
                        }
                    }
                    if let Some(waker) = &waker {
                        waker.wake();
                    }
                }
            })
            .ok()?;
        Some(Self { asks, answers })
    }
}

/// A source's hash, never 0 (no source drawn).
fn hash_of(body: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    body.hash(&mut hasher);
    hasher.finish().max(1)
}

/// `url`'s source, as `/api/engine-source` answers it.
fn fetch(url: &str) -> Result<String, String> {
    ureq::get(url)
        .call()
        .map_err(|e| format!("engine source: {e}"))?
        .body_mut()
        .read_to_string()
        .map_err(|e| format!("engine source: {e}"))
}

/// How long after a load whose pages' folders were still being hashed the server is asked for them again: twice as long
/// each time, up to [`FOLDERS_MOST`]. The server goes on with the hash meanwhile, and answers once it has it.
// sched: exempt waits between asks, not a resource held here
const FOLDERS_AGAIN: Duration = Duration::from_secs(1);
// sched: exempt the same
const FOLDERS_MOST: Duration = Duration::from_secs(8);

/// `/api/baked-stamp`'s answer.
#[derive(serde::Deserialize, Default)]
struct Told {
    stamp: String,
    #[serde(default)]
    files: Files,
}

/// The project's files as [`stamp`] found them.
#[derive(Default)]
struct Stamped {
    /// what any frame may show: the project's fonts and the composition's pages (and with no names known, every file)
    stamp: String,
    /// the version of each clip and picture the composition names: one replaced draws again only the frames that show
    /// it ([`Fingerprint`])
    media: Files,
    /// the hash of each page's folder, by the page's src
    folders: HashMap<String, u128>,
    /// a folder was still being hashed: it has a hash later
    late: bool,
}

/// The project's files as the server has them (`/api/baked-stamp`), of media only those `named`, each on its own: a clip
/// the composition does not use, added or replaced, leaves its frames kept. None named: one stamp for every file. Empty
/// when the server does not answer, so frames are kept under the source alone.
///
/// A page whose folder has no hash in time is named as missing and left out of the folders, so what shows it is drawn
/// and not kept ([`crate::pages::Delivery::complete`]), and the rest of the composition is kept as ever. The loader asks
/// again until it has one.
fn stamp(origin: &str, named: Option<&[String]>, plan: &crate::pages::Plan) -> Stamped {
    let url = format!("{origin}/api/baked-stamp");
    let told = match named {
        Some(files) => ureq::post(url).send_json(json!({ "files": files })),
        None => ureq::get(url).call(),
    }
    .ok()
    .and_then(|mut r| r.body_mut().read_json::<Told>().ok())
    .unwrap_or_default();
    let Told {
        mut stamp,
        files: media,
    } = told;
    let mut folders = HashMap::new();
    let mut late = false;
    let until = Instant::now() + crate::pages::FOLDERS_LIMIT;
    if !stamp.is_empty() {
        for src in plan.sources() {
            use crate::pages::Folder;
            match crate::pages::folder(origin, src, until.saturating_duration_since(Instant::now()))
            {
                Folder::Hash(hash) => {
                    folders.insert(src.clone(), hash);
                    stamp.push_str(&format!("-{hash:032x}"));
                }
                missing @ (Folder::None | Folder::Later) => {
                    late |= missing == Folder::Later;
                    stamp.push_str(&format!("-missing:{src}"));
                }
            }
        }
    }
    Stamped {
        stamp,
        media,
        folders,
        late,
    }
}

/// Fills in a row that keep nothing (a clip that never comes, a frame that never draws whole, no room) before a resting
/// preview stops filling until it rests again.
const FILL_TRIES: u32 = 30;

/// `drawn` laid out in a view: the composition where the Studio's canvas puts it (`placed`), or fitted and centred, at
/// the pixels the view's frames are drawn at.
fn lay_out(drawn: &mut moga_gpu::scene::Frame, sizes: Sizes, placed: Option<Placed>) {
    if sizes.still {
        drawn.stop();
    }
    let (w, h) = (f64::from(sizes.view.0), f64::from(sizes.view.1));
    let (width, height) = (f64::from(sizes.drawn.0), f64::from(sizes.drawn.1));
    let [a, _, _, d, x, y] = placing((drawn.width, drawn.height), (w, h), placed);
    let (across, down) = (width / w, height / h);
    let matrix = [a * across, 0.0, 0.0, d * down, x * across, y * down];
    drawn.lay_in(matrix, (width, height));
    drawn.shown_at(matrix[0], sizes.pages);
}

/// The frames the frame cache keeps on disk, through the project's server: `out/baked/engine/`, within the preview's
/// bake budget (`ops/engine-baked.ts`), the store the web version's baked frames are kept in.
struct Baked {
    origin: String,
    timeout: Duration,
    /// the server's word on what it let go of, in milliseconds since 1970 (`x-moga-let-go`); 0 for nothing yet
    let_go: AtomicU64,
    /// since when the film has stood as it does, in milliseconds since 1970 (`x-moga-since`)
    since: AtomicU64,
}

/// Where the frame cache keeps frames on disk: the server at `origin`.
fn baked_store(origin: &str) -> Arc<dyn Store> {
    Arc::new(Baked {
        origin: origin.to_owned(),
        timeout: Duration::from_secs(5),
        let_go: Default::default(),
        since: Default::default(),
    })
}

impl Store for Baked {
    fn get(&self, name: &str) -> Option<Vec<u8>> {
        self.limited(name, 64 << 20)
    }
    fn limited(&self, name: &str, max: u64) -> Option<Vec<u8>> {
        let mut answer = ureq::get(format!("{}/baked/engine/{name}", self.origin))
            .config()
            .timeout_global(Some(self.timeout))
            .build()
            .call()
            .ok()?;
        answer
            .body_mut()
            .with_config()
            .limit(max.min(64 << 20))
            .read_to_vec()
            .ok()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> bool {
        // The view joins this writer on destruction, including when the local server stops answering.
        match ureq::put(format!("{}/baked/engine/{name}", self.origin))
            .header("x-moga-since", self.since.load(Relaxed).to_string())
            .config()
            .timeout_global(Some(self.timeout))
            .build()
            .send(bytes)
        {
            Ok(response) => {
                let gone = response.headers().get("x-moga-let-go");
                if let Some(ms) = gone.and_then(|v| v.to_str().ok()?.parse().ok()) {
                    self.let_go.store(ms, Relaxed);
                }
                response.status() == 204
            }
            Err(e) => {
                log::debug!("stage: frame not kept on disk: {e}");
                false
            }
        }
    }

    fn let_go(&self) -> Option<std::time::SystemTime> {
        let ms = self.let_go.load(Relaxed);
        (ms > 0).then(|| std::time::SystemTime::UNIX_EPOCH + Duration::from_millis(ms))
    }

    fn stands(&self, when: std::time::SystemTime) {
        let since = when.duration_since(std::time::SystemTime::UNIX_EPOCH);
        self.since
            .store(since.map_or(0, |d| d.as_millis() as u64), Relaxed);
    }
}

/// The source drawn with values tuned: set in place in the untuned source where each is written as itself, else the
/// load's source fetched again with them.
fn retune(
    t: &Tune,
    seq: u64,
    base: Option<&Untuned>,
    sheets: &mut moga_gpu::fonts::Sheets,
) -> Fetched {
    let over = t.over.is_some();
    let in_place = base.and_then(|u| {
        let source = u.files.get(&u.entry)?;
        let text = match &t.over {
            Some(over) => tuned_source(source, &u.editable, over, t.as_written)?,
            None => source.clone(),
        };
        let files = &u.files;
        let compiled = format::compile_in(&u.entry, u.lang.as_deref(), &|p| {
            if p == u.entry {
                Some(text.clone())
            } else {
                files.get(p).cloned()
            }
        });
        Some((compiled, u.faces.clone()))
    });
    let (compiled, faces) = match in_place {
        Some(done) => done,
        None => match fetch(&t.url).and_then(|body| compile(&body, sheets)) {
            Ok((compiled, base)) => {
                return Fetched::Tuned {
                    comp: Box::new(compiled.comp),
                    faces: base.faces,
                    over,
                    seq,
                };
            }
            Err(message) => return Fetched::Untuned(message, seq),
        },
    };
    match errors_of(&compiled).and_then(|()| compiled.comp.ok_or_else(|| "nothing compiled".into()))
    {
        Ok(comp) => Fetched::Tuned {
            comp: Box::new(comp),
            faces,
            over,
            seq,
        },
        Err(message) => Fetched::Untuned(message, seq),
    }
}

/// The props whose value the converter writes unchanged as the attribute of the same name (engine/convert.ts `place`).
const PLACE: [&str; 7] = ["x", "y", "rotate", "scale", "opacity", "z", "blur"];

/// `source` with each tuned value written over its own at the spans the engine can edit, or None when one of them
/// cannot be set this way (runtime/engine-tune.ts `tunedSource`, which the engine page runs). `as_written`: the source
/// is a TSX composition as written, so any number or string the engine reports as a literal is set in place.
fn tuned_source(
    source: &str,
    editable: &[format::Editable],
    over: &JsonValue,
    as_written: bool,
) -> Option<String> {
    let bytes = source.as_bytes();
    let mut edits: Vec<(usize, usize, String)> = vec![];
    for (id, props) in over.as_object()? {
        for (prop, value) in props.as_object()? {
            if !as_written && !PLACE.contains(&prop.as_str()) {
                return None;
            }
            let own = format!("{id}/{prop}");
            let keyed = format!("{id}/{prop}/keys/");
            let spans: Vec<&format::Editable> = editable
                .iter()
                .filter(|e| {
                    e.path == own
                        || e.path.strip_prefix(&keyed).is_some_and(|rest| {
                            rest.strip_suffix("/value").is_some_and(|n| {
                                !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())
                            })
                        })
                })
                .collect();
            if spans.is_empty() || spans.iter().any(|e| e.computed) {
                return None;
            }
            for e in spans {
                let (start, end) = (e.start as usize, e.end as usize);
                let quoted = matches!(bytes.get(start), Some(b'"' | b'\''));
                let text = match value {
                    JsonValue::Number(n) if bytes.get(start).is_some() && !quoted => {
                        let v = n.as_f64()?;
                        let v = if prop == "opacity" {
                            v.clamp(0.0, 1.0)
                        } else {
                            v
                        };
                        let v = (v * 1e6).round() / 1e6;
                        // as JavaScript writes it: no `.0`, no negative zero
                        if v == 0.0 {
                            "0".to_string()
                        } else {
                            format!("{v}")
                        }
                    }
                    JsonValue::String(text) if quoted => serde_json::to_string(text).ok()?,
                    _ => return None,
                };
                edits.push((start, end, text));
            }
        }
    }
    edits.sort_by_key(|e| std::cmp::Reverse(e.0));
    let mut out = source.to_string();
    let mut at = bytes.len();
    for (start, end, text) in edits {
        if end > at || !out.is_char_boundary(start) || !out.is_char_boundary(end) {
            return None;
        }
        out.replace_range(start..end, &text);
        at = start;
    }
    Some(out)
}

/// The compile's errors, as one message.
fn errors_of(out: &format::Output) -> Result<(), String> {
    let errors: Vec<String> = out
        .diagnostics
        .iter()
        .filter(|d| d.severity == format::Severity::Error)
        .map(|d| format!("{}:{} {}", d.line, d.column, d.message))
        .collect();
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("\n"))
    }
}

/// Compiles a source and reads the faces it uses, with what a tune of it needs. Runs on the loader's thread.
fn compile(
    body: &str,
    sheets: &mut moga_gpu::fonts::Sheets,
) -> Result<(Compiled, Untuned), String> {
    let got: Source = serde_json::from_str(body).map_err(|e| format!("engine source: {e}"))?;
    let entry = got.entry.ok_or_else(|| {
        got.skipped
            .or(got.error)
            .unwrap_or_else(|| "no engine source".into())
    })?;
    let files = got.files;
    let working = match got.working {
        Some(m) => moga_gpu::colour::Working::from_bt709(m)?,
        None => moga_gpu::colour::Working::BT709,
    };
    let mut compiled = format::compile_in(&entry, got.lang.as_deref(), &|p| files.get(p).cloned());
    errors_of(&compiled)?;
    let comp = compiled.comp.take().ok_or("nothing compiled")?;
    // the composition's sound track as an export mixes it (moga_format::sounds), played on the stage's clock (sound.rs)
    let track = moga_gpu::sounds::track(&comp);
    let sounds = track
        .sounds
        .iter()
        .map(moga_gpu::mix::Sound::from)
        .collect();
    let master = track.master;
    let dir = got.dir.unwrap_or_else(|| {
        std::path::Path::new(&entry)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|| ".".into())
    });
    let mut faces = vec![];
    if let Some(runtime) = &got.runtime {
        let runtime = std::path::Path::new(runtime);
        faces.extend(sheets.stage_faces(runtime)?);
        faces.extend(sheets.library_faces(runtime));
    }
    faces.extend(sheets.project_faces(std::path::Path::new(&dir)));
    let used = moga_gpu::fonts::Used::read(&faces, &comp.chars())?;
    let base = Untuned {
        entry,
        lang: got.lang,
        files,
        editable: std::mem::take(&mut compiled.editable),
        faces,
    };
    Ok((
        Compiled {
            read: files_read(
                std::path::Path::new(&dir),
                files_named(&comp).iter().flatten().map(String::as_str),
            ),
            comp,
            faces: used,
            dir,
            pickable: got.pickable.unwrap_or_else(|| json!({})),
            locked: got.locked,
            code_layers: got.code_layers,
            sounds,
            master,
            working,
            view: got.monitor_view,
            steps: None,
        },
        base,
    ))
}

/// Asks for the view's next frame at a time, while it rests (the heavy seconds filled into the cache once it has
/// rested for [`REST`]): a thread of its own that sleeps until then and wakes the view. Playing runs on the display's
/// clock instead ([`Stage::animating`]).
struct Ticker {
    due: Arc<(Mutex<Due>, Condvar)>,
}

#[derive(Default)]
struct Due {
    /// when to wake the view next (`None`: not until asked)
    at: Option<Instant>,
    /// a fill found no room: the view is woken once a frame more fits
    full: Option<moga_gpu::memory::Full>,
    /// what was drawn last, until the GPU is done with it ([`Ticker::watch`])
    drawn: Option<Watched>,
    /// the stage is gone
    gone: bool,
}

/// Work the system may yet stop: it says so to nobody ([`moga_gpu::gpu::stopped`]).
struct Watched {
    device: wgpu::Device,
    queue: wgpu::Queue,
    /// how many command buffers it had stopped when the frame was drawn
    known: u64,
    /// when to look next
    at: Instant,
    /// ends once all submitted before the first look has: the host's own copy to the screen is among it
    end: Option<wgpu::SubmissionIndex>,
}

/// How often [`Watched`] work is looked at: most frames are done by the first.
const LOOK: Duration = Duration::from_millis(100);

impl Watched {
    /// Whether the system stopped some of the work, once all of it has ended; None before.
    fn ended(&mut self) -> Option<bool> {
        let submission_index = match self.end.take() {
            Some(end) => Some(end),
            None => self.queue.submit([]),
        };
        self.end = submission_index.clone();
        let look = wgpu::PollType::Wait {
            submission_index,
            timeout: Some(Duration::ZERO),
        };
        let done = moga_gpu::gpu::poll(&self.device, look).is_ok();
        // a lost device takes no more work: the next draw says so
        (done || self.end.is_none()).then(|| moga_gpu::gpu::stopped(&self.queue) != self.known)
    }
}

/// How long a paused preview that draws nothing new keeps the textures of the frames it drew last.
const PASSING: Duration = Duration::from_secs(2);

/// How often a full cache looks whether its budget grew.
const GROWN: Duration = Duration::from_secs(1);

impl Ticker {
    fn new(waker: GpuWaker) -> Self {
        let due = Arc::new((Mutex::new(Due::default()), Condvar::new()));
        let shared = due.clone();
        let _ = std::thread::Builder::new()
            .name("moga-stage-ticker".into())
            .spawn(move || {
                let (lock, changed) = &*shared;
                let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
                while !state.gone {
                    let now = Instant::now();
                    if state.at.is_some_and(|at| at <= now) {
                        state.at = None;
                        waker.wake();
                    }
                    if let Some(full) = &mut state.full
                        && full.grew(&moga_gpu::memory::Ledger::shared())
                    {
                        state.full = None;
                        waker.wake();
                    }
                    if let Some(drawn) = &mut state.drawn
                        && drawn.at <= now
                    {
                        drawn.at = now + LOOK;
                        if let Some(stopped) = drawn.ended() {
                            state.drawn = None;
                            if stopped {
                                waker.wake();
                            }
                        }
                    }
                    let next = state.at.map(|at| at - now);
                    let look = state.full.map(|_| GROWN);
                    let drawn = (state.drawn.as_ref()).map(|d| d.at.saturating_duration_since(now));
                    state = match next.into_iter().chain(look).chain(drawn).min() {
                        None => changed.wait(state).unwrap_or_else(|e| e.into_inner()),
                        Some(wait) => {
                            changed
                                .wait_timeout(state, wait)
                                .unwrap_or_else(|e| e.into_inner())
                                .0
                        }
                    };
                }
            });
        Self { due }
    }

    // A final paused sample must not postpone read-back or filling.
    fn by(&self, at: Instant) {
        let (lock, changed) = &*self.due;
        let mut due = lock.lock().unwrap_or_else(|e| e.into_inner());
        due.at = Some(due.at.map_or(at, |old| old.min(at)));
        changed.notify_one();
    }

    /// Wakes the view at `at`, in place of any time asked before.
    fn at(&self, at: Instant) {
        let (lock, changed) = &*self.due;
        lock.lock().unwrap_or_else(|e| e.into_inner()).at = Some(at);
        changed.notify_one();
    }

    /// Wakes the view once a frame more fits than when it was `full`.
    fn grown(&self, full: moga_gpu::memory::Full) {
        let (lock, changed) = &*self.due;
        lock.lock().unwrap_or_else(|e| e.into_inner()).full = Some(full);
        changed.notify_one();
    }

    /// Wakes the view if the system stops the GPU's work submitted so far, once all of it has ended.
    fn watch(&self, gpu: &Renderer) {
        let (lock, changed) = &*self.due;
        lock.lock().unwrap_or_else(|e| e.into_inner()).drawn = Some(Watched {
            device: gpu.device.clone(),
            queue: gpu.queue.clone(),
            known: gpu.known_stopped(),
            at: Instant::now() + LOOK,
            end: None,
        });
        changed.notify_one();
    }

    /// Whether work given to [`Ticker::watch`] has yet to end.
    fn watching(&self) -> bool {
        let (lock, _) = &*self.due;
        lock.lock()
            .unwrap_or_else(|e| e.into_inner())
            .drawn
            .is_some()
    }

    /// Whether [`Ticker::grown`] still waits.
    fn full(&self) -> bool {
        let (lock, _) = &*self.due;
        lock.lock()
            .unwrap_or_else(|e| e.into_inner())
            .full
            .is_some()
    }
}

impl Drop for Ticker {
    fn drop(&mut self) {
        let (lock, changed) = &*self.due;
        lock.lock().unwrap_or_else(|e| e.into_inner()).gone = true;
        changed.notify_one();
    }
}

/// What the preview keeps for later on the GPU, which the account's thread lets go of when another process waits for
/// memory: NSH draws no view that is out of sight (a hidden or minimized window), so that cannot wait for a draw. Held
/// for the whole of a draw: a frame is painted by what is kept.
#[derive(Default)]
struct Shelf {
    /// whole frames drawn, kept by what they show and drawn again from there (made with the first frame drawn)
    frames: Option<FrameCache>,
    layers: Option<moga_gpu::layer_cache::LayerShed>,
}

impl Shelf {
    /// Whether anything went.
    fn give_back(&mut self) -> bool {
        let ledger = moga_gpu::memory::Ledger::shared();
        let before = ledger.used();
        if let Some(layers) = &self.layers {
            layers.give_back();
        }
        if let Some(frames) = &mut self.frames {
            frames.give_way();
            frames.give_back_reads();
        }
        ledger.used() < before
    }
}

fn open(shelf: &Mutex<Shelf>) -> std::sync::MutexGuard<'_, Shelf> {
    shelf.lock().unwrap_or_else(|e| e.into_inner())
}

/// What is done for the first frame while the renderer that draws it is still being made: the `<Html>` pages it wants
/// are asked for, and painting it opens its clips and decodes them. Each takes about as long as the renderer.
#[derive(Default)]
struct Ahead {
    /// the film frame whose clips were opened
    opened: Option<i64>,
    /// what the Studio is told once the frame is drawn: `loaded` takes its loading cover off
    events: Vec<(&'static str, JsonValue)>,
}

impl Ahead {
    /// What was held, for the Studio: now that the film is drawn, or without its `loaded` when the device refused the
    /// renderer, so that nothing takes the cover off.
    fn told(&mut self, refused: bool) -> Vec<(&'static str, JsonValue)> {
        let mut events = std::mem::take(self).events;
        if refused {
            events.retain(|(name, _)| *name != "loaded");
        }
        events
    }
}

/// See [`Stage::stops`].
#[derive(Default)]
struct Stops {
    /// the key of the picture rested on; None while playing
    on: Option<u128>,
    /// some was: it may have been a fill's, so nothing is filled until the picture is another or is asked for again
    any: bool,
    /// how often all the work of a draw ended with some of it stopped: at [`moga_gpu::gpu::TRIES`] the picture is drawn
    /// no more
    times: u32,
}

/// The `moga/stage` renderer.
#[derive(Default)]
pub struct Stage {
    device: Option<(wgpu::Device, wgpu::Queue)>,
    /// wakes the view when a source has loaded (from the loader thread)
    waker: Option<GpuWaker>,
    /// wakes the view once it has rested long enough to fill the cache
    ticker: Option<Ticker>,
    /// gives back what is kept while the device's other jobs leave this process less than it holds
    shed: Option<std::sync::Arc<moga_gpu::memory::device::Shed>>,
    /// what the system lets this process use of the GPU, asked by the account's thread
    figure: Option<std::sync::Arc<moga_gpu::memory::video::Ask>>,
    /// the engine's renderer, made for the view's format the first time it draws (and again if that changes)
    gpu: Option<(wgpu::TextureFormat, Renderer)>,
    /// the renderer being made for that format, and what is got ready meanwhile
    making: Option<(wgpu::TextureFormat, Making)>,
    ahead: Ahead,
    /// why the device would not make the renderer for that format (a shader its backend refused): said as each load's
    /// error, so the preview shows the reason instead of an empty frame
    refused: Option<(wgpu::TextureFormat, String)>,
    shown: Option<Loaded>,
    /// the load last taken (`load`)
    source: Option<String>,
    cache_view: Option<[f64; 2]>,
    loading_strip: Option<u64>,
    strip: Option<u64>,
    reported: Option<Instant>,
    load_seq: u64,
    /// fetches and compiles the sources loaded (made with the first)
    loader: Option<Loader>,
    /// the hash of the source drawn (0: none)
    drawn: u64,
    /// why the last source compiled did not open, said again when the same source loads again
    opened: Option<String>,
    /// what the source drawn lets the Studio pick, answered again when the same source loads again
    pickable: JsonValue,
    locked: Vec<String>,
    code_layers: Vec<String>,
    /// the play's clock on the view's (`GpuFrame::time`), and whether its clips were cued since the last load or play
    playback: Playback,
    /// Map Instant to the view clock once. Sampling elapsed and Instant
    /// afresh each draw makes even equal predictions disagree.
    view_epoch: Option<Instant>,
    last_target: Option<Instant>,
    /// how long the display shows each picture, as NSH last told it (`GpuFrame::refresh_period`); zero where it does not
    refresh: Duration,
    plays: u64,
    // Props can stay unchanged across a restart even though now() stopped at the end.
    requested_playing: bool,
    /// A stopped play is opening its first frame. A seek during playback keeps its clock.
    starting: bool,
    requested_t: f64,
    /// `t` is where a pause took the film as far as the Studio heard (`held`): the frame drawn last is held instead
    held: bool,
    /// the film frame drawn last by the play that runs or was stopped, until a pause held it
    stopped: Option<i64>,
    /// the Studio's newest frame request, answered with `shown` once a frame is drawn for it
    request: Option<i64>,
    /// the film frame last drawn while playing, at the view's size, with what it drew: a display frame that falls in
    /// the same film frame draws it again without sampling, painting or reading ahead, and sends no `time`
    last: Option<Last>,
    /// the picture the last draw left on the screen, when the cache keeps it: paused, it stands until another is due
    on_screen: Option<Picture>,
    /// what the system stopped of the GPU's work while the view rests on one picture
    stops: Stops,
    /// where the whole frame is in the view (`view`), or None to fit it whole
    placed: Option<Placed>,
    /// the resolution the preview is drawn at, as a share of the composition's (`resolution`), or None for
    /// every pixel of the view
    scale: Option<f64>,
    /// the preview's motion blur is off (`still`)
    still: bool,
    /// the ids whose boxes each frame drawn while playing answers (`follow`)
    follow: Vec<String>,
    /// the Studio's choice of real time (`realTime`), or None for the composition's own
    real_time: Option<bool>,
    /// a film shown here may be drawn with a blend mode that reads what is under it: the renderer has their shader made
    /// (`Renderer::expect_blend_modes`)
    blend_modes: bool,
    /// the Studio said one may be picked (`blendModes`): made too where nothing drawn waits for it
    /// (`Renderer::offer_blend_modes`)
    blend_menu: bool,
    /// exact playing fell behind the clock at the last frame drawn (`waiting`)
    behind: bool,
    /// exact playing runs slower than the composition's rate, paced by what its frames cost (`waiting`: its sound
    /// cannot follow)
    slowed: bool,
    /// the `behind || slowed` last told
    told: bool,
    /// what showing a frame has cost lately while playing exact, drawn and from the cache: what its pace aims by
    costs: FrameCosts,
    /// the last film frame shown while playing exact, not yet counted in `costs`: when its render began, how long it
    /// took, and whether the cache kept it. Its cost is counted at the next frame, when the time between the two shows
    /// what the render alone did not (the GPU's share, the wait for the display) if that frame was behind.
    costing: Option<(Instant, f64, bool, i64)>,
    /// the seconds of the composition shown that played slow: filled into the frame cache while the preview rests
    heavy: Heavy,
    /// the film frame last drawn playing in real time, to tell a frame the clock skipped
    played: Option<i64>,
    /// how many frames the renderer had drawn when last looked at while paused, and when that changed; the time is
    /// None once what those frames alone had a use for has gone
    passing: (u64, Option<Instant>),
    /// when the preview began to rest (paused, nothing asked of it): heavy seconds are filled once it has for [`REST`]
    rested: Option<Instant>,
    paused_read: PausedRead,
    /// fills that kept nothing since the preview began to rest: past [`FILL_TRIES`] it stops filling
    fill_failures: u32,
    /// the places the fill is done with since then, held or not: their frames are on disk, were filled, or were
    /// refused by the GPU
    filled: HashSet<u128>,
    /// it stopped because the cache was full: it goes on once the budget grows ([`Ticker::grown`])
    filled_up: bool,
    /// the composition whose seconds `heavy` counts
    heavy_of: String,
    /// the protocol requests the Studio asked (`asks`), and the newest id answered
    asks: Vec<(u64, JsonValue)>,
    answered: u64,
    /// the composition's sound, on the default output device (made with the first load that has any)
    speaker: Option<Speaker>,
    /// no output device could be opened
    mute: bool,
    /// the server the load came from, whose `/sound` reads the sounds' samples
    origin: String,
    /// the listening volume (`volume`), None for full
    volume: Option<f32>,
    /// where playing has got to when the frame drawn is shown, before it is held to a frame's start: where the sound
    /// is then
    heard: f64,
    /// the speaker's corrections when this play started (logged when it stops: none while the card is the clock)
    play_corrections: Option<u64>,
    /// how evenly this play's film frames reached the screen, logged when it stops
    stats: crate::play_stats::PlayStats,
    /// what the view's first whole picture waited for, until it is drawn and logged
    opening: Option<crate::open_stats::OpenStats>,
    /// what the caches had done when this play started: its draws' sources, logged when it stops
    play_sources: Option<crate::play_stats::Sources>,
    /// the tunes taken (`tune`), numbered: a tune the loader answers after a newer one was set here is not drawn
    tunes: u64,
    /// the values tuned set in the composition drawn, in place (`Comp::tune`), with what each replaced
    here: Option<Here>,
    /// `tunes` when the last load was asked: a load carries the Studio's tune as it was then (in its URL, or none once
    /// what was tuned is written), so only a tune taken after it is set again in what it draws (formal/native-tune)
    load_tunes: u64,
    /// the last tune taken, to ask of the loader again when a load drawn cannot hold it (formal/native-tune)
    last_tune: Option<Tune>,
    /// what is drawn was compiled with values tuned in its source (a load that carried them, or a tune the loader
    /// compiled): a tune is set in place only on a source compiled as written, where taking it off gives the source back
    compiled_tuned: bool,
    /// a tune set in place since the last frame: the next frame drawn answers it with `tuned`, as the loader's are
    tuned_here: bool,
    shelf: Arc<Mutex<Shelf>>,
    disk: Arc<DiskSlot>,
    /// the composition as the cache last took it ([`Stage::edited`]): an edit compares the next with it
    print: Option<Fingerprint>,
    /// what else of the project any frame may show (`Fetched::Stamp`)
    files: String,
    /// the versions of the clips and pictures the session shown opened (`Fetched::Compiled`)
    media: Files,
    /// the same with the proxy each clip is read from, which is another picture (#2898)
    shows: Files,
    /// a clip drawn since was read from another file than `shows` says
    read_anew: bool,
    /// what the keys of the frames kept take besides what is drawn: `files`, and the display view the frames leave
    /// through ([`Stage::restamp`])
    stamp: String,
    /// the same with `shows`, for what is kept by its content, which names a clip and not its version
    content: String,
    /// the Studio's viewpoint (`viewpoint`) and its number, set in every composition drawn; none: its cameras film
    seen: Option<Seen>,
    /// the number of the last viewpoint taken (0: none yet), said with each answer
    seen_n: u64,
    /// where that is ([`Seen::from`]), for the names of the frames kept: the Studio counts viewpoints from 1 each time
    /// it opens, so a number names another one the next time (#2399)
    seen_from: u64,
    /// the viewpoint last drawn from, told with `viewpoint` once a frame is drawn from a new one
    seen_told: u64,
    /// the `<Html>` pages the frames drawn want, asked of the server's page server (made with the first that has any)
    pages: Option<crate::pages::Pages>,
    page_plan: crate::pages::Plan,
    page_versions: HashMap<String, u128>,
    /// the session whose pages the renderer draws (`Session::handed`, by address): set again for each one loaded
    attached: usize,
}

/// The Studio's viewpoint (`viewpoint`), with its number.
#[derive(serde::Deserialize, Clone, Copy, PartialEq, Debug)]
struct Seen {
    n: u64,
    view: Option<format::Viewpoint>,
}

impl Seen {
    /// One number for where the frame is seen from, the same in every session. 0: the composition's cameras.
    fn from(&self) -> u64 {
        self.view.map_or(0, |v| {
            let mut h = DefaultHasher::new();
            json!(v).to_string().hash(&mut h);
            h.finish()
        })
    }
}

/// Values tuned set in place in the composition drawn: the tune, and what setting it replaced.
struct Here {
    over: JsonValue,
    tuned: Vec<format::Tuned>,
}

// SAFETY: what is not `Send` in a `Stage` is the engine's painter (its clips' decoders) and renderer (its outside
// renderer), made by its first frames on the surface's render thread (`render`). NSH makes a renderer on that thread
// (`make_renderer` in nsh-engine's `gpu::apply`) and keeps it there until it drops it: no decoder or outside renderer
// leaves the thread that opened it.
unsafe impl Send for Stage {}

// A registry can outlive every window. Only surface runtimes and stages own the
// account; the render thread has no access to the surface's reactive globals.
fn shared_disk() -> Arc<DiskSlot> {
    static DISK: Mutex<std::sync::Weak<DiskSlot>> = Mutex::new(std::sync::Weak::new());
    let mut weak = DISK.lock().unwrap_or_else(|e| e.into_inner());
    weak.upgrade().unwrap_or_else(|| {
        let disk = Arc::new(DiskSlot::default());
        *weak = Arc::downgrade(&disk);
        disk
    })
}

pub fn register(registry: &mut nsh_core::prelude::Registry) {
    registry.setup(|| {
        nsh_core::prelude::global::<Option<Arc<DiskSlot>>>().set(Some(shared_disk()));
    });
    nsh_gpu::GpuRegistry::gpu_renderer(registry, "moga/stage", Stage::new);
}

impl Stage {
    pub fn new() -> Self {
        Self {
            disk: shared_disk(),
            opening: Some(crate::open_stats::OpenStats::new(Instant::now())),
            ..Self::default()
        }
    }

    /// Says again what frames are kept under: the project's fonts and pages, and the display view of the session shown,
    /// by its program. Frames are kept as they left through the view, so those kept through another are let go. The
    /// clips and pictures are in the composition's fingerprint ([`Stage::edited`]).
    fn restamp(&mut self) {
        self.shows = self.media.clone();
        if let Some(media) = (self.shown.as_ref()).and_then(|s| s.session.painter.media.as_ref()) {
            for (src, version) in &mut self.shows {
                if let Some(read) = media.file_read(src) {
                    version.push_str(&format!(" read from {read}"));
                }
            }
        }
        let view = self
            .shown
            .as_ref()
            .and_then(|s| s.session.painter.view.as_ref());
        let stamp = match view {
            Some(v) => format!("{} view {:016x}", self.files, v.key()),
            None => self.files.clone(),
        };
        self.content = format!("{stamp} media {:?}", self.shows);
        if stamp == self.stamp {
            return;
        }
        if let Some(cache) = &mut open(&self.shelf).frames {
            cache.clear();
            if !self.origin.is_empty() {
                self.disk
                    .attach(cache, || baked_store(&self.origin), &stamp);
            }
        }
        self.stamp = stamp;
        self.paused_read = PausedRead::default();
    }

    fn release_frames(&mut self) {
        if let Some((_, gpu)) = &mut self.gpu {
            gpu.outside = None;
        }
        self.attached = 0;
        self.pages = None;
        self.page_plan = Default::default();
        self.page_versions.clear();
        self.ahead.opened = None;
        // an ask is answered once: the Studio waits for it whatever is loaded since
        self.ahead.events.retain(|(name, _)| *name == "answer");
        open(&self.shelf).frames = None;
        self.print = None;
        self.paused_read = PausedRead::default();
        self.loading_strip = None;
        self.strip = None;
        self.reported = None;
    }

    /// What was asked of the pages is of no use now. Their pictures stay on screen until the new ones come, and are
    /// owed again: the renderer knows a picture by its page, size and frame, and could not tell the old one from the
    /// new.
    fn cancel_pages(&mut self) {
        if let Some(pages) = &mut self.pages {
            pages.cancel();
        }
        if let Some(shown) = &self.shown {
            shown.session.handed.borrow_mut().owe_all();
        }
    }

    /// What is drawn may have changed: the cache finds frames by the places of the composition as it stands now,
    /// those of the film frames the edit did not change carried over, and the places it had when it last stood so (an
    /// undo, a solo turned off) included.
    fn edited(&mut self) {
        self.cancel_pages();
        if let Some(shown) = &self.shown {
            self.blend_modes |= (shown.session.comp.as_ref()).is_some_and(Comp::may_read_backdrop);
            self.page_plan = shown
                .session
                .comp
                .as_ref()
                .map(crate::pages::Plan::new)
                .unwrap_or_default();
            if self.page_plan.empty() {
                self.pages = None;
            }
        }
        self.print_again();
    }

    /// Tells the cache what is drawn now: the composition and the files it shows.
    fn print_again(&mut self) {
        let Some(now) = self
            .shown
            .as_ref()
            .and_then(|s| s.session.fingerprint(&self.shows))
        else {
            return;
        };
        let changed = self
            .print
            .as_ref()
            .map_or(Frames::All, |before| now.changed(before));
        if let Some(cache) = &mut open(&self.shelf).frames {
            cache.set_edit(now.identity(), |film| changed.contains(film));
        }
        if let Some(pages) = &mut self.pages {
            pages.walk_again();
        }
        self.print = Some(now);
    }

    /// The sounds of what is drawn, played from now on (none: whatever played stops).
    fn play_sounds(&mut self, sounds: &[moga_gpu::mix::Sound], master: &moga_gpu::sounds::Master) {
        if self.speaker.is_none() && !sounds.is_empty() && !self.mute {
            self.speaker = Speaker::new();
            self.mute = self.speaker.is_none();
            if let (Some(speaker), Some(v)) = (&self.speaker, self.volume) {
                speaker.volume(v);
            }
        }
        if let Some(speaker) = &self.speaker {
            speaker.sounds(sounds, master, &self.origin);
        }
    }

    /// [`play_sounds`](Self::play_sounds) of a track as the engine places it.
    fn play_track(&mut self, track: &moga_gpu::sounds::Track) {
        let sounds: Vec<_> = track
            .sounds
            .iter()
            .map(moga_gpu::mix::Sound::from)
            .collect();
        self.play_sounds(&sounds, &track.master);
    }

    /// What the loader has by now is taken and got ready ([`Stage::get_ready`]), and what is said of it held for the
    /// first draw.
    fn meanwhile(&mut self, view: (u32, u32)) {
        let mut events = vec![];
        self.take_loaded(&mut events);
        self.answer(&mut events);
        self.get_ready(view, &mut events);
        self.ahead.events.append(&mut events);
    }

    /// Gets the frame at rest ready while its renderer is being made ([`Ahead`]), in a view of `view` pixels.
    fn get_ready(&mut self, view: (u32, u32), events: &mut Vec<(&'static str, JsonValue)>) {
        if self.playback.playing() || self.shown.is_none() {
            return;
        }
        let t = self.now(Duration::ZERO, events);
        let Some(Loaded { session, rate, .. }) = &mut self.shown else {
            return;
        };
        let fps = rate.num as f64 / rate.den.max(1) as f64;
        let film = image_frame(t, fps, session.comp.as_ref().map(|c| c.frames()));
        // one that cannot be sampled says why once it is drawn
        let Ok(mut frame) = session.frame_at(At {
            frame: film,
            rate: *rate,
        }) else {
            return;
        };
        let sizes = Sizes {
            still: self.still,
            ..Sizes::of((frame.width, frame.height), view, self.placed, self.scale)
        };
        lay_out(&mut frame, sizes, self.placed);
        session.painter.set_stamp(&self.content);
        // each time: the view, a tune or what is hidden may have changed the pages since
        let jobs = session.painter.layout_only(&frame).outside;
        if !jobs.is_empty() {
            if self.pages.is_none() && !self.origin.is_empty() && !self.page_plan.empty() {
                self.pages = crate::pages::Pages::new(self.waker.clone());
                if let Some(pages) = &mut self.pages {
                    pages.bind(&self.page_versions);
                }
            }
            if let Some(pages) = &mut self.pages {
                pages.take(false, events);
                pages.follow(film, false);
                // as the renderer asks for them; what has come is held for its first draw
                let wanted = Handed::preview(&jobs);
                if !pages.install(&mut session.handed.borrow_mut(), film, &wanted, false) {
                    let persistent = !self.compiled_tuned
                        && self.here.is_none()
                        && !self.files.is_empty()
                        && self.page_plan.eligible(&jobs);
                    pages.want(&self.origin, wanted, film, false, persistent);
                }
            }
        }
        // after its pages are asked for: painting waits for the first frame of a clip it opens
        if self.ahead.opened != Some(film) {
            self.ahead.opened = Some(film);
            session.painter.paint(&frame);
            // read from another file than told: the first draw keeps its frame under that one's name
            if (session.painter.media.as_mut()).is_some_and(|m| m.read_anew()) {
                self.read_anew = true;
            }
        }
    }

    fn ask(&mut self, ask: Ask) {
        if self.loader.is_none() {
            self.loader = Loader::new(self.waker.clone());
        }
        if let Some(loader) = &self.loader {
            let _ = loader.asks.send(ask);
        }
    }

    /// What the loader answered since the last frame, in order: a source compiled is drawn from now on, the same one
    /// again keeps what is drawn; each is answered with `loaded` or `error`.
    fn take_loaded(&mut self, events: &mut Vec<(&'static str, JsonValue)>) {
        loop {
            let Some(loader) = &self.loader else {
                return;
            };
            let (load_seq, fetched) = match loader.answers.try_recv() {
                Ok(fetched) => fetched,
                Err(TryRecvError::Empty) => return,
                Err(TryRecvError::Disconnected) => {
                    self.loader = None;
                    return;
                }
            };
            // A superseded load must not install its session, cache stamp or sound.
            // Errors still carry their original number for the Studio to match.
            if load_seq != self.load_seq
                && matches!(
                    fetched,
                    Fetched::Loading(..)
                        | Fetched::Stamp(..)
                        | Fetched::Compiled(..)
                        | Fetched::Unchanged(_)
                )
            {
                continue;
            }
            match fetched {
                Fetched::Loading(strip, origin) => {
                    // A disk tier retains its store even when its stamp changes.
                    if origin != self.origin {
                        self.release_frames();
                        self.shown = None;
                        self.origin = origin;
                    }
                    self.loading_strip = strip;
                    self.strip = None;
                }
                Fetched::Stamp(stamp, folders) => {
                    if self.page_versions != folders {
                        // hashes that came late, with none known before changed: what is shown stays until its
                        // pages have come again, named
                        let more = (self.page_versions.iter())
                            .all(|(src, hash)| folders.get(src) == Some(hash));
                        if !more {
                            self.cancel_pages();
                        } else if let Some(shown) = &self.shown {
                            shown.session.handed.borrow_mut().owe_all();
                        }
                        self.page_versions = folders;
                        if let Some(pages) = &mut self.pages {
                            pages.bind(&self.page_versions);
                        }
                        self.last = None;
                    }
                    self.files = stamp;
                    self.restamp();
                }
                Fetched::Compiled(hash, mut compiled, media) => {
                    let pickable = std::mem::take(&mut compiled.pickable);
                    let locked = std::mem::take(&mut compiled.locked);
                    let code_layers = std::mem::take(&mut compiled.code_layers);
                    let sounds = std::mem::take(&mut compiled.sounds);
                    let master = std::mem::take(&mut compiled.master);
                    let steps = compiled.steps;
                    match compiled.open(self.real_time) {
                        Ok(mut loaded) => {
                            // what the Studio last asked to be shown and heard holds for the next source too: an
                            // edit written while one element is looked at alone leaves it alone
                            if let Some(before) = &self.shown {
                                loaded.session.look_as(&before.session);
                            }
                            match loaded.session.heard_track() {
                                Some(track) => self.play_track(&track),
                                None => self.play_sounds(&sounds, &master),
                            }
                            // a load that carried values tuned is compiled with them (hash 0)
                            self.compiled_tuned = hash == 0;
                            // values tuned here since the load was asked: set again in what it drew, which a tune
                            // that cannot be set there leaves to the loader's next answer. One from before is the
                            // load's own business: it carried it, or what was tuned is written (or undone) and the
                            // source says what to draw
                            let since = self.tunes > self.load_tunes;
                            let mut held = false;
                            if let Some(h) = self.here.take()
                                && since
                                && let Some(comp) = loaded.session.comp.as_mut()
                                && let Some(tuned) = tune_in_place(comp, &h.over)
                            {
                                self.here = Some(Here { over: h.over, tuned });
                                held = true;
                            }
                            // a tune taken since that this load cannot hold (one that cannot be set in place, or one
                            // let go while the load compiled the tune it carried): the loader draws it on the source
                            if since
                                && !held
                                && let Some(t) = &self.last_tune
                                && (t.over.is_some() || self.compiled_tuned)
                            {
                                self.ask(Ask::Tune(t.clone(), self.tunes));
                            }
                            // another composition: what played slow was another's
                            let id = loaded.session.comp.as_ref().map(|c| c.id.clone()).unwrap_or_default();
                            if id != self.heavy_of {
                                self.heavy.forget();
                                self.heavy_of = id;
                            } else if let Some(shown) = &self.shown {
                                // its pages show the pictures they had until theirs come
                                loaded.session.handed.swap(&shown.session.handed);
                            }
                            self.shown = Some(loaded);
                            if let Some(opening) = &mut self.opening {
                                opening.loaded = steps;
                                opening.opened = Some(Instant::now());
                            }
                            self.media = media;
                            self.restamp();
                            self.ahead.opened = None;
                            if let Some(pages) = &mut self.pages {
                                pages.reset();
                            }
                            self.see();
                            self.pickable = pickable;
                            self.locked = locked;
                            self.code_layers = code_layers;
                            self.playback.cue_again();
                            self.last = None;
                            self.edited();
                            self.drawn = hash;
                            self.loaded(load_seq, events);
                        }
                        Err(message) => {
                            self.drawn = 0;
                            self.opened = Some(message.clone());
                            events.push(("error", json!({ "seq": load_seq, "message": message })));
                        }
                    }
                }
                Fetched::Unchanged(hash) if self.shown.is_some() && self.drawn == hash => {
                    self.last = None;
                    self.loaded(load_seq, events);
                }
                // the same source as one that did not open: answered as it was
                Fetched::Unchanged(_) => events.push((
                    "error",
                    json!({ "seq": load_seq, "message": self.opened.clone().unwrap_or_else(|| "the source did not open".into()) }),
                )),
                Fetched::Failed(message) => events.push(("error", json!({ "seq": load_seq, "message": message }))),
                // A later tune or load supersedes this answer.
                Fetched::Tuned { seq, .. } | Fetched::Untuned(_, seq) if seq != self.tunes || seq <= self.load_tunes => {}
                Fetched::Tuned {
                    comp,
                    faces,
                    over,
                    ..
                } => {
                    let Some(shown) = &mut self.shown else {
                        continue;
                    };
                    // the faces of characters the tune brought: the others are registered already
                    let had: std::collections::HashSet<char> = shown
                        .session
                        .comp
                        .as_ref()
                        .map(|c| c.chars().chars().collect())
                        .unwrap_or_default();
                    let new: String = comp.chars().chars().filter(|c| !had.contains(c)).collect();
                    if !new.is_empty()
                        && let Err(message) = moga_gpu::fonts::add_used(&mut shown.session.painter, &faces, &new)
                    {
                        events.push(("tuned", json!({ "error": message })));
                        continue;
                    }
                    shown.rate = RateIn {
                        num: comp.rate.num,
                        den: comp.rate.den,
                    };
                    shown.session.comp = Some(*comp);
                    self.see();
                    self.here = None;
                    self.compiled_tuned = over;
                    // what is drawn is no longer a source the loader compiled whole
                    self.drawn = 0;
                    self.last = None;
                    self.edited();
                    events.push(("tuned", json!({})));
                }
                Fetched::Untuned(message, _) => events.push(("tuned", json!({ "error": message }))),
            }
        }
    }

    /// Draws a tune (`over`, null for none) by setting its values in place in the composition drawn, with nothing
    /// compiled: what a drag of a value draws on its next frame. The tune set here before is taken off first. False
    /// when it cannot be set that way (what is drawn was compiled with values tuned, or a value is not one the
    /// composition reads again each frame): the loader then compiles it.
    fn tune_here(&mut self, over: Option<&JsonValue>) -> bool {
        let Some(comp) = self.shown.as_mut().and_then(|s| s.session.comp.as_mut()) else {
            return false;
        };
        if let Some(h) = self.here.take() {
            for t in h.tuned.into_iter().rev() {
                comp.untune(t);
            }
        }
        if self.compiled_tuned {
            return false;
        }
        let Some(over) = over else {
            return true;
        };
        let Some(tuned) = tune_in_place(comp, over) else {
            return false;
        };
        self.here = Some(Here {
            over: over.clone(),
            tuned,
        });
        true
    }

    /// Answers a load with what is drawn.
    fn loaded(&mut self, seq: u64, events: &mut Vec<(&'static str, JsonValue)>) {
        self.strip = self.loading_strip;
        self.reported = None;
        let Some(loaded) = &self.shown else {
            return;
        };
        // a load the renderer cannot draw failed, whatever it compiled to
        if let Some((_, message)) = &self.refused {
            events.push(("error", json!({ "message": message })));
            return;
        }
        let c = loaded.session.comp.as_ref().expect("set by open");
        events.push((
            "loaded",
            json!({
                "seq": seq,
                // the media files it names, as compiled (imports, constants and component inputs followed); null when
                // they cannot all be told: the Studio draws it again when one of them changes
                "media": files_named(c),
                "width": c.width,
                "height": c.height,
                "fps": c.fps,
                "rate": { "num": loaded.rate.num, "den": loaded.rate.den },
                "duration": c.duration,
                "pickable": self.pickable,
                "locked": self.locked,
                "codeLayers": self.code_layers,
                "tracks": loaded.tracks,
            }),
        ));
    }

    /// Whether what is shown plays in real time: the Studio's choice, or the composition's own.
    fn real_time_now(&self) -> bool {
        self.shown
            .as_ref()
            .is_some_and(|s| self.real_time.unwrap_or(s.tracks))
    }

    fn comp(&self) -> Option<&Comp> {
        self.shown.as_ref().and_then(|s| s.session.comp.as_ref())
    }

    /// The viewpoint taken set in the composition drawn (one loaded or tuned since too).
    fn see(&mut self) {
        let view = self.seen.and_then(|s| s.view);
        if let Some(c) = self.shown.as_mut().and_then(|s| s.session.comp.as_mut()) {
            c.viewpoint = view;
        }
    }

    /// Answers the requests asked since the last answered, as the engine worker answers them; a draw is the view's own.
    fn answer(&mut self, events: &mut Vec<(&'static str, JsonValue)>) {
        let Some(shown) = &mut self.shown else {
            return;
        };
        let mut shown_asked = false;
        let heard = shown.session.heard().to_vec();
        for (id, ask) in &self.asks {
            if *id <= self.answered {
                continue;
            }
            self.answered = *id;
            let answered = serde_json::from_value::<Request>(ask.clone())
                .map_err(|e| format!("request: {e}"))
                .and_then(|req| {
                    shown_asked |= matches!(req, Request::Shown { .. });
                    shown.session.answer(req, None)
                })
                .and_then(|step| match step {
                    Step::Done(v) => Ok(v),
                    _ => Err(
                        "the native stage draws its own frames: ask boxes, hit, values or shown"
                            .into(),
                    ),
                });
            // with the viewpoint it was measured from (#1769): the Studio takes boxes from the one shown only
            events.push((
                "answer",
                match answered {
                    Ok(answer) => json!({ "id": id, "answer": answer, "viewpoint": self.seen_n }),
                    Err(error) => json!({ "id": id, "error": error, "viewpoint": self.seen_n }),
                },
            ));
        }
        // solo and hide may draw another composition: the frame is drawn again, and the same composition again (solo
        // off) finds its places again. Only then: every draw answers, and boxes, hit and values asked while dragging
        // change nothing drawn, so hashing the composition for them took frame time from playing a heavy project.
        if shown_asked {
            // one element looked at alone is heard alone; the same sounds asked again play on untouched
            let track = (shown.session.heard() != heard)
                .then(|| shown.session.sound_track())
                .flatten();
            self.last = None;
            self.edited();
            if let Some(track) = track {
                self.play_track(&track);
            }
        }
    }

    fn tell_speaker(&mut self, t: f64, shown_at: Instant) {
        // a machine with no output device reads no samples, and is not asked again each load
        if self.speaker.as_ref().is_some_and(Speaker::silent) {
            self.speaker = None;
            self.mute = true;
        }
        if let Some(speaker) = &self.speaker {
            // the sound plays on from where the film is now, held while paused, muted while exact playing is behind or
            // slowed
            speaker.at(
                if self.playback.playing() {
                    self.heard
                } else {
                    t
                },
                shown_at,
                self.playback.playing(),
                self.behind || self.slowed,
            );
            if self.playback.playing() && self.play_corrections.is_none() {
                self.play_corrections = Some(speaker.corrections());
            }
        }
    }

    /// Opening clips, making the renderer and drawing the first image are startup
    /// work. Start sound and picture together when that image can first be shown: at a refresh, as every later picture
    /// is. Started at the instant the image was ready, a film's frames began anywhere within a refresh for the whole
    /// play, and where they began near its middle, predictions a little off showed some a refresh early or late.
    fn start_ready(&mut self, shown_at: Instant, clock: Duration, ready: Instant) -> Instant {
        let late = ready.saturating_duration_since(shown_at);
        let at = shown_at
            + match late.as_nanos().div_ceil(self.refresh.as_nanos().max(1)) {
                _ if self.refresh.is_zero() => late,
                refreshes => self.refresh * refreshes as u32,
            };
        self.last_target = Some(at);
        self.playback.follow(clock + (at - shown_at), self.heard);
        self.tell_speaker(self.heard, at);
        at
    }

    fn display_time(
        &mut self,
        begun: Instant,
        elapsed: Duration,
        prediction: Option<Instant>,
        rendered: Instant,
    ) -> (Instant, Duration) {
        let epoch = *self
            .view_epoch
            .get_or_insert_with(|| begun.checked_sub(elapsed).unwrap_or(begun));
        let mut shown_at = prediction.unwrap_or(rendered);
        if self.playback.started().is_some() {
            // An off-link wake may precede the previous prediction. Give
            // the speaker and the picture the same time even on that wake.
            shown_at = shown_at.max(self.last_target.unwrap_or(shown_at));
        }
        self.last_target = Some(shown_at);
        let clock = shown_at.saturating_duration_since(epoch);
        (shown_at, clock)
    }

    /// A play can arrive before the first load. A missing film has no end to report.
    fn draw_time(
        &mut self,
        clock: Duration,
        events: &mut Vec<(&'static str, JsonValue)>,
    ) -> Option<f64> {
        if self.starting && (self.comp().is_none() || self.gpu.is_none()) {
            return None;
        }
        Some(self.now(clock, events))
    }

    /// A pause holds the frame drawn last, which the Studio may not have heard of when it asked: told an earlier one,
    /// the picture went back to it (#2776). `shown` tells the Studio which it is.
    fn hold(&mut self) {
        if self.playback.playing() {
            return;
        }
        if let Some(film) = self.stopped.take()
            && self.held
            && let Some(comp) = self.comp()
        {
            let t = film as f64 / comp.fps.max(1.0);
            self.playback.seek(t);
        }
    }

    /// The time to draw: the paused time, or where playing has got to on the view's clock.
    fn now(&mut self, clock: Duration, events: &mut Vec<(&'static str, JsonValue)>) -> f64 {
        let duration = self.comp().map_or(0.0, |c| c.duration);
        // exact plays every frame (#1534): the film falls behind the clock rather than skip one
        let exact = match (&self.last, &self.shown) {
            (Some((last, ..)), Some(shown)) if !self.real_time_now() => Some((
                *last,
                Rate {
                    num: shown.rate.num,
                    den: shown.rate.den,
                },
            )),
            _ => None,
        };
        let playing = self.playback.playing();
        let exact_from = exact;
        let now = self.playback.now(clock, duration, exact);
        if !playing {
            return now.t;
        }
        self.behind = now.behind;
        self.slowed = now.slowed;
        self.heard = now.t;
        if now.ended {
            events.push(("ended", json!({ "plays": self.plays })));
            return duration;
        }
        // the frame that holds the middle of the refresh, drawn at its start as an export draws it
        let fps = self.comp().map_or(30.0, |c| c.fps).max(1.0);
        let frame = frame_on(now.t, fps, self.refresh);
        // exact playing shows every frame: never past the one after the last
        if let Some((last, _)) = exact_from
            && !now.wrapped
        {
            return frame.clamp(last as f64 / fps, (last + 1) as f64 / fps);
        }
        // The card can correct across a frame edge between two close predictions.
        // Keep the last picture until the corrected clock catches up. Sound follows
        // the unrounded time above. A seek, restart or replacement clears last.
        if !now.wrapped
            && self.real_time_now()
            && let Some((last, ..)) = &self.last
        {
            return frame.max(*last as f64 / fps);
        }
        frame
    }
}

// Keep a narrow viewport covered even if the person scrolls away from the playhead.
fn cache_window(film: i64, end: i64, fps: f64, view: Option<[f64; 2]>) -> std::ops::Range<i64> {
    let centre = match view {
        Some([start, length]) if length > 0.0 => {
            let left = (start * fps).floor() as i64;
            let right = ((start + length) * fps).ceil() as i64;
            if right - left <= 256 || film < left || film >= right {
                left + (right - left) / 2
            } else {
                film
            }
        }
        _ => film,
    };
    let from = (centre - 128).min(end - 256).max(0);
    from..end.min(from + 256)
}

/// How many film frames one draw may lay out to find a page to ask for: more than the one frame the playhead moves, so
/// a page inside a longer scene is still found ahead of time. With one found, a single layout looks for the others.
// sched: exempt a count of layouts, not a resource held here
const LAYOUTS: usize = 4;

/// Asks for each page at the next film frames that lack it, laid out as they will be drawn: the film is `at` this frame
/// (and a part of it) now. While an ask is out, one more frame is laid out for the next.
fn ask_ahead(
    pages: &mut crate::pages::Pages,
    session: &mut Session,
    plan: &crate::pages::Plan,
    origin: &str,
    (at, rate, ends, sizes, placed): (f64, RateIn, i64, Sizes, Option<Placed>),
    persistent: bool,
    kept: impl Fn(i64) -> bool,
) {
    let busy = pages.busy();
    if !busy && !pages.available() {
        return;
    }
    let mut next = pages.upcoming(plan, ends, persistent, &kept);
    for n in 0..if busy { 1 } else { LAYOUTS } {
        let Some(f) = next.layout.filter(|_| n == 0 || next.asks.is_empty()) else {
            break;
        };
        let Ok(mut drawn) = session.frame_at(At { frame: f, rate }) else {
            break;
        };
        lay_out(&mut drawn, sizes, placed);
        let jobs = session.painter.layout_only(&drawn).outside;
        pages.laid(f, Handed::preview(&jobs));
        next = pages.upcoming(plan, ends, persistent, &kept);
    }
    let fps = rate.num as f64 / rate.den.max(1) as f64;
    pages.want_ahead(origin, next.asks, (at, fps), |wanted| {
        persistent && plan.holds(wanted)
    });
}

fn image_frame(t: f64, fps: f64, frames: Option<i64>) -> i64 {
    let frame = (t * fps + 1e-6).floor() as i64;
    frames.map_or(frame, |count| frame.min((count - 1).max(0)))
}

#[test]
fn end_redraw_uses_the_final_image() {
    let mut comp = format::compile(
        r#"export default (<Composition id="c" width={40} height={40} fps={30} duration={80}></Composition>);"#,
    )
    .comp
    .unwrap();
    for (num, den, count) in [(30, 1, 31), (30000, 1001, 247), (24, 1, 1), (60, 1, 2)] {
        comp.rate = Rate::new(num, den);
        let fps = comp.rate.fps();
        let duration = count as f64 / fps;
        comp.duration = duration;
        let frames = Some(comp.frames());
        assert_eq!(frames, Some(count));
        let mut play = Playback::new();
        play.set_playing(true);
        play.now(Duration::ZERO, duration, None);
        let last = play.now(
            Duration::from_secs_f64(duration - 0.5 / fps),
            duration,
            None,
        );
        assert!(!last.ended);
        assert_eq!(image_frame(last.t, fps, frames), count - 1);
        let end = play.now(Duration::from_secs(10), duration, None);
        assert!(end.ended);
        assert_eq!(image_frame(end.t, fps, frames), count - 1);
        let paused = play.now(Duration::from_secs(11), duration, None);
        assert!(!paused.ended);
        assert_eq!(paused.t, duration);
        assert_eq!(image_frame(paused.t, fps, frames), count - 1);
    }
    comp.rate = Rate::new(30, 1);
    comp.duration = 80.;
    assert_eq!(image_frame(80., 30., Some(comp.frames())), 2399);
    comp.duration = 80.01;
    assert_eq!(image_frame(80.01, 30., Some(comp.frames())), 2400);
    assert_eq!(image_frame(0., 30., Some(0)), 0);
    assert_eq!(image_frame(1., 30., None), 30);
}

impl GpuRenderer for Stage {
    fn preferred_backend() -> Option<wgpu::Backend> {
        crate::PREVIEW_BACKEND
    }

    /// Playing, on every display frame (#2226): each shows the film frame due when it reaches the screen, or keeps
    /// the one shown.
    fn animating(&self) -> bool {
        self.playback.playing() && self.shown.is_some() && self.refused.is_none()
    }

    fn prepare(&mut self, cx: &GpuContext<'_>) {
        self.device = Some((cx.device().clone(), cx.queue().clone()));
        if let Some(opening) = &mut self.opening {
            opening.device = Some(Instant::now());
        }
        self.waker = Some(cx.waker());
        self.ticker = Some(Ticker::new(cx.waker()));
        let (waker, shelf) = (cx.waker(), self.shelf.clone());
        let (device, queue) = (cx.device().clone(), cx.queue().clone());
        let shed: Arc<moga_gpu::memory::device::Shed> = Arc::new(move |landing| {
            // held by a draw, which is not waited for: asked again in a moment
            if shelf.try_lock().is_ok_and(|mut s| s.give_back()) {
                // the Studio's strip of kept frames follows
                waker.wake();
            }
            if let Some(landing) = landing {
                queue.on_submitted_work_done(move || drop(landing));
            }
            // what went is freed once the GPU is done with it, and a view that draws nothing polls for nothing. A
            // lost device answers an error: what is kept is still given back the next time
            let _ = moga_gpu::gpu::poll(&device, wgpu::PollType::Poll);
        });
        moga_gpu::memory::device::on_over(&shed);
        self.shed = Some(shed);
        self.figure = Some(moga_gpu::memory::video::watch(cx.device()));
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        // anything asked of the preview ends its rest: filling waits until it rests again
        self.rested = None;
        self.fill_failures = 0;
        match name {
            // every load is fetched and answered, the same source again too, as the engine page answers each: a load
            // left unanswered (a theme change of a TSX composition asks for the same URL) had the Studio's watchdog
            // remake the preview after 16 s
            "load" => match value.and_then(JsonValue::as_str) {
                Some(load) if self.source.as_deref() != Some(load) => {
                    // each load (a retry too) tries the renderer again: what the device refused may be gone
                    self.refused = None;
                    let url = load.split_once(' ').map_or(load, |(_, url)| url);
                    let tuned = url
                        .split_once('?')
                        .is_some_and(|(_, q)| q.split('&').any(|p| p.starts_with("tune=")));
                    let token = load.split_once(' ').map_or("", |(id, _)| id);
                    let (strip, number) =
                        token.strip_prefix("strip-").map_or((None, token), |id| {
                            let (generation, number) = id.split_once(':').unwrap_or((id, "0"));
                            (generation.parse().ok(), number)
                        });
                    let seq = number.parse().unwrap_or(0);
                    self.load_seq = seq;
                    self.ask(Ask::Load {
                        strip,
                        seq,
                        drawn: self.drawn,
                        stamp: self.files.clone(),
                        media: self.media.clone(),
                        url: url.to_owned(),
                        tuned,
                    });
                    self.load_tunes = self.tunes;
                    self.source = Some(load.to_owned());
                }
                Some(_) => {}
                None => {
                    self.release_frames();
                    self.source = None;
                    // a compile under way ends unanswered: the loader's thread ends with it
                    self.loader = None;
                    self.shown = None;
                    self.drawn = 0;
                    self.last = None;
                    self.speaker = None;
                    self.play_corrections = None;
                    self.playback.set_playing(false);
                    self.starting = false;
                    self.requested_playing = false;
                    self.here = None;
                    self.compiled_tuned = false;
                }
            },
            "t" => {
                self.cancel_pages();
                self.requested_t = value.and_then(JsonValue::as_f64).unwrap_or(0.0);
                self.playback.seek(self.requested_t);
                self.last = None;
            }
            "held" => {
                self.held = value.and_then(JsonValue::as_bool).unwrap_or(false);
                // asked for by hand, the time a pause was told is drawn, though it is the one told before
                if !self.held && !self.playback.playing() {
                    self.playback.seek(self.requested_t);
                }
            }
            // a play asked while playing (Home, a layer's stretch played over): from `t` again, its clips cued again
            "plays" => {
                self.cancel_pages();
                self.plays = value.and_then(JsonValue::as_f64).unwrap_or(0.0) as u64;
                self.playback.seek(self.requested_t);
                if !self.playback.playing() {
                    self.starting = self.playback.set_playing(self.requested_playing);
                }
                self.playback.restart();
                self.last = None;
                self.stopped = None;
            }
            "request" => {
                self.request = value.and_then(JsonValue::as_i64);
                self.stops = Stops::default();
            }
            "view" => {
                self.cancel_pages();
                self.placed = value.and_then(|v| serde_json::from_value::<Placed>(v.clone()).ok());
                self.last = None;
            }
            "resolution" => {
                self.scale = value
                    .and_then(JsonValue::as_f64)
                    .filter(|s| *s > 0.0 && *s < 1.0);
                self.last = None;
            }
            "still" => {
                self.still = value.and_then(JsonValue::as_bool).unwrap_or(false);
                self.last = None;
            }
            "cacheView" => {
                self.cache_view = value.and_then(|v| serde_json::from_value(v.clone()).ok());
            }
            "viewpoint" => {
                self.cancel_pages();
                let seen = value.and_then(|v| serde_json::from_value::<Seen>(v.clone()).ok());
                if seen != self.seen {
                    self.seen_n = seen.map_or(0, |s| s.n);
                    self.seen_from = seen.map_or(0, |s| s.from());
                    self.seen = seen;
                    self.see();
                    self.last = None;
                }
            }
            // the device's memory account in GiB (ops/memory.ts `memory`, as the Studio's server answers it): the
            // preview's ledger, and the extensions' views beside it, take what the device's other MOGA processes leave
            // of it, and say what they hold so those processes leave room for it (#2102)
            "memory" => {
                if let Some(gib) = value.and_then(JsonValue::as_f64).filter(|g| *g > 0.0) {
                    moga_gpu::memory::device::account((gib * (1u64 << 30) as f64) as u64, "window");
                }
            }
            // the listening volume (studio/features/volume.tsx): 0 to 1.5
            "volume" => {
                self.volume = value.and_then(JsonValue::as_f64).map(|v| v as f32);
                if let Some(speaker) = &self.speaker {
                    speaker.volume(self.volume.unwrap_or(1.0));
                }
            }
            "follow" => {
                self.follow = value
                    .and_then(JsonValue::as_array)
                    .map(|ids| {
                        ids.iter()
                            .filter_map(|i| i.as_str().map(str::to_owned))
                            .collect()
                    })
                    .unwrap_or_default();
            }
            "asks" => {
                self.asks = value
                    .and_then(JsonValue::as_array)
                    .map(|asks| {
                        asks.iter()
                            .filter_map(|a| Some((a.get("id")?.as_u64()?, a.get("ask")?.clone())))
                            .collect()
                    })
                    .unwrap_or_default();
            }
            // values tuned and not yet written, on what was loaded last: `{ over, url, asWritten }`
            "tune" => {
                if let Some(t) = value.and_then(|v| serde_json::from_value::<Tune>(v.clone()).ok())
                {
                    self.tunes += 1;
                    self.last_tune = Some(t.clone());
                    if self.tune_here(t.over.as_ref()) {
                        self.last = None;
                        self.edited();
                        self.tuned_here = true;
                    } else {
                        self.ask(Ask::Tune(t, self.tunes));
                    }
                }
            }
            "realTime" => {
                self.real_time = value.and_then(JsonValue::as_bool);
                if let Some(shown) = &mut self.shown
                    && let Some(media) = &mut shown.session.painter.media
                {
                    media.set_real_time(self.real_time.unwrap_or(shown.tracks));
                }
            }
            "blendModes" => {
                self.blend_menu = value.and_then(JsonValue::as_bool).unwrap_or(false);
            }
            "playing" => {
                let playing = value.and_then(JsonValue::as_bool).unwrap_or(false);
                self.requested_playing = playing;
                if self.playback.set_playing(playing) {
                    self.starting = playing;
                    self.last = None;
                }
            }
            _ => {}
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        let begun = Instant::now();
        let mut events: Vec<(&'static str, JsonValue)> = vec![];
        // whatever this draw does instead of showing a picture leaves none
        let mut on_screen = self.on_screen.take();
        self.take_loaded(&mut events);
        if std::mem::take(&mut self.tuned_here) {
            events.push(("tuned", json!({})));
        }
        self.answer(&mut events);
        let (width, height, format) = (frame.width(), frame.height(), frame.format());
        let Some((device, queue)) = &self.device else {
            return;
        };
        if self.gpu.as_ref().is_none_or(|(f, _)| *f != format)
            && self.refused.as_ref().is_none_or(|(f, _)| *f != format)
        {
            open(&self.shelf).layers = None;
            self.gpu = None;
            if self.making.as_ref().is_none_or(|(f, _)| *f != format) {
                let waker = self.waker.clone();
                let done = move || {
                    if let Some(waker) = waker {
                        waker.wake();
                    }
                };
                let making = Making::start(device.clone(), queue.clone(), format, done);
                self.making = Some((format, making));
            }
            if self.blend_modes
                && let Some((_, making)) = &self.making
            {
                making.expect_blend_modes();
            }
            self.ahead.events.append(&mut events);
            let Some((_, mut making)) = self.making.take() else {
                return;
            };
            // on Vulkan it is made in here: a film the loader has by now is got ready between two pipelines
            let made = making.take(&mut || self.meanwhile((width, height)));
            let Some(made) = made else {
                self.making = Some((format, making));
                self.meanwhile((width, height));
                clear(frame);
                return;
            };
            let waited = self.ahead.told(made.is_err());
            match made {
                Ok(renderer) => {
                    open(&self.shelf).layers = Some(renderer.layer_shed());
                    self.gpu = Some((format, renderer));
                    if let Some(opening) = &mut self.opening {
                        opening.renderer = Some(Instant::now());
                    }
                    self.refused = None;
                }
                Err(refused) => {
                    log::error!("moga-stage: the device refused the renderer: {refused}");
                    let message = format!("the GPU could not set up the preview: {refused}");
                    events.push(("error", json!({ "message": message })));
                    self.refused = Some((format, message));
                }
            }
            events.splice(..0, waited);
        }
        // a clip read through the project's colour configuration may come first in the middle of a play
        if self.shown.as_ref().is_some_and(|s| s.config)
            && let Some((_, gpu)) = &self.gpu
        {
            gpu.expect_colour_config();
        }
        if let Some((_, gpu)) = &self.gpu {
            if self.blend_modes {
                gpu.expect_blend_modes();
            } else if self.blend_menu {
                gpu.offer_blend_modes();
            }
        }
        // when this frame reaches the screen (#2225): the film shown is the one due then, and the sound is told where
        // the film is then. Where NSH cannot tell, it is shown once drawn.
        let (shown_at, clock) =
            self.display_time(begun, frame.time(), frame.shown_at(), Instant::now());
        self.refresh = frame.refresh_period().unwrap_or(self.refresh);
        let exact = !self.real_time_now();
        // playing in real time with sound, the sound card is the clock (#2227): the picture shows where the card is
        // when it is shown, and the sound is never moved. Only once the play has drawn a frame (a play or seek
        // since tells the card first).
        if !exact
            && self.playback.started().is_some()
            && let Some(heard) = self.speaker.as_ref().and_then(|s| s.heard(shown_at))
        {
            self.playback.follow(clock, heard);
        }
        self.hold();
        let Some(t) = self.draw_time(clock, &mut events) else {
            clear(frame);
            for (name, data) in events {
                frame.emit(name, data);
            }
            return;
        };
        let starting = self.starting && !exact && self.playback.playing();
        if !starting {
            self.tell_speaker(t, shown_at);
        }
        // a play stopped: how evenly its frames reached the screen, and how often the sound had to be moved to the
        // picture (#2226, #2227)
        if !self.playback.playing() {
            let fps = self
                .shown
                .as_ref()
                .map_or(30.0, |s| s.rate.num as f64 / s.rate.den.max(1) as f64);
            let moved = self
                .play_corrections
                .take()
                .zip(self.speaker.as_ref())
                .map(|(from, s)| s.corrections() - from);
            if let Some(line) = self.stats.stopped(fps, moved) {
                log::info!("{line}");
            }
        }
        if std::mem::take(&mut self.read_anew) {
            self.restamp();
            self.print_again();
            self.last = None;
        }
        let shelf = self.shelf.clone();
        let mut shelf = open(&shelf);
        let Some((_, gpu)) = self.gpu.as_mut() else {
            clear(frame);
            for (name, data) in events {
                frame.emit(name, data);
            }
            return;
        };
        if self.playback.playing() != self.play_sources.is_some() {
            let now = crate::play_stats::Sources {
                frames: (shelf.frames.as_ref()).map_or_else(Default::default, FrameCache::stats),
                layers: gpu.layer_stats(),
            };
            match self.play_sources.take() {
                Some(start) => {
                    let held = moga_gpu::memory::Ledger::shared().used();
                    log::info!("{}", now.since(&start, held));
                }
                None => self.play_sources = Some(now),
            }
        }
        let Some(shown) = &mut self.shown else {
            // nothing loaded yet: the view's background shows through
            clear(frame);
            for (name, data) in events {
                frame.emit(name, data);
            }
            return;
        };
        let Loaded { session, rate, .. } = shown;
        let film_size = (session.comp.as_ref()).map_or((0.0, 0.0), |c| (c.width, c.height));
        let sizes = Sizes {
            still: self.still,
            ..Sizes::of(film_size, (width, height), self.placed, self.scale)
        };
        // from here on, the pixels drawn and kept: what is shown is scaled up to the view's
        let (width, height) = sizes.drawn;
        let view = frame.target().clone();
        let target = Target {
            view: &view,
            size: sizes.drawn,
        };
        // <Html> pages: drawn by the page server and handed in (crate::pages), into the session the renderer draws
        // them from
        let handed = std::rc::Rc::as_ptr(&session.handed) as usize;
        if gpu.outside.is_none() || self.attached != handed {
            gpu.outside = Some(Box::new(moga_gpu::outside::handed::HandedRenderer(
                session.handed.clone(),
            )));
            self.attached = handed;
        }
        let persistent = !self.compiled_tuned && self.here.is_none() && !self.files.is_empty();
        if self.pages.is_none() && !self.origin.is_empty() && !self.page_plan.empty() {
            self.pages = crate::pages::Pages::new(self.waker.clone());
            if let Some(pages) = &mut self.pages {
                pages.bind(&self.page_versions);
            }
        }
        if let Some(pages) = &mut self.pages {
            pages.take(self.playback.playing(), &mut events);
        }
        // The ended event and playhead own the duration. The image at that
        // boundary is still the final frame, including on paused redraws.
        let fps = rate.num as f64 / rate.den.max(1) as f64;
        let frames = session.comp.as_ref().map(|c| c.frames());
        let film = image_frame(t, fps, frames);
        let ends = frames.unwrap_or(0);
        let at = At {
            frame: film,
            rate: *rate,
        };
        let (placed, seen) = (self.placed, self.seen_from);
        // macOS stopped some of the GPU's work (#3172): any frame, picture or layer kept may be what was not drawn, so
        // all go, and this frame is drawn anew. Nothing here waits for the GPU: a paused view is woken by the ticker
        let resting_on = (!self.playback.playing())
            .then(|| {
                (shelf.frames.as_ref()).map(|c| c.place_key(place_of(film, sizes, placed, seen)))
            })
            .flatten();
        if resting_on.is_none() || self.stops.on != resting_on {
            self.stops = Stops {
                on: resting_on,
                ..Default::default()
            };
        }
        if gpu.recover_unwaited() {
            log::warn!(
                "moga-stage: macOS stopped the GPU's work: what is kept is let go of, and drawn again"
            );
            if let Some(cache) = &mut shelf.frames {
                cache.clear();
            }
            (self.last, on_screen) = (None, None);
            self.filled.clear();
            self.paused_read = PausedRead::default();
            self.stops.any = true;
            // several stopped together are one stop, though a draw came between
            if !self.ticker.as_ref().is_some_and(Ticker::watching) {
                self.stops.times += 1;
                if resting_on.is_some() && self.stops.times == moga_gpu::gpu::TRIES {
                    log::error!("moga-stage: {}", moga_gpu::gpu::STOPPED);
                    events.push(("error", json!({ "message": moga_gpu::gpu::STOPPED })));
                }
            }
        }
        if resting_on.is_some() && self.stops.times >= moga_gpu::gpu::TRIES {
            clear(frame);
            for (name, data) in events {
                frame.emit(name, data);
            }
            return;
        }
        if let Some(pages) = &mut self.pages {
            let more = pages.follow(film, self.playback.playing());
            // a frame shown from the cache is whole: nothing takes a late picture there, and it would be drawn again
            // at every refresh
            if pages.arrived(film) && matches!(self.last, Some((.., Some(_)))) {
                self.last = None;
            }
            // at once, not at the next film frame: how pages catch up after a jump or a slow answer
            if more {
                let kept = |f: i64| {
                    shelf
                        .frames
                        .as_ref()
                        .is_some_and(|c| c.holds_place(place_of(f, sizes, placed, seen)))
                };
                ask_ahead(
                    pages,
                    session,
                    &self.page_plan,
                    &self.origin,
                    (t * fps, *rate, ends, sizes, placed),
                    persistent,
                    kept,
                );
            }
        }
        if self.playback.playing() {
            // a display frame in the film frame shown: kept on screen, nothing drawn or presented; drawn again
            // only where NSH cannot keep one
            if !self.starting
                && let Some((f, size, placed, prims)) = &self.last
                && *f == film
                && *size == sizes
                && *placed == self.placed
                && (frame.keep()
                    || match (prims, shelf.frames.as_mut()) {
                        (Some(prims), Some(cache)) => {
                            cache.draw_again(gpu, prims, target);
                            if let Some(why) = gpu.refused_frame() {
                                log::error!("moga-stage: {why}");
                            }
                            true
                        }
                        (None, Some(cache)) => cache.show_place(
                            gpu,
                            place_of(film, sizes, self.placed, self.seen_from),
                            target,
                        ),
                        (_, None) => false,
                    })
            {
                for (name, data) in events {
                    frame.emit(name, data);
                }
                return;
            }
            if !starting {
                self.stats.shown(film, shown_at);
            }
            let mut time = json!({ "t": t, "viewpoint": self.seen_n, "plays": self.plays });
            if !self.follow.is_empty()
                && let Ok(Step::Done(boxes)) = session.answer(
                    Request::Boxes {
                        at,
                        ids: self.follow.clone(),
                    },
                    None,
                )
            {
                time["boxes"] = boxes;
            }
            events.push(("time", time));
        }
        // as a player cues its playhead: the clips of the next half second opened and their first frames decoded
        if let Some(comp) = &session.comp {
            let until = std::time::Instant::now() + Duration::from_millis(500);
            self.playback.cue(&mut session.painter, comp, t, until);
        }
        // a frame drawn whole before is drawn from the cache: found where it was (the composition as it stands, the
        // film frame, its place in the view), nothing is sampled, hashed or painted for it; else found by what it
        // shows, nothing painted
        // and kept on disk too, through the server the load came from: read back ahead of the frames played next
        let cache = shelf.frames.get_or_insert_with(|| {
            let mut cache = FrameCache::new(moga_gpu::memory::Ledger::shared());
            if let Some(print) = &self.print {
                cache.set_edit(print.identity(), |_| true);
            }
            cache
        });
        if !self.origin.is_empty() {
            self.disk
                .attach(cache, || baked_store(&self.origin), &self.stamp);
        }
        let place = place_of(film, sizes, self.placed, self.seen_from);
        if let Some(waker) = self.waker.clone() {
            let paused = (!self.playback.playing()).then(|| cache.place_key(place));
            cache.pause_reads(paused, move || waker.wake());
        }
        cache.verify_writes();
        cache.playhead(film, (film + (fps * PREROLL).ceil() as i64).min(ends - 1));
        // read before anything is tried: what grows after it is seen by the ticker
        let cost = cache.cost((width, height, view.texture().format()));
        let full = moga_gpu::memory::Full::new(&moga_gpu::memory::Ledger::shared(), cost);
        // the frame drawn found no room to be kept
        let mut refused = false;
        gpu.layer_shed().give_back();
        cache.give_way();
        cache.tend(gpu);
        let redraw = Instant::now();
        let picture = Picture {
            frame: cache.place_key(place),
            stamp: self.stamp.clone(),
            format: view.texture().format(),
        };
        // resting, each frame filled or page saved ahead wakes the view, and the picture stands (#2743)
        let stands = !self.playback.playing()
            && on_screen.as_ref() == Some(&picture)
            && cache.still_shows(gpu, place, (width, height, picture.format))
            && frame.keep();
        let prims = if stands || cache.show_place(gpu, place, target) {
            None
        } else {
            let mut drawn = match session.frame_at(at) {
                Ok(drawn) => drawn,
                Err(message) => {
                    if self.starting {
                        self.playback.restart();
                        events.retain(|(name, _)| *name != "time");
                    }
                    events.push(("error", json!({ "message": message })));
                    for (name, data) in events {
                        frame.emit(name, data);
                    }
                    return;
                }
            };
            lay_out(&mut drawn, sizes, self.placed);
            // the one name a play and a fill look for it by, in memory and on disk
            let key = cache.place_key(place);
            if cache.show(gpu, key, Some(place), target) {
                None
            } else {
                session.painter.draws_with(gpu);
                session.painter.set_stamp(&self.content);
                let (prims, _) = session.painter.paint(&drawn);
                let installed = self.pages.as_mut().is_some_and(|pages| {
                    let wanted = Handed::preview(&prims.outside);
                    pages.install(&mut session.handed.borrow_mut(), film, &wanted, false)
                });
                let complete = prims.outside.is_empty() || (installed && persistent);
                if self.playback.playing() {
                    self.stats
                        .pages(film, prims.outside.is_empty() || installed);
                }
                let whole = painted_whole(&session.painter, &prims) && complete;
                // what it costs decides whether it is worth a file
                if self.playback.playing() && whole {
                    cache.time_redraw(redraw);
                }
                cache.draw(gpu, key, Some(place), &prims, whole, target);
                if let Some(why) = gpu.refused_frame() {
                    // too much for one of the GPU's tables, or refused by the device: nothing was kept, and the stage says why; it is
                    // not a frame that found no room, so the fill does not wait for memory
                    events.push(("error", json!({ "message": why })));
                } else {
                    refused = whole && !cache.holds(key);
                }
                Some(prims)
            }
        };
        // one drawn without a page or clip still to come is not kept, and is drawn again
        self.on_screen = cache.holds_place(place).then_some(picture);
        if let Some(opening) = &mut self.opening {
            opening.drew(Instant::now());
            if self.on_screen.is_some() {
                log::info!("{}", opening.line(Instant::now()));
                self.opening = None;
            }
        }
        if stands {
            // nothing was submitted, which is when the cache's writes and reads are heard of
            let _ = moga_gpu::gpu::poll(&gpu.device, wgpu::PollType::Poll);
        }
        // Sample the next layout rather than adding one frame to a page's local clock.
        if let Some(pages) = &mut self.pages {
            let playing = self.playback.playing();
            if playing {
                let kept = |f: i64| cache.holds_place(place_of(f, sizes, placed, seen));
                ask_ahead(
                    pages,
                    session,
                    &self.page_plan,
                    &self.origin,
                    (t * fps, *rate, ends, sizes, placed),
                    persistent,
                    kept,
                );
                if self.page_plan.includes(film) {
                    pages.keep_warm(&self.origin, || {
                        let Ok(mut drawn) = session.frame_at(at) else {
                            return vec![];
                        };
                        lay_out(&mut drawn, sizes, placed);
                        Handed::preview(&session.painter.layout_only(&drawn).outside)
                    });
                }
            } else if pages.available()
                && let Some(prims) = &prims
                && !prims.outside.is_empty()
            {
                let wanted = session.handed.borrow_mut().take_wanted();
                if wanted.iter().any(|w| w.owed) {
                    pages.want(
                        &self.origin,
                        Handed::preview(&prims.outside),
                        film,
                        false,
                        persistent && self.page_plan.eligible(&prims.outside),
                    );
                }
            }
        }
        // shown from the cache in real time: the clips still follow the clock (`Painter::follow_clips`)
        if prims.is_none()
            && session
                .painter
                .media
                .as_ref()
                .is_some_and(|m| m.real_time())
            && session.comp.as_ref().is_some_and(|c| c.has_clips())
            && let Ok(sampled) = session.frame_at(at)
        {
            session.painter.follow_clips(&sampled);
        }
        // at rest, clips whose proxy came move to it, whatever drew the frame
        if let Some(media) = &mut session.painter.media {
            if self.playback.playing() {
                media.play();
            } else if media.rest(prims.is_some()) {
                gpu.let_go_of_pictures();
            }
        }
        if !self.playback.playing()
            && let (Some(media), Some(waker)) = (&session.painter.media, &self.waker)
            && (prims.is_some() || media.moving())
        {
            let waker = waker.clone();
            media.redraw_when_ready(move || waker.wake());
        }
        // read ahead: the cuts of the next half second, so a cut waits on nothing
        if self.playback.playing()
            && let Some(comp) = &session.comp
        {
            self.playback.read_ahead(&mut session.painter, comp, t);
        }
        // A paused preview also asks for the playhead itself if the draw didn't keep it.
        if let Some(cache) = &mut shelf.frames {
            let fps = rate.num as f64 / rate.den.max(1) as f64;
            let format = frame.target().texture().format();
            let paused = (!self.playback.playing()).then(|| cache.place_key(place));
            for f in self.paused_read.window(paused, film, fps, ends) {
                cache.want(
                    gpu,
                    place_of(f, sizes, self.placed, self.seen_from),
                    (width, height, format),
                );
            }
        }
        // exact playing paces itself by what its frames cost: those after this one, each drawn or found in the cache
        if self.playback.playing() && exact {
            let fps = rate.num as f64 / rate.den.max(1) as f64;
            if let Some((at, took, kept, was)) = self.costing.take() {
                let gap = begun.saturating_duration_since(at).as_secs_f64();
                let cost = if self.behind { took.max(gap) } else { took };
                self.costs.observe(kept, cost, fps);
                // a frame that took longer than its time played slow, and so did one the whole film was slowed for: then
                // none falls behind, and the CPU's part says nothing of the GPU's
                let slow = self.slowed || cost > 1.0 / fps;
                self.heavy.played(was, fps, slow);
            }
            self.costing = Some((begun, begun.elapsed().as_secs_f64(), prims.is_none(), film));
            let (placed, seen) = (self.placed, self.seen_from);
            let size = (width, height, frame.target().texture().format());
            // One the disk has counts as kept before it is read in. Counted as drawn, a film played from disk was
            // paced by the last frames it had drawn, however long ago (#3145).
            let ahead = (film + 1..=film + (fps * PREROLL).ceil() as i64)
                .take_while(|&f| f < ends)
                .filter_map(|f| match shelf.frames.as_ref() {
                    Some(c) => c.comes_kept(place_of(f, sizes, placed, seen), size),
                    None => Some(false),
                });
            self.playback.aim_pace(self.costs.aim(ahead, fps));
        } else {
            self.costing = None;
        }
        // playing in real time, a frame the clock skipped played slow
        if self.playback.playing() && !exact {
            let fps = rate.num as f64 / rate.den.max(1) as f64;
            self.heavy
                .played(film, fps, self.played.is_some_and(|p| film > p + 1));
            self.played = Some(film);
        } else {
            self.played = None;
        }
        // resting, the frames of the heavy seconds nearest the playhead are filled into the cache, one a draw
        let resting = !self.playback.playing() && self.request.is_none();
        if resting
            && let Some(cache) = &mut shelf.frames
            && let Some(wait) = cache.maintain(gpu)
            && let Some(ticker) = &self.ticker
        {
            ticker.at(Instant::now() + wait);
        }
        if self.filled_up && self.ticker.as_ref().is_some_and(|t| !t.full()) {
            self.filled_up = false;
            self.fill_failures = 0;
        }
        if refused && !self.playback.playing() {
            // giving back lets the frame shown last go first, which is this one: nothing is filled while it is not kept
            wait_for_room(
                &self.ticker,
                full,
                &mut self.fill_failures,
                &mut self.filled_up,
            );
        }
        if !resting {
            self.rested = None;
            self.filled.clear();
        }
        if !self.playback.playing() && shelf.frames.as_ref().is_some_and(FrameCache::reading_back) {
            // The reader wakes the view after posting its result.
            if resting {
                self.rested.get_or_insert(begun);
            }
        } else if resting
            && self.fill_failures < FILL_TRIES
            // what was stopped may have been a fill: only the frame on the screen is drawn until something is asked
            && !self.stops.any
            && let Some(cache) = &mut shelf.frames
            && session.comp.is_some()
        {
            let size = (width, height, frame.target().texture().format());
            let placed = self.placed;
            let seen = self.seen_from;
            let held = |c: &FrameCache, f: i64| c.holds_place(place_of(f, sizes, placed, seen));
            let rested = *self.rested.get_or_insert(begun);
            // only once the frame shown is kept: else each fill moved the clips away from it, and its next draw back;
            // and once no clip is moving to another file, which wakes the draw through the same arrivals as a fill's
            let moving = (session.painter.media.as_ref()).is_some_and(|m| m.moving());
            let filled = &mut self.filled;
            let settled = |c: &FrameCache, filled: &HashSet<u128>, f: i64| {
                held(c, f) || filled.contains(&c.place_key(place_of(f, sizes, placed, seen)))
            };
            let mut page_fill = None;
            let due = rested + Duration::from_secs_f64(REST);
            // a frame filled takes another's place once memory is full, so the last one is written first
            let ready = !moving && held(cache, film) && !cache.write_put_off();
            if persistent
                && ready
                && let Some(pages) = &mut self.pages
                && let Some(f) = pages.next(&self.page_plan, film, ends)
            {
                if begun < due {
                    if let Some(ticker) = &self.ticker {
                        ticker.at(due);
                    }
                } else {
                    // One layout per turn; no queue of future captures in front of a live ask. A frame let go from
                    // memory is looked for on disk first: its pages would be drawn again for nothing.
                    let there = if settled(cache, filled, f) {
                        Some(true)
                    } else {
                        cache.on_disk(place_of(f, sizes, placed, seen), size)
                    };
                    if there == Some(false)
                        && let Ok(mut drawn) = session.frame_at(At {
                            frame: f,
                            rate: *rate,
                        })
                    {
                        lay_out(&mut drawn, sizes, placed);
                        let jobs = session.painter.layout_only(&drawn).outside;
                        if self.page_plan.eligible(&jobs) {
                            let wanted = Handed::preview(&jobs);
                            let mut idle = Handed::default();
                            if pages.install(&mut idle, f, &wanted, true) {
                                page_fill = Some((f, idle));
                            } else {
                                pages.want(&self.origin, wanted, f, true, true);
                            }
                        }
                    }
                    // one with its pages in hand is passed once its fill below is done with it
                    if there.is_some() && page_fill.is_none() && pages.idle_ready() {
                        pages.advance();
                        if let Some(waker) = &self.waker {
                            waker.wake();
                        }
                    }
                }
            }
            let next = page_fill.as_ref().map(|(f, _)| *f).or_else(|| {
                ready
                    .then(|| (self.heavy).to_fill(film, fps, ends, |f| settled(cache, filled, f)))
                    .flatten()
            });
            if let Some(f) = next {
                let place = place_of(f, sizes, placed, seen);
                if begun < due {
                    if let Some(ticker) = &self.ticker {
                        ticker.at(due);
                    }
                } else if page_fill.is_none() && cache.on_disk(place, size) != Some(false) {
                    // let go from memory, or drawn before the project was opened again: it is read when it is played.
                    // While the reader looks, it wakes the view with its answer
                    if cache.on_disk(place, size) == Some(true) {
                        filled.insert(cache.place_key(place));
                        if let Some(waker) = &self.waker {
                            waker.wake();
                        }
                    }
                } else if let Ok(mut drawn) = session.frame_at(At {
                    frame: f,
                    rate: *rate,
                }) {
                    lay_out(&mut drawn, sizes, placed);
                    session.painter.draws_with(gpu);
                    session.painter.set_stamp(&self.content);
                    let (prims, _) = session.painter.paint(&drawn);
                    let whole = painted_whole(&session.painter, &prims);
                    let by_pages = page_fill.is_some();
                    let eligible = prims.outside.is_empty() || by_pages;
                    let mut fill =
                        |gpu: &mut _| eligible && cache.fill(gpu, place, &prims, whole, size);
                    let kept = match page_fill {
                        // the pages on screen keep their own renderer and textures
                        Some((_, idle)) => {
                            let idle = std::rc::Rc::new(std::cell::RefCell::new(idle));
                            gpu.with_outside(Box::new(HandedRenderer(idle)), fill)
                        }
                        None => fill(gpu),
                    };
                    // a clip read from another file than told is there: the frame is drawn again under its new name
                    let coming = (session.painter.media.as_ref()).is_some_and(|m| {
                        let t = m.timeliness();
                        t.behind > 0 || t.waiting > 0 || !m.read_as_told()
                    });
                    // done with this frame: it is kept, or is too much for the GPU by itself, or lacks a file that is
                    // not coming. More memory or time would not help the last two, and the others are filled
                    let done =
                        eligible && (kept || gpu.refused_frame().is_some() || (!whole && !coming));
                    if kept {
                        self.fill_failures = 0;
                    }
                    if !eligible {
                        self.fill_failures += 1;
                    } else if done {
                        if !kept || cache.backed() {
                            filled.insert(cache.place_key(place));
                        }
                        if by_pages && let Some(pages) = &mut self.pages {
                            pages.advance();
                        }
                        if let Some(waker) = &self.waker {
                            waker.wake();
                        }
                    } else if whole {
                        // no room: the cache is full, until its budget grows
                        wait_for_room(
                            &self.ticker,
                            full,
                            &mut self.fill_failures,
                            &mut self.filled_up,
                        );
                    } else {
                        // a clip or picture not there yet: tried again once it is
                        self.fill_failures += 1;
                        if let (Some(media), Some(waker)) = (&session.painter.media, &self.waker) {
                            let waker = waker.clone();
                            media.redraw_when_ready(move || waker.wake());
                        }
                    }
                } else {
                    self.fill_failures += 1;
                }
            }
        }
        // a clip read from another file than frames are kept under: the next draw keeps them under it
        if let Some(media) = &mut session.painter.media
            && media.read_anew()
        {
            self.read_anew = true;
            if let Some(waker) = &self.waker {
                waker.wake();
            }
        }
        // playing, the next frame looks; nothing draws after this one
        if moga_gpu::gpu::STOPS
            && !self.playback.playing()
            && let Some(ticker) = &self.ticker
        {
            ticker.watch(gpu);
        }
        // A complete replacement around the playhead. Never walk the place map or touch the
        // store here. Only place keys are discoverable by playback after reopening.
        if let (Some(seq), Some(cache), Some(comp)) = (self.strip, &shelf.frames, &session.comp)
            && self
                .reported
                .is_none_or(|last| begun.duration_since(last) >= Duration::from_millis(300))
        {
            self.reported = Some(begun);
            let fps = rate.num as f64 / rate.den.max(1) as f64;
            let end = (comp.duration * fps).ceil() as i64;
            let window = cache_window(film, end, fps, self.cache_view);
            let from = window.start;
            let mut memory = Vec::new();
            let mut names = Vec::new();
            for f in window {
                let p = place_of(f, sizes, self.placed, self.seen_from);
                if !self.files.is_empty() && cache.holds_place(p) {
                    memory.push(f);
                }
                if !self.files.is_empty()
                    && frame.target().texture().format().block_copy_size(None) == Some(4)
                {
                    names.push(moga_gpu::frame_cache::disk::name(
                        cache.place_key(p),
                        &self.stamp,
                        width,
                        height,
                        frame.target().texture().format(),
                    ));
                }
            }
            events.push((
                "cached",
                json!({ "seq": seq, "fps": fps, "from": from, "memory": memory, "names": names }),
            ));
        } else if self.strip.is_some()
            && !self.playback.playing()
            && let (Some(last), Some(ticker)) = (self.reported, &self.ticker)
        {
            ticker.by(last + Duration::from_millis(300));
        }
        // What a playing film's next frame would take is kept a while after it stops, for one scrubbed or played on. Then
        // it goes: four 4K clips held 1.5 GB for a play that may never come, which no other process could ask back
        // (#3246)
        if !self.playback.playing() {
            let drawn = gpu.drawn_frames();
            if self.passing.0 != drawn {
                self.passing = (drawn, Some(begun));
            }
            if let Some(since) = self.passing.1 {
                if begun >= since + PASSING {
                    gpu.let_go_of_passing_pictures();
                    self.passing.1 = None;
                } else if let Some(ticker) = &self.ticker {
                    ticker.by(since + PASSING);
                }
            }
        }
        self.starting = false;
        if starting {
            let at = self.start_ready(shown_at, clock, Instant::now());
            self.stats.shown(film, at);
        }
        // kept for a frame shown from the cache too: exact playing holds the film to the frame after it
        self.last = self
            .playback
            .playing()
            .then_some((film, sizes, self.placed, prims));
        if self.last.is_some() {
            self.stopped = Some(film);
        }
        if let Some(request) = self.request.take() {
            events.push(("shown", json!({ "request": request, "t": t })));
            // answered, the view rests from here, and nothing else may wake it
            if !self.playback.playing() {
                self.rested = Some(begun);
                if let Some(ticker) = &self.ticker {
                    ticker.by(begun + Duration::from_secs_f64(REST));
                }
            }
        }
        if self.seen_told != self.seen_n {
            self.seen_told = self.seen_n;
            events.push(("viewpoint", json!({ "n": self.seen_n })));
        }
        let behind = self.playback.playing() && (self.behind || self.slowed);
        if behind != self.told {
            self.told = behind;
            events.push(("waiting", json!({ "waiting": behind })));
        }
        for (name, data) in events {
            frame.emit(name, data);
        }
    }
}

/// The cache was `full`: resting, the preview stops filling until a frame more fits.
fn wait_for_room(
    ticker: &Option<Ticker>,
    full: moga_gpu::memory::Full,
    failures: &mut u32,
    filled_up: &mut bool,
) {
    *failures = FILL_TRIES;
    if let Some(ticker) = ticker {
        ticker.grown(full);
        *filled_up = true;
    }
}

/// The view left clear, its background showing through: nothing to draw, or no renderer to draw it with.
fn clear(frame: &mut GpuFrame<'_>) {
    let target = frame.target().clone();
    frame
        .encoder()
        .begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("moga-stage clear"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &target,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::sync::atomic::Ordering;

    /// While its renderer is being made, a film's `<Html>` page is asked for already, as the renderer would ask.
    #[test]
    fn a_page_is_asked_for_before_there_is_a_renderer() {
        use std::io::Read;
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let mut session = Session::new(false);
        session.comp = format::compile(
            r#"export default (<Composition id="film" width={64} height={32} fps={30} duration={2}>
              <Html id="page" x={32} y={16} w={64} h={32} src="page.html" />
            </Composition>);"#,
        )
        .comp;
        let mut stage = Stage {
            origin: format!("http://{}", server.local_addr().unwrap()),
            shown: Some(Loaded {
                config: false,
                session,
                rate: RateIn { num: 30, den: 1 },
                tracks: false,
            }),
            ..Stage::default()
        };
        // as `take_loaded` does with what it shows
        stage.edited();
        stage.set_prop("t", Some(&json!(1.0)));
        stage.get_ready((128, 64), &mut vec![]);
        assert!(stage.gpu.is_none());

        let (mut asked, _) = server.accept().unwrap();
        let (mut got, mut buf) = (String::new(), [0; 4096]);
        while !got.contains("\"budget\"") || !got.contains("\"pages\"") {
            let n = asked.read(&mut buf).unwrap();
            assert!(n > 0, "{got}");
            got += std::str::from_utf8(&buf[..n]).unwrap();
        }
        assert!(got.starts_with("POST /api/pages "), "{got}");
        got.retain(|c| !c.is_whitespace());
        for want in [
            "\"key\":\"page.html#0\"",
            "\"frame\":30",
            "\"width\":128",
            "\"height\":64",
            "\"owed\":true",
        ] {
            assert!(got.contains(want), "{want} in {got}");
        }
    }

    /// The shader of the blend modes that read what is under them is made before the next frame only for a film that has
    /// one: a menu of them opened may not hold a frame up (#2712).
    #[test]
    fn only_a_film_that_blends_so_has_that_shader_made_ahead() {
        let film = |blend: &str| {
            let mut session = Session::new(false);
            session.comp = format::compile(&format!(
                r#"export default (<Composition id="film" width={{64}} height={{32}} fps={{30}} duration={{2}}>
                  <Rect id="r" x={{9}} y={{9}} w={{9}} h={{9}} fill="red" blend="{blend}" />
                </Composition>);"#
            ))
            .comp;
            assert!(session.comp.is_some());
            Some(Loaded {
                config: false,
                session,
                rate: RateIn { num: 30, den: 1 },
                tracks: false,
            })
        };
        let mut stage = Stage {
            shown: film("screen"),
            ..Stage::default()
        };
        stage.edited();
        assert!(!stage.blend_modes);
        stage.shown = film("overlay");
        stage.edited();
        assert!(stage.blend_modes);

        let mut stage = Stage {
            shown: film("screen"),
            ..Stage::default()
        };
        stage.set_prop("blendModes", Some(&json!(true)));
        stage.edited();
        assert!(stage.blend_menu && !stage.blend_modes);
    }

    /// A project let go of while its renderer is being made still has the Studio's asks answered, and nothing else.
    #[test]
    fn an_answer_held_for_the_renderer_outlives_its_project() {
        let mut stage = Stage::default();
        let held = [("loaded", json!({})), ("answer", json!({ "id": 1 }))];
        stage.ahead.events.extend(held);
        stage.set_prop("load", None);
        assert_eq!(stage.ahead.events, [("answer", json!({ "id": 1 }))]);
    }

    /// A page's picture stays on screen, owed again, through any order of edits, seeks, plays and moves of the view,
    /// until another film is drawn. Asked for once more, it is no longer taken for the frame wanted
    /// (formal/page-cache/PageShown.tla).
    #[test]
    fn a_page_shows_its_last_picture_until_the_next_comes() {
        const KEY: &str = "page.html#0";
        let compiled = |id: &str, code: u32| {
            let film = format!(
                r#"export default <Composition id="{id}" width={{40}} height={{40}} fps={{30}} duration={{8}}><Html id="p" src="page.html" w={{4}} h={{4}} param:code={{{code}}}/></Composition>;"#
            );
            let body = json!({"entry":"film.tsx","files":{"film.tsx":film}});
            Box::new(
                compile(&body.to_string(), &mut Default::default())
                    .unwrap()
                    .0,
            )
        };
        let mut state = 2478u64;
        let mut roll = move |n: u64| {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
            (state >> 33) % n
        };
        let ((asks, _asked), (reply, answers)) = (channel(), channel());
        let mut stage = Stage {
            loader: Some(Loader { asks, answers }),
            ..Stage::default()
        };
        let (mut load, mut id) = (0, "a");
        for step in 0..600 {
            let other = step == 0 || roll(20) == 0;
            if !other {
                // the page's picture comes, whole
                let mut handed = stage.shown.as_ref().unwrap().session.handed.borrow_mut();
                handed.hand(KEY, 0, 4, 4, vec![255; 64]).unwrap();
            }
            match roll(if other { 1 } else { 6 }) {
                0 => {
                    if other {
                        id = if id == "a" { "b" } else { "a" };
                    }
                    load += 1;
                    stage.set_prop("load", Some(&json!(format!("{load} film"))));
                    let film = Fetched::Compiled(load, compiled(id, step), Files::new());
                    reply.send((load, film)).unwrap();
                    stage.take_loaded(&mut vec![]);
                }
                1 => stage.set_prop("t", Some(&json!(roll(8)))),
                2 => stage.set_prop("plays", Some(&json!(step))),
                3 => stage.set_prop("viewpoint", None),
                4 => {
                    let folders = HashMap::from([("page.html".to_owned(), u128::from(step))]);
                    let stamp = Fetched::Stamp(step.to_string(), folders);
                    reply.send((load, stamp)).unwrap();
                    stage.take_loaded(&mut vec![]);
                }
                _ => stage.edited(),
            }
            let session = &mut stage.shown.as_mut().unwrap().session;
            let rate = RateIn { num: 30, den: 1 };
            let drawn = session.frame_at(At { frame: 0, rate }).unwrap();
            let jobs = session.painter.layout_only(&drawn).outside;
            let handed = session.handed.borrow();
            assert_eq!(handed.has(KEY), !other, "step {step}");
            let budget = Duration::ZERO;
            let wanted = handed.wants(&jobs, moga_gpu::outside::Mode::Preview { budget });
            assert!(
                wanted[0].owed,
                "step {step}: an old picture taken for the new"
            );
        }
    }

    /// Films loaded, switched and let go of, and asks made, in any order while the renderer is being made
    /// (formal/stage-ready): once it is there, each ask taken is answered once, and only films still wanted are told as
    /// loaded, the last one compiled among them.
    #[test]
    fn stage_ready_monkey() {
        let compiled = || {
            let body = json!({"entry":"film.tsx","files":{"film.tsx":r#"export default <Composition id="film" width={40} height={40} fps={30} duration={8}/>;"#}});
            Box::new(
                compile(&body.to_string(), &mut Default::default())
                    .unwrap()
                    .0,
            )
        };
        for seed in 1..=200u32 {
            let mut random = seed.wrapping_mul(0x9e37_79b9) | 1;
            let mut roll = |n: u32| {
                random ^= random << 13;
                random ^= random >> 17;
                random ^= random << 5;
                random % n
            };
            let mut stage = Stage::default();
            let (mut reply, mut requests) = (None, None);
            // the films asked for of the project shown, whether the last is compiled, and the asks the stage has taken
            let (mut load, mut wanted, mut ready) = (0u64, vec![], false);
            let (mut asks, mut taken) = (vec![], 0u64);
            for _ in 0..roll(24) + 1 {
                match roll(6) {
                    0 | 1 => {
                        if stage.loader.is_none() {
                            let ((asks, asked), (send, answers)) = (channel(), channel());
                            stage.loader = Some(Loader { asks, answers });
                            (reply, requests) = (Some(send), Some(asked));
                        }
                        load += 1;
                        let origin = format!("project-{}", roll(2));
                        if origin != stage.origin {
                            wanted.clear();
                        }
                        stage.set_prop("load", Some(&json!(format!("{load} film"))));
                        let send = reply.as_ref().unwrap();
                        send.send((load, Fetched::Loading(None, origin))).unwrap();
                        wanted.push(load);
                        ready = false;
                    }
                    2 | 3 if load > 0 && stage.loader.is_some() => {
                        // a superseded film's answer may still come: it is not the stage's
                        let of = load - u64::from(roll(3) == 0);
                        let send = reply.as_ref().unwrap();
                        send.send((of, Fetched::Compiled(of, compiled(), Files::new())))
                            .unwrap();
                        ready |= of == load;
                    }
                    4 => {
                        asks.push(json!({ "id": asks.len() + 1, "ask": { "op": "meta" } }));
                        stage.set_prop("asks", Some(&json!(asks)));
                    }
                    5 if roll(3) == 0 => {
                        stage.set_prop("load", None);
                        wanted.clear();
                        ready = false;
                    }
                    _ => {}
                }
                // a frame while the renderer is being made, as `render` takes it
                let mut events = vec![];
                stage.take_loaded(&mut events);
                stage.answer(&mut events);
                stage.get_ready((40, 40), &mut events);
                stage.ahead.events.append(&mut events);
                if stage.shown.is_some() {
                    taken = asks.len() as u64;
                }
            }
            drop(requests);
            let refused = roll(4) == 0;
            let told = stage.ahead.told(refused);
            let numbers = |kind: &str, field: &str| -> Vec<u64> {
                (told.iter().filter(|(name, _)| *name == kind))
                    .map(|(_, data)| data[field].as_u64().unwrap())
                    .collect()
            };
            let answers: Vec<u64> = (1..=taken).collect();
            assert_eq!(numbers("answer", "id"), answers, "seed {seed}: {told:?}");
            let loaded = numbers("loaded", "seq");
            assert!(
                loaded.iter().all(|n| wanted.contains(n)),
                "seed {seed}: {told:?}"
            );
            assert_eq!(
                loaded.contains(&load),
                ready && !refused,
                "seed {seed}: {told:?}"
            );
            assert!(stage.ahead.events.is_empty());
        }
    }

    /// Elements shown and heard alone, everything again, and edits compiled, in any order (formal/look-alone): what the
    /// Studio asked last holds in whatever source is drawn.
    #[test]
    fn look_alone_monkey() {
        let compiled = |wide: u32| {
            let film = format!(
                r#"export default <Composition id="film" width={{40}} height={{40}} fps={{30}} duration={{8}}>
                  <Rect id="box" w={{{wide}}} h={{4}} fill="red" />
                  <Audio id="music" src="media/m.mp3" />
                  <Group id="shot"><Rect id="in" w={{4}} h={{4}} fill="blue" /><Audio id="voice" src="media/v.mp3" /></Group>
                </Composition>;"#
            );
            let body = json!({"entry":"film.tsx","files":{"film.tsx":film}});
            Box::new(
                compile(&body.to_string(), &mut Default::default())
                    .unwrap()
                    .0,
            )
        };
        let looks: [(&[&str], &[&str]); 5] = [
            (&[], &["music", "voice"]),
            (&["box"], &[]),
            (&["music"], &["music"]),
            (&["shot"], &["voice"]),
            (&["voice"], &["voice"]),
        ];
        for seed in 1..=100u32 {
            let mut random = seed.wrapping_mul(0x9e37_79b9) | 1;
            let mut roll = |n: u32| {
                random ^= random << 13;
                random ^= random >> 17;
                random ^= random << 5;
                random % n
            };
            let ((asks_to, _asked), (send, answers)) = (channel(), channel());
            let mut stage = Stage {
                // no sound card is opened
                mute: true,
                loader: Some(Loader {
                    asks: asks_to,
                    answers,
                }),
                ..Stage::default()
            };
            let (mut load, mut asks, mut look, mut wide) = (0u64, vec![], 0, 4);
            for _ in 0..roll(24) + 2 {
                if load == 0 || roll(2) == 0 {
                    load += 1;
                    wide = 4 + roll(8);
                    stage.set_prop("load", Some(&json!(format!("{load} film"))));
                    send.send((load, Fetched::Compiled(load, compiled(wide), Files::new())))
                        .unwrap();
                } else {
                    look = roll(looks.len() as u32) as usize;
                    let alone = looks[look].0;
                    asks.push(json!({ "id": asks.len() + 1, "ask": { "op": "shown", "solo": alone, "heard": alone } }));
                    stage.set_prop("asks", Some(&json!(asks)));
                }
                if roll(3) == 0 {
                    continue;
                }
                let mut events = vec![];
                stage.take_loaded(&mut events);
                stage.answer(&mut events);
                let session = &mut stage.shown.as_mut().unwrap().session;
                let heard = session.sound_track().unwrap().sounds;
                let heard: Vec<&str> = heard.iter().map(|s| s.id.as_str()).collect();
                assert_eq!(heard, looks[look].1, "seed {seed}");
                // drawn as a stage that opened this source and was then asked for this look alone draws it
                let mut fresh = compiled(wide).open(None).unwrap().session;
                let ask = json!({ "op": "shown", "solo": looks[look].0 });
                let _ = fresh.answer(serde_json::from_value(ask).unwrap(), None);
                assert_eq!(
                    session.fingerprint(&Files::new()).unwrap().identity(),
                    fresh.fingerprint(&Files::new()).unwrap().identity(),
                    "seed {seed}"
                );
            }
        }
    }

    #[test]
    fn unchanged_load_keeps_the_session_and_clearing_twice_is_safe() {
        let mut stage = Stage::default();
        let mut session = Session::new(false);
        session.comp = Some(
            format::compile(
                r#"export default (<Composition id="film" width={64} height={64} fps={30} duration={2}>
                  <Rect id="r" w={24} h={24} fill="red" />
                </Composition>);"#,
            )
            .comp
            .unwrap(),
        );
        let handed = std::rc::Rc::downgrade(&session.handed);
        stage.shown = Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: 30, den: 1 },
            tracks: false,
        });
        stage.drawn = 7;
        stage.source = Some("1 film".into());
        let (asks, asked) = channel();
        let (answer, answers) = channel();
        stage.loader = Some(Loader { asks, answers });
        stage.set_prop("load", Some(&json!("2 film")));
        let Ask::Load { seq, url, .. } = asked.try_recv().unwrap() else {
            panic!("expected load")
        };
        assert_eq!(url, "film");
        answer.send((seq, Fetched::Unchanged(7))).unwrap();
        let mut events = vec![];
        stage.take_loaded(&mut events);
        assert_eq!(events[0].0, "loaded");
        assert!(handed.upgrade().is_some());

        for value in [Some(&JsonValue::Null), None] {
            stage.set_prop("load", value);
            assert!(stage.shown.is_none() && stage.loader.is_none() && stage.source.is_none());
            assert!(handed.upgrade().is_none());
        }
    }

    #[test]
    fn load_matches_the_report_and_the_cache_generation_independently() {
        let mut stage = Stage::default();
        let (asks, asked) = channel();
        let (answer, answers) = channel();
        stage.loader = Some(Loader { asks, answers });
        stage.set_prop("load", Some(&json!("strip-17:4 film")));
        let Ask::Load {
            seq, strip, url, ..
        } = asked.try_recv().unwrap()
        else {
            panic!()
        };
        assert_eq!((seq, strip, url.as_str()), (4, Some(17), "film"));
        answer
            .send((4, Fetched::Loading(strip, "current".into())))
            .unwrap();
        answer
            .send((3, Fetched::Loading(Some(16), "old".into())))
            .unwrap();
        stage.take_loaded(&mut vec![]);
        assert_eq!(stage.origin, "current");
        assert_eq!(stage.loading_strip, Some(17));
    }

    /// Seeded choices of the monitor view, with loads answered late, out of order and after a file changed: the last
    /// choice is drawn, frames are kept under one stamp for each view and state of the files, and a load is asked
    /// with the server's stamp, which the loader compares. formal/monitor-view.
    #[test]
    fn frames_are_kept_apart_by_the_display_view() {
        let config = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../engine/fixture/ocio/mini-v1/config.ocio");
        let dir = std::env::temp_dir().join(format!("moga-stage-view-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::copy(&config, dir.join("config.ocio")).unwrap();
        let luts = dir.join("luts");
        std::fs::create_dir_all(&luts).unwrap();
        for f in std::fs::read_dir(config.with_file_name("luts")).unwrap() {
            let f = f.unwrap();
            std::fs::copy(f.path(), luts.join(f.file_name())).unwrap();
        }
        std::fs::write(
            dir.join("moga.json"),
            r#"{"colour":{"config":"config.ocio","working":"ACEScg"}}"#,
        )
        .unwrap();
        let compiled = |view: Option<&str>| {
            let source = json!({
                "entry": "main.tsx",
                "files": { "main.tsx": "export default <Composition id=\"a\" width={16} height={16} fps={30} duration={1}/>;" },
                "dir": dir,
                "monitorView": view.map(|v| json!({ "display": "sRGB", "view": v })),
            });
            Box::new(
                compile(&source.to_string(), &mut Default::default())
                    .unwrap()
                    .0,
            )
        };
        let views = [None, Some("Film"), Some("Raw")];
        for seed in 1..=24u64 {
            let mut state = seed;
            let mut pick = |n: usize| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                (state >> 33) as usize % n
            };
            let mut stage = Stage::default();
            let (asks, asked) = channel();
            let (answer, answers) = channel();
            stage.loader = Some(Loader { asks, answers });
            // the view each load was answered with, the newest load, and each view's stamp under each files' stamp
            let (mut owed, mut newest) = (vec![], 0u64);
            let mut stamps: HashMap<(usize, usize), String> = HashMap::new();
            let (mut chosen, mut files) = (0, 0);
            for step in 0..40 {
                // the last steps choose nothing more and answer what is owed
                match if step < 32 { pick(4) } else { 3 } {
                    0 | 1 => {
                        (chosen, newest) = (pick(views.len()), newest + 1);
                        stage.set_prop("load", Some(&json!(format!("{newest} film"))));
                        let Ask::Load { seq, stamp, .. } = asked.try_recv().unwrap() else {
                            panic!()
                        };
                        assert_eq!(stamp, stage.files, "seed {seed}: the loader's own stamp");
                        owed.push((seq, chosen));
                    }
                    2 => files = pick(2),
                    _ if owed.is_empty() => {}
                    // any answer owed, the newest last of all
                    _ => {
                        let (seq, view) = owed.remove(if step < 32 { pick(owed.len()) } else { 0 });
                        let (hash, stamp) = (seq * 8 + view as u64 + 1, format!("files {files}"));
                        answer
                            .send((seq, Fetched::Stamp(stamp, HashMap::new())))
                            .unwrap();
                        answer
                            .send((
                                seq,
                                Fetched::Compiled(hash, compiled(views[view]), Files::new()),
                            ))
                            .unwrap();
                        stage.take_loaded(&mut vec![]);
                        if seq != newest {
                            continue;
                        }
                        let drawn = stage.shown.as_ref().unwrap().session.painter.view.is_some();
                        assert_eq!(drawn, views[view].is_some(), "seed {seed}");
                        // the same view and files find their frames again, others find none of them
                        let kept = stamps
                            .entry((files, view))
                            .or_insert_with(|| stage.stamp.clone());
                        assert_eq!(*kept, stage.stamp, "seed {seed}");
                    }
                }
            }
            while let Some((seq, view)) = (!owed.is_empty()).then(|| owed.remove(0)) {
                answer
                    .send((
                        seq,
                        Fetched::Compiled(
                            seq * 8 + view as u64 + 1,
                            compiled(views[view]),
                            Files::new(),
                        ),
                    ))
                    .unwrap();
                stage.take_loaded(&mut vec![]);
            }
            let apart: std::collections::HashSet<_> = stamps.values().collect();
            assert_eq!(
                apart.len(),
                stamps.len(),
                "seed {seed}: one stamp for two views"
            );
            if newest > 0 {
                let drawn = stage.shown.as_ref().unwrap().session.painter.view.is_some();
                assert_eq!(
                    drawn,
                    views[chosen].is_some(),
                    "seed {seed}: the last choice"
                );
            }
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn cache_window_tracks_scroll_and_clips_at_the_end() {
        assert_eq!(cache_window(1, 1, 30.0, None), 0..1);
        assert_eq!(cache_window(0, 0, 30.0, None), 0..0);
        assert_eq!(cache_window(1000, 1000, 30.0, None), 744..1000);
        assert_eq!(cache_window(0, 9000, 30.0, Some([100.0, 2.0])), 2902..3158);
        assert_eq!(cache_window(500, 9000, 30.0, Some([0.0, 300.0])), 372..628);
    }

    #[test]
    fn baked_stalled_server() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let store = Baked {
            origin: format!("http://{}", listener.local_addr().unwrap()),
            timeout: Duration::from_millis(100),
            let_go: Default::default(),
            since: Default::default(),
        };
        // The listener queues connections but sends no response. Close it even on regression.
        let (tx, rx) = std::sync::mpsc::channel();
        // sched: exempt test server watchdog
        let peer = std::thread::spawn(move || {
            let result = rx.recv_timeout(Duration::from_secs(5));
            drop(listener);
            result
        });
        assert!(!store.put("frame", b"data"));
        assert!(store.get("frame").is_none());
        let _ = tx.send(());
        peer.join().unwrap().unwrap();
    }

    /// With no word of it the server lets the frames about to play make room for the one just shown (#3242).
    #[test]
    fn a_frame_kept_says_since_when_the_film_stands_so() {
        use std::io::{BufRead, BufReader, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let store = baked_store(&format!("http://{}", listener.local_addr().unwrap()));
        let when = std::time::SystemTime::UNIX_EPOCH + Duration::from_millis(1_800_000_000_123);
        store.stands(when);
        // sched: exempt test server
        let peer = std::thread::spawn(move || {
            let (mut to, _) = listener.accept().unwrap();
            let lines = BufReader::new(to.try_clone().unwrap()).lines();
            let head: Vec<String> = lines
                .map_while(Result::ok)
                .take_while(|l| !l.is_empty())
                .collect();
            to.write_all(b"HTTP/1.1 204 No Content\r\n\r\n").unwrap();
            head
        });
        assert!(store.put("frame", b""));
        let head = peer.join().unwrap();
        assert!(
            head.iter()
                .any(|l| l.eq_ignore_ascii_case("x-moga-since: 1800000000123")),
            "{head:?}"
        );
    }

    /// A stage showing a film of 30 frames, drawn only when it is woken, by its own ticker too.
    struct Woken {
        stage: Stage,
        device: wgpu::Device,
        queue: wgpu::Queue,
        view: wgpu::TextureView,
        size: (u32, u32),
        wakes: Receiver<()>,
    }

    impl Woken {
        const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

        fn new(size: (u32, u32), ledger: Arc<moga_gpu::memory::Ledger>) -> Self {
            let (_, device, queue) = pollster::block_on(moga_gpu::gpu::device(None)).unwrap();
            let gpu = Renderer::with_output(device.clone(), queue.clone(), Self::FORMAT);
            let (tx, wakes) = channel();
            let mut stage = Stage::new();
            stage.mute = true;
            stage.prepare(
                &GpuContext::new(&device, &queue).with_waker(GpuWaker::new(move || {
                    let _ = tx.send(());
                })),
            );
            let mut session = Session::new(false);
            session.comp = format::compile(&format!(
                r##"export default <Composition id="film" width={{{}}} height={{{}}} fps={{30}} duration={{1}}><Rect id="a" w={{8}} h={{4}} fill="#ffffff"/></Composition>;"##,
                size.0, size.1
            ))
            .comp;
            assert!(session.comp.is_some());
            stage.shown = Some(Loaded {
                config: false,
                session,
                rate: RateIn { num: 30, den: 1 },
                tracks: true,
            });
            open(&stage.shelf).frames = Some(FrameCache::new(ledger));
            stage.edited();
            let view = gpu.target(size.0, size.1).create_view(&Default::default());
            stage.gpu = Some((Self::FORMAT, gpu));
            Self {
                stage,
                device,
                queue,
                view,
                size,
                wakes,
            }
        }

        /// One draw, at `clock` on the display's; the events it sent. It is shown once drawn, so a play runs in real
        /// time from the first one, whatever `clock` is after it.
        fn draw(&mut self, clock: Duration) -> Vec<String> {
            self.draw_shown(clock, None)
        }

        /// The same, shown `at` where the display told: a play runs by that alone.
        fn draw_shown(&mut self, clock: Duration, at: Option<Instant>) -> Vec<String> {
            let mut encoder = self.device.create_command_encoder(&Default::default());
            let mut events = vec![];
            let mut parts = nsh_gpu::GpuFrameParts::new(
                &self.device,
                &self.queue,
                &self.view,
                Self::FORMAT,
                self.size,
                1.,
                clock,
                &mut encoder,
                &mut events,
            );
            if let Some(at) = at {
                parts = parts.shown_at(at);
            }
            self.stage.render(&mut GpuFrame::new(parts));
            self.queue.submit([encoder.finish()]);
            let names: Vec<_> = events.iter().map(|e| e.name.to_string()).collect();
            assert!(!names.iter().any(|n| n == "error"));
            names
        }

        /// Draws now and whenever woken, until `end`; how many times.
        fn until(&mut self, end: Instant) -> usize {
            let mut draws = 0;
            loop {
                self.draw(Duration::ZERO);
                draws += 1;
                // the display draws a woken view once a frame
                std::thread::sleep(Duration::from_millis(16));
                let left = end.saturating_duration_since(Instant::now());
                if left.is_zero() || self.wakes.recv_timeout(left).is_err() {
                    return draws;
                }
                while self.wakes.try_recv().is_ok() {}
            }
        }

        /// Draws now and whenever woken, until every frame of the film is kept or nothing wakes the view for two seconds:
        /// how many are.
        fn fills(&mut self) -> usize {
            loop {
                self.draw(Duration::ZERO);
                if self.kept() == 30 || self.wakes.recv_timeout(Duration::from_secs(2)).is_err() {
                    return self.kept();
                }
                while self.wakes.try_recv().is_ok() {}
            }
        }

        /// How many of the film's frames are kept. One that looks the same as another shares its picture.
        fn kept(&self) -> usize {
            let film = (f64::from(self.size.0), f64::from(self.size.1));
            let sizes = Sizes::of(film, self.size, self.stage.placed, self.stage.scale);
            let shelf = open(&self.stage.shelf);
            let cache = shelf.frames.as_ref().unwrap();
            let place = |f| place_of(f, sizes, self.stage.placed, self.stage.seen_from);
            (0..30).filter(|&f| cache.holds_place(place(f))).count()
        }

        fn stats(&self) -> moga_gpu::frame_cache::CacheStats {
            open(&self.stage.shelf).frames.as_ref().unwrap().stats()
        }
    }

    /// Rests a paused `size` view for `time` with room for its frame but not for the copy that writes it. Answers the
    /// draws, and the writes once the room is back.
    fn rest_short_of_memory(size: (u32, u32), time: Duration) -> (usize, u64) {
        // a stage holds the process's disk account, which another test sees let go
        let _account = give_back::account();
        use moga_gpu::memory::{Class, Ledger};
        struct Empty;
        impl Store for Empty {
            fn get(&self, _: &str) -> Option<Vec<u8>> {
                None
            }
            fn put(&self, _: &str, _: &[u8]) -> bool {
                true
            }
        }
        let raw = u64::from(size.0) * u64::from(size.1) * 4;
        // a read takes three frames' room, a write five and more
        let ledger = Arc::new(Ledger::new(raw * 16));
        let mut view = Woken::new(size, ledger.clone());
        open(&view.stage.shelf)
            .frames
            .as_mut()
            .unwrap()
            .keep_on_disk(Arc::new(Empty), "short");
        let block = ledger.charge(Class::Now, raw * 12);
        let draws = view.until(Instant::now() + time);
        let stats = view.stats();
        assert_eq!((stats.frames, stats.disk.written), (1, 0), "{stats:?}");
        assert_eq!(stats.disk.deferred, 1, "{stats:?}");
        drop(block);
        view.until(Instant::now() + Duration::from_secs(2));
        let stats = view.stats().disk;
        assert_eq!(stats.deferred, 0);
        drop(view);
        assert_eq!(ledger.used(), 0);
        (draws, stats.written)
    }

    /// #2378: the Studio asks for the frame a pause or a seek ends at, and that draw is no rest. Nothing else woke the
    /// view, so after a play the preview kept 273 of a film's 1,800 frames and never filled the rest.
    #[test]
    fn a_view_fills_its_cache_once_the_frame_asked_for_is_shown() {
        let _account = give_back::account();
        let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
        let mut view = Woken::new((64, 32), ledger);
        view.stage.heavy.played(0, 30.0, true);
        view.stage.set_prop("request", Some(&json!(1)));
        assert_eq!(view.fills(), 30);
    }

    /// A view of a film with a page from `origin` and `other` on top, as opened from its files.
    fn with_a_page(origin: String, other: &str, ledger: Arc<moga_gpu::memory::Ledger>) -> Woken {
        let mut view = Woken::new((64, 32), ledger);
        view.stage.shown.as_mut().unwrap().session.comp = format::compile(&format!(
            r#"export default (<Composition id="film" width={{64}} height={{32}} fps={{30}} duration={{1}}>
              <Html id="page" x={{32}} y={{16}} w={{64}} h={{32}} src="page.html" />{other}
            </Composition>);"#
        ))
        .comp;
        assert!(view.stage.shown.as_ref().unwrap().session.comp.is_some());
        view.stage.origin = origin;
        view.stage.edited();
        view.stage.files = "files".into();
        view.stage.page_versions = [("page.html".to_owned(), 42)].into();
        view
    }

    /// #2378: a page's frame that could not be kept as its pages came was passed over, and never filled again.
    #[test]
    fn a_page_frame_that_was_not_kept_is_filled_again() {
        use moga_gpu::memory::{Class, Ledger};
        let _account = give_back::account();
        let ledger = Arc::new(Ledger::new(1 << 20));
        let taken = Arc::new(Mutex::new(None));
        let (memory, take) = (ledger.clone(), taken.clone());
        let mut once = true;
        // the room left for frames goes as the pages of one of them come
        let origin = crate::pages::serving(move |film| {
            if film == 10 && std::mem::take(&mut once) {
                let left = memory.fills_to() - memory.used();
                *take.lock().unwrap() = Some(memory.charge(Class::Now, left));
            }
        });
        let mut view = with_a_page(origin, "", ledger);
        assert!(view.fills() < 30);
        assert!(taken.lock().unwrap().take().is_some());
        // filling goes on at the next rest
        view.stage.set_prop("request", Some(&json!(1)));
        assert_eq!(view.fills(), 30);
    }

    /// The frames that lack a file nobody has are passed over, for the rest of the film to be filled.
    #[test]
    fn a_file_that_is_not_there_does_not_end_the_filling() {
        let _account = give_back::account();
        let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
        let gone = r#"<Image id="gone" src="media/gone.png" x={8} y={8} w={8} h={8} start={0} duration={0.5} />"#;
        for page in [true, false] {
            let origin = crate::pages::serving(|_| ());
            let mut view = with_a_page(origin, gone, ledger.clone());
            if !page {
                let comp = view.stage.shown.as_mut().unwrap().session.comp.as_mut();
                comp.unwrap().nodes.retain(|n| n.id != "page");
                view.stage.edited();
                view.stage.heavy.played(0, 30.0, true);
            }
            view.stage.set_prop("t", Some(&json!(0.9)));
            let kept = view.fills();
            assert!((14..=16).contains(&kept), "page {page}: {kept}");
        }
    }

    /// Nothing is asked of a preview left paused, and it lets go of what it played with all the same, then sleeps.
    #[test]
    fn a_preview_left_paused_lets_go_by_itself() {
        let _account = give_back::account();
        let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
        let mut view = Woken::new((64, 32), ledger);
        view.stage.set_prop("playing", Some(&json!(true)));
        for n in 0..3 {
            view.draw(Duration::from_millis(n * 40));
        }
        assert!(
            view.stage.passing.1.is_none(),
            "while it plays they are in use"
        );
        view.stage.set_prop("playing", Some(&json!(false)));
        view.until(Instant::now() + PASSING / 2);
        assert!(view.stage.passing.1.is_some());
        view.until(Instant::now() + PASSING);
        assert!(view.stage.passing.1.is_none());
        assert!(view.until(Instant::now() + PASSING) <= 1, "it sleeps");
    }

    /// However a person got there, by plays, pauses, seeks and asks in any order, a preview left paused fills its cache
    /// with nothing more asked of it.
    #[test]
    fn a_monkey_leaves_the_preview_filling() {
        let _account = give_back::account();
        for seed in 1..=6u64 {
            let mut state = seed;
            let mut roll = move |n: u64| {
                state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
                (state >> 33) % n
            };
            let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
            let mut view = Woken::new((64, 32), ledger);
            // slow enough to stay worth filling whatever is played below
            for _ in 0..1000 {
                view.stage.heavy.played(0, 30.0, true);
            }
            for step in 0..40 {
                match roll(6) {
                    0 => view.stage.set_prop("playing", Some(&json!(true))),
                    1 => view.stage.set_prop("playing", Some(&json!(false))),
                    2 => view
                        .stage
                        .set_prop("t", Some(&json!(roll(30) as f64 / 30.0))),
                    3 => view.stage.set_prop("request", Some(&json!(step))),
                    _ => {
                        view.draw(Duration::ZERO);
                        std::thread::sleep(Duration::from_millis(roll(12)));
                    }
                }
            }
            // the last play is longer than a rest, so that no wake from before it is left
            view.stage.set_prop("t", Some(&json!(0.0)));
            view.stage.set_prop("playing", Some(&json!(true)));
            view.draw(Duration::ZERO);
            std::thread::sleep(Duration::from_secs_f64(REST + 0.1));
            view.draw(Duration::ZERO);
            while view.wakes.try_recv().is_ok() {}
            view.stage.set_prop("playing", Some(&json!(false)));
            if roll(3) > 0 {
                view.stage.set_prop("request", Some(&json!(99)));
            }
            assert_eq!(view.fills(), 30, "seed {seed}");
        }
    }

    /// A film of 30 frames with a page, each kept in a file of a folder, opened and closed as a project is.
    struct Shelved {
        dir: std::path::PathBuf,
        origin: String,
        /// how long the pages of a frame take
        pages: Arc<std::sync::atomic::AtomicU64>,
        /// the files' names by film frame, and what they hold as first written
        names: Vec<String>,
        whole: BTreeMap<String, Vec<u8>>,
    }

    impl Shelved {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("moga-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            let pages = Arc::new(std::sync::atomic::AtomicU64::new(0));
            let wait = pages.clone();
            let origin = crate::pages::serving(move |_| {
                std::thread::sleep(Duration::from_millis(wait.load(Ordering::SeqCst)));
            });
            let mut film = Self {
                dir,
                origin,
                pages,
                names: vec![],
                whole: BTreeMap::new(),
            };
            let mut view = film.open();
            film.names = {
                let shelf = open(&view.stage.shelf);
                let cache = shelf.frames.as_ref().unwrap();
                let sizes = Sizes::of((64., 32.), view.size, view.stage.placed, view.stage.scale);
                let name = |f| {
                    let place = place_of(f, sizes, view.stage.placed, view.stage.seen_from);
                    let key = cache.place_key(place);
                    moga_gpu::frame_cache::disk::name(key, "film", 64, 32, Woken::FORMAT)
                };
                (0..30).map(name).collect()
            };
            film.rest(&mut view, |files| files.len() == 30);
            film.whole = film.files();
            let mut names = film.names.clone();
            names.sort();
            assert!(film.whole.keys().eq(&names), "files no play looks for");
            film
        }

        fn open(&self) -> Woken {
            let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
            let mut view = with_a_page(self.origin.clone(), "", ledger);
            view.stage.stamp = "film".into();
            let folder = moga_gpu::frame_cache::disk::Folder::new(&self.dir, 1 << 30);
            (open(&view.stage.shelf).frames.as_mut().unwrap())
                .keep_on_disk(Arc::new(folder), "film");
            view
        }

        fn files(&self) -> BTreeMap<String, Vec<u8>> {
            let all = std::fs::read_dir(&self.dir).into_iter().flatten().flatten();
            all.filter_map(|f| {
                let name = f.file_name().into_string().unwrap();
                // one on its way has a name of its own until it is whole
                (!name.ends_with(".part")).then(|| Some((name, std::fs::read(f.path()).ok()?)))?
            })
            .collect()
        }

        /// The file of `frame` cut to half, or all zeros.
        fn damage(&self, frame: usize, cut: bool) {
            let name = &self.names[frame];
            let whole = &self.whole[name];
            let bad = match cut {
                true => whole[..whole.len() / 2].to_vec(),
                false => vec![0; whole.len()],
            };
            std::fs::write(self.dir.join(name), bad).unwrap();
        }

        /// Draws `view` as it is woken until the files are `enough` or nothing wakes it for two seconds.
        fn rest(&self, view: &mut Woken, enough: impl Fn(&BTreeMap<String, Vec<u8>>) -> bool) {
            loop {
                view.draw(Duration::ZERO);
                if enough(&self.files()) || view.wakes.recv_timeout(Duration::from_secs(2)).is_err()
                {
                    return;
                }
                while view.wakes.try_recv().is_ok() {}
            }
        }

        /// The files not as they were first written, by film frame; a name of no frame counts as one past the film.
        fn wrong(&self) -> Vec<usize> {
            let files = self.files();
            let lost = (self.names.iter().enumerate())
                .filter(|(_, n)| files.get(*n) != self.whole.get(*n))
                .map(|(f, _)| f);
            let strange = files.keys().filter(|n| !self.names.contains(n)).map(|_| 30);
            lost.chain(strange).collect()
        }
    }

    impl Drop for Shelved {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    /// #2897: damaged frame files among good ones, in a film whose page comes later than its frames are shown. Played,
    /// such a frame is drawn without its page and not kept; the pause after it draws it whole and writes its file again.
    /// So does a view paused on one, which wrote it under a name nothing looked for.
    #[test]
    fn damaged_files_among_good_ones_are_written_again() {
        let _account = give_back::account();
        let film = Shelved::new("damaged");
        film.damage(0, true);
        film.damage(3, true);
        film.damage(6, false);
        film.pages.store(150, Ordering::SeqCst);
        let mut view = film.open();
        view.stage.set_prop("playing", Some(&json!(true)));
        let began = Instant::now();
        while !(view.draw(began.elapsed()).iter()).any(|e| e == "ended") {
            assert!(began.elapsed() < Duration::from_secs(20), "never ended");
            std::thread::sleep(Duration::from_millis(8));
        }
        assert_eq!(film.wrong(), [0, 3, 6], "written without its page");
        film.pages.store(0, Ordering::SeqCst);
        // as the player pauses: it asks for the frame it stopped at
        while view.wakes.try_recv().is_ok() {}
        view.stage.set_prop("playing", Some(&json!(false)));
        view.stage.set_prop("request", Some(&json!(1)));
        film.rest(&mut view, |files| *files == film.whole);
        assert_eq!(film.wrong(), [0_usize; 0]);
        // writes begun: the last one's file is there before the cache hears of it
        assert_eq!(view.stats().disk.readbacks, 3, "good files written again");
        drop(view);

        film.damage(12, true);
        let mut view = film.open();
        view.stage.set_prop("t", Some(&json!(12.5 / 30.)));
        film.rest(&mut view, |files| *files == film.whole);
        assert_eq!(film.wrong(), [0_usize; 0]);
    }

    /// #2399: the Studio counts its viewpoints from 1 each time it opens. A frame kept from one is found again from that
    /// one alone, whatever its number is now.
    #[test]
    fn a_frame_is_kept_for_its_viewpoint_and_not_for_its_number() {
        let _account = give_back::account();
        let film = Shelved::new("viewpoints");
        let written = |n: u64, x: f64| {
            let mut view = film.open();
            let axes = [[1., 0., 0.], [0., 1., 0.], [0., 0., -1.]];
            let from =
                json!({ "n": n, "view": { "eye": [x, 16., 100.], "axes": axes, "lens": 100. } });
            view.stage.set_prop("viewpoint", Some(&from));
            film.rest(&mut view, |_| false);
            view.stats().disk.readbacks
        };
        assert_eq!(written(1, 20.), 30);
        assert_eq!(written(1, 40.), 30, "taken for the view from elsewhere");
        assert_eq!(written(2, 20.), 0, "drawn again for its new number");
    }

    /// Whatever is damaged while the project is closed, and however it is then played, paused and sought, a preview left
    /// paused has every frame's file whole again, and no file but those.
    #[test]
    fn a_monkey_leaves_no_file_damaged() {
        let _account = give_back::account();
        let film = Shelved::new("damaged-monkey");
        for seed in 1..=12u64 {
            let mut state = seed;
            let mut roll = move |n: u64| {
                state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
                (state >> 33) % n
            };
            for _ in 0..=roll(8) {
                film.damage(roll(30) as usize, roll(2) == 0);
            }
            film.pages.store(roll(3) * 20, Ordering::SeqCst);
            let mut view = film.open();
            for step in 0..roll(40) {
                match roll(6) {
                    0 => view.stage.set_prop("playing", Some(&json!(true))),
                    1 => view.stage.set_prop("playing", Some(&json!(false))),
                    2 => {
                        let t = (roll(30) as f64 + 0.5) / 30.;
                        view.stage.set_prop("t", Some(&json!(t)));
                    }
                    3 => view.stage.set_prop("request", Some(&json!(step))),
                    _ => {
                        view.draw(Duration::ZERO);
                        std::thread::sleep(Duration::from_millis(roll(12)));
                    }
                }
            }
            film.pages.store(0, Ordering::SeqCst);
            view.stage.set_prop("playing", Some(&json!(false)));
            view.stage.set_prop("request", Some(&json!(99)));
            film.rest(&mut view, |files| *files == film.whole);
            assert_eq!(film.wrong(), [0_usize; 0], "seed {seed}");
        }
    }

    /// #3017: frames that cost the GPU more than their time slow the whole film, so that none of them falls behind, and the
    /// CPU's part of each is short. Such a second played slow all the same, and is filled at the next rest.
    #[test]
    fn a_second_played_at_a_slowed_pace_is_filled() {
        let _account = give_back::account();
        for seed in 1..=4u64 {
            let roll = seed.wrapping_mul(6364136223846793005) >> 33;
            // from half again a frame's time to nine times it
            let cost = 0.05 + (roll % 250) as f64 / 1000.;
            let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
            let mut view = Woken::new((64, 32), ledger);
            view.stage.real_time = Some(false);
            view.stage.set_prop("playing", Some(&json!(true)));
            // by the display's clock and not the machine's: how fast it draws changes nothing
            let (began, mut clock, mut held_up) = (Instant::now(), Duration::ZERO, 0);
            loop {
                for _ in 0..20 {
                    view.stage.costs.observe(false, cost, 30.0);
                }
                let events = view.draw_shown(clock, Some(began + clock));
                if events.iter().any(|e| e == "ended") {
                    break;
                }
                held_up += usize::from(view.stage.behind);
                clock += Duration::from_millis(16);
                assert!(clock < Duration::from_secs(60), "never ended");
            }
            assert_eq!(held_up, 0, "a frame fell behind by itself");
            view.stage.set_prop("playing", Some(&json!(false)));
            // what was played is let go, as when the window changes size
            open(&view.stage.shelf).frames.as_mut().unwrap().clear();
            view.stage.set_prop("request", Some(&json!(1)));
            assert_eq!(view.fills(), 30, "at a cost of {cost}");
        }
    }

    /// #2378: a page's late picture has nowhere to go while the frames come whole from the cache. It stood as just come
    /// at every refresh, and each drew and presented the frame on screen again.
    #[test]
    fn a_late_page_does_not_draw_kept_frames_again() {
        let _account = give_back::account();
        let ledger = Arc::new(moga_gpu::memory::Ledger::new(64 << 20));
        let mut view = Woken::new((64, 32), ledger);
        view.stage.heavy.played(0, 30.0, true);
        assert_eq!(view.fills(), 30);
        view.stage.set_prop("playing", Some(&json!(true)));
        view.stage.pages = Some(crate::pages::late());
        // half a second at 240 Hz
        let shown = (0..120)
            .map(|i| {
                std::thread::sleep(Duration::from_micros(4167));
                view.draw(Duration::from_micros(i * 4167))
            })
            .filter(|events| events.iter().any(|e| e == "time"))
            .count();
        assert!((2..60).contains(&shown), "{shown} of 120 refreshes drawn");
    }

    #[test]
    fn a_paused_view_short_of_memory_rests() {
        let (draws, written) = rest_short_of_memory((64, 32), Duration::from_secs(2));
        // a few to take in the reads that missed, then none: one a tick would be about 60
        assert!(draws < 24, "{draws} draws in two seconds");
        assert_eq!(written, 1);
    }

    #[test]
    fn paused_read_resumes_after_pressure_without_another_request() {
        // a stage holds the process's disk account, which another test sees let go
        let _account = give_back::account();
        use moga_gpu::memory::{Class, Ledger};
        struct Saved;
        impl Store for Saved {
            fn get(&self, name: &str) -> Option<Vec<u8>> {
                Some(moga_gpu::baked::encode(name, &[255; 512], 16))
            }
            fn put(&self, _: &str, _: &[u8]) -> bool {
                false
            }
        }
        let (_, device, queue) = pollster::block_on(moga_gpu::gpu::device(None)).unwrap();
        let format = wgpu::TextureFormat::Rgba8Unorm;
        let gpu = Renderer::with_output(device.clone(), queue.clone(), format);
        let ledger = Arc::new(Ledger::new(1 << 20));
        let mut cache = FrameCache::new(ledger.clone());
        cache.keep_on_disk(Arc::new(Saved), "paused");
        let mut read = PausedRead::default();
        let place = Place { film: 0, at: 7 };
        cache.playhead(0, 0);
        let mut pressure = ledger.charge(Class::Now, ledger.budget() - 512);
        let paused = Some(cache.place_key(place));
        let (tx, rx) = channel();
        let waker = GpuWaker::new(move || {
            let _ = tx.send(());
        });
        cache.pause_reads(paused, move || waker.wake());
        for film in read.window(paused, 0, 30., 1) {
            assert_eq!(film, 0);
            cache.want(&gpu, place, (16, 8, format));
        }
        assert!(read.window(paused, 0, 30., 1).is_empty());
        assert!(!cache.reading_back());
        for _ in 0..4 {
            assert!(rx.try_recv().is_err());
            drop(pressure);
            rx.recv_timeout(Duration::from_secs(2)).unwrap();
            pressure = ledger.charge(Class::Now, ledger.budget() - 512);
            cache.tend(&gpu);
            assert!(!cache.reading_back());
            assert_eq!(cache.stats().disk.pending_reads, 1);
        }
        drop(pressure);
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        cache.tend(&gpu);
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        cache.tend(&gpu);
        assert_eq!(cache.stats().disk.uploaded, 1);
        assert!(rx.try_recv().is_err());
        assert!(
            cache.holds_place(place),
            "paused read lost after Now returned"
        );
        drop(cache);
        assert_eq!(ledger.used(), 0);
        // Render only in response to NSH notifications. No display ticks or
        // idle-fill timer can rescue a lost read in this paused view.
        let (tx, rx) = channel();
        let mut stage = Stage::new();
        stage.mute = true;
        stage.prepare(
            &GpuContext::new(&device, &queue).with_waker(GpuWaker::new(move || {
                let _ = tx.send(());
            })),
        );
        stage.ticker = None;
        let mut session = Session::new(false);
        session.comp=format::compile(r##"export default <Composition id="film" width={16} height={8} fps={30} duration={1}><Rect id="a" w={8} h={4} fill="#ffffff"/></Composition>;"##).comp;
        assert!(session.comp.is_some());
        stage.shown = Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: 30, den: 1 },
            tracks: true,
        });
        open(&stage.shelf).frames = Some(FrameCache::new(ledger.clone()));
        stage.edited();
        open(&stage.shelf)
            .frames
            .as_mut()
            .unwrap()
            .keep_on_disk(Arc::new(Saved), "paused");
        let view = gpu.target(16, 8).create_view(&Default::default());
        stage.gpu = Some((format, gpu));
        let render = |stage: &mut Stage| {
            assert!(!stage.animating());
            let mut encoder = device.create_command_encoder(&Default::default());
            let mut events = vec![];
            stage.render(&mut GpuFrame::new(nsh_gpu::GpuFrameParts::new(
                &device,
                &queue,
                &view,
                format,
                (16, 8),
                1.,
                Duration::ZERO,
                &mut encoder,
                &mut events,
            )));
            queue.submit([encoder.finish()]);
            assert!(!events.iter().any(|e| e.name.as_ref() == "error"));
        };
        let block = ledger.charge(Class::Now, ledger.budget() - 512);
        render(&mut stage);
        assert!(rx.try_recv().is_err());
        assert_eq!(
            open(&stage.shelf)
                .frames
                .as_ref()
                .unwrap()
                .stats()
                .disk
                .pending_reads,
            16
        );
        drop(block);
        for _ in 0..20 {
            rx.recv_timeout(Duration::from_secs(2)).unwrap();
            render(&mut stage);
            if open(&stage.shelf)
                .frames
                .as_ref()
                .unwrap()
                .stats()
                .disk
                .pending_reads
                == 0
            {
                break;
            }
        }
        let stats = open(&stage.shelf).frames.as_ref().unwrap().stats().disk;
        assert_eq!(stats.pending_reads, 0);
        assert_eq!(stats.read, 16);
        assert!(stats.uploaded >= 15);
        drop(stage);
        assert_eq!(ledger.used(), 0);
    }

    #[test]
    fn paused_reads_stop_at_the_end_and_do_not_repeat_on_a_wake() {
        let mut read = PausedRead::default();
        assert_eq!(read.window(Some(1), 3, 30.0, 40), 3..=18);
        assert!(read.window(Some(1), 3, 30.0, 40).is_empty());
        assert_eq!(read.window(Some(2), 39, 30.0, 40), 39..=39);
        assert_eq!(read.window(None, 3, 30.0, 40), 4..=18);
        assert_eq!(read.window(Some(2), 39, 30.0, 40), 39..=39);
        assert!(read.window(Some(3), 0, 30.0, 0).is_empty());
    }

    #[test]
    fn play_waits_for_a_drawable_film_and_can_be_cancelled() {
        let mut stage = Stage::default();
        let mut events = vec![];
        stage.set_prop("t", Some(&json!(2.5)));
        stage.set_prop("playing", Some(&json!(true)));
        for seconds in [0, 2] {
            assert_eq!(
                stage.draw_time(Duration::from_secs(seconds), &mut events),
                None
            );
            assert!(stage.playback.playing() && stage.starting);
            assert!(stage.playback.started().is_none());
            assert!(events.is_empty());
        }
        stage.set_prop("playing", Some(&json!(false)));
        assert!(!stage.playback.playing() && !stage.starting);
        let mut session = Session::new(false);
        session.comp = format::compile(r#"export default <Composition id="film" width={40} height={40} fps={30} duration={8}/>;"#).comp;
        stage.shown = Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: 30, den: 1 },
            tracks: true,
        });
        assert_eq!(
            stage.draw_time(Duration::from_secs(3), &mut events),
            Some(2.5)
        );
        assert!(!stage.animating() && events.is_empty());
    }

    #[test]
    fn cold_play_starts_when_ready_then_follows_elapsed_time() {
        for prediction in [None, Some(7), Some(180)] {
            let mut stage = Stage::default();
            let mut session = Session::new(false);
            session.comp = format::compile(
                r#"export default (<Composition id="c" width={40} height={40} fps={30} duration={80}></Composition>);"#,
            )
            .comp;
            stage.shown = Some(Loaded {
                config: false,
                session,
                rate: RateIn { num: 30, den: 1 },
                tracks: true,
            });
            let origin = Instant::now();
            let ms = Duration::from_millis;
            stage.set_prop("t", Some(&json!(2.5)));
            stage.set_prop("playing", Some(&json!(true)));
            assert!(std::mem::take(&mut stage.starting));
            let target = prediction.map(|n| origin + ms(n));
            let (shown, clock) = stage.display_time(origin, ms(0), target, origin);
            let mut events = vec![];
            assert_eq!(stage.now(clock, &mut events), 2.5);
            let ready = origin + ms(160);
            let at = stage.start_ready(shown, clock, ready);
            assert_eq!(at, ready.max(shown));
            let start = at - origin;
            assert_eq!(stage.now(start + ms(34), &mut events), 76. / 30.);
            assert_eq!(stage.now(start + ms(170), &mut events), 80. / 30.);
            stage.set_prop("t", Some(&json!(1.)));
            assert!(!stage.starting);
            assert_eq!(stage.now(start + ms(180), &mut events), 1.);
        }
    }

    /// The film frames shown at `refreshes` predicted refreshes `period` apart, each off by up to `off` either way,
    /// from the one the film starts at: the first picture takes up to four of them to draw. With `wakes`, the stage is
    /// also drawn now and then between two of them, with no prediction.
    fn frames_shown(
        (fps, period, off): (u32, Duration, Duration),
        (tracks, wakes): (bool, bool),
        refreshes: u32,
        random: &mut impl FnMut(u64) -> u64,
    ) -> Vec<i64> {
        let mut stage = Stage::default();
        let mut session = Session::new(false);
        session.comp = format::compile(&format!(
            r#"export default (<Composition id="c" width={{40}} height={{40}} fps={{{fps}}} duration={{80}}></Composition>);"#
        ))
        .comp;
        stage.shown = Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: fps, den: 1 },
            tracks,
        });
        stage.refresh = period;
        stage.set_prop("playing", Some(&json!(true)));
        let origin = Instant::now();
        let mut start = origin + Duration::from_millis(50);
        let mut events = vec![];
        let took = period.mul_f64(random(4001) as f64 / 1000.0);
        (0..refreshes)
            .map(|n| {
                if wakes && n > 0 && random(4) == 0 {
                    let after = (period - 2 * off).mul_f64(random(1000) as f64 / 1000.0);
                    let woken = start + period * (n - 1) + off + after;
                    let (_, clock) = stage.display_time(origin, Duration::ZERO, None, woken);
                    let film = image_frame(stage.now(clock, &mut events), fps as f64, None);
                    stage.last = Some((film, Sizes::whole((40, 40)), None, None));
                }
                let early = Duration::from_micros(random(2 * off.as_micros() as u64 + 1));
                let shown = start + period * n + early - off;
                let (_, clock) = stage.display_time(origin, Duration::ZERO, Some(shown), origin);
                let film = image_frame(stage.now(clock, &mut events), fps as f64, None);
                stage.last = Some((film, Sizes::whole((40, 40)), None, None));
                if n == 0 {
                    // the display goes on meanwhile: the refreshes counted start where the film does
                    let at = stage.start_ready(shown, clock, shown + took);
                    start +=
                        period * ((at - shown).as_secs_f64() / period.as_secs_f64()).round() as u32;
                }
                film
            })
            .collect()
    }

    fn random_from(mut state: u64) -> impl FnMut(u64) -> u64 {
        move |below| {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
            (state >> 33) % below
        }
    }

    /// A film whose rate divides the display's, its frames starting exactly as refreshes do: predictions off by a
    /// fifth of a refresh show none of them early or late, and nor does a draw between two refreshes.
    #[test]
    fn a_prediction_a_little_off_shows_no_frame_early_or_late() {
        for seed in 0..200 {
            let mut random = random_from(seed);
            let (fps, each) = [(30, 2), (60, 1), (24, 5), (30, 4), (60, 2)][random(5) as usize];
            let period = Duration::from_secs(1) / (fps * each);
            let off = period / 5;
            let (tracks, wakes) = (random(2) == 0, random(2) == 0);
            let shown = frames_shown((fps, period, off), (tracks, wakes), 600, &mut random);
            // the first prediction is where the film starts, off as it may be
            for (n, film) in shown.iter().enumerate().skip(1) {
                assert_eq!(
                    *film,
                    n as i64 / each as i64,
                    "seed {seed}: {fps} fps, {each} refreshes each, real time {tracks}, wakes {wakes}, refresh {n}"
                );
            }
        }
    }

    /// Any film on any display: no frame goes back, and none is passed over on a display as fast as the film.
    #[test]
    fn random_displays_show_every_frame_in_order() {
        for seed in 0..200 {
            let mut random = random_from(seed);
            let fps = [12, 24, 25, 30, 50, 60][random(6) as usize];
            let hz = [30.0, 50.0, 59.94, 60.0, 75.0, 119.88, 144.0, 240.0][random(8) as usize];
            let period = Duration::from_secs_f64(1.0 / hz);
            // two predictions are never further apart than a film frame lasts, where the display is the faster
            let room = (1.0 / fps as f64 - 1.0 / hz).max(0.0) / 2.0;
            let off = Duration::from_secs_f64(room.min(0.25 / hz) * 0.9);
            let playing = (random(2) == 0, random(2) == 0);
            let shown = frames_shown((fps, period, off), playing, 400, &mut random);
            assert_eq!(shown[0], 0, "seed {seed}");
            for two in shown.windows(2) {
                let on = two[1] - two[0];
                assert!(on >= 0, "seed {seed}: back from {two:?}");
                assert!(
                    on <= 1 || hz < fps as f64,
                    "seed {seed}: {fps} at {hz}: {two:?}"
                );
            }
        }
    }

    #[test]
    fn a_wake_between_predictions_and_a_seek() {
        let mut stage = Stage::default();
        let start = Instant::now();
        let ms = Duration::from_millis;
        let shown = start + ms(27);
        stage.playback.set_playing(true);
        let first = stage.display_time(start, ms(0), Some(shown), start);
        stage.playback.now(first.1, 80., None);
        assert_eq!(
            stage.display_time(start + ms(7), ms(6), None, start + ms(8)),
            first
        );
        assert_eq!(
            stage.display_time(start + ms(14), ms(12), Some(shown), start + ms(15)),
            first
        );
        stage.set_prop("t", Some(&json!(0.5)));
        assert_eq!(
            stage
                .display_time(start + ms(21), ms(20), None, start + ms(22))
                .1,
            ms(22)
        );
    }

    #[test]
    fn playback_boundaries_and_session_release() {
        for cycle in 0..10 {
            let mut stage = Stage::default();
            let mut session = Session::new(false);
            session.comp = format::compile(r#"export default (<Composition id="c" width={40} height={40} fps={30} duration={80}></Composition>);"#).comp;
            let held = std::rc::Rc::downgrade(&session.handed);
            stage.shown = Some(Loaded {
                config: false,
                session,
                rate: RateIn { num: 30, den: 1 },
                tracks: false,
            });
            let mut events = vec![];
            stage.set_prop("playing", Some(&json!(true)));
            let at = Duration::from_micros;
            stage.now(at(0), &mut events);
            stage.last = Some((56, Sizes::whole((40, 40)), None, None));
            assert_eq!(stage.now(at(1910255), &mut events), 57. / 30.);
            // A repeated or earlier prediction cannot stop a play.
            assert_eq!(stage.now(at(1903306), &mut events), 57. / 30.);
            assert!(stage.playback.playing() && events.is_empty());
            stage.set_prop("playing", Some(&json!(false)));
            stage.set_prop("t", Some(&json!(56. / 30.)));
            stage.set_prop("playing", Some(&json!(true)));
            assert_eq!(stage.now(at(1945000), &mut events), 56. / 30.);
            if cycle % 2 == 0 {
                stage.now(at(81945000), &mut events);
                stage.now(at(81952000), &mut events);
                assert_eq!(events.len(), 1);
                assert_eq!(events[0].0, "ended");
                assert!(!stage.playback.playing());
            }
            drop(stage);
            assert!(held.upgrade().is_none());
        }
    }

    #[test]
    fn a_tune_is_set_in_place_whole_or_not_at_all() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Rect id="a" x={100} y={100} w={40} h={20} fill="#000" />
    <Rect id="b" x={300} y={100} w={40} h={20} fill="#000" />
  </Composition>
);"##;
        let mut comp = format::compile(src).comp.unwrap();
        let at = |c: &Comp| -> Vec<[[f64; 2]; 4]> {
            c.boxes(0.0, &["a", "b"], None)
                .iter()
                .map(|b| b.quad)
                .collect()
        };
        let before = at(&comp);
        // An unknown property on b rolls back the change to a before the loader compiles the tune.
        let bad = serde_json::json!({ "a": { "x": 150 }, "b": { "unknownProperty": 20 } });
        assert!(tune_in_place(&mut comp, &bad).is_none());
        assert_eq!(at(&comp), before);
        let good =
            serde_json::json!({ "a": { "x": 150 }, "b": { "rotate": 90, "fill": "#ff0000" } });
        let tuned = tune_in_place(&mut comp, &good).unwrap();
        assert_ne!(at(&comp), before);
        for t in tuned.into_iter().rev() {
            comp.untune(t);
        }
        assert_eq!(at(&comp), before);
    }

    #[test]
    #[ignore = "a timing, run by hand: cargo test -p moga-native --release -- --ignored --nocapture tune_timing"]
    fn tune_timing() {
        let dir = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../engine/fixture/projects/sample/"
        );
        let read = |p: &str| std::fs::read_to_string(std::path::Path::new(dir).join(p)).ok();
        let entry = "moga-promo.tsx";
        let source = read(entry).unwrap();
        let mut out = format::compile_files(entry, &|p| read(p));
        let mut comp = out.comp.take().unwrap();
        let over = serde_json::json!({ "s3-el-panel-repeat": { "x": 260.5, "y": 300.25, "scale": 1.2, "rotate": 12.0 } });
        let n = 30;
        let t0 = Instant::now();
        for _ in 0..n {
            let text = tuned_source(&source, &out.editable, &over, true);
            let _ = format::compile_files(entry, &|p| {
                if p == entry {
                    text.clone().or(Some(source.clone()))
                } else {
                    read(p)
                }
            });
        }
        let old = t0.elapsed() / n;
        let t0 = Instant::now();
        let mut here: Option<Vec<format::Tuned>> = None;
        for _ in 0..n {
            if let Some(h) = here.take() {
                for t in h.into_iter().rev() {
                    comp.untune(t);
                }
            }
            here = Some(tune_in_place(&mut comp, &over).unwrap());
        }
        let new = t0.elapsed() / n;
        println!(
            "tune of one element in {entry} ({} bytes): compiled again {old:?}, set in place {new:?}",
            source.len()
        );
    }

    fn tracks(videos: &str) -> bool {
        let src = format!(
            r#"export default (
  <Composition id="c" width={{200}} height={{200}} fps={{30}}>
    <Group id="g">{videos}</Group>
  </Composition>
);"#
        );
        let out = format::compile(&src);
        on_tracks(&out.comp.expect("compiles").nodes)
    }

    fn editable(src: &str) -> Vec<format::Editable> {
        format::compile(src).editable
    }

    const PLACED: &str = r##"export default (
  <Composition id="c" width={200} height={200} fps={30}>
    <Rect id="a" x={10} opacity={0.5} w={20} fill="#fff" />
  </Composition>
);"##;

    /// A placing number is written over its own; the source still compiles to the tuned value.
    #[test]
    fn a_tuned_place_is_set_in_the_source() {
        let over = serde_json::json!({ "a": { "x": 42.25, "opacity": 3 } });
        let out = tuned_source(PLACED, &editable(PLACED), &over, false).expect("set in place");
        assert!(
            out.contains("x={42.25}") && out.contains("opacity={1}"),
            "{out}"
        );
        assert!(format::compile(&out).comp.is_some());
    }

    /// What the converter does not write as itself is left to a conversion, as the engine page does.
    #[test]
    fn a_tune_the_source_cannot_hold_answers_none() {
        let e = editable(PLACED);
        for over in [
            serde_json::json!({ "a": { "fill": "#000" } }),
            serde_json::json!({ "a": { "x": "far" } }),
            serde_json::json!({ "a": { "x": null } }),
            serde_json::json!({ "missing": { "x": 1 } }),
        ] {
            assert_eq!(tuned_source(PLACED, &e, &over, false), None, "{over}");
        }
        // a composition as written takes any literal the engine reports, placing or not
        let width = serde_json::json!({ "a": { "w": 64 } });
        assert_eq!(tuned_source(PLACED, &e, &width, false), None);
        let out = tuned_source(PLACED, &e, &width, true).expect("as written");
        assert!(out.contains("w={64}"), "{out}");
    }

    /// Every frame's own start is in that frame, so exact playing clamped to the next frame's start moves on to it.
    #[test]
    fn a_frame_is_drawn_where_the_canvas_puts_it_or_fitted() {
        // fitted: a 16:9 film in a square view, centred down
        assert_eq!(
            placing((1920.0, 1080.0), (960.0, 960.0), None),
            [0.5, 0.0, 0.0, 0.5, 0.0, 210.0]
        );
        // placed: twice the view's width, its top left a quarter of the way out to the left and up
        let p = Placed {
            x: -0.5,
            y: -0.25,
            width: 2.0,
        };
        assert_eq!(
            placing((1920.0, 1080.0), (960.0, 540.0), Some(p)),
            [1.0, 0.0, 0.0, 1.0, -480.0, -135.0]
        );
    }

    /// The picked resolution is a share of the composition's pixels, not of the view's.
    #[test]
    fn a_view_draws_no_more_pixels_than_the_picked_resolution() {
        let film = (3840.0, 2160.0);
        let drawn = |view, placed, scale| Sizes::of(film, view, placed, scale).drawn;
        let view = (1920, 1080);
        assert_eq!(drawn(view, None, None), view);
        // the view already shows half of the composition's pixels
        assert_eq!(drawn(view, None, Some(0.5)), view);
        assert_eq!(drawn(view, None, Some(0.25)), (960, 540));
        // zoomed in four times, the view shows a quarter of the film at twice its pixels
        let zoomed = Some(Placed {
            x: 0.0,
            y: 0.0,
            width: 4.0,
        });
        assert_eq!(drawn(view, zoomed, None), view);
        assert_eq!(drawn(view, zoomed, Some(0.5)), (480, 270));
        // laid out smaller, the film is where the view shows it
        let mut frame: moga_gpu::scene::Frame =
            serde_json::from_value(json!({ "width": 3840, "height": 2160, "items": [] })).unwrap();
        lay_out(&mut frame, Sizes::of(film, view, None, Some(0.25)), None);
        assert_eq!((frame.width, frame.height), (960.0, 540.0));
        let Some(moga_gpu::scene::Item::Push { matrix, .. }) = frame.items.first() else {
            panic!("laid out")
        };
        assert_eq!(*matrix, [0.25, 0.0, 0.0, 0.25, 0.0, 0.0]);
    }

    /// A page is drawn at the picked resolution or at what the view shows, by whole steps.
    #[test]
    fn a_page_is_drawn_no_larger_than_the_preview_shows_it() {
        let page = |w: u32, scale: f64| {
            json!({ "width": 3840, "height": 2160, "items": [
                { "kind": "push", "matrix": [scale, 0, 0, scale, 0, 0], "opacity": 1 },
                { "kind": "outside", "place": { "x": 0, "y": 0 }, "w": w, "h": w * 9 / 16, "src": "page.html" },
                { "kind": "pop" },
            ] })
        };
        let mut painter = moga_gpu::Painter::new(false);
        let mut drawn = |film: serde_json::Value, view, placed, picked| {
            let mut frame: moga_gpu::scene::Frame = serde_json::from_value(film).unwrap();
            let sizes = Sizes::of((3840.0, 2160.0), view, placed, picked);
            lay_out(&mut frame, sizes, placed);
            painter.layout_only(&frame).outside[0].scale
        };
        let view = (3840, 2160);
        for (picked, scale) in [
            (None, 1.0),
            (Some(0.5), 0.5),
            (Some(0.25), 0.25),
            (Some(0.125), 0.25),
        ] {
            assert_eq!(drawn(page(3840, 1.0), view, None, picked), scale);
            // a page half as large, shown twice its size: twice the pixels for each of its own
            assert_eq!(drawn(page(1920, 2.0), view, None, picked), scale * 2.0);
        }
        // a view smaller than was picked shows no more than its own pixels
        for (view, scale) in [((1920, 1080), 0.5), ((2000, 1125), 1.0), ((694, 390), 0.25)] {
            assert_eq!(drawn(page(3840, 1.0), view, None, None), scale);
        }
        // zoomed in to twice its size, the page has those pixels
        let zoomed = Some(Placed {
            x: 0.0,
            y: 0.0,
            width: 4.0,
        });
        assert_eq!(drawn(page(3840, 1.0), (1920, 1080), zoomed, None), 2.0);
        assert_eq!(drawn(page(3840, 1.0), (1920, 1080), zoomed, Some(0.5)), 0.5);
        // an odd view, whose pixels are rounded up
        assert_eq!(drawn(page(3840, 1.0), (3839, 2159), None, Some(0.5)), 0.5);
    }

    /// A track composition (its videos on tracks, nested too) plays in real time, any other exact.
    #[test]
    fn a_composition_with_videos_on_tracks_plays_in_real_time() {
        assert!(tracks(
            r#"<Video id="a" src="a.mp4" w={100} h={100} track="v1" />"#
        ));
        assert!(!tracks(r#"<Video id="a" src="a.mp4" w={100} h={100} />"#));
        assert!(!tracks(r#"<Rect id="r" w={10} h={10} />"#));
    }

    #[test]
    fn a_restart_before_delivery_of_ended_plays_again_from_the_same_time() {
        let mut stage = Stage::default();
        stage.set_prop("t", Some(&json!(1.0)));
        stage.set_prop("plays", Some(&json!(7)));
        stage.set_prop("playing", Some(&json!(true)));
        let mut events = vec![];
        // No composition, so duration is zero and the first tick ends this play.
        stage.now(Duration::ZERO, &mut events);
        assert!(!stage.playback.playing());
        stage.set_prop("plays", Some(&json!(8)));
        assert!(stage.playback.playing());
        assert_eq!(stage.playback.now(Duration::ZERO, 10.0, None).t, 1.0);
        assert_eq!(events, [("ended", json!({ "plays": 7 }))]);
    }

    #[test]
    fn only_the_current_load_can_start_a_waiting_play() {
        let (asks, _requests) = channel();
        let (reply, answers) = channel();
        let mut stage = Stage {
            loader: Some(Loader { asks, answers }),
            ..Stage::default()
        };
        let compiled = || {
            let body = json!({"entry":"film.tsx","files":{"film.tsx":r#"export default <Composition id="film" width={40} height={40} fps={30} duration={8}/>;"#}});
            Fetched::Compiled(
                9,
                Box::new(
                    compile(&body.to_string(), &mut Default::default())
                        .unwrap()
                        .0,
                ),
                Files::new(),
            )
        };
        let mut events = vec![];
        stage.set_prop("load", Some(&json!("1 old")));
        stage.set_prop("playing", Some(&json!(true)));
        stage.set_prop("load", Some(&json!("2 new")));
        stage.set_prop("t", Some(&json!(3.)));
        reply
            .send((1, Fetched::Stamp("old".into(), HashMap::new())))
            .unwrap();
        reply.send((1, compiled())).unwrap();
        reply
            .send((2, Fetched::Failed("try again".into())))
            .unwrap();
        stage.take_loaded(&mut events);
        assert!(stage.shown.is_none() && stage.stamp.is_empty() && !stage.animating());
        assert_eq!(events, [("error", json!({"seq":2,"message":"try again"}))]);
        stage.set_prop("load", Some(&json!("3 new")));
        stage.set_prop("t", Some(&json!(4.)));
        reply.send((3, compiled())).unwrap();
        stage.take_loaded(&mut events);
        assert!(stage.animating());
        assert_eq!(stage.now(Duration::ZERO, &mut events), 4.);
        stage.starting = false;
        stage.set_prop("load", Some(&json!("4 new?theme=dark")));
        reply.send((4, Fetched::Unchanged(9))).unwrap();
        stage.take_loaded(&mut events);
        assert_eq!(stage.now(Duration::from_secs(1), &mut events), 5.);
        for number in [11, 12] {
            stage.set_prop("plays", Some(&json!(number)));
            events.clear();
            assert_eq!(stage.now(Duration::ZERO, &mut events), 4.);
            for seconds in [5, 6] {
                stage.now(Duration::from_secs(seconds), &mut events);
            }
            assert_eq!(events, [("ended", json!({"plays":number}))]);
        }
        stage.set_prop("playing", Some(&json!(true)));
        stage.set_prop("load", None);
        assert!(!stage.animating() && !stage.playback.playing() && stage.speaker.is_none());
        assert!(stage.shown.is_none() && stage.loader.is_none() && stage.last.is_none());
    }

    /// A pause names the last frame the Studio heard of; the frame drawn since stays (#2776).
    #[test]
    fn a_pause_holds_the_frame_drawn_last_and_a_seek_is_drawn_as_asked() {
        let mut session = Session::new(false);
        session.comp = format::compile(r#"export default <Composition id="film" width={40} height={40} fps={30} duration={8}/>;"#).comp;
        let mut stage = Stage {
            shown: Some(Loaded {
                config: false,
                session,
                rate: RateIn { num: 30, den: 1 },
                tracks: true,
            }),
            ..Stage::default()
        };
        let mut events = vec![];
        let mut drawn = |stage: &mut Stage| {
            stage.hold();
            (stage.now(Duration::ZERO, &mut events) * 30.0).round() as i64
        };
        for ahead in 0..3 {
            stage.set_prop("playing", Some(&json!(true)));
            // drawn while playing, told or not
            stage.stopped = Some(60 + ahead);
            // the pause, in the order its props are told
            stage.set_prop("t", Some(&json!(2.0)));
            stage.set_prop("playing", Some(&json!(false)));
            stage.set_prop("held", Some(&json!(true)));
            assert_eq!(drawn(&mut stage), 60 + ahead);
            assert_eq!(drawn(&mut stage), 60 + ahead, "held at the next frame too");
            // the time the pause named, asked for by hand: `t` is told already
            stage.set_prop("held", Some(&json!(false)));
            assert_eq!(drawn(&mut stage), 60);
            // a seek that stops a play is drawn as asked
            stage.set_prop("playing", Some(&json!(true)));
            stage.stopped = Some(90);
            stage.set_prop("t", Some(&json!(1.0)));
            stage.set_prop("playing", Some(&json!(false)));
            assert_eq!(drawn(&mut stage), 30);
            // a play begun again and stopped before it drew has no frame of its own to hold
            stage.set_prop("playing", Some(&json!(true)));
            stage.stopped = Some(90);
            stage.set_prop("plays", Some(&json!(ahead + 1)));
            stage.set_prop("playing", Some(&json!(false)));
            stage.set_prop("held", Some(&json!(true)));
            assert_eq!(drawn(&mut stage), 30);
            stage.set_prop("held", Some(&json!(false)));
        }
    }

    #[test]
    fn a_new_load_replaces_pending_tunes_and_unloading_retires_its_replies() {
        let (asks, _requests) = channel();
        let (reply, answers) = channel();
        let mut stage = Stage {
            loader: Some(Loader { asks, answers }),
            ..Stage::default()
        };
        let mut events = vec![];
        stage.set_prop("load", Some(&json!("1 first")));
        stage.set_prop("playing", Some(&json!(true)));
        stage.set_prop("tune", Some(&json!({"url":"first?tune=1"})));
        stage.set_prop("load", Some(&json!("2 second")));
        reply.send((0, Fetched::Untuned("old".into(), 1))).unwrap();
        stage.take_loaded(&mut events);
        assert!(events.is_empty() && !stage.animating());
        stage.set_prop("tune", Some(&json!({"url":"second?tune=2"})));
        reply
            .send((0, Fetched::Untuned("current".into(), 2)))
            .unwrap();
        stage.take_loaded(&mut events);
        assert_eq!(events, [("tuned", json!({"error":"current"}))]);
        stage.set_prop("playing", Some(&json!(false)));
        stage.set_prop("load", None);
        assert!(reply.send((2, Fetched::Failed("late".into()))).is_err());
        assert!(!stage.animating() && !stage.starting && stage.speaker.is_none());
    }

    #[test]
    fn a_late_load_answers_with_its_own_number() {
        let (asks, requests) = channel();
        let (reply, answers) = channel();
        let mut stage = Stage {
            loader: Some(Loader { asks, answers }),
            ..Stage::default()
        };
        stage.set_prop("load", Some(&json!("41 same-url")));
        let Ask::Load { seq, .. } = requests.try_recv().unwrap() else {
            panic!("expected load")
        };
        stage.set_prop("load", Some(&json!("42 same-url")));
        reply.send((seq, Fetched::Failed("old".into()))).unwrap();
        let mut events = vec![];
        stage.take_loaded(&mut events);
        assert_eq!(events, [("error", json!({ "seq": 41, "message": "old" }))]);
    }
}

#[cfg(test)]
mod unload;

#[cfg(test)]
mod fill_disk;
#[cfg(test)]
mod give_back;

#[cfg(test)]
mod replaced;

// the test makes proxies, named by Unix file times
#[cfg(all(test, unix))]
mod read_from;

#[cfg(test)]
mod page_shown;

#[cfg(test)]
mod stopped;

#[cfg(test)]
mod stands;

#[cfg(test)]
mod resolution;

#[cfg(test)]
mod forward;
