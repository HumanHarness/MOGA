//! The outside renderer: an offscreen Chromium (CEF, the `cef` crate) per page. On macOS its frames reach wgpu as
//! IOSurfaces (CEF's shared textures), with no CPU copy of the picture. On Linux and Windows CEF paints in software, and
//! each frame's pixels are uploaded into a texture; on Linux headless, with no display or GPU.
//!
//! The page's clock is virtual: a shim, run in the page before its own scripts, makes requestAnimationFrame, timers,
//! `performance.now`, `Date` and `Math.random` follow frames the engine sets (`window.__moga.goto(n, fps)`): the page
//! steps from its frame to frame n by 1/fps, each step running what was due. Going back in time seeks a page that has
//! `window.seek`, and reloads any other and steps again. Frames come only when the engine sends a begin-frame (CEF's
//! external begin frames).
//!
//! A preview never waits on a page longer than its budget: a page still loading, or late, keeps the picture it had
//! ([`Got::Stale`]), and the frame its texture already holds is not asked for again.
//!
//! Each picture carries the frame it shows: 16 cells under the page (the viewport is [`MARKER`] CSS pixels taller
//! than the element) hold frame + 1 in binary. A paint is used only when its marker is the frame asked for, so a page
//! that is late, skips a frame or repeats one is seen: a preview keeps its texture ([`Got::Stale`]), an export is an
//! error.
//!
//! Pacing, measured on an M2 Pro (docs/decisions/gpu-engine.md#browser-content): a begin-frame sent less than about
//! 4 ms after the last paint is often dropped, so the renderer waits [`GAP`] after a paint and sends again when no
//! paint came within [`RESEND`].
//!
//! CEF runs in this process: [`subprocess`] must be the first thing `main` does, since CEF starts its GPU and renderer
//! processes as this executable again. On macOS the framework is found at `$MOGA_CEF_PATH`, `$CEF_PATH`, or the
//! CEF_PATH the engine was built with. On Linux libcef.so is linked, found next to the executable (cef-rs copies CEF's
//! runtime files to the target folder; the engine's build.rs adds that folder to the rpath), and so are its resources.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc as StdRc;
use std::time::{Duration, Instant};

use cef::rc::Rc;
use cef::*;
#[cfg(target_os = "macos")]
use objc2_metal::{
    MTLDevice, MTLPixelFormat, MTLStorageMode, MTLTextureDescriptor, MTLTextureType,
    MTLTextureUsage,
};

use super::{Got, Mode, OutsideRenderer, Request};

/// CSS pixels under the page that hold the frame marker.
pub const MARKER: u32 = 4;
/// The wait after a paint before the next begin-frame.
pub const GAP: Duration = Duration::from_millis(4);
/// How long a begin-frame may go unanswered before another is sent.
pub const RESEND: Duration = Duration::from_millis(20);
/// How long an export waits for one frame before it gives up.
pub const EXPORT_LIMIT: Duration = Duration::from_secs(30);

/// A marker a page shows when its `seek` or a `moga.onFrame` callback threw, or a promise of one was rejected.
pub const FAILED: u32 = 0xffff;
/// A marker a page shows when a frame's promises (`moga.onFrame`, a video seeking) did not settle in time.
pub const LATE: u32 = 0xfffe;
/// How long an export waits, once a page shows [`FAILED`] or [`LATE`], for the message that says why.
const SAID_LIMIT: Duration = Duration::from_secs(2);
/// How long an export waits for a frame's promises before the page shows [`LATE`].
pub const PROMISE_LIMIT: Duration = Duration::from_secs(20);

