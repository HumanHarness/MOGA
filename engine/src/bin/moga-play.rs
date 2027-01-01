//! Plays a MOGA source in a window, straight to the screen: compiled and sampled in process, drawn with wgpu and
//! presented, nothing read back. What a frame really costs once there is no browser and no read back.
//!
//!   moga-play --source engine/fixture/source/poster.tsx [--seconds 10] [--vsync] [--no-device-fonts] [--hdr]
//!   moga-play --baked frames.txt --width 3840 --height 2160 --fps 30 [--report frames.jsonl] …
//!   moga-play --source engine/fixture/outside/pages.tsx --outside cef --vsync [--window-scale 1]
//!
//! Its pictures, clips and pages are looked for beside the source, or in `--media <folder>`: a project's own folder for
//! one of its compositions. A frame that cannot be drawn whole (a picture not found) ends the play with an error, as it
//! is neither kept nor what the film costs.
//!
//! `--real-time` plays as a track composition's preview does: a clip coming into view whose frame is not decoded yet
//! is not waited on, its track holding the picture it showed (media::Media::set_real_time). Without it the drawing
//! thread waits for it, as a layer composition's preview does.
//!
//! `--outside cef` (a build with `--features cef`, on macOS, Linux or Windows) draws `<Html>` pages with no baked frames live, through the
//! CEF outside renderer in its preview mode: each frame gives the film's pages, together, half the frame interval
//! (`Mode::Preview`); a page that is late or still loading keeps the picture it had (`Got::Stale`), so the player never
//! waits on one; one that is late but moving on shows the newest frame it finished (`Got::Behind`). The summary then
//! counts the film's frames shown, while due, with every page at its time (`pagesFresh`), and those only ever shown
//! with a page's picture from an earlier frame (`pagesStale`).
//!
//! `--baked` plays the Studio's baked preview frames (one `.rgba.z` file a line, in the film's order) as a clip filling
//! the frame, read ahead on several threads as a preview reads video (media::Pace::Live). `--report` writes a line a
//! frame drawn: the film frame due, the baked frame shown (an earlier one while reading catches up), sampling and
//! encoding time on the CPU, and the moving average of a frame's decode.
//!
//! `--frame-cache` keeps whole frames drawn in memory and draws them again from there, as the Studio's preview does
//! (moga_gpu::frame_cache): `plays` gives the frames a second of each play round the composition, `frameCache` its
//! hits and misses. Frames drawn from it are not counted in `videoFresh` and the counts after it. Each draw samples the
//! start of the film frame the clock is in, as the Studio's stage does, so a round draws the same frames as the last.
//!
//! `--hdr` presents the working colour space itself (engine/src/colour.rs Output::ExtendedLinear) on a 16-bit float
//! surface, which the system maps to the display: EDR in extended linear sRGB on macOS, scRGB on Windows, Vulkan's
//! extended linear sRGB elsewhere. Wide-gamut colours and HDR footage then show as they are, where the display can;
//! without it, or where the surface has no 16-bit float format, the window is 8-bit sRGB as before.
//!
//! Without `--vsync` it draws as fast as it can (presenting without waiting for the display), so the frame time is
//! the engine's. After `--seconds` it prints a JSON summary (frames, frame time median and 95th percentile, CPU time
//! per frame for sampling and encoding) and exits.
//!
//! With video clips the summary also counts the film's frames by how its clips kept to the clock, at the best draw
//! while each was due (`media::Media::timeliness`): every clip drawn at its own frame (`videoFresh`), one drawn from a
//! frame before it while its decoder catches up (`videoBehind`), or one not drawn yet in real time (`videoWaiting`).
//! `clipDraws` counts each clip at each draw the same three ways, so one track in a cut does not make every other
//! track's frames late (`clipFreshShare`). `memoryPeak` is the most bytes its clips held at once in the memory ledger,
//! against `memoryBudget` (`moga_gpu::memory`). `steadiness` gives the longest a clip in view held one picture and how far
//! the clips moved from one picture to the next, in source frames (`media::Steadiness`).

use std::sync::Arc;
use std::time::Instant;

use moga_gpu::Painter;
use moga_gpu::format::{self, Comp};
use moga_gpu::gpu::{self, Renderer};
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::window::{Window, WindowId};

struct Run {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    gpu: Renderer,
    /// what the system says of the GPU's memory, asked for as long as it draws there
    _figure: Arc<moga_gpu::memory::video::Ask>,
    adapter: String,
}

