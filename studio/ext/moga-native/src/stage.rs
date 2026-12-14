//! The preview drawn natively by MOGA's engine (#1499, prototype): a GPU view (`moga/stage`, nsh-gpu) whose renderer
//! compiles the composition's engine source and draws it with the engine's `Renderer` on the Studio's own wgpu device,
//! straight into the view's frame (an IOSurface on macOS, shown by the window server without a copy). It replaces the
//! engine page in a web view (`runtime/engine-stage.html`, the engine as Wasm over WebGPU); the Studio speaks to it
//! with props, and it answers with events (`studio/features/native-stage.tsx`).
//!
//! Props: `load`, the Studio's load (its number, a space, then the URL of `/api/engine-source` for what is shown: its
//! answer names the files, the runtime folder whose faces the stage uses and the project folder clips are opened
//! from), each fetched and answered with `loaded` or `error`; `t`, the time shown while paused, in
//! seconds; `playing`; `request`, the Studio's frame request (studio/features/frame-owed.ts). Events: `loaded`
//! `{ width, height, fps, duration }` once a source is drawn, `error` `{ message }` when one cannot be, `shown`
//! `{ request, t }` once a frame is drawn for a request, `time` `{ t }` each film frame drawn while playing (at the
//! composition's rate, not the display's), and `ended`.
//!
//! A source is fetched and compiled, and its faces read, on a thread of its own, so the render thread keeps drawing
//! the frame before until it lands. The frame is drawn at the view's size in pixels, the composition fitted and
//! centred, as moga-play draws it into its window.

use std::sync::mpsc::{Receiver, TryRecvError, channel};
use std::time::Duration;

use moga_gpu::Painter;
use moga_gpu::format::{self, Comp};
use moga_gpu::gpu::Renderer;
use moga_gpu::scene::Item;
use nsh_core::JsonValue;
use nsh_gpu::{GpuContext, GpuFrame, GpuRenderer, wgpu};
use serde_json::json;

/// How far ahead clips are read while playing, as moga-play reads them (seconds).
const PREROLL: f64 = 0.5;

/// What `/api/engine-source` answers (server/http.ts).
#[derive(serde::Deserialize)]
struct Source {
    entry: Option<String>,
    #[serde(default)]
    files: std::collections::HashMap<String, String>,
    /// the server's runtime folder: the stage's faces (`stage.html`'s stylesheets) and the packs'
    runtime: Option<String>,
    /// the project's folder: its own faces, and the clips and pictures the composition names
    dir: Option<String>,
    skipped: Option<String>,
    error: Option<String>,
}

/// A source compiled, with the faces it may use and the folder its clips are opened from: what the loader thread
/// hands the render thread, which makes the painter (the engine's painter holds decoders, which stay on the thread
/// that opened them).
struct Compiled {
    comp: Comp,
    faces: Vec<moga_gpu::fonts::Face>,
    dir: String,
}

/// A source drawn: compiled, with the painter that holds its faces and opens its clips.
struct Loaded {
    comp: Comp,
    painter: Painter,
}

impl Compiled {
    /// The painter for it, on the render thread: its faces registered (only those its text uses) and its clips opened
    /// from the project's folder, against the clock.
    fn open(self) -> Result<Loaded, String> {
        // the page's faces, never the device's: what the stage, the web version and an export draw with
        let mut painter = Painter::new(false);
        painter.media = Some(
            moga_gpu::media::Media::new(moga_gpu::media::native(), self.dir)
                // a frame not decoded in time is skipped, the one before held
                .pace(moga_gpu::media::Pace::Live),
        );
        moga_gpu::fonts::add_used(&mut painter, &self.faces, &self.comp.chars())?;
        Ok(Loaded {
            comp: self.comp,
            painter,
        })
    }
}

/// Fetches and compiles `url`'s source and finds the faces it may use. Runs on a thread of its own.
fn load(url: &str) -> Result<Compiled, String> {
    let got: Source = ureq::get(url)
        .call()
        .map_err(|e| format!("engine source: {e}"))?
        .body_mut()
        .read_json()
        .map_err(|e| format!("engine source: {e}"))?;
    let entry = got.entry.ok_or_else(|| {
        got.skipped
            .or(got.error)
            .unwrap_or_else(|| "no engine source".into())
    })?;
    let files = got.files;
    let compiled = format::compile_files(&entry, &|p| files.get(p).cloned());
    let errors: Vec<String> = compiled
        .diagnostics
        .iter()
        .filter(|d| d.severity == format::Severity::Error)
        .map(|d| format!("{}:{} {}", d.line, d.column, d.message))
        .collect();
    if !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    let comp = compiled.comp.ok_or("nothing compiled")?;
    let dir = got.dir.unwrap_or_else(|| {
        std::path::Path::new(&entry)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|| ".".into())
    });
    let mut faces = vec![];
    if let Some(runtime) = &got.runtime {
        let runtime = std::path::Path::new(runtime);
        faces.extend(moga_gpu::fonts::stage_faces(runtime)?);
        faces.extend(moga_gpu::fonts::library_faces(runtime));
    }
    faces.extend(moga_gpu::fonts::project_faces(std::path::Path::new(&dir)));
    Ok(Compiled { comp, faces, dir })
}