/// The virtual clock and `window.moga`, run in each page's main frame before its scripts
/// (docs/decisions/html-pages.md, sections 1 and 3).
pub const SHIM: &str = r#"(() => {
  if (window.__moga) return;
  const EPOCH = Date.UTC(2026, 0, 1);
  const FAILED = 0xffff, LATE = 0xfffe;
  let now = 0, frame = -1, target = -1, step = 1000 / 30, seed = 1, ready = false;
  let shown = 0, waiting = 0, state = null, dirty = false;
  Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const realRAF = window.requestAnimationFrame.bind(window);
  const realTimeout = window.setTimeout.bind(window);
  performance.now = () => now;
  const RealDate = Date;
  window.Date = class extends RealDate {
    constructor(...a) { a.length ? super(...a) : super(EPOCH + now); }
    static now() { return EPOCH + now; }
  };
  let queue = [], timers = [], nextId = 1;
  window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
  window.cancelAnimationFrame = () => {};
  const timer = (repeat) => (fn, ms, ...args) => {
    const id = nextId++;
    timers.push({ id, due: now + Math.max(0, +ms || 0), every: repeat ? Math.max(1, +ms || 0) : 0, fn, args });
    return id;
  };
  const clear = (id) => { timers = timers.filter((t) => t.id !== id); };
  window.setTimeout = timer(false); window.setInterval = timer(true);
  window.clearTimeout = clear; window.clearInterval = clear;
  const runTimers = () => {
    for (;;) {
      const due = timers.filter((t) => t.due <= now).sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (!due) return;
      if (due.every) due.due += due.every; else clear(due.id);
      if (typeof due.fn === 'function') due.fn(...due.args);
    }
  };
  // media follow the page's time only: nothing plays on its own (the renderer seeks each element every frame)
  HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  const still = (m) => { if (m instanceof HTMLMediaElement) { m.autoplay = false; if (!m.paused) m.pause(); } };
  document.addEventListener('play', (e) => still(e.target), true);
  new MutationObserver((rs) => {
    for (const r of rs) for (const n of r.addedNodes) {
      if (n.nodeType !== 1) continue;
      still(n);
      if (n.querySelectorAll) for (const m of n.querySelectorAll('video, audio')) still(m);
    }
  }).observe(document, { childList: true, subtree: true });
  const settle = () => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = now; } };
  const advance = () => {
    frame++;
    if (frame > 0) {
      now = frame * step;
      runTimers();
      const cbs = queue; queue = [];
      for (const cb of cbs) cb(now);
    }
    settle();
  };
  // what the page reads: its parameters, its time and a hook called once the frame is set
  const handlers = [];
  const moga = {
    params: {}, t: 0, frame: 0, fps: 30, duration: 0, mode: 'export',
    onFrame(cb) { if (typeof cb === 'function') handlers.push(cb); },
  };
  Object.defineProperty(window, 'moga', { value: moga, writable: false, configurable: false, enumerable: true });
  const fail = (what, e) => { console.error('moga: ' + what + ' failed: ' + (e && e.stack || e)); shown = FAILED; };
  const apply = (s) => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(s.css || {})) root.style.setProperty('--' + k, v);
    moga.params = s.params || {};
    moga.fps = 1000 / step;
    moga.duration = +s.duration || 0;
    moga.mode = s.mode === 'preview' ? 'preview' : 'export';
  };
  // each media element at the page's time: paused there, and loaded
  const media = () => {
    const t = now / 1000, out = [];
    for (const m of document.querySelectorAll('video, audio')) {
      if (!m.paused) m.pause();
      if (m.readyState >= 1 && Math.abs(m.currentTime - t) < 0.0005 && !m.seeking) {
        if (m.readyState < 2) out.push(new Promise((r) => m.addEventListener('loadeddata', r, { once: true })));
        continue;
      }
      out.push(new Promise((r, no) => {
        const go = () => {
          // a video's new picture reaches the page a little after `seeked`: wait for it to be presented (or, when the
          // seek stays on the picture already shown and none comes, a moment)
          let seeked = false, shown = m.tagName !== 'VIDEO' || !m.requestVideoFrameCallback;
          const fin = () => { if (seeked && shown) r(); };
          // a picture presented before the seek is done (one the page played to as it loaded) is not the one asked for
          const presented = (_, md) => {
            if (seeked && md.mediaTime <= t + 0.001) { shown = true; fin(); } else if (!shown) m.requestVideoFrameCallback(presented);
          };
          if (!shown) m.requestVideoFrameCallback(presented);
          m.addEventListener('seeked', () => {
            seeked = true;
            if (!shown) realTimeout(() => { shown = true; fin(); }, 300);
            fin();
          }, { once: true });
          m.addEventListener('error', () => no(new Error((m.currentSrc || 'a media element') + ' did not load')), { once: true });
          m.currentTime = Math.min(t, Number.isFinite(m.duration) ? m.duration : t);
        };
        if (m.readyState >= 1) go(); else m.addEventListener('loadedmetadata', go, { once: true });
      }));
    }
    return out;
  };
  // the frame asked for: the clock to it (stepped, or `seek` when the page has one), then its parameters and media,
  // then onFrame; the marker shows it only once everything it waits for has settled
  const reach = () => {
    if (state) { apply(state); }
    if (frame !== target) {
      if (typeof window.seek === 'function') {
        frame = target; now = frame * step; settle();
        try { window.seek(now / 1000); } catch (e) { fail('seek', e); return; }
      } else {
        while (frame < target) advance();
      }
    }
    moga.t = now / 1000; moga.frame = frame;
    const waits = media();
    for (const cb of handlers) {
      try {
        const r = cb(moga.t, moga.params);
        if (r && typeof r.then === 'function') waits.push(r);
      } catch (e) { fail('moga.onFrame', e); return; }
    }
    if (!waits.length) { shown = frame + 1; return; }
    const mine = ++waiting, at = frame;
    shown = 0;
    if (state && state.limit > 0) realTimeout(() => { if (waiting === mine) { waiting = 0; console.error('moga: frame ' + at + ': moga.onFrame or a video did not settle in ' + state.limit + ' ms'); shown = LATE; } }, state.limit);
    Promise.all(waits).then(() => { if (waiting === mine) { waiting = 0; shown = at + 1; unseen = true; } },
      (e) => { if (waiting === mine) { waiting = 0; fail('moga.onFrame', e); } });
  };
  // the marker lives in a closed shadow root under an element of its own, so the page's CSS cannot reach its cells
  let cells = null;
  const mark = (v) => {
    if (!cells) {
      if (!document.body) return;
      const host = document.createElement('moga-frame');
      host.style.cssText = 'all:initial!important;position:fixed!important;left:0!important;bottom:0!important;width:64px!important;height:4px!important;z-index:2147483647!important;display:block!important;pointer-events:none!important;margin:0!important;padding:0!important;transform:none!important;opacity:1!important;filter:none!important';
      const root = host.attachShadow({ mode: 'closed' });
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;width:64px;height:4px';
      cells = [];
      for (let i = 0; i < 16; i++) {
        const c = document.createElement('div');
        c.style.cssText = 'width:4px;height:4px;flex:none';
        row.appendChild(c); cells.push(c);
      }
      root.appendChild(row);
      document.documentElement.appendChild(host);
    }
    for (let i = 0; i < 16; i++) cells[i].style.background = (v >> (15 - i)) & 1 ? '#fff' : '#000';
  };
  window.__moga = {
    goto(n, fps, s) { if (fps > 0) step = 1000 / fps; target = n; state = s || null; dirty = true; if (shown === FAILED || shown === LATE) shown = 0; },
    frame: () => frame,
  };
  // a frame a promise finished is shown for one tick before a newer one starts, so a page slower than the frames asked
  // of it still shows each it finishes
  let unseen = false;
  const tick = () => {
    if (unseen) unseen = false;
    else if (ready && dirty && !waiting) { dirty = false; reach(); }
    mark(ready ? shown : 0);
    realRAF(tick);
  };
  realRAF(tick);
  document.fonts.ready.then(() => {
    ready = true;
    // the renderer goes back in time by seeking such a page, not reloading it
    if (typeof window.seek === 'function') console.debug('moga:seeks');
  });
})();"#;

/// Runs this process as one of CEF's own (GPU, renderer, utility) when it was started as one, and returns its exit
/// code: `main` exits with it. `None` in the engine's own process.
pub fn subprocess() -> Option<i32> {
    if !std::env::args().any(|a| a.starts_with("--type=")) {
        return None;
    }
    if let Err(e) = load() {
        eprintln!("moga-gpu (cef subprocess): {e}");
        return Some(1);
    }
    let args = cef::args::Args::new();
    let mut app = MogaApp::new(());
    Some(execute_process(
        Some(args.as_main_args()),
        Some(&mut app),
        std::ptr::null_mut(),
    ))
}