struct App {
    comp: Comp,
    /// the outside renderer, until the window's renderer takes it
    outside: Option<Box<dyn moga_gpu::outside::OutsideRenderer>>,
    /// the film's frames shown (each once, when first due): every page fresh, or a page kept from before
    pages_fresh: usize,
    pages_stale: usize,
    last_due: Option<usize>,
    due_fresh: bool,
    /// the film's frames by how its video clips kept to the clock at the best draw while each was due: every clip at
    /// its own frame, one drawn behind, one not drawn yet (`media::Timeliness`)
    video: [usize; 3],
    /// the film frame due at the last draw, and the best of its draws so far (0 fresh, 1 behind, 2 waiting)
    video_due: Option<(usize, usize)>,
    /// each clip at each draw, at its own frame, behind or waiting: one track in a cut does not count the others late,
    /// as `video` does (staggered cuts leave a track in a cut at nearly every frame)
    clip_draws: [u64; 3],
    /// whether each page of the frame due was fresh at some draw; and, by page, its frames fresh and stale
    due_pages: std::collections::BTreeMap<String, bool>,
    by_page: std::collections::BTreeMap<String, [usize; 2]>,
    page_reloads: Option<usize>,
    /// frames sampled but not drawn: the system gave no surface (the window hidden, the display asleep)
    unpresented: usize,
    /// the window's size against the composition's (0.5: a 4K one fits a screen)
    window_scale: f64,
    painter: Painter,
    seconds: f64,
    vsync: bool,
    hdr: bool,
    run: Option<Run>,
    start: Option<Instant>,
    /// the film's clock, looping over the composition from the first draw (on `epoch`), and its cue and read-ahead
    playback: moga_gpu::playback::Playback,
    epoch: Instant,
    last: Option<Instant>,
    frame_ms: Vec<f64>,
    cpu_ms: Vec<f64>,
    error: Option<String>,
    /// one JSON line a frame drawn, when asked for
    report: Option<std::io::BufWriter<std::fs::File>>,
    held: usize,
    /// whether the film shows any clip, so there is something to read ahead
    clips: bool,
    /// whole frames kept and drawn again from memory (`--frame-cache`)
    cache: Option<moga_gpu::frame_cache::FrameCache>,
    /// when each play round the composition started, and the frames drawn before it
    plays: Vec<(Instant, usize)>,
    /// drawn by `play_between_events` (macOS, with pages), not in the window's redraws
    between_events: bool,
}

impl ApplicationHandler for App {
    fn resumed(&mut self, el: &ActiveEventLoop) {
        if self.run.is_some() {
            return;
        }
        match self.open(el) {
            Ok(r) => self.run = Some(r),
            Err(e) => {
                self.error = Some(e);
                el.exit();
            }
        }
    }

    fn window_event(&mut self, el: &ActiveEventLoop, _: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => el.exit(),
            WindowEvent::Resized(size) => {
                if let Some(r) = &mut self.run {
                    r.config.width = size.width.max(1);
                    r.config.height = size.height.max(1);
                    r.surface.configure(&r.gpu.device, &r.config);
                }
            }
            // `play_between_events` draws
            WindowEvent::RedrawRequested if self.between_events => {}
            WindowEvent::RedrawRequested => {
                if !self.step() {
                    el.exit();
                    return;
                }
                if let Some(r) = &self.run {
                    r.window.request_redraw();
                }
            }
            _ => {}
        }
    }

    // CEF shuts down while the event loop still runs: after it, the system's callbacks would find no loop
    fn exiting(&mut self, _: &ActiveEventLoop) {
        if !self.between_events {
            self.close_pages();
        }
    }
}

/// Plays with pages on macOS: draws between winit's events, never in one. A draw with pages runs CEF's message pump
/// (`do_message_loop_work`), which also runs what winit has queued on this thread's run loop: the events that came while
/// it was in another one. winit ends the process when such an event reaches it inside an event, and the first draw
/// always met the events of the window being opened.
///
/// An event that comes in the middle of a draw finds no handler and is dropped, so the window's size is read before each.
#[cfg(target_os = "macos")]
fn play_between_events(mut el: EventLoop<()>, app: &mut App) {
    use winit::platform::pump_events::{EventLoopExtPumpEvents, PumpStatus};
    app.between_events = true;
    while let PumpStatus::Continue = el.pump_app_events(Some(std::time::Duration::ZERO), app) {
        app.fit();
        if !app.step() {
            break;
        }
    }
    app.close_pages();
}

