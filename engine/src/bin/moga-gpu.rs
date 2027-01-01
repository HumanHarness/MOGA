//! Draws frames from a display list file (one JSON frame per line) with wgpu, with
//! no window: each to a PNG, and how long each step took.
//!
//!   moga-gpu --frames out/frames.jsonl --faces out/fonts/faces.json [--out dir] [--repeat N] [--json] [--no-device-fonts]
//!   moga-gpu --source film.tsx [--from 0 --to 119] [--step 2] [--check] …
//!   moga-gpu --source film.tsx --at 0,12,47 …
//!
//! `--source` compiles MOGA's source format (engine/format/src/format.rs) and samples its frames in process, with no display
//! list in between; `--check` only prints its diagnostics, as JSON, and exits 2 when there are errors; `--summary` prints
//! the composition's elements (kind, start, length) with the diagnostics, as JSON, and draws nothing; `--items` prints
//! each frame's display list, one line a frame, and draws nothing (to compare two sources that should draw the same).
//!
//! `--at` names the frames one by one: pictures from anywhere in a film come from one run, which starts the GPU and the
//! pages' browser once.
//!
//! `--lang <language>` draws a source's words as its project's `locales/<language>.json` translates them, and those it
//! has no translation of as written.
//!
//! A text draws only with the faces it is given: the ones listed, or for a source the stage's and the project's own
//! (`<media>/fonts/fonts.css`, ops/project-fonts.ts), so it draws the same on every computer and on the web
//! (docs/decisions/web.md section 8). `--device-fonts` also looks a family up among the device's own fonts, as
//! before; `--no-device-fonts` is the default and still accepted.
//!
//! `--observe --json` includes each drawn frame's logical GPU work in `frames[].work`. An incomplete frame fails
//! the run. Only the initial traversal is observed, keeping the throughput loop free of instrumentation.
//! With --observe, --ax-layout 50..150 varies the texture sharing budget for all traversals (100 is normal).
//! --no-layer-batching keeps sibling passes separate for an observed reference draw.
//!
//! `--no-ground` leaves the composition's background out, so the PNGs `--out` writes are transparent there (a frame
//! exported as a picture, ops/registry/export-frame.ts), and a video with `--alpha`.
//!
//! `--solo <id>` draws that element of a source alone, with what it holds, inside the groups and cameras that place it.
//!
//! `--repeat N` draws the whole list N more times without reading pixels back, for a throughput figure.
//!
//!   moga-gpu --source film.tsx --encode out.mp4 [--encoder auto|hardware|ffmpeg] [--codec h264|h265|prores|vp9]
//!            [--crf 18 | --quality 0.65 | --bitrate 8000] [--keyframe 2] [--fps 30] [--size 960x540]
//!
//!            or --segments <dir> [--segment-seconds 120] [--segments-by <what made the first>] in place of --encode
//!
//! `--segments` writes the video in parts into `dir`, a new one at the first keyframe after `--segment-seconds` of work,
//! each on the disk before the next is begun ([`Segments`]). `--segments-by` refuses an encoder or GPU other than the one
//! named, which made the parts already there. A PQ film's light levels are left for `--stamp-light <file> <MaxCLL>
//! <MaxFALL>`, once the parts are joined.
//!
//! `--encode` exports the frames as a video with the platform's hardware encoder (engine/src/encode), nothing read
//! back where the platform allows it; `--encoder ffmpeg` encodes the same planes with libx264/libx265/prores_ks instead.
//! `--codec prores` writes ProRes 422 HQ (a .mov); `--10bit` HEVC Main 10 for SDR.
//! `--codec vp9` writes a WebM. `--alpha` keeps the film's transparency, in VP9 or ProRes (4444 then); `--crop x,y,w,h`
//! writes that part of the frame alone, each number even. Software encodes all three.
//! `--prioritize-speed` asks Apple's HEVC encoder to favour speed at a possible cost in quality.
//! `--threads <n>` runs a software encoder (libx264, libx265) on n threads, the export's share of the cores
//! (ops/cores.ts); without it the encoder takes its own count.
//!
//! `--interpret <src>=<id>` says what a clip or picture the film names by `src` was recorded in, when its tags do not
//! say (a colour interpretation, engine/src/colour/camera.rs, such as `slog3-sgamut3cine`); repeat it for each file.
//!
//! `--working <nine numbers, comma-separated>` is the project's working space (engine/src/colour.rs Working): BT.709's
//! linear RGB to its own, a 3×3 matrix by rows (moga.json `colour.fromBt709`, ops/project-colour.ts); BT.709's unless
//! set.
//!
//! `--view <json>` draws the finished frame once through an OpenColorIO display and view (docs/decisions/colour.md#views)
//! in place of the `--colour` transform: `{"config": "<config.ocio>", "from": "<working space>", "display": "…", "view":
//! "…"}` (ops/colour-views.ts deliveryFor). The view's codes are written as they are, tagged as `--colour` says, which
//! must be the encoding the view ends in.
//!
//! `--colour srgb|p3|pq|hlg` is the colour space frames leave in (engine/src/colour.rs): sRGB 8-bit (and BT.709 video)
//! unless set; Display P3; BT.2100 PQ or HLG (10-bit HEVC or ProRes). PNGs in any but sRGB are 16-bit, tagged with a
//! cICP chunk.
//! `--fps` is for a display list; a source has its own. `--size` draws the film at that size (even sides) in place of
//! the composition's, the frame scaled to fill it (`Painter::paint_at`): one draw at the size encoded, not a draw at
//! full size resized after. The file holds the picture alone: the film's sound is put beside it once it is whole, from
//! `--mix … -` (ops/sound-mix.ts muxFilmSound).
//!
//! `--outside cef` draws `<Html>` pages (an http(s) URL or an .html file of the project) with an offscreen Chromium
//! (engine/src/outside/cef.rs; built with `--features cef`, macOS only); a frame a page cannot give exactly fails the
//! run. Without it such pages draw nothing. `--unexact` then draws every frame again in reverse order and fails on any
//! that differs (html/unexact, docs/decisions/html-pages.md), naming its pages. `--page-cache <dir>` keeps every page
//! frame drawn exactly in `dir` and reads it back instead of drawing it again (engine/src/outside/cache.rs; at most
//! `--page-cache-budget` bytes, 1 GiB unless said; not with `--unexact`). `--pages` takes the same two.
//!
//!   moga-gpu --serve [--device-fonts] [--media <dir>]
//!
//!   moga-gpu --mix <spec.json> <out.f32 | -> [--memory-budget <pool bytes> <window bytes>]
//!
//! `--mix` mixes a film's sound with the engine's mixer (engine/src/mix.rs), the one the web export mixes with:
//! `spec.json` is `{"sounds": [...], "from": seconds, "len": seconds}`, each sound as core/types.ts `Sound` says it but
//! with `src` the path of its samples (48 kHz stereo 32-bit floats, interleaved: ops/sound-conform.ts). It writes the
//! mix's samples the same way to `out.f32` and prints `{"frames": n}`; 0 and no file when no sound plays then. To `-` the
//! samples go to standard output, for a program that reads them as they come, and what it prints to standard error. It reads, mixes and writes a stretch at a time, so its
//! memory does not grow with the film or its sounds.
//!
//! `--serve` keeps the engine running and answers the engine protocol (engine/src/protocol.rs) on its standard input
//! and output, as the engine worker answers it in the browser: each message is a 4-byte little-endian length and that
//! many bytes of JSON, then a 4-byte length and that many bytes beside it (0 for none: a face's file in, a frame's
//! pixels out). It draws headless; `draw` draws into a texture of its own. It ends when its input does. With
//! `--media <dir>` (a project's folder) it reads pictures and clips from there, and a source it loads draws with the
//! faces `--source` finds (the stage's, the packs', the project's), as the host keeping covers asks (ops/engine-session.ts).
//!
//! Pictures and video frames are read from `--media <dir>` (the project's folder; default the working folder), decoded by
//! this platform's own decoders (engine/src/media: AVFoundation on macOS, ffmpeg elsewhere) or by
//! `--media-backend ffmpeg|avfoundation`.
//!
//! `--settings <dir>` reads the project's settings from another folder than `--media`: its moga.json (the colour
//! configuration, the domains its pages may read) and its library/media.json (what each file was recorded in). An export
//! names its own copy of them, so all of its frames are drawn with those it began with.

use std::time::{Duration, Instant};

use moga_gpu::gpu::{self, Renderer};
use moga_gpu::mix::FilmSound;
use moga_gpu::scene::{Frame, Item};
use moga_gpu::{FaceInfo, Painter, encode, format};

/// What `--page-cache` may hold unless `--page-cache-budget` says: as ops/disk-budget.ts PAGE_FRAME_BUDGET.
const PAGE_BUDGET: u64 = 1 << 30;
/// How often an encode says how far it is (`MOGA_PROGRESS`).
const PROGRESS: Duration = Duration::from_millis(250);

/// A face as engine/fonts.ts lists it: its file, its @font-face family and unicode-range.
#[derive(serde::Deserialize)]
struct Face {
    file: String,
    family: String,
    ranges: Vec<(u32, u32)>,
    weight: Option<f32>,
    #[serde(default)]
    italic: bool,
}

#[derive(serde::Deserialize)]
struct Line {
    n: u64,
    #[serde(flatten)]
    frame: Frame,
}

/// The frames asked for.
enum Film {
    /// Each as it was read or sampled before the first is drawn.
    List(Vec<Line>),
    Source(Box<Source>),
}

/// The frames of a composition, each sampled as it is drawn. An export sampled all of them first and kept them to its
/// end: 48 s in which 40 lines drew themselves took 9 GB (#3026).
struct Source {
    comp: format::Comp,
    wanted: Vec<u64>,
    solo: Option<String>,
    no_ground: bool,
}

impl Source {
    fn time(&self, i: usize) -> f64 {
        self.comp.time_of(self.wanted[i] as i64)
    }

    fn frame(&self, i: usize, painter: &mut Painter) -> Frame {
        let solo: Vec<&str> = self.solo.as_deref().into_iter().collect();
        let mut frame = self.comp.frame_shown_lay(self.time(i), &solo, &[], painter);
        if self.no_ground {
            frame.ground = None;
        }
        frame
    }

    /// What shows the `i`th frame's video clips and pictures; None when the film has neither.
    fn media(&self, i: usize, painter: &mut Painter) -> Option<Frame> {
        (self.comp.has_clips() || self.comp.has_pictures()).then(|| match self.solo {
            Some(_) => self.frame(i, painter),
            None => self.comp.media_frame_lay(self.time(i), painter),
        })
    }

    /// What shows the `i`th frame's video clips; None when the film has none.
    fn clips(&self, i: usize, painter: &mut Painter) -> Option<Frame> {
        self.comp.has_clips().then(|| match self.solo {
            Some(_) => self.frame(i, painter),
            None => self.comp.clip_frame_lay(self.time(i), painter),
        })
    }
}

impl Film {
    fn len(&self) -> usize {
        match self {
            Self::List(list) => list.len(),
            Self::Source(source) => source.wanted.len(),
        }
    }

    /// The number in the composition of the `i`th of them.
    fn number(&self, i: usize) -> u64 {
        match self {
            Self::List(list) => list[i].n,
            Self::Source(source) => source.wanted[i],
        }
    }

    fn size(&self) -> (u32, u32) {
        let (w, h) = match self {
            Self::List(list) => (list[0].frame.width, list[0].frame.height),
            Self::Source(source) => (source.comp.width, source.comp.height),
        };
        (w.round() as u32, h.round() as u32)
    }

    fn paint(&self, i: usize, painter: &mut Painter, size: Option<(u32, u32)>) -> moga_gpu::Prims {
        match self {
            Self::List(list) => painter.paint_at(&list[i].frame, size).0,
            Self::Source(source) => {
                let frame = source.frame(i, painter);
                painter.paint_at(&frame, size).0
            }
        }
    }