/// The framework folder: `$MOGA_CEF_PATH`, `$CEF_PATH` or the engine's build-time CEF_PATH, each a cef-rs layout
/// holding `Chromium Embedded Framework.framework`.
#[cfg(target_os = "macos")]
fn framework() -> Result<PathBuf, String> {
    let root = std::env::var("MOGA_CEF_PATH")
        .ok()
        .or_else(|| std::env::var("CEF_PATH").ok())
        .or_else(|| option_env!("CEF_PATH").map(String::from))
        .ok_or("no CEF: set CEF_PATH to its folder (engine/README.md)")?;
    let fw = Path::new(&root).join("Chromium Embedded Framework.framework");
    if fw.join("Chromium Embedded Framework").exists() {
        Ok(fw)
    } else {
        Err(format!("no CEF framework in {root}"))
    }
}

#[cfg(target_os = "macos")]
fn load() -> Result<PathBuf, String> {
    let fw = framework()?;
    let lib = std::ffi::CString::new(
        fw.join("Chromium Embedded Framework")
            .to_string_lossy()
            .as_bytes(),
    )
    .map_err(|e| e.to_string())?;
    // SAFETY: a NUL-terminated path that lives through the call
    if load_library(Some(unsafe { &*lib.as_ptr() })) != 1 {
        return Err(format!("CEF did not load from {}", fw.display()));
    }
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    Ok(fw)
}

/// The folder of CEF's runtime files (libcef.so or libcef.dll, its .pak resources, icudtl.dat, locales/):
/// `$MOGA_CEF_PATH`, `$CEF_PATH`, the executable's folder or its parent (a test's), or the engine's build-time
/// CEF_PATH. The library itself is linked: this only names where its resources are.
#[cfg(not(target_os = "macos"))]
fn load() -> Result<PathBuf, String> {
    const LIB: &str = if cfg!(windows) {
        "libcef.dll"
    } else {
        "libcef.so"
    };
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let near = exe.parent().map(Path::to_path_buf);
    let roots = [
        std::env::var("MOGA_CEF_PATH").ok().map(PathBuf::from),
        std::env::var("CEF_PATH").ok().map(PathBuf::from),
        near.clone(),
        near.as_deref()
            .and_then(Path::parent)
            .map(Path::to_path_buf),
        option_env!("CEF_PATH").map(PathBuf::from),
    ];
    let dir = roots
        .into_iter()
        .flatten()
        .find(|d| d.join(LIB).exists() && d.join("icudtl.dat").exists())
        .ok_or("no CEF runtime files next to the executable: build with --features cef (engine/README.md)")?;
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    Ok(dir)
}

wrap_render_process_handler! {
    struct ShimHandler { _x: (), }
    impl RenderProcessHandler {
        fn on_context_created(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, context: Option<&mut V8Context>) {
            let (Some(frame), Some(context)) = (frame, context) else { return };
            if frame.is_main() != 1 {
                return;
            }
            let (mut ret, mut exc) = (None, None);
            context.eval(Some(&SHIM.into()), Some(&"moga:clock".into()), 1, Some(&mut ret), Some(&mut exc));
        }
    }
}

wrap_app! {
    struct MogaApp { _x: (), }
    impl App {
        fn on_before_command_line_processing(&self, _process_type: Option<&CefStringUtf16>, line: Option<&mut CommandLine>) {
            let Some(line) = line else { return };
            // disable-threaded-animation: a CSS animation runs on the page's thread, where the clock shim pauses it at the
            // frame's time; on the compositor's thread it could still move between the pause and the paint (Linux,
            // under load: frame 0 of the fixture drew its spinner turned 3°)
            for s in ["no-startup-window", "noerrdialogs", "use-mock-keychain", "allow-file-access-from-files", "mute-audio", "hide-crash-restore-bubble", "disable-threaded-animation"] {
                line.append_switch(Some(&s.into()));
            }
            // Linux and Windows paint in software (on_paint), the same pixels each run; Linux with no display either,
            // on Chromium's headless platform
            #[cfg(not(target_os = "macos"))]
            for s in ["disable-gpu", "disable-gpu-compositing"] {
                line.append_switch(Some(&s.into()));
            }
            #[cfg(target_os = "linux")]
            {
                line.append_switch(Some(&"no-zygote".into()));
                line.append_switch_with_value(Some(&"ozone-platform".into()), Some(&"headless".into()));
            }
        }
        fn render_process_handler(&self) -> Option<RenderProcessHandler> {
            Some(ShimHandler::new(()))
        }
    }
}

/// A frame the engine waits for: the page's marker it must carry and where it goes.
struct Want {
    marker: u32,
    /// the earliest marker taken: `marker` in an export; in a preview, any frame newer than the texture holds, so a
    /// page that is late still moves on
    least: u32,
    device: wgpu::Device,
    queue: wgpu::Queue,
    target: wgpu::Texture,
}

/// What the browser's callbacks know of a page, by browser id.
#[derive(Default)]
struct PageState {
    css: [u32; 2],
    scale: f32,
    loaded: bool,
    failed: Option<String>,
    paints: u64,
    last_paint: Option<Instant>,
    /// the marker of the last paint (frame + 1; 0 before the clock runs)
    marker: u32,
    want: Option<Want>,
    done: bool,
    /// the last `moga:` message the page logged (why a frame failed)
    said: Option<String>,
    /// whether the page has `window.seek` (it says so once it is ready): it goes back in time without a reload
    seeks: bool,
    /// the marker of the picture last copied into the engine's texture
    got: u32,
}

thread_local! {
    static PAGES: RefCell<HashMap<i32, PageState>> = RefCell::new(HashMap::new());
    static BLIT: RefCell<Option<StdRc<Blit>>> = const { RefCell::new(None) };
}

/// The pass that copies a page's picture (BGRA, premultiplied) into the engine's texture (RGBA, straight), pixel for
/// pixel.
struct Blit {
    pipeline: wgpu::RenderPipeline,
}