/// The `moga/stage` renderer.
#[derive(Default)]
pub struct Stage {
    device: Option<(wgpu::Device, wgpu::Queue)>,
    /// the engine's renderer, made for the view's format the first time it draws (and again if that changes)
    gpu: Option<(wgpu::TextureFormat, Renderer)>,
    shown: Option<Loaded>,
    /// the load last taken (`load`)
    source: Option<String>,
    /// the source being fetched and compiled
    pending: Option<Receiver<Result<Compiled, String>>>,
    /// the time shown while paused, and where playing started from
    t: f64,
    playing: bool,
    /// when playing started, on the view's clock (`GpuFrame::time`): set by the first frame drawn playing
    started: Option<Duration>,
    /// whether the clips of the first half second were cued since the last load or play
    cued: bool,
    /// the Studio's newest frame request, answered with `shown` once a frame is drawn for it
    request: Option<i64>,
    /// the film frame last drawn while playing, at the view's size, with what it drew: a display frame that falls in
    /// the same film frame draws it again without sampling, painting or reading ahead, and sends no `time`
    last: Option<(i64, (u32, u32), moga_gpu::Prims)>,
}

// SAFETY: what is not `Send` in a `Stage` is the engine's painter (its clips' decoders) and renderer (its outside
// renderer), made by its first frames on the surface's render thread (`render`). NSH makes a renderer on that thread
// (`make_renderer` in nsh-engine's `gpu::apply`) and keeps it there until it drops it: no decoder or outside renderer
// leaves the thread that opened it.
unsafe impl Send for Stage {}

impl Stage {
    pub fn new() -> Self {
        Self::default()
    }

    fn fetch(&mut self, url: String) {
        let (tx, rx) = channel();
        let to = url.clone();
        let spawned = std::thread::Builder::new()
            .name("moga-stage-load".into())
            .spawn(move || {
                let _ = tx.send(load(&to));
            });
        self.pending = spawned.is_ok().then_some(rx);
    }

    /// The time to draw: the paused time, or where playing has got to on the view's clock.
    fn now(&mut self, clock: Duration, events: &mut Vec<(&'static str, JsonValue)>) -> f64 {
        let duration = self.shown.as_ref().map_or(0.0, |s| s.comp.duration);
        if !self.playing {
            return self.t.clamp(0.0, duration);
        }
        let started = *self.started.get_or_insert(clock);
        let t = self.t + (clock.saturating_sub(started)).as_secs_f64();
        if t >= duration {
            self.playing = false;
            self.started = None;
            self.t = duration;
            events.push(("ended", json!({})));
            return duration;
        }
        // the frame that holds t, drawn at its start as an export draws it
        let fps = self.shown.as_ref().map_or(30.0, |s| s.comp.fps).max(1.0);
        (t * fps).floor() / fps
    }
}

impl GpuRenderer for Stage {
    fn prepare(&mut self, cx: &GpuContext<'_>) {
        self.device = Some((cx.device().clone(), cx.queue().clone()));
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        match name {
            // every load is fetched and answered, the same source again too, as the engine page answers each: a load
            // left unanswered (a theme change of a TSX composition asks for the same URL) had the Studio's watchdog
            // remake the preview after 16 s
            "load" => match value.and_then(JsonValue::as_str) {
                Some(load) if self.source.as_deref() != Some(load) => {
                    let url = load.split_once(' ').map_or(load, |(_, url)| url);
                    self.fetch(url.to_owned());
                    self.source = Some(load.to_owned());
                }
                Some(_) => {}
                None => {
                    self.source = None;
                    self.pending = None;
                    self.shown = None;
                }
            },
            "t" => {
                self.t = value.and_then(JsonValue::as_f64).unwrap_or(0.0).max(0.0);
                self.started = None;
            }
            "request" => self.request = value.and_then(JsonValue::as_i64),
            "playing" => {
                let playing = value.and_then(JsonValue::as_bool).unwrap_or(false);
                if playing != self.playing {
                    self.playing = playing;
                    self.started = None;
                    self.cued = false;
                }
            }
            _ => {}
        }
    }