    /// Reads ahead the clips and pictures the `i`th frame shows, drawn `draws` from now.
    fn preroll(&self, i: usize, draws: u64, painter: &mut Painter) {
        match self {
            Self::List(list) => painter.preroll(&list[i].frame, draws),
            Self::Source(source) => {
                if let Some(soon) = source.media(i, painter) {
                    painter.preroll(&soon, draws);
                }
            }
        }
    }

    /// Painting tolerates missing media for preview. Check the whole selected range
    /// before opening an encoder, which can replace a previous export immediately.
    fn require_originals(&self, painter: &mut Painter) -> Result<(), String> {
        let mut checked = std::collections::HashSet::new();
        let mut check = |n: u64, frame: &Frame, painter: &Painter| {
            for item in &frame.items {
                if let (Item::Video { src, .. }, Some(media)) = (item, &painter.media)
                    && !checked.contains(src)
                {
                    media
                        .require_original(src)
                        .map_err(|e| format!("frame {n}: {e}"))?;
                    checked.insert(src.clone());
                }
            }
            Ok(())
        };
        match self {
            Self::List(list) => list
                .iter()
                .try_for_each(|line| check(line.n, &line.frame, painter)),
            Self::Source(source) => {
                (0..source.wanted.len()).try_for_each(|i| match source.clips(i, painter) {
                    Some(frame) => check(source.wanted[i], &frame, painter),
                    None => Ok(()),
                })
            }
        }
    }

    /// All of them sampled now.
    fn listed(self, painter: &mut Painter) -> Vec<Line> {
        match self {
            Self::List(list) => list,
            Self::Source(source) => (0..source.wanted.len())
                .map(|i| Line {
                    n: source.wanted[i],
                    frame: source.frame(i, painter),
                })
                .collect(),
        }
    }
}

/// What `--mix` is asked to mix.
#[derive(serde::Deserialize)]
struct MixSpec {
    sounds: Vec<moga_gpu::mix::Sound>,
    from: f64,
    len: f64,
    /// the composition's master, applied to the whole mix (moga_gpu::loudness::master)
    #[serde(default)]
    master: moga_gpu::sounds::Master,
    /// in place of the master: bring the mix to this target and tell the gain that did (normalize_loudness)
    normalize: Option<moga_gpu::loudness::Target>,
}

/// The sounds' samples on disk (`Sound::src` names the file), read a block at a time.
#[derive(Default)]
struct SoundFiles {
    open: std::collections::HashMap<String, std::fs::File>,
    bytes: Vec<u8>,
}

impl SoundFiles {
    /// The most files held open: a system may allow a process 256.
    const OPEN: usize = 64;
    /// Bytes a frame takes.
    const FRAME: usize = moga_gpu::mix::CHANNELS * size_of::<f32>();
}

impl moga_gpu::mix::Samples for SoundFiles {
    fn frames(&mut self, src: &str) -> Result<usize, String> {
        let file = std::fs::metadata(src).map_err(|e| format!("{src}: {e}"))?;
        Ok(file.len() as usize / Self::FRAME)
    }

    fn read(&mut self, src: &str, at: usize, out: &mut [f32]) -> Result<(), String> {
        use std::io::{Read, Seek, SeekFrom};
        let failed = |e: std::io::Error| format!("{src}: {e}");
        if !self.open.contains_key(src) {
            if self.open.len() == Self::OPEN {
                self.open.clear();
            }
            let file = std::fs::File::open(src).map_err(failed)?;
            self.open.insert(src.to_owned(), file);
        }
        let file = self.open.get_mut(src).expect("just opened");
        self.bytes.resize(size_of_val(out), 0);
        file.seek(SeekFrom::Start((at * Self::FRAME) as u64))
            .and_then(|_| file.read_exact(&mut self.bytes))
            .map_err(failed)?;
        for (v, b) in out.iter_mut().zip(self.bytes.as_chunks::<4>().0) {
            *v = f32::from_le_bytes(*b);
        }
        Ok(())
    }
}

/// A mix's samples (interleaved stereo at the mixer's rate) written as they come, to a file or, for `-`, to standard
/// output.
struct SoundOut {
    path: String,
    out: std::io::BufWriter<Box<dyn std::io::Write>>,
}

impl SoundOut {
    fn new(path: &str) -> Result<Self, String> {
        let out: Box<dyn std::io::Write> = match path {
            "-" => Box::new(std::io::stdout()),
            _ => Box::new(std::fs::File::create(path).map_err(|e| format!("{path}: {e}"))?),
        };
        Ok(Self {
            path: path.to_owned(),
            out: std::io::BufWriter::new(out),
        })
    }

    fn write(&mut self, pcm: &[f32]) -> Result<(), String> {
        use std::io::Write;
        let Self { path, out } = self;
        pcm.iter()
            .try_for_each(|v| out.write_all(&v.to_le_bytes()))
            .map_err(|e| format!("{path}: {e}"))
    }

    fn finish(mut self) -> Result<(), String> {
        use std::io::Write;
        let path = &self.path;
        self.out.flush().map_err(|e| format!("{path}: {e}"))
    }
}

/// A mix written to a file as raw samples, read again for each pass of a normalize.
struct Spool(String);

impl moga_gpu::loudness::Replay for Spool {
    fn play(&mut self, each: &mut dyn FnMut(&[f32]) -> Result<(), String>) -> Result<(), String> {
        use moga_gpu::mix::{CHANNELS, STRETCH, Samples};
        let mut files = SoundFiles::default();
        let frames = files.frames(&self.0)?;
        let mut pcm = vec![0f32; STRETCH * CHANNELS];
        for at in (0..frames).step_by(STRETCH) {
            let pcm = &mut pcm[..(frames - at).min(STRETCH) * CHANNELS];
            files.read(&self.0, at, pcm)?;
            each(pcm)?;
        }
        Ok(())
    }
}

impl Drop for Spool {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// `--mix`: the film's sound over [from, from + len), from each sound's samples on disk, mixed and written a stretch at
/// a time: what it holds does not grow with the film or its files ([`FilmSound`]).
fn mix(spec: &str, out: &str) -> Result<(), String> {
    let spec: MixSpec =
        serde_json::from_slice(&std::fs::read(spec).map_err(|e| format!("{spec}: {e}"))?)
            .map_err(|e| format!("{spec}: {e}"))?;
    // standard output holds the samples when they go there
    let say = |said: serde_json::Value| match out {
        "-" => eprintln!("{said}"),
        _ => println!("{said}"),
    };
    let mut files = SoundFiles::default();
    // brought to a target, the mix is measured without the composition's master
    let master = match spec.normalize {
        Some(_) => Default::default(),
        None => spec.master,
    };
    let film = FilmSound::new(&spec.sounds, &mut files, spec.from, spec.len, &master)?;
    let Some(mut film) = film else {
        say(serde_json::json!({ "frames": 0 }));
        return Ok(());
    };
    let frames = film.frames();
    let mut write = |path: &str| {
        let mut written = SoundOut::new(path)?;
        let mut pcm = Vec::new();
        while film.next(&mut files, &mut pcm)? {
            written.write(&pcm)?;
        }
        written.finish()
    };
    if let Some(target) = &spec.normalize {
        // each pass writes it again from its start
        if out == "-" {
            return Err("--mix: a normalized mix is written to a file, not to -".into());
        }
        let mut spool = Spool(format!("{out}.raw"));
        write(&spool.0)?;
        let mut written = SoundOut::new(out)?;
        let before = film.finish().0;
        let n = moga_gpu::loudness::normalize(&mut spool, before, target, &mut |again, pcm| {
            if again {
                written = SoundOut::new(out)?;
            }
            written.write(pcm)
        })?;
        written.finish()?;
        say(serde_json::json!({ "frames": frames, "normalized": n }));
        return Ok(());
    }
    // the mix's loudness, after its master, is told with every mix written (docs/decisions/media.md#loudness)
    write(out)?;
    let (loudness, limited) = film.finish();
    say(serde_json::json!({ "frames": frames, "loudness": loudness, "limited": limited }));
    Ok(())
}

fn main() {
    // CEF starts its own processes as this executable again
    #[cfg(all(
        feature = "cef",
        any(target_os = "macos", target_os = "linux", windows)
    ))]
    {
        // a process of the browser's (`--type=…`) draws the page somebody waits for
        if std::env::args().any(|a| a.starts_with("--type=")) {
            moga_gpu::media::cpu::on_fast_cores();
        }
        moga_gpu::outside::cef::prepare();
        if let Some(code) = moga_gpu::outside::cef::subprocess() {
            std::process::exit(code);
        }
    }
    // it has no window, so Windows takes it for background work, while a person waits for its export
    moga_gpu::media::cpu::never_throttled();
    if let Err(e) = run() {
        eprintln!("moga-gpu: {e}");
        std::process::exit(1);
    }
    // `run` has let go of everything it held: the film is closed, the page frames are written and CEF is shut down.
    // Asked for by ops/engine-run.ts, which then need not wait for CEF's processes to let go of these pipes (#2336)
    if std::env::var_os("MOGA_DONE").is_some() {
        println!("moga-gpu: done");
        eprintln!("moga-gpu: done");
    }
}

/// The drawing pool and the window share already set aside by Node (ops/engine-render.ts).
fn memory_budget(
    args: &mut impl Iterator<Item = String>,
) -> Result<Option<moga_gpu::memory::device::Device>, String> {
    let usage = "--memory-budget <pool bytes> <window bytes>";
    let mut bytes = || args.next().and_then(|v| v.parse().ok()).ok_or(usage);
    Ok(moga_gpu::memory::device::Device::engine(bytes()?, bytes()?))
}