impl Blit {
    fn new(device: &wgpu::Device) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu outside blit"),
            source: wgpu::ShaderSource::Wgsl(
                r#"
@group(0) @binding(0) var src: texture_2d<f32>;
struct Origin { at: vec2i, pad: vec2i };
@group(0) @binding(1) var<uniform> origin: Origin;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(uv * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let c = textureLoad(src, vec2i(p.xy) + origin.at, 0);
  if (c.a <= 0.0) { return vec4f(0.0); }
  return vec4f(c.rgb / c.a, c.a);
}"#
                .into(),
            ),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("moga-gpu outside blit"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs"),
                targets: &[Some(wgpu::TextureFormat::Rgba8Unorm.into())],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        Blit { pipeline }
    }
}

/// Copies a page's picture (`src`, BGRA premultiplied, the page at `origin`) into the want's texture, and waits for the
/// copy: the picture's memory is CEF's only until the paint callback returns.
fn copy_in(want: &Want, src: &wgpu::Texture, origin: [i32; 2]) {
    let blit = BLIT.with_borrow_mut(|b| {
        b.get_or_insert_with(|| StdRc::new(Blit::new(&want.device)))
            .clone()
    });
    let origin_buf = {
        use wgpu::util::DeviceExt;
        want.device
            .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: bytemuck::cast_slice(&[origin[0], origin[1], 0, 0]),
                usage: wgpu::BufferUsages::UNIFORM,
            })
    };
    let view = src.create_view(&Default::default());
    let group = want.device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &blit.pipeline.get_bind_group_layout(0),
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&view),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: origin_buf.as_entire_binding(),
            },
        ],
    });
    let target = want.target.create_view(&Default::default());
    let mut enc = want.device.create_command_encoder(&Default::default());
    {
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("moga-gpu outside blit"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &target,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&blit.pipeline);
        pass.set_bind_group(0, &group, &[]);
        pass.draw(0..3, 0..1);
    }
    let idx = want.queue.submit([enc.finish()]);
    let _ = want.device.poll(wgpu::PollType::Wait {
        submission_index: Some(idx),
        timeout: None,
    });
}

/// The frame marker under the page: frame + 1, read from the 16 cells' centres. `green(x, y)` is a pixel's green byte
/// in a picture of `w` × `h` with the page at `origin`.
fn marker_in(
    w: i32,
    h: i32,
    origin: [i32; 2],
    css_h: u32,
    scale: f32,
    green: impl Fn(usize, usize) -> u8,
) -> Option<u32> {
    let y = origin[1] + ((css_h as f32 + MARKER as f32 / 2.0) * scale) as i32;
    if y < 0 || y >= h {
        return None;
    }
    let mut m = 0u32;
    for i in 0..16 {
        let x = origin[0] + ((4 * i + 2) as f32 * scale) as i32;
        if x < 0 || x >= w {
            return None;
        }
        m = (m << 1) | (green(x as usize, y as usize) > 127) as u32;
    }
    Some(m)
}

/// The IOSurface as a wgpu texture on `device` (wgpu's Metal backend), as `crate::apple_surface` wraps a pixel buffer.
///
/// # Safety
/// `surface` must be a live IOSurface of `w` × `h` BGRA pixels for as long as the texture is used.
#[cfg(target_os = "macos")]
unsafe fn wrap(
    device: &wgpu::Device,
    surface: &objc2_io_surface::IOSurfaceRef,
    w: u32,
    h: u32,
) -> Option<wgpu::Texture> {
    unsafe {
        let hal = device.as_hal::<wgpu::hal::api::Metal>()?;
        let desc = MTLTextureDescriptor::texture2DDescriptorWithPixelFormat_width_height_mipmapped(
            MTLPixelFormat::BGRA8Unorm,
            w as usize,
            h as usize,
            false,
        );
        desc.setUsage(MTLTextureUsage::ShaderRead);
        desc.setStorageMode(MTLStorageMode::Shared);
        let mtl = hal
            .raw_device()
            .newTextureWithDescriptor_iosurface_plane(&desc, surface, 0)?;
        let raw = wgpu::hal::metal::Device::texture_from_raw(
            mtl,
            wgpu::TextureFormat::Bgra8Unorm,
            MTLTextureType::Type2D,
            1,
            1,
            wgpu::hal::CopyExtent {
                width: w,
                height: h,
                depth: 1,
            },
        );
        drop(hal);
        Some(device.create_texture_from_hal::<wgpu::hal::api::Metal>(
            raw,
            &wgpu::TextureDescriptor {
                label: Some("moga-gpu outside iosurface"),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Bgra8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
        ))
    }
}

/// The frame marker under the page, read from the IOSurface.
#[cfg(target_os = "macos")]
fn read_marker(
    surface: &objc2_io_surface::IOSurfaceRef,
    origin: [i32; 2],
    css_h: u32,
    scale: f32,
) -> Option<u32> {
    use objc2_io_surface::IOSurfaceLockOptions;
    // SAFETY: locked for reading around the reads, which marker_in keeps inside the surface's rows
    unsafe {
        if surface.lock(IOSurfaceLockOptions::ReadOnly, std::ptr::null_mut()) != 0 {
            return None;
        }
        let (w, h, row) = (
            surface.width() as i32,
            surface.height() as i32,
            surface.bytes_per_row(),
        );
        let base = surface.base_address().as_ptr() as *const u8;
        // BGRA: green is byte 1
        let m = marker_in(w, h, origin, css_h, scale, |x, y| {
            *base.add(y * row + x * 4 + 1)
        });
        surface.unlock(IOSurfaceLockOptions::ReadOnly, std::ptr::null_mut());
        m
    }
}

#[cfg(target_os = "macos")]
wrap_render_handler! {
    struct Paints { _x: (), }
    impl RenderHandler {
        fn view_rect(&self, browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            let (Some(b), Some(r)) = (browser, rect) else { return };
            let css = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| s.css)).unwrap_or([100, 100]);
            r.x = 0;
            r.y = 0;
            r.width = css[0] as _;
            r.height = (css[1] + MARKER) as _;
        }
        fn screen_info(&self, browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
            let (Some(b), Some(info)) = (browser, info) else { return 0 };
            info.device_scale_factor = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| s.scale)).unwrap_or(1.0);
            1
        }
        fn on_accelerated_paint(&self, browser: Option<&mut Browser>, kind: PaintElementType, _dirty: Option<&[Rect]>, info: Option<&AcceleratedPaintInfo>) {
            let (Some(b), Some(info)) = (browser, info) else { return };
            if kind != PaintElementType::default() || info.shared_texture_io_surface.is_null() {
                return;
            }
            // SAFETY: CEF keeps the surface alive for the callback, which is as long as it is used here
            let surface = unsafe { &*(info.shared_texture_io_surface as *const objc2_io_surface::IOSurfaceRef) };
            let id = b.identifier();
            PAGES.with_borrow_mut(|pages| {
                let Some(page) = pages.get_mut(&id) else { return };
                page.paints += 1;
                page.last_paint = Some(Instant::now());
                // a picture of the document a reload replaced (going back in time) can still come: its marker is not
                // the page's
                if !page.loaded {
                    return;
                }
                let vis = &info.extra.visible_rect;
                let origin = [vis.x, vis.y];
                let Some(marker) = read_marker(surface, origin, page.css[1], page.scale) else { return };
                page.marker = marker;
                let Some(want) = page.want.as_ref() else { return };
                if marker < want.least.max(1) || marker > want.marker {
                    return;
                }
                let (w, h) = (info.extra.coded_size.width as u32, info.extra.coded_size.height as u32);
                // SAFETY: the surface is live for this callback, and the texture is dropped before it returns
                let Some(src) = (unsafe { wrap(&want.device, surface, w, h) }) else { return };
                // CEF reuses the surface once this returns: copy_in waits for the copy
                copy_in(want, &src, origin);
                drop(src);
                page.want = None;
                page.got = marker;
                page.done = true;
            });
        }
    }
}