    fn animating(&self) -> bool {
        self.playing || self.pending.is_some()
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        let mut events: Vec<(&'static str, JsonValue)> = vec![];
        if let Some(rx) = &self.pending {
            match rx.try_recv() {
                Ok(Ok(compiled)) => match compiled.open() {
                    Ok(loaded) => {
                        let c = &loaded.comp;
                        events.push((
                        "loaded",
                        json!({ "width": c.width, "height": c.height, "fps": c.fps, "duration": c.duration }),
                    ));
                        self.shown = Some(loaded);
                        self.pending = None;
                        self.cued = false;
                    }
                    Err(message) => {
                        events.push(("error", json!({ "message": message })));
                        self.pending = None;
                    }
                },
                Ok(Err(message)) => {
                    events.push(("error", json!({ "message": message })));
                    self.pending = None;
                }
                Err(TryRecvError::Empty) => {}
                Err(TryRecvError::Disconnected) => self.pending = None,
            }
        }
        let t = self.now(frame.time(), &mut events);
        let (width, height, format) = (frame.width(), frame.height(), frame.format());
        let Some((device, queue)) = &self.device else {
            return;
        };
        if self.gpu.as_ref().is_none_or(|(f, _)| *f != format) {
            self.gpu = Some((
                format,
                Renderer::with_output(device.clone(), queue.clone(), format),
            ));
        }
        let gpu = &mut self.gpu.as_mut().expect("made above").1;
        let Some(shown) = &mut self.shown else {
            // nothing loaded yet: the view's background shows through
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
            for (name, data) in events {
                frame.emit(name, data);
            }
            return;
        };
        let Loaded { comp, painter } = shown;
        // nsh-gpu 0.9 asks an animating view for a frame on every display frame (144 a second on a 144 Hz display);
        // the film changes only at its own rate. A GpuWaker (NSH main) would ask only then.
        let film = (t * comp.fps.max(1.0)).round() as i64;
        if self.playing {
            if let Some((f, size, prims)) = &self.last
                && *f == film
                && *size == (width, height)
            {
                gpu.draw(prims, frame.target());
                for (name, data) in events {
                    frame.emit(name, data);
                }
                return;
            }
            events.push(("time", json!({ "t": t })));
        }
        // as a player cues its playhead: the clips of the next half second opened and their first frames decoded
        if !self.cued {
            self.cued = true;
            let until = std::time::Instant::now() + Duration::from_millis(500);
            painter.cue(t, PREROLL, until, |p, s| {
                comp.frame_with(s, &mut |item, span| p.laid(item, span, None))
            });
        }
        let mut drawn = comp.frame_with(t, &mut |item, span| painter.laid(item, span, None));
        // drawn at the view's size: the composition fitted and centred
        let (w, h) = (width as f64, height as f64);
        let k = (w / drawn.width).min(h / drawn.height);
        let (dx, dy) = ((w - drawn.width * k) / 2.0, (h - drawn.height * k) / 2.0);
        drawn.items.insert(
            0,
            Item::Push {
                streak: None,
                blur: 0.0,
                matrix: [k, 0.0, 0.0, k, dx, dy],
                opacity: 1.0,
                clip: None,
                corners: None,
                grade: None,
                filter: None,
                blend: Default::default(),
                mask: None,
                warp: None,
                displace: None,
            },
        );
        drawn.items.push(Item::Pop);
        drawn.width = w;
        drawn.height = h;
        let (prims, _) = painter.paint(&drawn);
        if self.playing {
            // read ahead: the cuts of the next half second, so a cut waits on nothing
            for step in 1..=moga_gpu::media::PREROLL_STEPS {
                let lead = PREROLL * step as f64;
                if t + lead >= comp.duration {
                    break;
                }
                let at = t + lead;
                let soon = comp.frame_with(at, &mut |item, span| painter.laid(item, span, None));
                painter.preroll_from(t, at, &soon, |p, s| {
                    comp.frame_with(s, &mut |item, span| p.laid(item, span, None))
                });
            }
        }
        // the engine submits its own work, before NSH submits the frame's encoder and shows the frame
        gpu.draw(&prims, frame.target());
        self.last = self.playing.then_some((film, (width, height), prims));
        if let Some(request) = self.request.take() {
            events.push(("shown", json!({ "request": request, "t": t })));
        }
        for (name, data) in events {
            frame.emit(name, data);
        }
    }
}