/// Whether winit asks for a redraw only once the display has shown the frame before (Wayland's frame callback), so a
/// play keeps the display's time without the driver's waiting for it. NVIDIA's driver, waiting on Wayland, gives each
/// frame a time to be shown at, and GNOME now and then sleeps past that time, for up to 3 s, with nothing to wake it
/// (#3233). The Studio's surfaces are presented so too.
fn by_frame_callback(_el: &ActiveEventLoop) -> bool {
    #[cfg(target_os = "linux")]
    {
        winit::platform::wayland::ActiveEventLoopExtWayland::is_wayland(_el)
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}

impl App {
    /// Draws one frame: false when the play is over, its time up or a frame failed.
    fn step(&mut self) -> bool {
        if let Err(e) = self.draw() {
            self.error = Some(e);
            return false;
        }
        self.start
            .is_none_or(|s| s.elapsed().as_secs_f64() < self.seconds)
    }

    /// The surface at the window's size.
    #[cfg(target_os = "macos")]
    fn fit(&mut self) {
        if let Some(r) = &mut self.run {
            let size = r.window.inner_size();
            let (width, height) = (size.width.max(1), size.height.max(1));
            if (r.config.width, r.config.height) != (width, height) {
                (r.config.width, r.config.height) = (width, height);
                r.surface.configure(&r.gpu.device, &r.config);
            }
        }
    }

    fn close_pages(&mut self) {
        if let Some(r) = &mut self.run
            && let Some(o) = r.gpu.outside.take()
        {
            // CEF's shutdown pumps this thread's messages: a window asking to be painted would keep it there
            #[cfg(all(windows, feature = "cef"))]
            {
                r.window.set_visible(false);
                paint_guard::HELD.set(true);
            }
            self.page_reloads = Some(o.reloads());
        }
    }

    fn open(&mut self, el: &ActiveEventLoop) -> Result<Run, String> {
        // the composition at half size unless asked, so a 4K one fits a screen; the surface is drawn at the window's
        // pixels
        let attrs = Window::default_attributes()
            .with_title(format!("moga-play: {}", self.comp.id))
            .with_inner_size(LogicalSize::new(
                self.comp.width * self.window_scale,
                self.comp.height * self.window_scale,
            ));
        let window = Arc::new(el.create_window(attrs).map_err(|e| e.to_string())?);
        #[cfg(all(windows, feature = "cef"))]
        paint_guard::install(&window);
        let instance = gpu::instance();
        let surface = instance
            .create_surface(window.clone())
            .map_err(|e| e.to_string())?;
        let (adapter, device, queue) = pollster::block_on(gpu::device(Some(&surface)))?;
        let caps = surface.get_capabilities(&adapter);
        // with --hdr, a 16-bit float surface the system takes as extended linear sRGB; else a non-sRGB format: the
        // engine writes sRGB-encoded values itself
        let wide = self.hdr && caps.formats.contains(&wgpu::TextureFormat::Rgba16Float);
        let format = if wide {
            wgpu::TextureFormat::Rgba16Float
        } else {
            caps.formats
                .iter()
                .copied()
                .find(|f| !f.has_srgb_suffix())
                .unwrap_or(caps.formats[0])
        };
        let size = window.inner_size();
        let paced =
            by_frame_callback(el) && caps.present_modes.contains(&wgpu::PresentMode::Mailbox);
        let present_mode = if self.vsync && paced {
            // one redraw a frame callback, so nothing is there to do between two
            el.set_control_flow(ControlFlow::Wait);
            wgpu::PresentMode::Mailbox
        } else if self.vsync {
            wgpu::PresentMode::AutoVsync
        } else if caps.present_modes.contains(&wgpu::PresentMode::Immediate) {
            wgpu::PresentMode::Immediate
        } else {
            wgpu::PresentMode::AutoNoVsync
        };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            // with --hdr the system takes it as extended linear sRGB (on Metal, EDR)
            color_space: if wide {
                wgpu::SurfaceColorSpace::ExtendedSrgbLinear
            } else {
                wgpu::SurfaceColorSpace::Auto
            },
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode,
            desired_maximum_frame_latency: 2,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
        };
        surface.configure(&device, &config);
        let info = adapter.get_info();
        window.request_redraw();
        Ok(Run {
            window,
            surface,
            config,
            _figure: moga_gpu::memory::video::watch(&device),
            gpu: {
                let mut gpu = Renderer::with_output(device, queue, format);
                if wide {
                    gpu.output = moga_gpu::colour::Output::ExtendedLinear;
                }
                gpu.outside = self.outside.take();
                gpu
            },
            adapter: format!(
                "{} ({:?}, {:?}, {format:?})",
                info.name, info.backend, present_mode
            ),
        })
    }

    /// Counts the film frame last due as shown fresh or stale, as a whole and page by page.
    fn settle_due(&mut self) {
        settle(
            self.last_due,
            self.due_fresh,
            &self.due_pages,
            &mut self.pages_fresh,
            &mut self.pages_stale,
            &mut self.by_page,
        );
    }

    fn draw(&mut self) -> Result<(), String> {
        let Some(r) = &mut self.run else {
            return Ok(());
        };
        #[cfg(all(windows, feature = "cef"))]
        let _held = r.gpu.outside.is_some().then(paint_guard::Held::new);
        // before the clock starts, the clips of the first half second are opened and their first frames decoded, as a
        // player cues its playhead: the first frame and a cut soon after it then wait on nothing
        if self.clips {
            let until = Instant::now() + std::time::Duration::from_secs(2);
            if self.playback.cue(&mut self.painter, &self.comp, 0.0, until) == Some(false) {
                eprintln!("moga-play: the first half second was not decoded within 2 s");
            }
        }
        let now = Instant::now();
        self.start.get_or_insert(now);
        // Real time, looping over the composition.
        let at = self
            .playback
            .now(now - self.epoch, self.comp.duration, None);
        // whole film frames, as the Studio's stage draws them: the same frame each round, so a kept one is found
        let film = (at.t * self.comp.fps + 1e-6).floor();
        let t = film / self.comp.fps;
        if let Some(last) = self.last.replace(now) {
            self.frame_ms.push((now - last).as_secs_f64() * 1e3);
            if at.wrapped {
                self.plays.push((now, self.frame_ms.len()));
                if let Some(media) = &mut self.painter.media {
                    media.restart();
                }
            }
        }
        // a frame kept whole before is drawn from memory: found by its film frame (the window's size and the
        // composition never change here), nothing is sampled, hashed or painted for it
        let place = moga_gpu::frame_cache::Place {
            at: film as u64,
            film: film as i64,
        };
        if let Some(c) = &mut self.cache {
            c.give_way();
        }
        let by_place = self.cache.as_ref().is_some_and(|c| c.holds_place(place));
        let (frame, key) = if by_place {
            (None, None)
        } else {
            let painter = &mut self.painter;
            let mut frame = self.comp.frame_lay(t, &mut *painter);
            // drawn at the window's size: the composition scaled to fit
            let k =
                (r.config.width as f64 / frame.width).min(r.config.height as f64 / frame.height);
            frame.items.insert(
                0,
                moga_gpu::scene::Item::Push {
                    streak: None,
                    blur: 0.0,
                    matrix: [k, 0.0, 0.0, k, 0.0, 0.0],
                    opacity: 1.0,
                    clip: None,
                    corners: None,
                    grade: None,
                    filter: None,
                    blend: Default::default(),
                    blend_space: None,
                    mask: None,
                    warp: None,
                    displace: None,
                },
            );
            frame.items.push(moga_gpu::scene::Item::Pop);
            frame.width = r.config.width as f64;
            frame.height = r.config.height as f64;
            frame.shown_at(k, moga_gpu::scene::page_part(k));
            // playing: kept by place alone, nothing hashed (FrameCache::place_key)
            let key = self.cache.as_ref().map(|c| c.place_key(place));
            (Some(frame), key)
        };
        let cached = by_place
            || self
                .cache
                .as_ref()
                .zip(key)
                .is_some_and(|(c, k)| c.holds(k));
        self.painter.draws_with(&r.gpu);
        let prims = match &frame {
            Some(frame) if !cached => self.painter.paint(frame).0,
            _ => moga_gpu::Prims::default(),
        };
        // a clip whose first frame is still being decoded is late, and counted as that (`videoWaiting`)
        let gone = |what: &&String| !what.ends_with(moga_gpu::media::PENDING);
        if let Some(what) = prims.missing.iter().find(gone) {
            return Err(format!("not drawn as it is: {what}"));
        }
        // shown from the cache in real time: the clips still follow the clock (Painter::follow_clips)
        if cached && self.clips && self.painter.media.as_ref().is_some_and(|m| m.real_time()) {
            let sampled = match frame {
                Some(f) => f,
                None => self.comp.frame_lay(t, &mut self.painter),
            };
            self.painter.follow_clips(&sampled);
        }
        // A cold open and a seek can span more than one short shot. Keep sampling
        // the nearer cuts as well, so looking farther ahead never skips one.
        if self.clips && self.frame_ms.len() % 2 == 0 {
            self.playback.read_ahead(&mut self.painter, &self.comp, t);
        }
        let sample_ms = now.elapsed().as_secs_f64() * 1e3;
        self.cpu_ms.push(sample_ms);
        let due = film as usize;
        // a film frame counts as on time when, at some draw while it was due, every clip drawn showed its own frame
        if let Some(m) = self.painter.media.as_ref().filter(|_| !cached) {
            let got = m.timeliness();
            for (n, c) in self
                .clip_draws
                .iter_mut()
                .zip([got.exact, got.behind, got.waiting])
            {
                *n += u64::from(c);
            }
            if got.exact + got.behind + got.waiting > 0 {
                let class = if got.on_time() {
                    0
                } else if got.waiting == 0 {
                    1
                } else {
                    2
                };
                match &mut self.video_due {
                    Some((d, best)) if *d == due => *best = (*best).min(class),
                    v => {
                        if let Some((_, best)) = v.replace((due, class)) {
                            self.video[best] += 1;
                        }
                    }
                }
            }
        }
        let shown = self.painter.media.as_ref().and_then(|m| m.shown(BAKED));
        if shown.is_some_and(|s| s < due) {
            self.held += 1;
        }
        // the film's pages share half a frame interval: a page not drawn by then keeps its picture
        if !prims.outside.is_empty() {
            let interval = 1.0 / self.comp.fps.max(1.0);
            r.gpu.outside_mode = moga_gpu::outside::Mode::Preview {
                budget: std::time::Duration::from_secs_f64(
                    PAGE_SHARE * interval / prims.outside.len() as f64,
                ),
            };
        }
        let stale_before = r.gpu.outside_stale + r.gpu.outside_behind;
        let texture = match r.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                r.surface.configure(&r.gpu.device, &r.config);
                return Ok(());
            }
            _ => {
                self.unpresented += 1;
                // a lost device never gives a picture again
                moga_gpu::gpu::wait(&r.gpu.device, &r.gpu.queue, wgpu::PollType::Poll)?;
                return Ok(());
            }
        };
        let view = texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let encode = Instant::now();
        match (&mut self.cache, key) {
            (Some(cache), _) if by_place => {
                cache.show_place(&mut r.gpu, place, &view);
            }
            (Some(cache), Some(key)) if cached => {
                cache.show(&mut r.gpu, key, Some(place), &view);
            }
            (Some(cache), Some(key)) => {
                let whole = moga_gpu::frame_cache::painted_whole(&self.painter, &prims);
                cache.draw(&mut r.gpu, key, Some(place), &prims, whole, &view);
            }
            _ => r.gpu.draw(&prims, &view),
        }
        // too much for one of the GPU's tables: nothing was drawn, and a benchmark of it would time nothing
        if let Some(why) = r.gpu.refused_frame() {
            return Err(why.to_owned());
        }
        // a film frame counts as fresh when, at some draw while it was due, every page was at its time
        if !prims.outside.is_empty() {
            let fresh = r.gpu.outside_stale + r.gpu.outside_behind == stale_before;
            if self.last_due != Some(due) {
                settle(
                    self.last_due,
                    self.due_fresh,
                    &self.due_pages,
                    &mut self.pages_fresh,
                    &mut self.pages_stale,
                    &mut self.by_page,
                );
                self.last_due = Some(due);
                self.due_fresh = false;
                self.due_pages.clear();
            }
            self.due_fresh |= fresh;
            for (src, got) in &r.gpu.outside_got {
                *self.due_pages.entry(src.clone()).or_default() |=
                    *got == moga_gpu::outside::Got::Fresh;
            }
        }
        if let Some(out) = &mut self.report {
            use std::io::Write;
            let read = self.painter.media.as_ref().and_then(|m| m.read_ms(BAKED));
            let line = serde_json::json!({
                "frame": due,
                "shown": shown,
                "sampleMs": sample_ms,
                "encodeMs": encode.elapsed().as_secs_f64() * 1e3,
                "readMs": read.map(|r| r.0),
            });
            writeln!(out, "{line}").map_err(|e| e.to_string())?;
        }
        r.window.pre_present_notify();
        r.gpu.queue.present(texture);
        Ok(())
    }
}