#[cfg(not(target_os = "macos"))]
wrap_render_handler! {
    struct Paints { _x: (), }
    impl RenderHandler {
        fn view_rect(&self, browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            let (Some(b), Some(r)) = (browser, rect) else { return };
            let css = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| s.css)).unwrap_or([100, 100]);
            r.x = 0;
            r.y = 0;
            r.width = css[0] as _;
            r.height = (css[1] + MARKER) as _;
        }
        fn screen_info(&self, browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
            let (Some(b), Some(info)) = (browser, info) else { return 0 };
            info.device_scale_factor = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| s.scale)).unwrap_or(1.0);
            1
        }
        fn on_paint(&self, browser: Option<&mut Browser>, kind: PaintElementType, _dirty: Option<&[Rect]>, buffer: *const u8, width: ::std::os::raw::c_int, height: ::std::os::raw::c_int) {
            let Some(b) = browser else { return };
            if kind != PaintElementType::default() || buffer.is_null() || width <= 0 || height <= 0 {
                return;
            }
            let (w, h) = (width as u32, height as u32);
            // SAFETY: CEF hands a w × h BGRA picture, rows packed, live for the callback
            let pixels = unsafe { std::slice::from_raw_parts(buffer, (w * h * 4) as usize) };
            let id = b.identifier();
            PAGES.with_borrow_mut(|pages| {
                let Some(page) = pages.get_mut(&id) else { return };
                page.paints += 1;
                page.last_paint = Some(Instant::now());
                // a picture of the document a reload replaced (going back in time) can still come: its marker is not
                // the page's
                if !page.loaded {
                    return;
                }
                // the picture is the whole view: the page at its top left
                let origin = [0, 0];
                let row = w as usize * 4;
                let Some(marker) = marker_in(w as i32, h as i32, origin, page.css[1], page.scale, |x, y| pixels[y * row + x * 4 + 1]) else { return };
                page.marker = marker;
                let Some(want) = page.want.as_ref() else { return };
                if marker < want.least.max(1) || marker > want.marker {
                    return;
                }
                let size = wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 };
                let src = want.device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("moga-gpu outside picture"),
                    size,
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: wgpu::TextureFormat::Bgra8Unorm,
                    usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                    view_formats: &[],
                });
                want.queue.write_texture(
                    src.as_image_copy(),
                    pixels,
                    wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * 4), rows_per_image: Some(h) },
                    size,
                );
                copy_in(want, &src, origin);
                page.want = None;
                page.got = marker;
                page.done = true;
            });
        }
    }
}

wrap_load_handler! {
    struct Loads { _x: (), }
    impl LoadHandler {
        fn on_load_end(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, _status: ::std::os::raw::c_int) {
            let (Some(b), Some(f)) = (browser, frame) else { return };
            if f.is_main() == 1 {
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.loaded = true; });
            }
        }
        fn on_load_error(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, _code: Errorcode, text: Option<&CefString>, url: Option<&CefString>) {
            let (Some(b), Some(f)) = (browser, frame) else { return };
            if f.is_main() == 1 {
                let why = format!("{} did not load: {}", url.map(|u| u.to_string()).unwrap_or_default(), text.map(|t| t.to_string()).unwrap_or_default());
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.failed = Some(why); });
            }
        }
    }
}

wrap_display_handler! {
    struct Says { _x: (), }
    impl DisplayHandler {
        fn on_console_message(&self, browser: Option<&mut Browser>, _level: LogSeverity, message: Option<&CefString>, _source: Option<&CefString>, _line: ::std::os::raw::c_int) -> ::std::os::raw::c_int {
            let (Some(b), Some(m)) = (browser, message) else { return 0 };
            let m = m.to_string();
            if m == "moga:seeks" {
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.seeks = true; });
                return 1;
            }
            if let Some(m) = m.strip_prefix("moga: ") {
                let m = m.lines().take(3).collect::<Vec<_>>().join(" | ");
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.said = Some(m); });
            }
            0
        }
    }
}

wrap_client! {
    struct PageClient { paints: RenderHandler, loads: LoadHandler, says: DisplayHandler, }
    impl Client {
        fn render_handler(&self) -> Option<RenderHandler> { Some(self.paints.clone()) }
        fn load_handler(&self) -> Option<LoadHandler> { Some(self.loads.clone()) }
        fn display_handler(&self) -> Option<DisplayHandler> { Some(self.says.clone()) }
    }
}