fn run() -> Result<(), String> {
    let mode = std::env::args().nth(1);
    let mut _memory = None;
    if matches!(mode.as_deref(), Some("--serve" | "--pages" | "--mix"))
        && std::env::args().skip(2).any(|a| {
            matches!(
                a.as_str(),
                "--observe" | "--ax-layout" | "--no-layer-batching"
            )
        })
    {
        return Err("--observe requires --json with --source or --frames".into());
    }
    if mode.as_deref() == Some("--serve") {
        let args: Vec<String> = std::env::args().skip(2).collect();
        if let Some(i) = args.iter().position(|a| a == "--memory-budget") {
            _memory = memory_budget(&mut args[i + 1..].iter().cloned())?;
        }
        let media = match args.iter().position(|a| a == "--media") {
            Some(i) => Some(
                args.get(i + 1)
                    .ok_or("--media <the project's folder>")?
                    .clone(),
            ),
            None => None,
        };
        return serve(args.iter().any(|a| a == "--device-fonts"), media);
    }
    if mode.as_deref() == Some("--pages") {
        moga_gpu::media::cpu::on_fast_cores();
        let project = std::env::args()
            .nth(2)
            .ok_or("--pages <the project's folder>")?;
        // --page-cache <dir> [--page-cache-budget <bytes>]: the frames drawn kept, as an export keeps them
        let rest: Vec<String> = std::env::args().skip(3).collect();
        let after = |flag: &str| {
            rest.iter()
                .position(|a| a == flag)
                .and_then(|i| rest.get(i + 1))
        };
        let cache = after("--page-cache").cloned();
        let budget = match after("--page-cache-budget") {
            Some(v) => v.parse().map_err(|_| "--page-cache-budget <bytes>")?,
            None => PAGE_BUDGET,
        };
        let memory = match rest.iter().position(|a| a == "--memory-budget") {
            Some(i) => memory_budget(&mut rest[i + 1..].iter().cloned())?,
            None => None,
        };
        return pages(&project, cache.as_deref(), budget, memory);
    }
    if mode.as_deref() == Some("--stamp-light") {
        let usage = "--stamp-light <file> <MaxCLL> <MaxFALL>";
        let args: Vec<String> = std::env::args().skip(2).collect();
        let [file, cll, fall] = args.as_slice() else {
            return Err(usage.into());
        };
        let (Ok(max_cll), Ok(max_fall)) = (cll.parse(), fall.parse()) else {
            return Err(usage.into());
        };
        let light = encode::light::Light { max_cll, max_fall };
        return encode::light::stamp(file.as_ref(), light);
    }
    if mode.as_deref() == Some("--mix") {
        let usage = "--mix <spec.json> <out.f32 | -> [--memory-budget <pool bytes> <window bytes>]";
        let mut args = std::env::args().skip(2);
        let (spec, out) = (args.next().ok_or(usage)?, args.next().ok_or(usage)?);
        if args.next().as_deref() == Some("--memory-budget") {
            _memory = memory_budget(&mut args)?;
        }
        return mix(&spec, &out);
    }
    let mut args = std::env::args().skip(1);
    let mut no_device_fonts = false;
    let mut device_fonts = false;
    let mut colour = moga_gpu::colour::Output::Srgb;
    let (mut frames, mut faces, mut out, mut repeat, mut json) =
        (None, None::<String>, None, 0usize, false);
    let (mut source, mut from, mut to, mut check) = (None::<String>, 0u64, None::<u64>, false);
    // every step-th frame only (a quicker look at a long film)
    let mut step = 1usize;
    // these frames only, in order, instead of a range
    let mut at = None::<Vec<u64>>;
    // print each frame's display list (its items, as Debug) instead of drawing it
    let mut items = false;
    // the composition's background left out, so --out writes transparent PNGs there (an exported picture)
    let mut no_ground = false;
    // the one element drawn, with what it holds, where it stands in the film
    let mut solo: Option<String> = None;
    let mut observe = false;
    let mut no_layer_batching = false;
    let mut ax_layout = None;
    let mut summary = false;
    let mut export = Export::default();
    let (mut media_root, mut media_backend) = (None::<String>, None::<String>);
    let mut settings = None::<String>;
    // colour interpretations (`--interpret <src>=<id>`), by src
    let mut interpretations = Vec::new();
    let mut working = moga_gpu::colour::Working::BT709;
    let mut outside = None::<String>;
    let mut view = None::<moga_gpu::ocio::Program>;
    // html/unexact: draw the frames again in reverse order and fail on any that differs
    let mut unexact = false;
    // the language its words are drawn in: the project's locales/<lang>.json
    let mut lang = None::<String>;
    // <Html> frames kept on disk (outside/cache.rs): the folder, and the bytes it may hold
    let (mut page_cache, mut page_budget) = (None::<String>, PAGE_BUDGET);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--memory-budget" => _memory = memory_budget(&mut args)?,
            "--frames" => frames = Some(args.next().ok_or("--frames <file.jsonl>")?),
            "--source" => source = Some(args.next().ok_or("--source <file.tsx>")?),
            "--from" => from = args.next().and_then(|v| v.parse().ok()).unwrap_or(0),
            "--to" => to = args.next().and_then(|v| v.parse().ok()),
            "--step" => step = args.next().and_then(|v| v.parse().ok()).unwrap_or(1).max(1),
            "--at" => {
                const USE: &str = "--at <frame>[,<frame>…]";
                let named = args.next().ok_or(USE)?;
                let mut named = named
                    .split(',')
                    .map(|n| n.parse::<u64>())
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| USE)?;
                named.sort_unstable();
                named.dedup();
                at = Some(named);
            }
            "--check" => check = true,
            "--summary" => summary = true,
            "--items" => items = true,
            "--no-ground" => no_ground = true,
            "--solo" => solo = Some(args.next().ok_or("--solo <element id>")?),
            // a turned camera sees elements facing it, not as planes at an angle (camera.md A/B row 1)
            "--facing" => moga_gpu::format::FACING.with(|f| f.set(true)),
            "--faces" => faces = args.next(),
            "--out" => out = args.next(),
            "--repeat" => repeat = args.next().and_then(|v| v.parse().ok()).unwrap_or(0),
            "--json" => json = true,
            "--observe" => observe = true,
            "--no-layer-batching" => no_layer_batching = true,
            "--ax-layout" => {
                ax_layout = Some(
                    args.next()
                        .and_then(|n| n.parse::<u32>().ok())
                        .ok_or("--ax-layout expects a percentage from 50 to 150")?,
                );
            }
            // the default: a text draws only with the faces it is given (the stage's and the project's), never the device's
            "--no-device-fonts" => no_device_fonts = true,
            "--device-fonts" => device_fonts = true,
            "--colour" | "--color" => {
                colour = moga_gpu::colour::Output::parse(&args.next().unwrap_or_default())?
            }
            a if export.arg(a, &mut args)? => {}
            "--media" => media_root = args.next(),
            "--settings" => settings = args.next(),
            "--media-backend" => media_backend = args.next(),
            "--interpret" => {
                let v = args.next().ok_or("--interpret <src>=<id>")?;
                let (src, id) = v.rsplit_once('=').ok_or("--interpret <src>=<id>")?;
                let colour = moga_gpu::colour::Source::interpret(id)
                    .ok_or_else(|| format!("--interpret: no colour interpretation {id}"))?;
                interpretations.push((src.to_owned(), colour));
            }
            "--working" => {
                let v = args.next().unwrap_or_default();
                let n: Vec<f64> = v.split(',').filter_map(|x| x.trim().parse().ok()).collect();
                if n.len() != 9 {
                    return Err(
                        "--working <nine numbers, comma-separated: a 3×3 matrix by rows>".into(),
                    );
                }
                working = moga_gpu::colour::Working::from_bt709(std::array::from_fn(|r| {
                    std::array::from_fn(|c| n[r * 3 + c])
                }))?;
            }
            "--view" => view = Some(view_program(&args.next().ok_or("--view <json>")?)?),
            "--outside" => outside = args.next(),
            "--unexact" => unexact = true,
            "--lang" => lang = Some(args.next().ok_or("--lang <language>")?),
            "--page-cache" => page_cache = args.next(),
            "--page-cache-budget" => {
                page_budget = args
                    .next()
                    .and_then(|v| v.parse().ok())
                    .ok_or("--page-cache-budget <bytes>")?
            }
            _ => return Err(format!("unknown argument {a}")),
        }
    }
    if source.is_some() && frames.is_some() {
        return Err("--source and --frames are mutually exclusive. Use --source <file.tsx> with \
            --from N --to M for an inclusive range of zero-based frame numbers, or --frames <file.jsonl> \
            for a display list.".into());
    }
    if no_layer_batching && !observe {
        return Err("--no-layer-batching requires --observe --json".into());
    }
    if ax_layout.is_some() && !observe {
        return Err("--ax-layout requires --observe --json".into());
    }
    if observe && (!json || summary || check || items || export.path.is_some()) {
        return Err("--observe requires --json with --source or --frames and cannot be used with --summary, --check, --items or --encode".into());
    }
    // a source's pictures, clips and pages are found beside it unless --media says otherwise
    let project = media_root
        .clone()
        .or_else(|| {
            source.as_ref().and_then(|s| {
                // a bare file name's folder is the working folder ("", which cannot be canonicalized, would not do)
                std::path::Path::new(s)
                    .parent()
                    .filter(|p| !p.as_os_str().is_empty())
                    .map(|p| p.to_string_lossy().into_owned())
            })
        })
        .unwrap_or_else(|| ".".into());
    let settings = settings.unwrap_or_else(|| project.clone());
    // a source file is compiled here, in process, and sampled here: nothing in between
    let mut compile_ms = None;
    let mut chars = None::<String>;
    let mut sample_ms = None;
    let mut pending = None;
    let mut list: Vec<Line> = if let Some(src) = &source {
        let t = Instant::now();
        let mut compiled = format::compile_in(&format::entry_path(src), lang.as_deref(), &|p| {
            std::fs::read_to_string(p).ok()
        });
        compile_ms = Some(t.elapsed().as_secs_f64() * 1e3);
        if summary {
            // what the read operations see of a composition, before anything is painted
            let s = moga_format::summary::summary(&compiled);
            println!(
                "{}",
                serde_json::to_string_pretty(&s).map_err(|e| e.to_string())?
            );
            drop(_memory);
            std::process::exit(if compiled.errors() > 0 { 2 } else { 0 });
        }
        if check
            && let Some(comp) = &compiled.comp
            && let Some(id) = first_text(&comp.nodes)
        {
            let mut painter = Painter::new(device_fonts && !no_device_fonts);
            let loaded = load_fonts(
                &mut painter,
                faces.as_deref(),
                Some(src),
                &project,
                Some(&comp.chars()),
            );
            // what the texts draw with, laid out as a render lays them out: a face registered for other characters
            // (the stage's icon subsets, an emoji face) leaves a text blank all the same
            let unfaced = if loaded.is_ok() && painter.has_fonts() {
                unfaced(&mut painter, comp)
            } else {
                String::new()
            };
            if !painter.has_fonts() || loaded.is_err() || !unfaced.is_empty() {
                compiled.diagnostics.push(format::Diagnostic {
                    file: None,
                    severity: format::Severity::Warning,
                    code: "no-fonts",
                    message: match loaded {
                        Err(e) => format!("Could not load fonts: {e}"),
                        Ok(()) if unfaced.is_empty() => NO_FONTS.into(),
                        Ok(()) => no_face(&unfaced),
                    },
                    line: 1,
                    column: 1,
                    end_line: 1,
                    end_column: 1,
                    element: Some(id.to_owned()),
                    param: Some("font".into()),
                    expected: None,
                    suggestion: Some(FONT_HELP.into()),
                    fix: None,
                });
            }
        }
        if check || compiled.errors() > 0 {
            // what an agent reads: every finding with its line, column, element and parameter
            println!(
                "{}",
                serde_json::to_string_pretty(&compiled).map_err(|e| e.to_string())?
            );
            if compiled.errors() > 0 {
                drop(_memory);
                std::process::exit(2);
            }
            if check {
                return Ok(());
            }
        }
        let comp = compiled.comp.ok_or("nothing compiled")?;
        let wanted = at.unwrap_or_else(|| {
            let last = to.unwrap_or((comp.frames().max(1) - 1) as u64);
            (from..=last).step_by(step).collect()
        });
        for (_, message) in comp.particle_limits(wanted.iter().map(|&n| n as i64)) {
            eprintln!("warning [particle-limit] {message}");
        }
        if items {
            for n in wanted {
                println!("{n} {:?}", comp.frame(comp.time_of(n as i64)).items);
            }
            return Ok(());
        }
        export.fps.get_or_insert(comp.fps);
        chars = Some(comp.chars());
        // sampled once the painter has its faces, which measure the texts a row lays out
        pending = Some((comp, wanted));
        vec![]
    } else {
        let frames = frames.ok_or("--frames <file> or --source <file.tsx> is required")?;
        let text = std::fs::read_to_string(&frames).map_err(|e| format!("{frames}: {e}"))?;
        text.lines()
            .filter(|l| !l.trim().is_empty())
            .map(serde_json::from_str)
            .collect::<Result<_, _>>()
            .map_err(|e| format!("{frames}: {e}"))?
    };
    let mut painter = Painter::new(device_fonts && !no_device_fonts);
    painter.working = working;
    painter.view = view.map(std::sync::Arc::new);
    let backend = match &media_backend {
        Some(name) => moga_gpu::media::backend(name).map_err(|e| e.to_string())?,
        None => moga_gpu::media::native(),
    };
    let mut media = moga_gpu::media::Media::new(
        backend,
        media_root
            .or_else(|| {
                source.as_ref().and_then(|s| {
                    std::path::Path::new(s)
                        .parent()
                        .map(|p| p.to_string_lossy().into_owned())
                })
            })
            .unwrap_or_else(|| ".".into()),
    )
    // every frame, in order: the next few decode while one is drawn and encoded
    .pace(moga_gpu::media::Pace::Every)
    .settings(&settings);
    for (src, colour) in interpretations {
        media.interpret(&src, Some(colour));
    }
    painter.media = Some(media);
    let needs_fonts = match &pending {
        Some((comp, _)) => first_text(&comp.nodes).is_some(),
        None => list
            .iter()
            .flat_map(|line| &line.frame.items)
            .any(|item| matches!(item, Item::Text { .. })),
    };
    let loaded = load_fonts(
        &mut painter,
        faces.as_deref(),
        source.as_deref(),
        &project,
        chars.as_deref(),
    );
    let warned_fonts = needs_fonts && !painter.has_fonts();
    if warned_fonts {
        eprintln!("warning [no-fonts] {NO_FONTS} {FONT_HELP}");
    }
    loaded?;

    let mut film = match pending {
        Some((comp, wanted)) => Film::Source(Box::new(Source {
            comp,
            wanted,
            solo,
            no_ground,
        })),
        None => {
            if no_ground {
                for line in &mut list {
                    line.frame.ground = None;
                }
            }
            Film::List(list)
        }
    };
    if film.len() == 0 {
        return Err("no frames".into());
    }
    if export.path.is_some() {
        film.require_originals(&mut painter)?;
    } else {
        // drawn over and over, and timed without their sampling
        let t = Instant::now();
        let sampled = matches!(film, Film::Source(_));
        film = Film::List(film.listed(&mut painter));
        if sampled {
            sample_ms = Some(t.elapsed().as_secs_f64() * 1e3 / film.len() as f64);
        }
    }

    let t0 = Instant::now();
    let (adapter, device, queue) = pollster::block_on(gpu::device(None))?;
    let info = adapter.get_info();
    let _figure = moga_gpu::memory::video::watch(&device);
    let mut gpu = Renderer::new(device, queue);
    if export.path.is_some() {
        gpu.for_export();
    }
    gpu.output = colour;
    painter.draws_with(&gpu);
    // how many <Html> frames were read from disk, drawn, kept and not kept, said when the run ends
    let page_counts: Option<std::rc::Rc<std::cell::Cell<moga_gpu::outside::cache::Counts>>> =
        match outside.as_deref() {
            None => None,
            #[cfg(all(
                feature = "cef",
                any(target_os = "macos", target_os = "linux", windows)
            ))]
            Some("cef") => {
                use moga_gpu::outside::cef::{Cef, Shipped};
                let runtime = stage_runtime(Some(std::path::Path::new(&project)));
                let shipped = Shipped::with(runtime.as_deref())?;
                // html/unexact draws each frame twice to compare them: a frame kept from the first would pass unseen
                match page_cache.as_deref().filter(|_| !unexact) {
                    Some(dir) => {
                        let (base, said) = (project.clone(), settings.clone());
                        let cached = moga_gpu::outside::cache::Cached::new(
                            move || Ok(Box::new(Cef::new(base, &shipped)?.settings(said))),
                            &project,
                            dir,
                            page_budget,
                        )?
                        .settings(&settings);
                        let counts = cached.counts();
                        gpu.outside = Some(Box::new(cached));
                        Some(counts)
                    }
                    None => {
                        gpu.outside = Some(Box::new(
                            Cef::new(project.clone(), &shipped)?.settings(&settings),
                        ));
                        None
                    }
                }
            }
            Some(other) => {
                return Err(format!(
                    "--outside {other}: this moga-gpu has no such renderer (cef needs a build with --features cef, on macOS, Linux or Windows)"
                ));
            }
        };
    let say_pages = || {
        if let Some(c) = &page_counts {
            let c = c.get();
            eprintln!(
                "moga-gpu: html frames: {} read from disk, {} drawn, {} kept, {} skipped, {} of a page not kept",
                c.kept, c.drawn, c.written, c.skipped, c.live
            );
        }
    };
    let init_ms = t0.elapsed().as_secs_f64() * 1e3;

    let (w, h) = film.size();
    if let Some(path) = export.path.clone() {
        let done = export.run(&path, &mut painter, &mut gpu, &adapter, &film, w, h, json);
        say_pages();
        return done.and_then(|()| outside_done(&mut gpu));
    }
    let Film::List(list) = film else {
        unreachable!("listed above")
    };
    let target = gpu.target(w, h);
    let view = target.create_view(&wgpu::TextureViewDescriptor::default());
    if let Some(dir) = &out {
        std::fs::create_dir_all(dir).map_err(|e| format!("{dir}: {e}"))?;
    }

    // one pass with every frame read back (and written when --out is given), timed step by step
    let mut rows = vec![];
    let mut no_glyph = String::new();
    let mut hashes = vec![];
    let mut work = vec![];
    if observe {
        if let Some(percent) = ax_layout {
            gpu.set_ax_layout(percent)?;
        }
        gpu.set_layer_batching(!no_layer_batching);
        gpu.observe(true);
    }
    for line in &list {
        let a = Instant::now();
        let (prims, tally) = painter.paint(&line.frame);
        if observe && !prims.missing.is_empty() {
            return Err(format!(
                "frame {}: {} missing draws, cannot observe an incomplete frame",
                line.n,
                prims.missing.len()
            ));
        }
        for m in &prims.missing {
            eprintln!("moga-gpu: frame {}: not drawn: {m}", line.n);
        }
        if out.is_some() {
            prims
                .whole()
                .map_err(|e| format!("frame {}: {e}", line.n))?;
        }
        for ch in painter.no_glyph().chars() {
            if !no_glyph.contains(ch) {
                no_glyph.push(ch);
            }
        }
        let b = Instant::now();
        let drawn = gpu.whole(async |gpu| {
            gpu.draw(&prims, &view);
            check_frame(gpu, line.n)?;
            read_back(gpu, &target, w, h).map_err(|e| format!("frame {}: {e}", line.n))
        });
        let pixels =
            pollster::block_on(drawn).map_err(|e| lost_at(line.n, e, painter.media.as_ref()))?;
        let c = Instant::now();
        if observe {
            let snapshot = gpu
                .observation()
                .ok_or_else(|| format!("frame {}: missing GPU observation", line.n))?;
            work.push(serde_json::to_value(snapshot).map_err(|e| e.to_string())?);
        }
        if unexact {
            hashes.push(digest(&pixels));
        }
        if let Some(dir) = &out {
            write_png(&format!("{dir}/{:05}.png", line.n), w, h, &pixels, colour)?;
        }
        rows.push((
            line.n,
            (b - a).as_secs_f64() * 1e3,
            (c - b).as_secs_f64() * 1e3,
            tally,
        ));
    }

    if observe {
        gpu.observe(false);
    }
    if !no_glyph.is_empty() {
        // read by ops/engine-draw.ts (a still's noGlyph): keep its wording
        eprintln!("moga-gpu: no face has {no_glyph}: drawn as boxes");
        if !warned_fonts {
            eprintln!("warning [no-fonts] {} {FONT_HELP}", no_face(&no_glyph));
        }
    }
    say_pages();
    outside_done(&mut gpu)?;
    if unexact {
        unexact_check(&mut painter, &mut gpu, &target, &view, &list, &hashes, w, h)?;
    }

    // throughput: draw every frame again, waiting for the GPU once per frame but reading nothing back
    let mut timed_frames = 0usize;
    let mut thr = None;
    if repeat > 0 {
        let a = Instant::now();
        for _ in 0..repeat {
            for line in &list {
                let (prims, _) = painter.paint(&line.frame);
                gpu.draw(&prims, &view);
                check_frame(&gpu, line.n)?;
                gpu::wait(&gpu.device, &gpu.queue, wgpu::PollType::wait_indefinitely())
                    .map_err(|e| format!("frame {}: {e}", line.n))?;
                timed_frames += 1;
            }
        }
        thr = Some(timed_frames as f64 / a.elapsed().as_secs_f64());
    }

    let med = |mut v: Vec<f64>| {
        v.sort_by(f64::total_cmp);
        v[v.len() / 2]
    };
    let encode = med(rows.iter().map(|r| r.1).collect());
    let draw = med(rows.iter().map(|r| r.2).collect());
    if json {
        let mut frames: Vec<_> = rows.iter().map(|(n, e, d, t)| serde_json::json!({ "n": n, "encodeMs": e, "drawReadMs": d, "items": t.items, "glyphs": t.glyphs, "segments": t.segments })).collect();
        for (frame, snapshot) in frames.iter_mut().zip(work) {
            frame["work"] = snapshot;
        }
        let mut report = serde_json::json!({
            "adapter": { "name": info.name, "backend": format!("{:?}", info.backend), "type": format!("{:?}", info.device_type), "driver": info.driver },
            "size": [w, h], "compileMs": compile_ms, "sampleMs": sample_ms, "initMs": init_ms, "medianEncodeMs": encode, "medianDrawReadMs": draw, "framesPerSecond": thr,
        });
        report["frames"] = serde_json::Value::Array(frames);
        if let Some(percent) = ax_layout {
            report["axLayout"] = percent.into();
            report["axTimedFrames"] = timed_frames.into();
        }
        println!("{report}");
    } else {
        println!(
            "adapter: {} ({:?}, {:?})",
            info.name, info.backend, info.device_type
        );
        println!(
            "{} frames of {w}×{h}; device and pipelines ready in {init_ms:.0} ms",
            list.len()
        );
        println!("median per frame: encode {encode:.2} ms, draw + read back {draw:.2} ms");
        if let Some(fps) = thr {
            println!("throughput, no read back: {fps:.1} frames/s");
        }
    }
    Ok(())
}