/// Frames a second in each play round the composition (`--seconds` longer than the composition plays it again): the
/// first plays everything live, the next draw what `--frame-cache` kept.
fn plays_fps(plays: &[(Instant, usize)], start: Option<Instant>, frames: usize) -> Vec<f64> {
    let Some(start) = start else {
        return vec![];
    };
    let mut bounds = vec![(start, 0)];
    bounds.extend_from_slice(plays);
    bounds.push((Instant::now(), frames));
    bounds
        .windows(2)
        .map(|w| (w[1].1 - w[0].1) as f64 / (w[1].0 - w[0].0).as_secs_f64().max(1e-9))
        .collect()
}

/// Counts a film frame that was due as shown fresh (every page at its time at some draw) or stale, and each page's.
fn settle(
    due: Option<usize>,
    fresh: bool,
    pages: &std::collections::BTreeMap<String, bool>,
    all: &mut usize,
    stale: &mut usize,
    by_page: &mut std::collections::BTreeMap<String, [usize; 2]>,
) {
    if due.is_none() {
        return;
    }
    if fresh {
        *all += 1;
    } else {
        *stale += 1;
    }
    for (src, f) in pages {
        by_page.entry(src.clone()).or_default()[!*f as usize] += 1;
    }
}

/// The window's paints while CEF pumps (Windows). A draw with pages runs CEF's message pump
/// (`do_message_loop_work`), which dispatches this thread's window messages too. Windows sends WM_PAINT for as long as
/// the window's area is invalid, and winit, busy in the draw, answers one by asking for another, so the pump never
/// returned: on the first draw, and whenever anything invalidated the window mid-play (another window over it, a
/// screenshot, a resize). While held, a WM_PAINT is marked done and not passed on: the frame is drawn by wgpu, and the
/// next draw is already asked for.
#[cfg(all(windows, feature = "cef"))]
mod paint_guard {
    use std::cell::Cell;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use winit::window::Window;