/// A file's URL. On Windows a canonical path is verbatim (`\\?\D:\…`): the prefix goes, its separators become `/`,
/// and the drive keeps its colon (`file:///D:/…`); CEF rejects the escaped form as an invalid URL.
fn file_url(path: &str) -> String {
    let bare = path.strip_prefix(r"\\?\").unwrap_or(path);
    // a Unix path may hold a backslash in a name: only a drive's path changes its separators
    let path = if bare.as_bytes().get(1) == Some(&b':') {
        bare.replace('\\', "/")
    } else {
        bare.to_owned()
    };
    let mut url = String::from("file://");
    if !path.starts_with('/') {
        url.push('/');
    }
    for b in path.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' | b':' => {
                url.push(b as char)
            }
            _ => url.push_str(&format!("%{b:02X}")),
        }
    }
    url
}

/// A page the renderer keeps open: its browser and the frame it shows.
struct Page {
    browser: Browser,
    id: i32,
    /// the frame its clock was last sent to (-1 before it runs)
    at: i64,
    /// the marker of the picture its texture holds (0: none yet)
    held: u32,
    /// a preview's last begin-frame: when, and the page's paints then
    begun: Option<(Instant, u64)>,
    /// the frame it was last asked for in ([`Cef::frames`])
    used: u64,
}

/// The CEF outside renderer: a browser per page (its source, size and scale), kept between frames.
pub struct Cef {
    base: PathBuf,
    cache: PathBuf,
    pages: HashMap<(String, [u32; 2], u32), Page>,
    reloads: usize,
    /// frames drawn so far ([`OutsideRenderer::end_frame`]): a page not asked for in [`IDLE_FRAMES`] of them is closed
    frames: u64,
}

/// How many frames a page may go unasked before its browser is closed. A film of many pages (kumomado-launch converted
/// with live components: 104) cannot keep a browser open for each: Chromium ran out of shared images.
const IDLE_FRAMES: u64 = 30;

impl Cef {
    /// Starts CEF in this process. `base` is the project's folder, which .html sources are found in. Once a process:
    /// CEF cannot start again after it has shut down.
    pub fn new(base: impl Into<PathBuf>) -> Result<Self, String> {
        static STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if STARTED.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return Err("CEF runs once a process".into());
        }
        let runtime = load()?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let cache = std::env::temp_dir().join(format!("moga-cef-{}", std::process::id()));
        let path = |p: &Path| CefString::from(p.to_string_lossy().as_ref());
        let settings = Settings {
            windowless_rendering_enabled: 1,
            external_message_pump: 1,
            no_sandbox: 1,
            browser_subprocess_path: path(&exe),
            root_cache_path: path(&cache),
            ..Default::default()
        };
        #[cfg(target_os = "macos")]
        let settings = Settings {
            framework_dir_path: path(&runtime),
            main_bundle_path: path(exe.parent().unwrap_or(Path::new("."))),
            ..settings
        };
        #[cfg(not(target_os = "macos"))]
        let settings = Settings {
            resources_dir_path: path(&runtime),
            locales_dir_path: path(&runtime.join("locales")),
            ..settings
        };
        let args = cef::args::Args::new();
        let mut app = MogaApp::new(());
        if initialize(
            Some(args.as_main_args()),
            Some(&settings),
            Some(&mut app),
            std::ptr::null_mut(),
        ) != 1
        {
            return Err("CEF did not start".into());
        }
        Ok(Cef {
            base: base.into(),
            cache,
            pages: HashMap::new(),
            reloads: 0,
            frames: 0,
        })
    }

    /// The URL of a page source: an http(s) URL as it is, a file of the project's folder (and only of it) as file://.
    fn url(&self, src: &str) -> Result<String, String> {
        if src.starts_with("http://") || src.starts_with("https://") {
            return Ok(src.into());
        }
        let base = self
            .base
            .canonicalize()
            .map_err(|e| format!("{}: {e}", self.base.display()))?;
        let file = base
            .join(src)
            .canonicalize()
            .map_err(|e| format!("{src}: {e}"))?;
        if !file.starts_with(&base) {
            return Err(format!("{src}: outside the project's folder"));
        }
        Ok(file_url(&file.to_string_lossy()))
    }

    fn open(
        &mut self,
        src: &str,
        css: [u32; 2],
        scale: f32,
    ) -> Result<(String, [u32; 2], u32), String> {
        let key = (src.to_string(), css, scale.to_bits());
        if self.pages.contains_key(&key) {
            return Ok(key);
        }
        let url = self.url(src)?;
        let info = WindowInfo {
            windowless_rendering_enabled: 1,
            // macOS: IOSurfaces; Linux and Windows: a software picture in on_paint
            shared_texture_enabled: cfg!(target_os = "macos") as _,
            external_begin_frame_enabled: 1,
            ..Default::default()
        };
        let settings = BrowserSettings {
            windowless_frame_rate: 60,
            // transparent where the page draws nothing
            background_color: 0,
            ..Default::default()
        };
        let mut client = PageClient::new(Paints::new(()), Loads::new(()), Says::new(()));
        // the page's size must be known before CEF first asks for it: held under a placeholder id until the
        // browser has one
        PAGES.with_borrow_mut(|p| {
            p.insert(
                0,
                PageState {
                    css,
                    scale,
                    ..Default::default()
                },
            )
        });
        let browser = browser_host_create_browser_sync(
            Some(&info),
            Some(&mut client),
            Some(&url.as_str().into()),
            Some(&settings),
            None,
            None,
        )
        .ok_or_else(|| format!("{src}: CEF made no browser"))?;
        let id = browser.identifier();
        PAGES.with_borrow_mut(|p| {
            let state = p.remove(&0).unwrap_or_default();
            p.insert(id, state);
        });
        if let Some(host) = browser.host() {
            host.was_resized();
        }
        self.pages.insert(
            key.clone(),
            Page {
                browser,
                id,
                at: -1,
                held: 0,
                begun: None,
                used: self.frames,
            },
        );
        Ok(key)
    }

    fn wait_loaded(id: i32, limit: Duration) -> Result<(), String> {
        let start = Instant::now();
        loop {
            let (loaded, failed) = PAGES.with_borrow(|p| {
                p.get(&id)
                    .map(|s| (s.loaded, s.failed.clone()))
                    .unwrap_or((false, None))
            });
            if let Some(why) = failed {
                return Err(why);
            }
            if loaded {
                return Ok(());
            }
            if start.elapsed() > limit {
                return Err("the page did not load".into());
            }
            do_message_loop_work();
        }
    }

    /// The marker of the picture a want copied in since it was set, if one came; the want is then spent.
    fn take_done(id: i32) -> Option<u32> {
        PAGES.with_borrow_mut(|p| {
            let s = p.get_mut(&id)?;
            if !s.done {
                return None;
            }
            s.done = false;
            Some(s.got)
        })
    }

    /// A preview's frame: begin-frames sent to the page until its picture of the frame comes or `budget` is spent,
    /// never waiting longer. A picture of an earlier frame than asked, newer than the texture's, is taken too, so a
    /// slow page still moves on; the want stays after a late return, and a picture that comes while other pages are
    /// drawn lands in the texture for the next frame.
    fn preview(
        page: &mut Page,
        host: &BrowserHost,
        marker: u32,
        start: Instant,
        budget: Duration,
        mut moved: bool,
    ) -> Got {
        let id = page.id;
        loop {
            if let Some(got) = Self::take_done(id) {
                moved |= got != page.held;
                page.held = got;
                if got == marker {
                    return Got::Fresh;
                }
                // still behind: wait for a newer one
                PAGES.with_borrow_mut(|p| {
                    if let Some(w) = p.get_mut(&id).and_then(|s| s.want.as_mut()) {
                        w.least = got + 1;
                    }
                });
            }
            let (last, seen, paints) = PAGES.with_borrow(|p| {
                p.get(&id)
                    .map(|s| (s.last_paint, s.marker, s.paints))
                    .unwrap_or((None, 0, 0))
            });
            if seen == FAILED || seen == LATE {
                break;
            }
            // a begin-frame too soon after the last paint is dropped; one with no paint after it is sent again
            let after_paint = last.is_none_or(|l| l.elapsed() >= GAP);
            let resend = match page.begun {
                Some((at, before)) => paints > before || at.elapsed() >= RESEND,
                None => true,
            };
            if after_paint && resend {
                host.send_external_begin_frame();
                page.begun = Some((Instant::now(), paints));
            }
            if start.elapsed() >= budget {
                break;
            }
            do_message_loop_work();
        }
        // a picture may have come in the last pump
        if let Some(got) = Self::take_done(id) {
            moved |= got != page.held;
            page.held = got;
            if got == marker {
                return Got::Fresh;
            }
        }
        if moved { Got::Behind } else { Got::Stale }
    }

    /// Pumps CEF for `d`.
    fn pump(d: Duration) {
        let start = Instant::now();
        while start.elapsed() < d {
            do_message_loop_work();
        }
    }
}