/// Copies the texture to a buffer and waits for it: rows padded to 256 bytes, as wgpu needs them, then unpadded and
/// straight (not premultiplied). 8 bits a channel from an 8-bit target; 16 bits (big-endian, as a PNG holds them) from
/// an RGBA16F one.
fn read_back(gpu: &Renderer, texture: &wgpu::Texture, w: u32, h: u32) -> Result<Vec<u8>, String> {
    let wide = texture.format() == wgpu::TextureFormat::Rgba16Float;
    let row = w * if wide { 8 } else { 4 };
    let padded = row.div_ceil(256) * 256;
    let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("moga-gpu read back"),
        size: (padded * h) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut enc = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    enc.copy_texture_to_buffer(
        texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: None,
            },
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );
    gpu.queue.submit([enc.finish()]);
    let slice = buffer.slice(..);
    slice.map_async(wgpu::MapMode::Read, |_| {});
    gpu::wait(&gpu.device, &gpu.queue, wgpu::PollType::wait_indefinitely())?;
    let data = slice.get_mapped_range().map_err(|e| format!("map: {e}"))?;
    let mut out = Vec::with_capacity((row * h) as usize);
    for y in 0..h as usize {
        out.extend_from_slice(&data[y * padded as usize..y * padded as usize + row as usize]);
    }
    if wide {
        let mut wide = Vec::with_capacity(out.len());
        for px in out.chunks_exact(8) {
            let c = [0, 2, 4, 6].map(|i| f16(u16::from_le_bytes([px[i], px[i + 1]])));
            let a = c[3].clamp(0.0, 1.0);
            for (i, v) in c.iter().enumerate() {
                let v = if i == 3 || a <= 0.0 { *v } else { v / a };
                wide.extend(((v.clamp(0.0, 1.0) * 65535.0).round() as u16).to_be_bytes());
            }
        }
        return Ok(wide);
    }
    // the frame is premultiplied; a PNG is not
    for px in out.chunks_exact_mut(4) {
        let a = px[3] as u32;
        if a > 0 && a < 255 {
            for c in &mut px[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    Ok(out)
}

/// An IEEE half (RGBA16F's channel) as f32.
fn f16(h: u16) -> f32 {
    let sign = if h & 0x8000 != 0 { -1.0 } else { 1.0 };
    let e = ((h >> 10) & 0x1f) as i32;
    let m = (h & 0x3ff) as f32;
    sign * match e {
        0 => m * 2f32.powi(-24),
        31 => f32::INFINITY,
        _ => (1.0 + m / 1024.0) * 2f32.powi(e - 15),
    }
}

/// A PNG of the frame: 8-bit sRGB as before; in any other colour space 16-bit with a cICP chunk (PNG's third edition)
/// naming its primaries and transfer, as browsers and image viewers read it.
fn write_png(
    path: &str,
    w: u32,
    h: u32,
    rgba: &[u8],
    colour: moga_gpu::colour::Output,
) -> Result<(), String> {
    use moga_gpu::colour::Output;
    let file = std::fs::File::create(path).map_err(|e| format!("{path}: {e}"))?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(if colour == Output::Srgb {
        png::BitDepth::Eight
    } else {
        png::BitDepth::Sixteen
    });
    let mut writer = enc.write_header().map_err(|e| format!("{path}: {e}"))?;
    // ITU-T H.273's codes: primaries (1 BT.709, 12 P3-D65, 9 BT.2020), transfer (13 sRGB, 16 PQ, 18 HLG, 8 linear),
    // RGB, full range
    let cicp = match colour {
        Output::Srgb => None,
        Output::DisplayP3 => Some([12, 13, 0, 1]),
        Output::Pq => Some([9, 16, 0, 1]),
        Output::Hlg => Some([9, 18, 0, 1]),
        Output::ExtendedLinear => Some([1, 8, 0, 1]),
    };
    if let Some(c) = cicp {
        writer
            .write_chunk(png::chunk::ChunkType(*b"cICP"), &c)
            .map_err(|e| format!("{path}: {e}"))?;
    }
    writer
        .write_image_data(rgba)
        .map_err(|e| format!("{path}: {e}"))
}

/// `--segments`: a film written in parts, each whole on the disk before the next is begun, so an export that is cut off
/// keeps all but the last few minutes of its work (ops/export-run.ts joins them). Each is `<from>-<to>.<ext>`, `to` the
/// frame after its last, with what is known of it in `<from>-<to>.json`, written after it: where that is, the part is.
struct Segments {
    dir: std::path::PathBuf,
    /// how long a part is worked on before the next keyframe ends it
    each: Duration,
    /// what drew and encoded the first part ([`Self::made`]): every part's, or their pictures would differ
    made: Option<String>,
}

/// How long a part is worked on unless `--segment-seconds` says: what an export that is cut off has to do again.
const SEGMENT: Duration = Duration::from_secs(120);

impl Segments {
    /// The part being written. Its name is this process's own: one that was killed may still hold its own open.
    fn writing(&self, ext: &str) -> std::path::PathBuf {
        self.dir
            .join(format!("writing-{}.{ext}", std::process::id()))
    }

    /// Refuses an encoder or GPU that is not the one the parts before were made by.
    fn check(&mut self, made: String) -> Result<(), String> {
        match &self.made {
            Some(before) if *before != made => Err(format!(
                "segments made by another encoder: they are by {before}, and this one is {made}"
            )),
            _ => {
                self.made = Some(made);
                Ok(())
            }
        }
    }

    /// Puts the finished part of frames [from, to) in its place, on the disk with what is known of it before this returns.
    fn keep(
        &self,
        ext: &str,
        from: u64,
        to: u64,
        summary: &encode::Summary,
        light: Option<encode::light::Light>,
    ) -> Result<(), String> {
        let name = format!("{from:08}-{to:08}");
        let failed = |e: std::io::Error| format!("{}: {e}", self.dir.join(&name).display());
        let flushed = |f: &std::path::Path| {
            // open for writing: Windows flushes no other
            let file = std::fs::OpenOptions::new().write(true).open(f)?;
            file.sync_all()
        };
        let part = self.writing(ext);
        flushed(&part).map_err(failed)?;
        std::fs::rename(&part, self.dir.join(format!("{name}.{ext}"))).map_err(failed)?;
        let said = self.writing("json");
        let json = serde_json::json!({
            "from": from, "to": to, "bytes": summary.bytes, "made": self.made, "light": light,
        });
        std::fs::write(&said, json.to_string()).map_err(failed)?;
        flushed(&said).map_err(failed)?;
        std::fs::rename(&said, self.dir.join(format!("{name}.json"))).map_err(failed)?;
        // the names too, where a folder can be flushed
        #[cfg(unix)]
        std::fs::File::open(&self.dir)
            .and_then(|d| d.sync_all())
            .map_err(failed)?;
        eprintln!("moga-gpu: segment {from} {to}");
        Ok(())
    }
}

/// `--encode` and its settings: the frames drawn and handed to an encoder (moga_gpu::encode), timed.
#[derive(Default)]
struct Export {
    path: Option<String>,
    segments: Option<Segments>,
    segment_seconds: Option<f64>,
    segments_by: Option<String>,
    prefer: Option<String>,
    codec: Option<String>,
    rate: Option<encode::Rate>,
    keyframe: Option<f64>,
    fps: Option<f64>,
    size: Option<(u32, u32)>,
    ten_bit: bool,
    prioritize_speed: bool,
    threads: Option<u32>,
    alpha: bool,
    crop: Option<[u32; 4]>,
}

impl Export {
    /// Takes `a` (and its value) when it is one of export's arguments.
    fn arg(&mut self, a: &str, args: &mut impl Iterator<Item = String>) -> Result<bool, String> {
        let mut value = |name: &str| args.next().ok_or(format!("{name} needs a value"));
        let num = |v: String, name: &str| {
            v.parse::<f64>()
                .map_err(|_| format!("{name}: not a number"))
        };
        match a {
            "--encode" => self.path = Some(value(a)?),
            "--segments" => {
                let dir = value(a)?;
                self.path = Some(dir.clone());
                self.segments = Some(Segments {
                    dir: dir.into(),
                    each: SEGMENT,
                    made: None,
                });
            }
            "--segment-seconds" => self.segment_seconds = Some(num(value(a)?, a)?),
            "--segments-by" => self.segments_by = Some(value(a)?),
            "--encoder" => self.prefer = Some(value(a)?),
            "--codec" => self.codec = Some(value(a)?),
            "--crf" => self.rate = Some(encode::Rate::Crf(num(value(a)?, a)? as f32)),
            "--quality" => self.rate = Some(encode::Rate::Quality(num(value(a)?, a)? as f32)),
            "--bitrate" => self.rate = Some(encode::Rate::Bitrate(num(value(a)?, a)? as u32)),
            "--keyframe" => self.keyframe = Some(num(value(a)?, a)?),
            "--fps" => self.fps = Some(num(value(a)?, a)?),
            "--size" => {
                let v = value(a)?;
                let size = v
                    .split_once('x')
                    .and_then(|(w, h)| Some((w.parse::<u32>().ok()?, h.parse::<u32>().ok()?)))
                    .filter(|&(w, h)| w >= 2 && h >= 2 && w % 2 == 0 && h % 2 == 0)
                    .ok_or(format!(
                        "--size {v}: <width>x<height>, each even and at least 2"
                    ))?;
                self.size = Some(size);
            }
            "--alpha" => self.alpha = true,
            "--crop" => {
                let v = value(a)?;
                let part: Option<Vec<u32>> = v.split(',').map(|n| n.parse().ok()).collect();
                let part = part.and_then(|p| <[u32; 4]>::try_from(p).ok());
                self.crop = Some(part.ok_or(format!("--crop {v}: <x>,<y>,<width>,<height>"))?);
            }
            "--10bit" => self.ten_bit = true,
            "--prioritize-speed" => self.prioritize_speed = true,
            // a software encoder's threads: the export's share of the cores (ops/cores.ts)
            "--threads" => self.threads = Some(num(value(a)?, a)?.max(1.0) as u32),
            _ => return Ok(false),
        }
        Ok(true)
    }

    #[allow(clippy::too_many_arguments)]
    fn run(
        &mut self,
        path: &str,
        painter: &mut Painter,
        gpu: &mut Renderer,
        adapter: &wgpu::Adapter,
        film: &Film,
        w: u32,
        h: u32,
        json: bool,
    ) -> Result<(), String> {
        let (w, h) = self.size.unwrap_or((w, h));
        let mut s = encode::Settings::new(path, w, h, self.fps.unwrap_or(30.0));
        if let Some(c) = &self.codec {
            s.codec = encode::Codec::parse(c)?;
        }
        if let Some(r) = self.rate {
            s.rate = r;
        }
        if let Some(k) = self.keyframe {
            s.keyframe = k;
        }
        s.colour = gpu.output;
        s.encoded = painter.view.is_some();
        s.working = painter.working;
        s.ten_bit = self.ten_bit;
        s.prioritize_speed = self.prioritize_speed;
        s.threads = self.threads;
        s.alpha = self.alpha;
        s.crop = self.crop;
        let mut prefer = encode::Prefer::parse(self.prefer.as_deref().unwrap_or("auto"))?;
        let t0 = Instant::now();
        let ext = s.codec.ext();
        let gpu_name = adapter.get_info().name;
        let mut segments = self.segments.take();
        if let Some(parts) = &mut segments {
            if let Some(each) = self.segment_seconds {
                parts.each = Duration::try_from_secs_f64(each)
                    .map_err(|e| format!("--segment-seconds: {e}"))?;
            }
            parts.made = self.segments_by.take();
            s.path = parts.writing(ext);
            s.part = true;
        }
        let open = |gpu: &Renderer, segments: &mut Option<Segments>, prefer| {
            let backend = encode::open(adapter, &gpu.device, &gpu.queue, &s, prefer)?;
            let encoder = encode::Encoder::new(&gpu.device, backend, &s);
            if let Some(parts) = segments {
                parts.check(format!("{} on {gpu_name}", encoder.name()))?;
            }
            Ok::<_, String>(encoder)
        };
        // An earlier run's parts are by the encoder this one has to be too: software's go on in software, whatever room the
        // GPU has by now.
        let before = segments.as_ref().and_then(|parts| parts.made.as_deref());
        let resumed = before.is_some();
        if prefer == encode::Prefer::Auto
            && before.is_some_and(|made| made.contains(encode::SOFTWARE))
        {
            prefer = encode::Prefer::Ffmpeg;
        }
        let mut encoder = open(gpu, &mut segments, prefer)?;
        // every encoder's distance between keyframes: a part ends where the next keyframe would be
        let gop = ((s.fps * s.keyframe).round() as u64).max(1);
        let open_ms = t0.elapsed().as_secs_f64() * 1e3;
        let count = film.len();
        // the clips a frame half a second on shows, read ahead while these are drawn and encoded, so a cut to one
        // does not wait on a seek
        let lead = (s.fps * 0.5).round().max(1.0) as usize;
        let t1 = Instant::now();
        let mut first = None;
        let mut begun = Instant::now();
        // what the parts before this one came to
        let mut kept = Vec::<encode::Summary>::new();
        let mut brightest = None::<encode::light::Light>;
        let mut encoded = Vec::new();
        // asked for by ops/engine-run.ts: how far it is, on stderr, at most every PROGRESS
        let mut said = std::env::var_os("MOGA_PROGRESS").map(|_| Instant::now());
        // per frame, milliseconds: sampling and painting (with the wait for its clips' frames), then drawing
        let mut times = Vec::with_capacity(count);
        let mut from = 0;
        loop {
            let mut at = from;
            let to = encoder.stretch(gpu, from, |encoder, gpu, i| {
                at = i;
                let n = film.number(i);
                let base = *first.get_or_insert(n);
                let a = Instant::now();
                let mut prims = film.paint(i, painter, self.size);
                prims.whole().map_err(|e| format!("frame {n}: {e}"))?;
                if i + lead < count {
                    film.preroll(i + lead, lead as u64, painter);
                }
                let b = Instant::now();
                let mut working = gpu.draw_working(&prims);
                if let Some(why) = gpu.refused_frame()
                    && why.contains(gpu::NO_MEMORY)
                    && let Some(media) = painter.media.as_mut()
                {
                    // Once more with nothing kept from the frames before, and the clips decoded in main memory: a clip on the
                    // GPU's decoder holds near 300 MB there at 4K, and other programs take memory at any time.
                    drop(prims);
                    media.leave_gpu();
                    gpu::wait(
                        &gpu.device,
                        &gpu.queue,
                        wgpu::PollType::Wait {
                            submission_index: None,
                            timeout: Some(gpu::PATIENCE),
                        },
                    )?;
                    prims = film.paint(i, painter, self.size);
                    prims.whole().map_err(|e| format!("frame {n}: {e}"))?;
                    working = gpu.draw_working(&prims);
                }
                check_frame(gpu, n)?;
                times.push(((b - a).as_secs_f64() * 1e3, b.elapsed().as_secs_f64() * 1e3));
                encoder.frame(&gpu.device, &gpu.queue, &working, n - base)?;
                if let Some(at) = said.as_mut().filter(|at| at.elapsed() >= PROGRESS) {
                    eprintln!("moga-gpu: encoded {}", i + 1);
                    *at = Instant::now();
                }
                let part_ends = segments
                    .as_ref()
                    .is_some_and(|parts| begun.elapsed() >= parts.each)
                    && (n + 1 - base).is_multiple_of(gop);
                Ok(part_ends || i + 1 == count)
            });
            let part = match to {
                Ok(to) => {
                    encoded.append(&mut encoder.times);
                    at = to - 1;
                    encoder
                        .finish(&gpu.device, &gpu.queue)
                        .map(|made| (to, made))
                }
                Err(e) => Err(e),
            };
            let (to, (summary, light)) = match part {
                Ok(part) => part,
                // The GPU's encoder opens with its first frames, not when it is tried: other programs, or the film's own
                // pictures, may have its memory by then. The film is software's from its start, as when the trial fails.
                Err(e)
                    if e.contains(encode::ffmpeg::NOT_OPENED)
                        && prefer == encode::Prefer::Auto
                        && kept.is_empty()
                        && !resumed =>
                {
                    eprintln!("moga-gpu: {e}; encoding in software");
                    prefer = encode::Prefer::Ffmpeg;
                    if let Some(parts) = &mut segments {
                        parts.made = None;
                    }
                    encoder = open(gpu, &mut segments, prefer)?;
                    first = None;
                    begun = Instant::now();
                    continue;
                }
                Err(e) => return Err(lost_at(film.number(at), e, painter.media.as_ref())),
            };
            from = to;
            if let Some(parts) = &segments {
                let n = film.number(from - 1);
                parts.keep(ext, first.unwrap_or(n), n + 1, &summary, light)?;
            }
            brightest = encode::light::Light::brighter(brightest, light);
            kept.push(summary);
            if from == count {
                break;
            }
            // `segments` ended a part there
            encoder = open(gpu, &mut segments, prefer)?;
            first = None;
            begun = Instant::now();
        }
        // where an export's time goes, per stage: total, median and 95th percentile milliseconds a frame
        let stage = |v: Vec<f64>| {
            let total: f64 = v.iter().sum();
            let mut v = v;
            v.sort_by(f64::total_cmp);
            let at = |p: f64| {
                v.get(((v.len() as f64 - 1.0) * p).round() as usize)
                    .copied()
                    .unwrap_or(0.0)
            };
            serde_json::json!({ "totalMs": total, "medianMs": at(0.5), "p95Ms": at(0.95) })
        };
        let stages = serde_json::json!({
            "paint": stage(times.iter().map(|t| t.0).collect()),
            "draw": stage(times.iter().map(|t| t.1).collect()),
            "convert": stage(encoded.iter().map(|t| t.0).collect()),
            "submit": stage(encoded.iter().map(|t| t.1).collect()),
        });
        let summary = encode::Summary {
            encoder: kept.last().map_or(String::new(), |s| s.encoder.clone()),
            frames: kept.iter().map(|s| s.frames).sum(),
            bytes: kept.iter().map(|s| s.bytes).sum(),
        };
        let light = brightest;
        let secs = t1.elapsed().as_secs_f64();
        let fps = count as f64 / secs;
        if json {
            println!(
                "{}",
                serde_json::json!({ "path": path, "size": [w, h], "fps": s.fps, "openMs": open_ms, "seconds": secs, "framesPerSecond": fps, "summary": summary, "light": light, "stages": stages })
            );
        } else {
            println!(
                "{path}: {} frames of {w}×{h} with {} in {secs:.2} s ({fps:.1} frames/s, open {open_ms:.0} ms), {} bytes",
                summary.frames, summary.encoder, summary.bytes
            );
            if let Some(l) = light {
                println!(
                    "{path}: MaxCLL {} cd/m², MaxFALL {} cd/m²",
                    l.max_cll, l.max_fall
                );
            }
        }
        Ok(())
    }
}

fn digest(pixels: &[u8]) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    pixels.hash(&mut h);
    h.finish()
}

/// html/unexact (docs/decisions/html-pages.md, section 5): every frame drawn again in reverse order, each page going
/// back in its time, and compared with the frame drawn in order. A frame that differs names the pages it shows.
#[allow(clippy::too_many_arguments)]
fn unexact_check(
    painter: &mut Painter,
    gpu: &mut Renderer,
    target: &wgpu::Texture,
    view: &wgpu::TextureView,
    list: &[Line],
    first: &[u64],
    w: u32,
    h: u32,
) -> Result<(), String> {
    let mut differ = vec![];
    for (line, before) in list.iter().zip(first).rev() {
        let (prims, _) = painter.paint(&line.frame);
        gpu.draw(&prims, view);
        check_frame(gpu, line.n)?;
        let again = read_back(gpu, target, w, h).map_err(|e| format!("frame {}: {e}", line.n))?;
        if digest(&again) != *before {
            differ.push(line);
        }
    }
    outside_done(gpu)?;
    if let Some(o) = &gpu.outside {
        eprintln!(
            "moga-gpu: html: pages loaded again to go back in time: {}",
            o.reloads()
        );
        eprintln!("moga-gpu: html: browsers opened: {}", o.opened());
    }
    if differ.is_empty() {
        eprintln!(
            "moga-gpu: html/unexact: {} frames the same in either order",
            list.len()
        );
        return Ok(());
    }
    let mut lines = vec![];
    for line in differ.iter().rev() {
        let mut pages: Vec<&str> = line
            .frame
            .items
            .iter()
            .filter_map(|i| match i {
                moga_gpu::scene::Item::Outside { src, .. } => Some(src.as_str()),
                _ => None,
            })
            .collect();
        pages.dedup();
        lines.push(format!(
            "html/unexact: frame {} differs when drawn in another order (pages: {})",
            line.n,
            if pages.is_empty() {
                "none".into()
            } else {
                pages.join(", ")
            }
        ));
    }
    Err(lines.join("\n"))
}

/// Prints the renderer's notes, and fails when a page could not give a frame.
fn outside_done(gpu: &mut Renderer) -> Result<(), String> {
    for n in gpu.notes.drain(..) {
        eprintln!("moga-gpu: {n}");
    }
    check_pages(gpu)
}

/// An exact draw must fail before readback or encoding. Otherwise a failed page can
/// spend its full timeout again on every remaining frame and even print a success report.
fn check_pages(gpu: &Renderer) -> Result<(), String> {
    if gpu.outside_errors.is_empty() {
        return Ok(());
    }
    Err(gpu.outside_errors.join("\n"))
}

/// Err when frame `n`, just drawn, was not: it held more than the GPU draws in a frame, the GPU was lost, or a page
/// could not be given.
fn check_frame(gpu: &Renderer, n: u64) -> Result<(), String> {
    if let Some(why) = gpu.refused_frame() {
        return Err(format!("frame {n}: {why}"));
    }
    check_pages(gpu)
}

/// An error at frame `n` of the film. A GPU lost, or stopped again and again, is said with that frame: the encoder counts from the
/// export's first, and one it was still waiting for may be a few before. One without the video memory for the frame is
/// said with the files of `media` it shows.
fn lost_at(n: u64, e: String, media: Option<&moga_gpu::media::Media>) -> String {
    if e.contains(gpu::NO_MEMORY) {
        let shows = media.map_or(String::new(), |m| m.shows());
        return format!(
            "frame {n}: {}: {} for all it shows ({shows})",
            gpu::REFUSED,
            gpu::NO_MEMORY
        );
    }
    [gpu::LOST, gpu::STOPPED]
        .into_iter()
        .find(|why| e.contains(why))
        .map_or(e, |why| format!("frame {n}: {why}"))
}

/// One message of `--serve`: its JSON and the bytes beside it; None at the end of the input.
fn take(input: &mut impl std::io::Read) -> Result<Option<(Vec<u8>, Vec<u8>)>, String> {
    let mut part = |first: bool| -> Result<Option<Vec<u8>>, String> {
        let mut len = [0u8; 4];
        match input.read_exact(&mut len) {
            Ok(()) => {}
            Err(e) if first && e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
            Err(e) => return Err(format!("serve: {e}")),
        }
        let mut buf = vec![0u8; u32::from_le_bytes(len) as usize];
        input
            .read_exact(&mut buf)
            .map_err(|e| format!("serve: {e}"))?;
        Ok(Some(buf))
    };
    let Some(json) = part(true)? else {
        return Ok(None);
    };
    let bytes = part(false)?.unwrap_or_default();
    Ok(Some((json, bytes)))
}

fn put(
    out: &mut impl std::io::Write,
    json: &serde_json::Value,
    bytes: &[u8],
) -> Result<(), String> {
    let json = json.to_string();
    for part in [json.as_bytes(), bytes] {
        out.write_all(&(part.len() as u32).to_le_bytes())
            .and_then(|_| out.write_all(part))
            .map_err(|e| format!("serve: {e}"))?;
    }
    out.flush().map_err(|e| format!("serve: {e}"))
}

/// The GPU program of `--view`: a config's display and view, from the working space it names.
fn view_program(spec: &str) -> Result<moga_gpu::ocio::Program, String> {
    #[derive(serde::Deserialize)]
    struct View {
        config: String,
        from: String,
        display: String,
        view: String,
    }
    let v: View = serde_json::from_str(spec).map_err(|e| format!("--view: {e}"))?;
    let bundle = moga_gpu::ocio::Bundle::read(std::path::Path::new(&v.config))
        .map_err(|e| format!("--view: {e}"))?;
    let config = moga_gpu::ocio::Config::load(&bundle).map_err(|e| format!("--view: {e}"))?;
    let processor = config
        .view_processor(&v.from, &v.display, &v.view)
        .map_err(|e| format!("--view: {e}"))?;
    Ok(processor.program())
}

/// How long after its last answer an engine that waits keeps what it drew with: the stills of one sheet come closer.
const QUIET: std::time::Duration = std::time::Duration::from_secs(1);

/// The engine protocol on standard input and output (`--serve`), headless.
fn serve(device_fonts: bool, media: Option<String>) -> Result<(), String> {
    use moga_gpu::protocol::{self, Request, Session, Step};
    let (_, device, queue) = pollster::block_on(gpu::device(None))?;
    let _figure = moga_gpu::memory::video::watch(&device);
    let mut gpu = Renderer::new(device, queue);
    let mut session = Session::new(device_fonts);
    session.painter.draws_with(&gpu);
    // with --media, a project's: its pictures and clips found in its folder, and the faces a source loaded draws with
    // found as `--source` finds them (the stage's, the packs', the project's), each added the first time a source uses it
    let mut faces = vec![];
    if let Some(dir) = &media {
        session.painter.media = Some(moga_gpu::media::Media::new(
            moga_gpu::media::native(),
            dir.clone(),
        ));
        if let Some(runtime) = stage_runtime(Some(std::path::Path::new(dir))) {
            faces.extend(moga_gpu::fonts::stage_faces(&runtime)?);
            faces.extend(moga_gpu::fonts::library_faces(&runtime));
        }
        faces.extend(moga_gpu::fonts::project_faces(std::path::Path::new(dir)));
    }
    let mut added = vec![false; faces.len()];
    // an `<Html>` page is drawn from the frames the host hands in (`outside`)
    session.attach(&mut gpu);
    let mut convert = None;
    let (asks, asked) = std::sync::mpsc::channel();
    // sched: exempt it only waits on stdin and hands on what came
    std::thread::spawn(move || {
        let mut input = std::io::stdin().lock();
        loop {
            let ask = take(&mut input);
            let more = matches!(ask, Ok(Some(_)));
            if asks.send(ask).is_err() || !more {
                return;
            }
        }
    });
    let mut out = std::io::stdout().lock();
    loop {
        let ask = asked.recv_timeout(QUIET).or_else(|_| {
            // it is kept for the next still, which may be long in coming or never come: what the last one was drawn
            // from is the GPU's memory of every other MOGA process meanwhile
            if let Some(media) = &mut session.painter.media {
                media.let_go_of_all();
            }
            gpu.let_go_of_all();
            asked.recv()
        });
        let Some((json, bytes)) = ask.map_err(|e| format!("serve: {e}"))?? else {
            break;
        };
        let answered = serde_json::from_slice::<Request>(&json)
            .map_err(|e| format!("request: {e}"))
            .and_then(|req| {
                let load = matches!(req, Request::Load { .. });
                let mut step = session.answer(req, (!bytes.is_empty()).then_some(&bytes[..]))?;
                if load && let Step::Done(v) = &mut step {
                    v["memoryProtocol"] = 1.into();
                }
                if load && let Some(chars) = session.comp.as_ref().map(|c| c.chars()) {
                    for (f, added) in faces.iter().zip(added.iter_mut()) {
                        if !*added {
                            *added = moga_gpu::fonts::add_used(
                                &mut session.painter,
                                std::slice::from_ref(f),
                                &chars,
                            )? > 0;
                        }
                    }
                }
                session.leave(&mut gpu, &step);
                Ok(step)
            })
            .and_then(|step| match step {
                Step::Done(v) => Ok((v, vec![])),
                Step::Data(v, bytes) => Ok((v, bytes)),
                Step::Show(frame) => {
                    let (prims, tally) = session.painter.paint(&frame);
                    let target = gpu.target(prims.width.max(1), prims.height.max(1));
                    gpu.draw_target(
                        &prims,
                        &target.create_view(&wgpu::TextureViewDescriptor::default()),
                    );
                    if let Some(why) = gpu.refused_frame() {
                        return Err(why.to_owned());
                    }
                    Ok((session.drawn(tally), vec![]))
                }
                Step::Read(frame, width) => {
                    let (w, h, px) = pollster::block_on(protocol::read(
                        &mut session.painter,
                        &mut gpu,
                        &frame,
                        width,
                    ))?;
                    Ok((session.read_back(w, h), px))
                }
                Step::Planes(frame, size) => {
                    let (w, h, px) = pollster::block_on(protocol::planes(
                        &mut session.painter,
                        &mut gpu,
                        &mut convert,
                        &frame,
                        size,
                    ))?;
                    let mut v = session.read_back(w, h);
                    v["layout"] = session.layout().into();
                    Ok((v, px))
                }
            });
        match answered {
            Ok((v, px)) => put(&mut out, &v, &px)?,
            // a lost device draws nothing more, one that refused a frame may be out of memory, and one the system stops again
            // and again may go on so: this process ends and whoever asks next starts another
            Err(e)
                if [gpu::LOST, gpu::REFUSED, gpu::STOPPED]
                    .iter()
                    .any(|why| e.contains(why)) =>
            {
                put(
                    &mut out,
                    &serde_json::json!({ "error": e, "lost": true }),
                    &[],
                )?;
                return Err(e);
            }
            Err(e) => put(&mut out, &serde_json::json!({ "error": e }), &[])?,
        }
    }
    Ok(())
}

const NO_FONTS: &str = "No usable fonts. Text may be blank.";
const FONT_HELP: &str = "Use --device-fonts for installed fonts, provide --faces <file.json>, \
    or declare a project font in fonts/fonts.css under --media <project> and set Text font to its family.";

/// What a render says of characters no registered face has.
fn no_face(chars: &str) -> String {
    format!("No font draws \"{chars}\": those characters are left blank or drawn as boxes.")
}

/// How many frames `--check` lays out to find the characters no face has: enough to meet each text of a film whose
/// texts change over time, few enough that a check stays quick.
const CHECK_SAMPLES: i64 = 24;

/// The characters of a composition's texts that no face the painter has draws, over frames spread across it.
fn unfaced(painter: &mut Painter, comp: &format::Comp) -> String {
    let frames = comp.frames().max(1);
    let samples = frames.min(CHECK_SAMPLES);
    let mut out = String::new();
    for k in 0..samples {
        let n = k * (frames - 1) / (samples - 1).max(1);
        painter.paint(&comp.frame(comp.time_of(n)));
        for ch in painter.no_glyph().chars() {
            if !out.contains(ch) {
                out.push(ch);
            }
        }
    }
    out
}

fn first_text(nodes: &[format::Node]) -> Option<&str> {
    nodes.iter().find_map(|node| {
        if node.kind == format::Kind::Text {
            Some(node.id.as_str())
        } else {
            first_text(&node.children)
        }
    })
}

fn load_fonts(
    painter: &mut Painter,
    faces: Option<&str>,
    source: Option<&str>,
    project: &str,
    chars: Option<&str>,
) -> Result<(), String> {
    // a source finds the stage's faces itself (no faces list): runtime/ above the source or the working folder
    if faces.is_none()
        && let Some(chars) = chars
    {
        if let Some(runtime) = stage_runtime(source.map(std::path::Path::new)) {
            let mut all = moga_gpu::fonts::stage_faces(&runtime)?;
            all.extend(moga_gpu::fonts::library_faces(&runtime));
            moga_gpu::fonts::add_used(painter, &all, chars)?;
        }
        // the project's own fonts (its fonts/), the only ones besides the stage's a text draws with
        let faces = moga_gpu::fonts::project_faces(std::path::Path::new(project));
        moga_gpu::fonts::add_used(painter, &faces, chars)?;
    }
    if let Some(list) = faces {
        let text = std::fs::read_to_string(list).map_err(|e| format!("{list}: {e}"))?;
        let faces: Vec<Face> = serde_json::from_str(&text).map_err(|e| format!("{list}: {e}"))?;
        for f in &faces {
            let bytes = std::fs::read(&f.file).map_err(|e| format!("{}: {e}", f.file))?;
            painter.add_font(
                &bytes,
                FaceInfo {
                    family: Some(&f.family),
                    ranges: &f.ranges,
                    weight: f.weight,
                    italic: f.italic,
                },
            )?;
        }
    }

    Ok(())
}

/// The stage's runtime folder (the one with stage.html), whose faces a source draws with: above `start` (a source, a
/// project's folder), the working folder, or the binary's own.
fn stage_runtime(start: Option<&std::path::Path>) -> Option<std::path::PathBuf> {
    // MOGA says where its own is (ops/engine-render.ts `engineEnv`): in the app it is beside neither this binary nor
    // the source (#2724). Run by hand, it is looked for
    if let Some(told) = std::env::var_os("MOGA_RUNTIME") {
        return Some(told.into());
    }
    let start = start.and_then(|p| p.canonicalize().ok());
    let cwd = std::env::current_dir().ok();
    // then the checkout or app this binary is in: a source anywhere still draws with the faces MOGA carries
    let exe = std::env::current_exe()
        .ok()
        .and_then(|p| p.canonicalize().ok());
    start
        .iter()
        .flat_map(|p| p.ancestors())
        .chain(cwd.iter().flat_map(|p| p.ancestors()))
        .chain(exe.iter().flat_map(|p| p.ancestors()))
        .map(|d| d.join("runtime"))
        .find(|r| r.join("stage.html").exists())
}

/// `--pages <project>`: the desktop's page server. It draws the `<Html>` pages an engine that cannot run a browser
/// wants (its `pages`, engine/src/outside/handed.rs) with the CEF outside renderer, as moga-play's preview does
/// (`Mode::Preview`: every page asked, drawn together for the budget, then each taken as it is), and hands back the
/// frames that changed. One message in (`--serve`'s framing): `{ "pages": [Wanted…], "budget": ms }`; one out:
/// `{ "pages": [{ key, frame, width, height, offset, len }…], "errors": […], "copy_ms" }` with the frames' RGBA (sRGB,
/// straight alpha) one after another in its bytes. `frame` is the page's frame when it is the one wanted, -1 for an
/// older one a late page gave. With `"bake": true` each page is drawn as an export draws it and kept by
/// `--page-cache`, answered `{ "baked": [key…], "errors": […] }` with no bytes (runtime/engine-page-bake.ts).
///
/// With `"gone": [ms…]`, a film that plays asks for several frames of each page at once, one after another in `pages`,
/// each with how long from now its film frame is on screen ([`run_ahead`]). Every frame is answered as soon as it is
/// drawn, a message each, its pages naming their place in the ask (`at`), a message with none now and then while
/// there is nothing to tell; the last message says `"last": true`. Such an
/// ask ends early when another comes, or `{ "stop": true }`, which has no answer of its own.
///
/// The Studio's server runs it as a process of its own (server/pages.ts).
#[cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]
fn pages(
    project: &str,
    cache: Option<&str>,
    budget: u64,
    memory: Option<moga_gpu::memory::device::Device>,
) -> Result<(), String> {
    use moga_gpu::outside::handed::Wanted;
    use moga_gpu::outside::{Got, OutsideRenderer, Pixels, Target};
    #[derive(serde::Deserialize)]
    struct Ask {
        #[serde(default)]
        pages: Vec<Wanted>,
        #[serde(default)]
        budget: f64,
        /// pages baked ahead of being shown (runtime/engine-page-bake.ts): each drawn exactly, as an export draws
        /// it, and kept by `--page-cache`; nothing is sent back, and the preview's own pages are left as they are
        #[serde(default)]
        bake: bool,
        #[serde(default)]
        sequence: Option<bool>,
        /// several frames of each page, answered one by one: when each is no longer on screen, in ms from now
        gone: Option<Vec<f64>>,
        #[serde(default)]
        stop: bool,
        decimals: Option<Vec<Vec<String>>>,
        /// what the one page named draws in this part of it, in its own pixels: answered `{ "parts": […] }`, no picture
        parts: Option<[f64; 4]>,
    }
    use moga_gpu::outside::cef::{Cef, Shipped};
    let base = project.to_owned();
    let shipped = Shipped::with(stage_runtime(Some(std::path::Path::new(project))).as_deref())?;
    let mut counts = None;
    let mut cef: Box<dyn OutsideRenderer> = match cache {
        Some(dir) => {
            let cached = moga_gpu::outside::cache::Cached::new(
                move || Ok(Box::new(Cef::new(base, &shipped)?)),
                project,
                dir,
                budget,
            )?;
            counts = Some(cached.counts());
            Box::new(cached)
        }
        None => Box::new(Cef::new(base, &shipped)?),
    };
    let mut held: std::collections::HashMap<String, Held> = Default::default();
    let mut pace = Default::default();
    let mut out = std::io::stdout().lock();
    // read on a thread of its own, so an ask of many frames sees that another waits
    // sched: exempt it only waits on stdin and hands on what came
    let (asked, asks) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("moga-pages asks".into())
        .spawn(move || {
            let mut input = std::io::stdin().lock();
            loop {
                let one = take(&mut input).transpose();
                let Some(one) = one else { return };
                let failed = one.is_err();
                if asked.send(one).is_err() || failed {
                    return;
                }
            }
        })
        .map_err(|e| format!("pages: {e}"))?;
    let mut next = None;
    while let Some(message) = next.take().or_else(|| asks.recv().ok()) {
        let (json, _) = message?;
        let mut ask: Ask = serde_json::from_slice(&json).map_err(|e| format!("pages: {e}"))?;
        if ask.stop {
            continue;
        }
        if let (Some(area), Some(w)) = (ask.parts, ask.pages.first()) {
            let request = moga_gpu::outside::Request {
                mode: moga_gpu::outside::Mode::Export,
                ..page_request(w)
            };
            let mut left = || {
                use std::sync::mpsc::TryRecvError;
                match asks.try_recv() {
                    Ok(message) => next = Some(message),
                    Err(TryRecvError::Empty) => return false,
                    Err(TryRecvError::Disconnected) => {}
                }
                true
            };
            let said = (cef.parts(&request, area, &mut left))
                .and_then(|said| serde_json::from_str(&said).map_err(|e| e.to_string()))
                .unwrap_or_else(|e| serde_json::json!({ "error": e }));
            cef.end_frame();
            put(&mut out, &said, &[])?;
            continue;
        }
        if ask.bake {
            let (mut baked, mut errors) = (vec![], vec![]);
            let skipped = || counts.as_ref().map_or(0, |c| c.get().skipped);
            let before = skipped();
            for w in &ask.pages {
                let target = Target::Pixels(Pixels::new(w.width.max(1), w.height.max(1)));
                let request = moga_gpu::outside::Request {
                    mode: moga_gpu::outside::Mode::Export,
                    ..page_request(w)
                };
                match cef.frame(&request, &target) {
                    Ok(Got::Fresh) => match cef.live(&w.src) {
                        None => baked.push(w.key.clone()),
                        Some(what) => errors.push(serde_json::json!({
                            "key": w.key,
                            "error": format!("its frames are not kept: it {what}"),
                            "live": what,
                        })),
                    },
                    Ok(_) => errors.push(
                        serde_json::json!({ "key": w.key, "error": "not drawn at its frame" }),
                    ),
                    Err(e) => errors.push(serde_json::json!({ "key": w.key, "error": e })),
                }
            }
            // the frames drawn go to the cache's writer, and are baked only once on disk. Which one is not there is not
            // said, so none of this ask counts then (a bake asks for one at a time); a frame that did get there is
            // found when it is asked for again. Without a cache there is no disk to be on
            cef.end_frame();
            if counts.is_some() && (skipped() > before || !cef.saved()) {
                errors.extend(baked.drain(..).map(|key: String| {
                    serde_json::json!({ "key": key, "error": "drawn but not saved to disk" })
                }));
            }
            put(
                &mut out,
                &serde_json::json!({ "baked": baked, "errors": errors }),
                &[],
            )?;
            continue;
        }
        if let Some(persistent) = ask.sequence {
            if let Some(numbers) = ask.decimals {
                if numbers.len() != ask.pages.len()
                    || ask
                        .pages
                        .iter_mut()
                        .zip(numbers)
                        .any(|(p, n)| p.restore_decimals(&n).is_err())
                {
                    put(
                        &mut out,
                        &serde_json::json!({"error":"invalid page clock"}),
                        &[],
                    )?;
                    continue;
                }
            }
            cef.preview_cache(persistent);
        }
        held.retain(|k, _| ask.pages.iter().any(|w| &w.key == k));
        for w in &ask.pages {
            let size = (w.width.max(1), w.height.max(1));
            if (held.get(&w.key)).is_none_or(|p| p.pixels.size() != size) {
                held.insert(
                    w.key.clone(),
                    Held {
                        pixels: Pixels::new(size.0, size.1),
                        moved: false,
                    },
                );
            }
        }

        let budget = std::time::Duration::from_secs_f64(ask.budget.max(0.0) / 1000.0);
        if let Some(gone) = &ask.gone {
            let mut stopped = || {
                use std::sync::mpsc::TryRecvError;
                match asks.try_recv() {
                    Ok(message) => next = Some(message),
                    Err(TryRecvError::Empty) => return false,
                    Err(TryRecvError::Disconnected) => {}
                }
                true
            };
            run_ahead(
                cef.as_mut(),
                (&mut held, &mut pace),
                (&ask.pages, gone),
                budget,
                &mut stopped,
                &mut |pages, errors, bytes| {
                    put(
                        &mut out,
                        &serde_json::json!({ "pages": pages, "errors": errors }),
                        bytes,
                    )
                },
            )?;
            cef.end_frame();
            put(
                &mut out,
                &serde_json::json!({ "pages": [], "errors": [], "last": true, "browsers": cef.opened() }),
                &[],
            )?;
            continue;
        }

        for w in &ask.pages {
            let page = held.get_mut(&w.key).unwrap();
            let target = Target::Pixels(page.pixels.clone());
            // a picture that landed since the last ask is told of here, once: it is sent back below with those of the pump
            page.moved = matches!(cef.frame(&page_request(w), &target), Ok(Got::Behind));
        }
        cef.pump(budget, false);
        let (mut metas, mut errors, mut bytes) = (vec![], vec![], vec![]);
        let mut copy = std::time::Duration::ZERO;
        for w in &ask.pages {
            let page = held.get_mut(&w.key).unwrap();
            let target = Target::Pixels(page.pixels.clone());
            let got = cef.frame(&page_request(w), &target);
            let changed = match &got {
                Ok(Got::Fresh | Got::Behind) => true,
                Ok(Got::Stale) => page.moved,
                Err(e) => {
                    errors.push(serde_json::json!({ "key": w.key, "error": e }));
                    false
                }
            };
            // nothing new, or nothing at all yet: a picture never drawn is empty, and would show over the page's last one
            if !changed {
                continue;
            }
            let began = std::time::Instant::now();
            let offset = bytes.len();
            bytes.extend_from_slice(&page.pixels.rgba());
            copy += began.elapsed();
            let fresh = got == Ok(Got::Fresh);
            let version = cef.page_name(&target).filter(|_| fresh);
            metas.push(placed(
                w,
                (fresh, cef.live(&w.src)),
                version,
                offset,
                page.pixels.size(),
            ));
        }
        cef.end_frame();
        put(
            &mut out,
            &serde_json::json!({ "pages": metas, "errors": errors, "counts": counts.as_ref().map(|c|c.get()), "browsers": cef.opened(), "copy_ms": copy.as_secs_f64() * 1000.0 }),
            &bytes,
        )?;
    }
    // stdin closed: the Studio's server stops this page server (server/pages.ts). On Windows CEF's processes are
    // ended first, so they do not wait on this process's own end, which took seconds there (#1550); then it leaves
    // without shutting CEF down, whose processes are gone. This skips Drop, so the cache writer is
    // joined and the memory given back here.
    #[cfg(windows)]
    {
        moga_gpu::outside::cef::end_children();
        cef.finish_writes();
        drop(memory);
        std::process::exit(0)
    }
    #[cfg(not(windows))]
    {
        drop((held, cef));
        drop(memory);
        Ok(())
    }
}

/// A page's pixels, held from one ask to the next.
#[cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]
struct Held {
    pixels: moga_gpu::outside::Pixels,
    /// a picture came into `pixels` in this ask
    moved: bool,
}

/// What an answer of `--pages` says of one picture in its bytes, at `offset`.
#[cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]
fn placed(
    w: &moga_gpu::outside::handed::Wanted,
    (fresh, live): (bool, Option<String>),
    version: Option<&str>,
    offset: usize,
    (width, height): (u32, u32),
) -> serde_json::Value {
    serde_json::json!({
        "key": w.key,
        "frame": if fresh { w.frame } else { -1 },
        "version": version,
        "width": width,
        "height": height,
        "offset": offset,
        "len": width as usize * height as usize * 4,
        "live": live,
    })
}

/// Draws several frames of each page, those `pages` names, a page's in the order they are named, each until its time in
/// `gone` (ms from now). Pages go on side by side, each to its next frame once it has given one; what it gave is told
/// (`tell`) at once. A frame that would come when it is no longer on screen, going by how long the page took for the one
/// before (`pace`, by page, kept from one ask to the next), is passed over for a later one: a page slower than the film falls no further behind than one drawing. Ends
/// once every page is through, `budget` is spent or `stopped` says so; a page on its way then gives the picture it has.
#[cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]
fn run_ahead(
    cef: &mut dyn moga_gpu::outside::OutsideRenderer,
    (held, pace): (
        &mut std::collections::HashMap<String, Held>,
        &mut std::collections::HashMap<String, std::time::Duration>,
    ),
    (pages, gone): (&[moga_gpu::outside::handed::Wanted], &[f64]),
    budget: std::time::Duration,
    stopped: &mut dyn FnMut() -> bool,
    tell: &mut dyn FnMut(
        Vec<serde_json::Value>,
        Vec<serde_json::Value>,
        &[u8],
    ) -> Result<(), String>,
) -> Result<(), String> {
    use moga_gpu::outside::{Got, Target};
    use std::collections::VecDeque;
    use std::time::{Duration, Instant};
    /// How long CEF is pumped before a waiting ask is looked for again.
    const LOOK: Duration = Duration::from_millis(8);
    /// How long nothing is told at most. Whoever asked can only leave where something is told: a film that jumped has
    /// its next ask wait no longer than this.
    const QUIET: Duration = Duration::from_millis(16);
    /// One page: its frames to come, each the places of its placements in the ask.
    struct Runs<'a> {
        src: &'a str,
        steps: VecDeque<Vec<usize>>,
        /// when the frame at the front was begun
        since: Instant,
    }
    impl Runs<'_> {
        /// Passes over the frames that would come too late, `took` from `now` on, but for the last.
        fn pass_over(&mut self, now: Duration, took: Duration, gone: &[f64]) {
            let comes = (now + took).as_secs_f64() * 1000.0;
            let late = |step: &Vec<usize>| gone.get(step[0]).is_some_and(|&g| g < comes);
            while self.steps.len() > 1 && late(&self.steps[0]) {
                self.steps.pop_front();
            }
        }
    }
    let start = Instant::now();
    let mut runs: Vec<Runs> = vec![];
    for (i, w) in pages.iter().enumerate() {
        let run = match runs.iter().position(|r| r.src == w.src) {
            Some(at) => &mut runs[at],
            None => {
                runs.push(Runs {
                    src: &w.src,
                    steps: VecDeque::new(),
                    since: start,
                });
                runs.last_mut().unwrap()
            }
        };
        match run.steps.back_mut() {
            // its placements in one film frame
            Some(step) if step.iter().all(|&j| gone.get(j) == gone.get(i)) => step.push(i),
            _ => run.steps.push_back(vec![i]),
        }
    }
    for run in &mut runs {
        if let Some(&took) = pace.get(run.src) {
            run.pass_over(Duration::ZERO, took, gone);
        }
    }
    let mut told = start;
    loop {
        let over = start.elapsed() >= budget || stopped();
        let mut moved = false;
        for run in &mut runs {
            let Some(step) = run.steps.front() else {
                continue;
            };
            let mut got = vec![];
            for &i in step {
                let w = &pages[i];
                let page = held.get_mut(&w.key).ok_or("a page not held")?;
                let target = Target::Pixels(page.pixels.clone());
                let one = cef.frame(&page_request(w), &target);
                page.moved |= one == Ok(Got::Behind);
                got.push((i, target, one));
            }
            let done = got
                .iter()
                .all(|(_, _, g)| *g == Ok(Got::Fresh) || g.is_err());
            if !done && !over {
                continue;
            }
            let (mut metas, mut errors, mut bytes) = (vec![], vec![], vec![]);
            for (i, target, one) in got {
                let w = &pages[i];
                let page = held.get_mut(&w.key).ok_or("a page not held")?;
                let fresh = one == Ok(Got::Fresh);
                // an older picture is told of once, when there is no time left for the one asked for
                let shows = fresh || (one.is_ok() && page.moved);
                page.moved = false;
                if let Err(error) = one {
                    errors.push(serde_json::json!({ "key": w.key, "error": error, "at": i }));
                } else if shows {
                    let version = cef.page_name(&target).filter(|_| fresh);
                    let mut meta = placed(
                        w,
                        (fresh, cef.live(&w.src)),
                        version,
                        bytes.len(),
                        page.pixels.size(),
                    );
                    meta["at"] = i.into();
                    metas.push(meta);
                    bytes.extend_from_slice(&page.pixels.rgba());
                }
            }
            if !metas.is_empty() || !errors.is_empty() {
                tell(metas, errors, &bytes)?;
                told = Instant::now();
            }
            if done {
                moved = true;
                let now = Instant::now();
                let took = now - run.since;
                pace.insert(run.src.to_owned(), took);
                run.since = now;
                run.steps.pop_front();
                run.pass_over(now - start, took, gone);
            }
        }
        if over || runs.iter().all(|r| r.steps.is_empty()) {
            return Ok(());
        }
        if told.elapsed() >= QUIET {
            tell(vec![], vec![], &[])?;
            told = Instant::now();
        }
        // those that gave a frame are sent to their next before anything is waited for
        if !moved {
            cef.pump(LOOK.min(budget.saturating_sub(start.elapsed())), true);
        }
    }
}

#[cfg(not(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
)))]
fn pages(
    _project: &str,
    _cache: Option<&str>,
    _budget: u64,
    _memory: Option<moga_gpu::memory::device::Device>,
) -> Result<(), String> {
    Err("--pages needs a moga-gpu built with --features cef (macOS, Linux or Windows)".into())
}

/// A page `--pages` was asked for, as the outside renderer is asked: in preview, with no wait of its own.
#[cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]
fn page_request(w: &moga_gpu::outside::handed::Wanted) -> moga_gpu::outside::Request<'_> {
    w.preview_request()
}