    const WM_PAINT: u32 = 0x000F;

    thread_local! {
        pub static HELD: Cell<bool> = const { Cell::new(false) };
    }

    /// Held for its life: a draw's.
    pub struct Held;

    impl Held {
        pub fn new() -> Self {
            HELD.set(true);
            Held
        }
    }

    impl Drop for Held {
        fn drop(&mut self) {
            HELD.set(false);
        }
    }

    unsafe extern "system" fn guard(
        hwnd: HWND,
        msg: u32,
        w: WPARAM,
        l: LPARAM,
        _: usize,
        _: usize,
    ) -> LRESULT {
        // SAFETY: called by Windows for this window, on its thread
        unsafe {
            if msg == WM_PAINT && HELD.get() {
                let _ = windows::Win32::Graphics::Gdi::ValidateRect(Some(hwnd), None);
                return LRESULT(0);
            }
            windows::Win32::UI::Shell::DefSubclassProc(hwnd, msg, w, l)
        }
    }

    pub fn install(window: &Window) {
        if let Ok(handle) = window.window_handle()
            && let RawWindowHandle::Win32(w) = handle.as_raw()
        {
            let hwnd = HWND(w.hwnd.get() as *mut core::ffi::c_void);
            // SAFETY: the window lives as long as the player; the guard holds no data
            unsafe {
                let _ = windows::Win32::UI::Shell::SetWindowSubclass(hwnd, Some(guard), 1, 0);
            }
        }
    }
}