impl OutsideRenderer for Cef {
    fn frame(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        request: &Request,
        target: &wgpu::Texture,
    ) -> Result<Got, String> {
        let start = Instant::now();
        let fps = if request.fps > 0.0 { request.fps } else { 30.0 };
        let n = (request.t * fps + 1e-6).floor().max(0.0) as i64;
        let key = self.open(request.src, request.css, request.scale)?;
        let page = self.pages.get_mut(&key).unwrap();
        page.used = self.frames;
        let id = page.id;
        let preview = matches!(request.mode, Mode::Preview { .. });
        let marker = (n + 1) as u32;
        // a preview's want stays between frames: a picture that came while other pages were drawn is in the texture
        let mut moved = false;
        if preview {
            if let Some(got) = Self::take_done(id) {
                moved = got != page.held;
                page.held = got;
            }
            if page.held == marker {
                return Ok(Got::Fresh);
            }
        }
        // an earlier frame than the clock is at: a page with `seek` is seeked there, any other starts again
        if n < page.at {
            let seeks = PAGES.with_borrow_mut(|p| {
                let Some(s) = p.get_mut(&id) else {
                    return false;
                };
                s.marker = 0;
                if !s.seeks {
                    s.loaded = false;
                }
                s.seeks
            });
            if !seeks {
                page.browser.reload();
                self.reloads += 1;
            }
            page.at = -1;
            page.held = 0;
        }
        if preview {
            // a page still loading keeps what its texture has: the preview goes on without it
            let loaded = PAGES.with_borrow(|p| p.get(&id).map(|s| (s.loaded, s.failed.clone())));
            match loaded {
                Some((_, Some(why))) => return Err(why),
                Some((true, None)) => {}
                _ => return Ok(Got::Stale),
            }
        } else {
            Self::wait_loaded(id, Duration::from_secs(20))?;
        }
        let host = page.browser.host().ok_or("the page has no host")?;
        // the frame, and what the page reads at it (html-pages.md, section 3)
        let state = serde_json::json!({
            "t": request.t,
            "duration": request.duration,
            "mode": if matches!(request.mode, Mode::Preview { .. }) { "preview" } else { "export" },
            "params": request.params.iter().map(|(k, v)| (k.clone(), v.js())).collect::<serde_json::Map<_, _>>(),
            // the parameters as CSS variables, and the element's own size: the viewport is [`MARKER`] px taller, so a page
            // that must fill the element exactly sizes itself by these rather than by `100vh`
            "css": request.params.iter().map(|(k, v)| (k.clone(), serde_json::Value::String(v.css())))
                .chain([("moga-width", request.css[0]), ("moga-height", request.css[1])].map(|(k, v)| (k.to_owned(), serde_json::Value::String(format!("{v}px")))))
                .collect::<serde_json::Map<_, _>>(),
            "limit": if request.mode == Mode::Export { PROMISE_LIMIT.as_millis() as u64 } else { 0 },
        });
        // the same frame again changes nothing in the page: an export asks for a repaint; a preview whose page is still
        // working on it lets it finish (sending it again would start its onFrame again)
        let again = page.at == n;
        if let Some(frame) = page.browser.main_frame()
            && !(preview && again)
        {
            frame.execute_java_script(
                Some(
                    &format!("window.__moga && window.__moga.goto({n}, {fps}, {state})")
                        .as_str()
                        .into(),
                ),
                Some(&"".into()),
                0,
            );
        }
        page.at = n;
        let least = if preview { page.held + 1 } else { marker };
        PAGES.with_borrow_mut(|p| {
            if let Some(s) = p.get_mut(&id) {
                s.done = false;
                s.want = Some(Want {
                    marker,
                    least,
                    device: device.clone(),
                    queue: queue.clone(),
                    target: target.clone(),
                });
            }
        });
        if let Mode::Preview { budget } = request.mode {
            return Ok(Self::preview(page, &host, marker, start, budget, moved));
        }
        let result = loop {
            let (done, last, seen) = PAGES.with_borrow(|p| {
                p.get(&id)
                    .map(|s| (s.done, s.last_paint, s.marker))
                    .unwrap_or((false, None, 0))
            });
            if done {
                let got = PAGES.with_borrow(|p| p.get(&id).map(|s| s.got).unwrap_or(0));
                page.held = got;
                break Ok(if got == marker {
                    Got::Fresh
                } else {
                    Got::Behind
                });
            }
            if seen == FAILED || seen == LATE {
                // the page logs why before its marker shows it, but the log comes over its own channel and can land
                // after the paint: an export waits a moment for it
                let said_now = || PAGES.with_borrow(|p| p.get(&id).and_then(|s| s.said.clone()));
                let asked = Instant::now();
                while !preview && said_now().is_none() && asked.elapsed() < SAID_LIMIT {
                    do_message_loop_work();
                }
                let why = said_now().unwrap_or_else(|| {
                    if seen == LATE {
                        format!(
                            "moga.onFrame or a video did not settle in {} s",
                            PROMISE_LIMIT.as_secs()
                        )
                    } else {
                        "its seek or moga.onFrame failed".into()
                    }
                });
                if let Mode::Preview { .. } = request.mode {
                    break Ok(Got::Stale);
                }
                break Err(format!("frame {n}: {why}"));
            }
            // a preview may see a picture from before the page went back (or loaded again): it waits on
            if seen > marker && !preview {
                break Err(format!(
                    "the page went past frame {n} (it shows frame {})",
                    seen as i64 - 1
                ));
            }
            match request.mode {
                Mode::Preview { budget } if start.elapsed() > budget => break Ok(Got::Stale),
                Mode::Export if start.elapsed() > EXPORT_LIMIT => {
                    break Err(format!(
                        "the page did not reach frame {n} (it shows frame {})",
                        seen as i64 - 1
                    ));
                }
                _ => {}
            }
            // a begin-frame too soon after the last paint is dropped
            if let Some(last) = last {
                let since = last.elapsed();
                if since < GAP {
                    Self::pump(GAP - since);
                }
            }
            if again && !preview {
                host.invalidate(PaintElementType::default());
            }
            let before = PAGES.with_borrow(|p| p.get(&id).map(|s| s.paints).unwrap_or(0));
            host.send_external_begin_frame();
            let sent = Instant::now();
            while sent.elapsed() < RESEND {
                do_message_loop_work();
                let (paints, done) = PAGES
                    .with_borrow(|p| p.get(&id).map(|s| (s.paints, s.done)).unwrap_or((0, false)));
                if done || paints > before {
                    break;
                }
            }
        };
        PAGES.with_borrow_mut(|p| {
            if let Some(s) = p.get_mut(&id) {
                s.want = None;
            }
        });
        result
    }