/// The share of a frame interval the film's pages may take together, in a preview with `--outside cef`.
const PAGE_SHARE: f64 = 0.5;

/// The src the baked frames are drawn from.
const BAKED: &str = "baked:frames";

fn pct(v: &[f64], p: f64) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    let mut v = v.to_vec();
    v.sort_by(f64::total_cmp);
    v[((v.len() - 1) as f64 * p).round() as usize]
}

fn main() {
    // CEF starts its own processes as this executable again
    #[cfg(all(
        feature = "cef",
        any(target_os = "macos", target_os = "linux", windows)
    ))]
    {
        moga_gpu::outside::cef::prepare();
        if let Some(code) = moga_gpu::outside::cef::subprocess() {
            std::process::exit(code);
        }
    }
    if let Err(e) = run() {
        eprintln!("moga-play: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let (mut source, mut seconds, mut vsync, mut device_fonts) =
        (None::<String>, 10.0, false, true);
    let (mut hdr, mut real_time, mut frame_cache) = (false, false, false);
    let mut outside = None::<String>;
    let mut media_root = None::<String>;
    let mut window_scale = 0.5;
    let (mut baked, mut width, mut height, mut fps, mut report) =
        (None::<String>, 1920u32, 1080u32, 30.0f64, None::<String>);
    let num = |v: Option<String>, a: &str| {
        v.and_then(|v| v.parse::<f64>().ok())
            .ok_or_else(|| format!("{a} needs a number"))
    };
    while let Some(a) = args.next() {
        match a.as_str() {
            "--source" => source = args.next(),
            "--media" => media_root = args.next(),
            "--baked" => baked = args.next(),
            "--width" => width = num(args.next(), &a)? as u32,
            "--height" => height = num(args.next(), &a)? as u32,
            "--fps" => fps = num(args.next(), &a)?,
            "--report" => report = args.next(),
            "--seconds" => seconds = args.next().and_then(|v| v.parse().ok()).unwrap_or(10.0),
            "--vsync" => vsync = true,
            "--hdr" => hdr = true,
            "--real-time" => real_time = true,
            "--frame-cache" => frame_cache = true,
            "--outside" => outside = args.next(),
            "--window-scale" => window_scale = num(args.next(), &a)?,
            "--no-device-fonts" => device_fonts = false,
            _ => return Err(format!("unknown argument {a}")),
        }
    }
    // baked frames play as a source of one video filling the frame
    let frames = match &baked {
        Some(list) => {
            let text = std::fs::read_to_string(list).map_err(|e| format!("{list}: {e}"))?;
            let dir = std::path::Path::new(list)
                .parent()
                .unwrap_or(std::path::Path::new("."));
            let files: Vec<_> = text
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(|l| dir.join(l.trim()))
                .collect();
            if files.is_empty() {
                return Err(format!("{list} names no frames"));
            }
            Some(files)
        }
        None => None,
    };
    let source = match (&frames, source) {
        (Some(_), _) => "baked.tsx".to_owned(),
        (None, Some(s)) => format::entry_path(&s),
        (None, None) => {
            return Err("--source <file.tsx> or --baked <frames.txt> is required".into());
        }
    };
    let baked_source = frames.as_ref().map(|f| {
        format!(
            "export default (\n  <Composition id=\"baked\" width={{{width}}} height={{{height}}} fps={{{fps}}} duration={{{}}} background=\"#000\">\n    <Video id=\"frames\" src=\"{BAKED}\" x={{{}}} y={{{}}} w={{{width}}} h={{{height}}} />\n  </Composition>\n);\n",
            f.len() as f64 / fps,
            width as f64 / 2.0,
            height as f64 / 2.0
        )
    });
    let compiled = format::compile_files(&source, &|p| match &baked_source {
        Some(s) => (p == source).then(|| s.clone()),
        None => std::fs::read_to_string(p).ok(),
    });
    if compiled.errors() > 0 {
        println!(
            "{}",
            serde_json::to_string_pretty(&compiled).map_err(|e| e.to_string())?
        );
        std::process::exit(2);
    }
    let comp = compiled.comp.ok_or("nothing compiled")?;
    // a bare file name's folder is the working folder
    let media_root = media_root
        .or_else(|| {
            std::path::Path::new(&source)
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .map(|p| p.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| ".".into());
    // its frames are memory like any other MOGA process's: the others are told of them
    let _memory = moga_gpu::memory::device::Device::alone();
    let mut painter = Painter::new(device_fonts);
    // pictures and clips beside the source
    painter.media = Some(
        moga_gpu::media::Media::new(moga_gpu::media::native(), &media_root)
            // against the clock: a frame not decoded in time is skipped, the one before held
            .pace(moga_gpu::media::Pace::Live),
    );
    if let Some(m) = painter.media.as_mut() {
        m.set_real_time(real_time);
        m.measure_steadiness();
    }
    if let (Some(files), Some(m)) = (frames, painter.media.as_mut()) {
        m.insert_frames(
            BAKED,
            Arc::new(moga_gpu::media::baked::Baked::new(
                files, width, height, fps,
            )),
        );
    }
    let runtime = std::path::Path::new(&source)
        .canonicalize()
        .ok()
        .and_then(|p| {
            p.ancestors()
                .map(|d| d.join("runtime"))
                .find(|r| r.join("stage.html").exists())
        });
    #[cfg(all(
        feature = "cef",
        any(target_os = "macos", target_os = "linux", windows)
    ))]
    let shipped = moga_gpu::outside::cef::Shipped::with(runtime.as_deref())?;
    if let Some(runtime) = runtime {
        let mut faces = moga_gpu::fonts::stage_faces(&runtime)?;
        faces.extend(moga_gpu::fonts::library_faces(&runtime));
        moga_gpu::fonts::add_used(&mut painter, &faces, &comp.chars())?;
    }

    let outside: Option<Box<dyn moga_gpu::outside::OutsideRenderer>> = match outside.as_deref() {
        None => None,
        #[cfg(all(
            feature = "cef",
            any(target_os = "macos", target_os = "linux", windows)
        ))]
        Some("cef") => Some(Box::new(moga_gpu::outside::cef::Cef::new(
            std::path::Path::new(&media_root),
            &shipped,
        )?)),
        Some(other) => {
            return Err(format!(
                "--outside {other}: this moga-play has no such renderer (cef needs a build with --features cef, on macOS, Linux or Windows)"
            ));
        }
    };

    let el = EventLoop::new().map_err(|e| e.to_string())?;
    el.set_control_flow(ControlFlow::Poll);
    let mut app = App {
        clips: comp.has_clips(),
        comp,
        outside,
        pages_fresh: 0,
        pages_stale: 0,
        last_due: None,
        due_fresh: false,
        video: [0; 3],
        video_due: None,
        clip_draws: [0; 3],
        due_pages: Default::default(),
        by_page: Default::default(),
        page_reloads: None,
        unpresented: 0,
        window_scale,
        painter,
        seconds,
        vsync,
        hdr,
        run: None,
        start: None,
        playback: {
            let mut p = moga_gpu::playback::Playback::looping();
            p.set_playing(true);
            p
        },
        epoch: Instant::now(),
        last: None,
        frame_ms: vec![],
        cpu_ms: vec![],
        error: None,
        report: match &report {
            Some(p) => Some(std::io::BufWriter::new(
                std::fs::File::create(p).map_err(|e| format!("{p}: {e}"))?,
            )),
            None => None,
        },
        held: 0,
        cache: frame_cache
            .then(|| moga_gpu::frame_cache::FrameCache::new(moga_gpu::memory::Ledger::shared())),
        plays: vec![],
        between_events: false,
    };
    #[cfg(target_os = "macos")]
    if app.outside.is_some() {
        play_between_events(el, &mut app);
    } else {
        el.run_app(&mut app).map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    el.run_app(&mut app).map_err(|e| e.to_string())?;
    if let Some(e) = app.error {
        return Err(e);
    }
    app.settle_due();
    if let Some((_, best)) = app.video_due.take() {
        app.video[best] += 1;
    }
    app.last_due = None;
    let r = app.run.as_mut().ok_or("no window")?;
    let mut page_errors = std::mem::take(&mut r.gpu.outside_errors);
    let errors = page_errors.len();
    page_errors.dedup();
    page_errors.truncate(5);
    let seconds = app.start.map(|s| s.elapsed().as_secs_f64()).unwrap_or(1.0);
    let summary = serde_json::json!({
        "adapter": r.adapter,
        "size": [r.config.width, r.config.height],
        "frames": app.frame_ms.len(),
        "framesPerSecond": app.frame_ms.len() as f64 / app.start.map(|s| s.elapsed().as_secs_f64()).unwrap_or(1.0),
        "frameMsMedian": pct(&app.frame_ms, 0.5),
        "frameMsP95": pct(&app.frame_ms, 0.95),
        "cpuMsMedian": pct(&app.cpu_ms, 0.5),
        "cpuMsP95": pct(&app.cpu_ms, 0.95),
        "framesHeld": app.held,
        "readMs": app.painter.media.as_ref().and_then(|m| m.read_ms(BAKED)).map(|r| r.0),
        "readThreads": app.painter.media.as_ref().and_then(|m| m.read_ms(BAKED)).map(|r| r.1),
        "unpresented": app.unpresented,
        "videoFresh": app.video[0],
        "videoBehind": app.video[1],
        "videoWaiting": app.video[2],
        "videoFreshShare": app.video[0] as f64 / app.video.iter().sum::<usize>().max(1) as f64,
        "clipDraws": { "fresh": app.clip_draws[0], "behind": app.clip_draws[1], "waiting": app.clip_draws[2] },
        "clipFreshShare": app.clip_draws[0] as f64 / app.clip_draws.iter().sum::<u64>().max(1) as f64,
        "pagesFresh": app.pages_fresh,
        "pagesStale": app.pages_stale,
        "pageFramesPerSecond": app.pages_fresh as f64 / seconds,
        "pageRequests": { "fresh": r.gpu.outside_fresh, "behind": r.gpu.outside_behind, "stale": r.gpu.outside_stale, "errors": errors, "first": page_errors },
        "pageReloads": app.page_reloads,
        "memoryPeak": app.painter.media.as_ref().map(|m| m.ledger().peak()),
        "memoryBudget": app.painter.media.as_ref().map(|m| m.ledger().budget()),
        "steadiness": app.painter.media.as_ref().and_then(|m| m.steadiness()).map(|s| serde_json::json!({
            "longestHoldMs": s.longest_hold_ms,
            "moves": { "1": s.moves[0], "2": s.moves[1], "3": s.moves[2], "4-7": s.moves[3], "8+": s.moves[4] },
        })),
        "plays": plays_fps(&app.plays, app.start, app.frame_ms.len()),
        "frameCache": app.cache.as_ref().map(|c| {
            let s = c.stats();
            serde_json::json!({
                "hits": s.hits, "misses": s.misses, "kept": s.kept, "evicted": s.evicted,
                "frames": s.frames, "bytes": s.bytes,
                "hitShare": s.hits as f64 / (s.hits + s.misses).max(1) as f64,
            })
        }),
        "byPage": app.by_page.iter().map(|(k, v)| (k.clone(), serde_json::json!({ "fresh": v[0], "stale": v[1] }))).collect::<serde_json::Map<_, _>>(),
    });
    println!("{summary}");
    Ok(())
}