    fn pump(&mut self, budget: Duration) {
        // one pass of CEF's work may wait on the display (about a refresh, under a window's event loop): pages are
        // pumped together, not each in turn
        let start = Instant::now();
        loop {
            do_message_loop_work();
            let mut waiting = false;
            for page in self.pages.values_mut() {
                let (pending, last, paints) = PAGES.with_borrow(|p| {
                    p.get(&page.id)
                        .map(|s| (s.want.is_some() && !s.done, s.last_paint, s.paints))
                        .unwrap_or((false, None, 0))
                });
                if !pending {
                    continue;
                }
                waiting = true;
                let after_paint = last.is_none_or(|l| l.elapsed() >= GAP);
                let resend = match page.begun {
                    Some((at, before)) => paints > before || at.elapsed() >= RESEND,
                    None => true,
                };
                if after_paint
                    && resend
                    && let Some(host) = page.browser.host()
                {
                    host.send_external_begin_frame();
                    page.begun = Some((Instant::now(), paints));
                }
            }
            if !waiting || start.elapsed() >= budget {
                return;
            }
        }
    }

    fn reloads(&self) -> usize {
        self.reloads
    }

    fn end_frame(&mut self) {
        self.frames += 1;
        let frames = self.frames;
        let idle: Vec<_> = self
            .pages
            .iter()
            .filter(|(_, p)| p.used + IDLE_FRAMES < frames)
            .map(|(k, _)| k.clone())
            .collect();
        for key in idle {
            if let Some(page) = self.pages.remove(&key) {
                if let Some(host) = page.browser.host() {
                    host.close_browser(1);
                }
                PAGES.with_borrow_mut(|p| p.remove(&page.id));
            }
        }
    }
}

impl Drop for Cef {
    fn drop(&mut self) {
        for page in self.pages.values() {
            if let Some(host) = page.browser.host() {
                host.close_browser(1);
            }
        }
        Self::pump(Duration::from_millis(100));
        self.pages.clear();
        PAGES.with_borrow_mut(|p| p.clear());
        BLIT.with_borrow_mut(|b| *b = None);
        shutdown();
        let _ = std::fs::remove_dir_all(&self.cache);
    }
}

#[cfg(test)]
mod tests {
    use super::file_url;

    #[test]
    fn a_file_url_is_absolute_on_unix_and_windows() {
        assert_eq!(file_url("/p/a b/page.html"), "file:///p/a%20b/page.html");
        assert_eq!(
            file_url(r"\\?\D:\code\p\page.html"),
            "file:///D:/code/p/page.html"
        );
        assert_eq!(file_url(r"D:\p\中.html"), "file:///D:/p/%E4%B8%AD.html");
        assert_eq!(file_url(r"/p/a\b.html"), "file:///p/a%5Cb.html");
    }
}
