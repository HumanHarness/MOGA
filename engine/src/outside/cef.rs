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
//! than the element) hold frame + 1 in binary in their green, and in their red the number of the ask (`Page::asks`)
//! it answers: the same frame asked for again with other parameters. A paint is used only when both are right, so a page
//! that is late, skips a frame or repeats one is seen: a preview keeps its texture ([`Got::Stale`]), an export is an
//! error.
//!
//! A page that loses its WebGL context, or whose own process ends, is loaded again and drawn anew at the frame asked
//! for; one that loses it again there failed ([`Loss`]). The cells' blue says whether a page has such a context: its
//! picture is taken only once the page, asked after it (`window.__moga.held`), still has it.
//!
//! Pacing, measured on an M2 Pro (docs/decisions/gpu-engine.md#browser-content): a begin-frame sent less than about
//! 4 ms after the last paint is often dropped, so the renderer waits [`GAP`] after a paint and sends again when no
//! paint came within [`RESEND`].
//!
//! CEF runs in this process: [`prepare`] and then [`subprocess`] must be the first things `main` does, since CEF starts its GPU and renderer
//! processes as this executable again. On macOS the framework is found at `$MOGA_CEF_PATH`, `$CEF_PATH`, or the
//! CEF_PATH the engine was built with. On Linux libcef.so is linked, found next to the executable (cef-rs copies CEF's
//! runtime files to the target folder; the engine's build.rs adds that folder to the rpath), and so are its resources.

use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::rc::Rc as StdRc;
use std::time::{Duration, Instant};

use cef::rc::Rc;
use cef::wrapper::stream_resource_handler::StreamResourceHandler;
use cef::*;
#[cfg(target_os = "macos")]
use objc2_metal::{
    MTLDevice, MTLPixelFormat, MTLStorageMode, MTLTextureDescriptor, MTLTextureType,
    MTLTextureUsage,
};

use super::leftovers;
use super::{Got, Mode, OutsideRenderer, Request, Target};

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
/// A marker a page shows once it lost a WebGL context ([`Loss::Context`]).
const LOST: u32 = 0xfffd;
/// How long a page asked what it draws has to say so, once it is at the frame.
const PARTS_LIMIT: Duration = Duration::from_secs(5);
/// Why a page asked for what it draws was given up.
const LEFT: &str = "nobody waits for it";
/// What a browser made to be asked what its page draws carries to its page's process.
const PICKS: &str = "picks";
/// How long an export waits, once a page shows [`FAILED`] or [`LATE`], for the message that says why.
const SAID_LIMIT: Duration = Duration::from_secs(2);
pub use super::PROMISE_LIMIT;

use super::PICK;
pub use super::SHIM;

/// Makes this process ready to load CEF later, when it has threads, if its arguments say that it may (`--outside cef`,
/// `--pages`). The very first thing `main` does, before anything starts a thread. Only macOS needs it (`early_zone.rs`).
pub fn prepare() {
    #[cfg(target_os = "macos")]
    {
        let args: Vec<String> = std::env::args().collect();
        if args.get(1).is_some_and(|a| a == "--pages")
            || args
                .windows(2)
                .any(|a| a[0] == "--outside" && a[1] == "cef")
        {
            super::early_zone::reserve();
        }
    }
}

/// Loads CEF while other threads allocate and free all the time, prepared for it as [`prepare`] does or not: what
/// engine/tests/outside_cef.rs runs in a process of its own.
#[cfg(target_os = "macos")]
#[doc(hidden)]
pub fn load_among_threads(prepared: bool) -> Result<(), String> {
    if prepared {
        super::early_zone::reserve();
    }
    let done = std::sync::atomic::AtomicBool::new(false);
    // sched: exempt a test's four threads, which keep half a thousand small blocks each
    std::thread::scope(|s| {
        for _ in 0..4 {
            // sched: exempt as above
            s.spawn(|| {
                let mut held: Vec<Vec<u8>> = (0..512).map(|n| vec![1; 16 + n]).collect();
                let mut at = 0;
                while !done.load(std::sync::atomic::Ordering::Relaxed) {
                    held[at % 512] = std::hint::black_box(vec![1; 16 + at % 4096]);
                    at += 1;
                }
            });
        }
        let loaded = load().map(|_| ());
        done.store(true, std::sync::atomic::Ordering::Relaxed);
        loaded
    })
}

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

/// In a page's process: the browsers made to be asked what their pages draw. Apart from the handler, which CEF asks the
/// app for anew each time.
static ASKED: std::sync::Mutex<std::collections::BTreeSet<i32>> =
    std::sync::Mutex::new(std::collections::BTreeSet::new());

wrap_render_process_handler! {
    struct ShimHandler { _x: (), }
    impl RenderProcessHandler {
        // said when the browser was made ([`Cef::open`]), and again in each process it is moved to
        fn on_browser_created(&self, browser: Option<&mut Browser>, extra: Option<&mut DictionaryValue>) {
            if let (Some(b), Some(extra)) = (browser, extra)
                && extra.bool(Some(&PICKS.into())) == 1
                && let Ok(mut asked) = ASKED.lock()
            {
                asked.insert(b.identifier());
            }
        }
        fn on_context_created(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, context: Option<&mut V8Context>) {
            let (Some(frame), Some(context)) = (frame, context) else { return };
            if frame.is_main() != 1 {
                return;
            }
            let (mut ret, mut exc) = (None, None);
            context.eval(Some(&SHIM.into()), Some(&"moga:clock".into()), 1, Some(&mut ret), Some(&mut exc));
            if browser.is_some_and(|b| ASKED.lock().is_ok_and(|a| a.contains(&b.identifier()))) {
                context.eval(Some(&PICK.into()), Some(&"moga:pick".into()), 1, Some(&mut ret), Some(&mut exc));
            }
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
            // on Chromium's headless platform. Where there is no GPU, WebGL (three.js) runs on SwiftShader, which
            // Chromium no longer falls back to by itself: without enable-unsafe-swiftshader a page has no WebGL context
            // and draws blank (#1547). "Unsafe" is about untrusted sites reaching a software GPU; these are the
            // project's own pages.
            // disable-domain-blocking-for-3d-apis: Chromium gives a page whose GPU process ended no WebGL context for a
            // while after, against hostile sites. These pages are loaded again to draw, and would draw without one.
            line.append_switch(Some(&"disable-domain-blocking-for-3d-apis".into()));
            #[cfg(not(target_os = "macos"))]
            for s in ["disable-gpu-compositing", "enable-unsafe-swiftshader"] {
                line.append_switch(Some(&s.into()));
            }
            // Pages painted in software in tiles of 1024 pixels, not Chromium's 256: a blurred shadow is blurred anew for
            // each tile it reaches, so a 4K page of wide ones took nearly twice as long (#3203). Larger tiles gain
            // little more, and paint too much again where little of a page changes.
            #[cfg(not(target_os = "macos"))]
            for s in ["default-tile-width", "default-tile-height"] {
                line.append_switch_with_value(Some(&s.into()), Some(&"1024".into()));
            }
            // Windows leaves the GPU to WebGL: a heavy three.js page took 408 ms a frame on SwiftShader and 32 ms on
            // BEAR-PC's RTX 3090 (#2527). The page around it is still painted in software, pixel for pixel as before.
            #[cfg(target_os = "linux")]
            {
                line.append_switch(Some(&"disable-gpu".into()));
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
    asked: Seen,
    /// a preview also takes a picture of an earlier ask, after this one: a page that is late still moves on
    after: Option<u16>,
    target: Target,
}

/// Whether a picture is one a want takes: of `asked`, or of an earlier ask that came after `after`.
fn takes(asked: Seen, after: Option<u16>, seen: Seen) -> bool {
    match after {
        None => seen == asked,
        Some(after) => {
            seen.marker != 0
                && seen.marker <= asked.marker
                && newer(seen.ask, after)
                && !newer(seen.ask, asked.ask)
        }
    }
}

/// What a picture's marker says: the frame it shows + 1 (0 while the page loads or works), and the ask it is of.
#[derive(Default, Clone, Copy, PartialEq, Debug)]
struct Seen {
    marker: u32,
    ask: u16,
}

/// Ask `a` came after `b`: the numbers go round.
fn newer(a: u16, b: u16) -> bool {
    a != b && a.wrapping_sub(b) < 0x8000
}

/// Where a page's document is: every place that reads it matches all three, so a new one (or one forgotten, as
/// "still loading" once was in `pump`) does not compile.
#[derive(Default, Clone, PartialEq, Debug)]
enum Load {
    /// loading its document: first, or again after a reload (going back in time)
    #[default]
    Loading,
    /// its document loaded: its pictures carry its frame marker
    Ready,
    /// its document, or a file it asked for, did not load (CEF's reason); for good, as a reload of it would not either
    Failed(String),
}

/// Why nothing an open page draws is its picture any more, until it is loaded again.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Loss {
    /// the browser took a WebGL context away: a driver reset, its GPU process ended, too many open
    Context,
    /// the page's own process ended
    Process,
}

impl Loss {
    /// The error of a page that was loaded again for it, and lost it again before it drew the frame.
    fn again(self) -> &'static str {
        match self {
            Loss::Context => {
                "the page lost its WebGL context, and again once it was loaded again (a page keeps 16 at most)"
            }
            Loss::Process => "the page's process ended, and again once it was loaded again",
        }
    }
}

impl Load {
    /// CEF ended the main frame's load (after a load error too, of its error page: the failure stands)
    fn ended(self) -> Load {
        match self {
            Load::Loading | Load::Ready => Load::Ready,
            Load::Failed(why) => Load::Failed(why),
        }
    }
    /// the page was reloaded, to go back in time or for what it lost
    fn reloaded(self) -> Load {
        match self {
            Load::Loading | Load::Ready => Load::Loading,
            Load::Failed(why) => Load::Failed(why),
        }
    }
}

/// What the browser's callbacks know of a page, by browser id.
#[derive(Default)]
struct PageState {
    css: [u32; 2],
    scale: f32,
    load: Load,
    paints: u64,
    last_paint: Option<Instant>,
    /// the marker of the last paint (0 before the clock runs)
    seen: Seen,
    want: Option<Want>,
    done: bool,
    /// the picture taken of a page with a WebGL context, until the page says it still has it
    unsure: Option<Seen>,
    /// what the page lost since it was last loaded
    loss: Option<Loss>,
    /// whether the load that failed was cut off, rather than refused
    aborted: bool,
    /// the page's asks when it was last loaded: what it says of one of them is of the document before
    loaded_at: u16,
    /// whether the last paint was of a page with a WebGL context
    webgl: bool,
    /// the marker of the last frame painted with one
    webgl_at: u32,
    /// `webgl_at` when the page was loaded again for a loss, until it gives a picture: without a context, at that frame
    /// or after it, the page is none that draws without WebGL, but one that got no context back
    had_webgl: Option<u32>,
    /// the last `moga:` message the page logged (why a frame failed)
    said: Option<String>,
    /// why the browser last took a file for no module: its address and the browser's words, which only its console gets
    no_module: Option<String>,
    /// what a page asked what it draws said, and which ask it answers
    parts: Option<(u16, Result<String, String>)>,
    /// what it was seen doing that its clock does not reach ([`OutsideRenderer::live`])
    live: Option<String>,
    /// the URL of the folder of a page of the project: what its frames are named by
    folder: Option<String>,
    /// whether the page has `window.seek` (it says so once it is ready): it goes back in time without a reload
    seeks: bool,
    /// the marker of the picture last copied into the engine's texture
    got: Seen,
    /// the marker the page showed when it went back in time (0: it has not, or a newer picture came since)
    before: Seen,
}

impl PageState {
    /// A picture's marker. False for the picture the page showed before it went back in time: it can still come after,
    /// as the page's seek has not run yet, or as Chromium keeps showing a reloaded page's old document until the new
    /// one draws its first frame. Going back asks for an earlier frame, so that marker is never the one wanted, and
    /// taken as the page's it reads as a page gone past the frame.
    fn painted(&mut self, seen: Seen, webgl: bool) -> bool {
        if self.before.marker != 0 && seen == self.before {
            return false;
        }
        self.before = Seen::default();
        self.seen = seen;
        self.webgl = webgl;
        if webgl && seen.marker < LOST {
            self.webgl_at = seen.marker;
        }
        true
    }

    /// The pictures taken from now on are those of `want`: one of an earlier want that the page has yet to vouch for is not.
    fn wants(&mut self, want: Option<Want>) {
        self.want = want;
        self.done = false;
        self.unsure = None;
    }

    /// The picture wanted was copied to where it goes. True when the page has to be asked whether it still had its
    /// WebGL context: the picture is taken once it says so.
    fn copied(&mut self, seen: Seen) -> bool {
        self.want = None;
        if self.webgl {
            self.unsure = Some(seen);
        } else if self.had_webgl.is_some_and(|from| seen.marker >= from) {
            self.loss = Some(Loss::Context);
        } else {
            self.taken(seen);
        }
        self.unsure.is_some()
    }

    fn taken(&mut self, seen: Seen) {
        self.got = seen;
        self.done = true;
        self.had_webgl = None;
    }

    /// The page says it still has its WebGL contexts, or no longer, after the picture of `ask`.
    fn held(&mut self, ask: u16, whole: bool) {
        if let Some(seen) = self.unsure.take_if(|seen| seen.ask == ask) {
            if whole {
                self.taken(seen);
            } else {
                self.loss = Some(Loss::Context);
            }
        }
    }

    /// The page says it lost a WebGL context, having been sent `ask` last.
    fn lost_context(&mut self, ask: u16) {
        if newer(ask, self.loaded_at) {
            self.loss.get_or_insert(Loss::Context);
        }
    }

    /// The document did not load, or its load was cut off (`aborted`): by the end of the page's process, the end is why,
    /// and Chromium says the two in either order.
    fn load_failed(&mut self, why: String, aborted: bool) {
        if aborted && self.loss == Some(Loss::Process) {
            return;
        }
        // a page at an address its project does not name was refused, which aborts its load: why it was refused stands
        if aborted && matches!(self.load, Load::Failed(_)) {
            return;
        }
        self.aborted = aborted;
        self.load = Load::Failed(why);
    }

    /// The page's own process ended.
    fn process_ended(&mut self) {
        self.loss = Some(Loss::Process);
        if std::mem::take(&mut self.aborted) {
            self.load = Load::Loading;
        }
    }

    /// The page is loaded again, having been sent `asks` so far: what it lost comes back with it.
    fn loads_again(&mut self, asks: u16) {
        if self.loss.take().is_some() && self.webgl {
            self.had_webgl = Some(self.webgl_at);
        }
        self.unsure = None;
        self.loaded_at = asks;
        self.load = std::mem::take(&mut self.load).reloaded();
    }

    /// The page goes back in time: pictures carrying the marker it shows now are from before
    fn went_back(&mut self) {
        self.before = std::mem::take(&mut self.seen);
    }

    /// The marker shown, once it is of `ask`.
    fn marker_of(&self, ask: u16) -> u32 {
        if self.seen.ask == ask {
            self.seen.marker
        } else {
            0
        }
    }
}

thread_local! {
    static PAGES: RefCell<HashMap<i32, PageState>> = RefCell::new(HashMap::new());
    static BLIT: RefCell<Option<StdRc<Blit>>> = const { RefCell::new(None) };
}

/// The pass that copies a page's picture (BGRA, premultiplied) into the engine's texture (RGBA, premultiplied, as
/// every picture texture is), pixel for pixel.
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
  return textureLoad(src, vec2i(p.xy) + origin.at, 0);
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

/// Copies a page's picture (`src`, BGRA premultiplied, the page at `origin`) into `texture`, and waits for the copy:
/// the picture's memory is CEF's only until the paint callback returns.
fn copy_in(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    texture: &wgpu::Texture,
    src: &wgpu::Texture,
    origin: [i32; 2],
) {
    let blit = BLIT.with_borrow_mut(|b| {
        b.get_or_insert_with(|| StdRc::new(Blit::new(device)))
            .clone()
    });
    let origin_buf = crate::gpu::uniform(
        device,
        queue,
        bytemuck::cast_slice(&[origin[0], origin[1], 0, 0]),
    );
    let view = src.create_view(&Default::default());
    let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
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
    let target = texture.create_view(&Default::default());
    let mut enc = device.create_command_encoder(&Default::default());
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
    // waited on only when the queue took it (wgpu 31: no index otherwise)
    if let Some(idx) = queue.submit([enc.finish()]) {
        let _ = crate::gpu::poll(
            device,
            wgpu::PollType::Wait {
                submission_index: Some(idx),
                timeout: None,
            },
        );
    }
}

/// The view a page is given, in Chromium's own pixels: its CSS size and the marker's strip, or its picture's size
/// when it is painted smaller ([`paint_smaller`]).
fn view_of(css: [u32; 2], scale: f32) -> [i32; 2] {
    [css[0], css[1] + MARKER].map(|v| (v as f32 * scale.min(1.0)).ceil() as i32)
}

/// Has a page painted at `scale` (under 1) of its size, laid out as at its whole size: every line, border and
/// `devicePixelRatio` is the export's, and only the painting is smaller. A device scale factor under 1 lays the page
/// out anew on the larger pixels: a border of 1 px is then 4 px wide at a quarter, and what follows it moves.
fn paint_smaller(host: &BrowserHost, css: [u32; 2], scale: f32) -> Option<()> {
    let mut params = dictionary_value_create()?;
    params.set_int(Some(&"width".into()), css[0] as i32);
    params.set_int(Some(&"height".into()), (css[1] + MARKER) as i32);
    params.set_double(Some(&"deviceScaleFactor".into()), 1.0);
    params.set_bool(Some(&"mobile".into()), 0);
    params.set_int(Some(&"screenWidth".into()), css[0] as i32);
    params.set_int(Some(&"screenHeight".into()), (css[1] + MARKER) as i32);
    params.set_double(Some(&"scale".into()), f64::from(scale));
    let method = "Emulation.setDeviceMetricsOverride".into();
    (host.execute_dev_tools_method(0, Some(&method), Some(&mut params)) != 0).then_some(())
}

/// The marker under the page, read from the 16 cells' centres, and whether the page has a WebGL context. `at(x, y)` is
/// a pixel's blue, green and red byte in a picture of `w` × `h` with the page at `origin`.
fn marker_in(
    w: i32,
    h: i32,
    origin: [i32; 2],
    css_h: u32,
    scale: f32,
    at: impl Fn(usize, usize) -> [u8; 3],
) -> Option<(Seen, bool)> {
    let y = origin[1] + ((css_h as f32 + MARKER as f32 / 2.0) * scale) as i32;
    if y < 0 || y >= h {
        return None;
    }
    let (mut seen, mut webgl) = (Seen::default(), false);
    for i in 0..16 {
        let x = origin[0] + ((4 * i + 2) as f32 * scale) as i32;
        if x < 0 || x >= w {
            return None;
        }
        let [blue, green, red] = at(x as usize, y as usize);
        webgl = blue > 127;
        seen.marker = (seen.marker << 1) | (green > 127) as u32;
        seen.ask = (seen.ask << 1) | (red > 127) as u16;
    }
    Some((seen, webgl))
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
            // the texture is ours (an IOSurface's): nothing else to release with it
            None,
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
                texture_binding_view_dimension: None,
            },
            // the frame decoded (or the page drawn) is its contents: wgpu never clears it; its state unknown to wgpu
            wgpu::TextureUses::UNINITIALIZED,
            true,
        ))
    }
}

/// The IOSurface's bytes (BGRA) and its bytes per row, handed to `read` while it is locked for reading. None when it
/// cannot be locked.
#[cfg(target_os = "macos")]
fn read_surface<T>(
    surface: &objc2_io_surface::IOSurfaceRef,
    read: impl FnOnce(&[u8], usize) -> T,
) -> Option<T> {
    use objc2_io_surface::IOSurfaceLockOptions;
    // SAFETY: the surface is live, and locked for reading around the reads; its memory is `row` × its height
    unsafe {
        if surface.lock(IOSurfaceLockOptions::ReadOnly, std::ptr::null_mut()) != 0 {
            return None;
        }
        let row = surface.bytes_per_row();
        let base = surface.base_address().as_ptr() as *const u8;
        let got = read(
            std::slice::from_raw_parts(base, row * surface.height()),
            row,
        );
        surface.unlock(IOSurfaceLockOptions::ReadOnly, std::ptr::null_mut());
        Some(got)
    }
}

/// The frame marker under the page, read from the IOSurface.
#[cfg(target_os = "macos")]
fn read_marker(
    surface: &objc2_io_surface::IOSurfaceRef,
    origin: [i32; 2],
    css_h: u32,
    scale: f32,
) -> Option<(Seen, bool)> {
    let (w, h) = (surface.width() as i32, surface.height() as i32);
    // BGRA
    read_surface(surface, |bgra, row| {
        marker_in(w, h, origin, css_h, scale, |x, y| {
            let px = y * row + x * 4;
            [bgra[px], bgra[px + 1], bgra[px + 2]]
        })
    })?
}

#[cfg(target_os = "macos")]
wrap_render_handler! {
    struct Paints { _x: (), }
    impl RenderHandler {
        fn view_rect(&self, browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            let (Some(b), Some(r)) = (browser, rect) else { return };
            let [w, h] = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| view_of(s.css, s.scale))).unwrap_or([100, 100]);
            r.x = 0;
            r.y = 0;
            r.width = w;
            r.height = h;
        }
        fn screen_info(&self, browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
            let (Some(b), Some(info)) = (browser, info) else { return 0 };
            info.device_scale_factor = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| s.scale)).unwrap_or(1.0).max(1.0);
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
            let mut sure = true;
            PAGES.with_borrow_mut(|pages| {
                let Some(page) = pages.get_mut(&id) else { return };
                page.paints += 1;
                page.last_paint = Some(Instant::now());
                // a picture of the document a reload replaced (going back in time) can still come: its marker is not
                // the page's
                match page.load {
                    Load::Ready => {}
                    Load::Loading | Load::Failed(_) => return,
                }
                let vis = &info.extra.visible_rect;
                let origin = [vis.x, vis.y];
                let Some((seen, webgl)) = read_marker(surface, origin, page.css[1], page.scale) else { return };
                if !page.painted(seen, webgl) {
                    return;
                }
                let Some(want) = page.want.as_ref() else { return };
                if !takes(want.asked, want.after, seen) {
                    return;
                }
                let (w, h) = (info.extra.coded_size.width as u32, info.extra.coded_size.height as u32);
                match &want.target {
                    Target::Texture { device, queue, texture } => {
                        // SAFETY: the surface is live for this callback, and the texture is dropped before it returns
                        let Some(src) = (unsafe { wrap(device, surface, w, h) }) else { return };
                        // CEF reuses the surface once this returns: copy_in waits for the copy
                        copy_in(device, queue, texture, &src, origin);
                    }
                    Target::Pixels(pixels) => {
                        let at = origin.map(|v| v.max(0) as usize);
                        if read_surface(surface, |bgra, row| pixels.take_bgra(bgra, row, at)).is_none() {
                            return;
                        }
                    }
                }
                sure = !page.copied(seen);
            });
            if !sure {
                ask_held(b);
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
wrap_render_handler! {
    struct Paints { _x: (), }
    impl RenderHandler {
        fn view_rect(&self, browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            let (Some(b), Some(r)) = (browser, rect) else { return };
            let [w, h] = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| view_of(s.css, s.scale))).unwrap_or([100, 100]);
            r.x = 0;
            r.y = 0;
            r.width = w;
            r.height = h;
        }
        fn screen_info(&self, browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
            let (Some(b), Some(info)) = (browser, info) else { return 0 };
            info.device_scale_factor = PAGES.with_borrow(|p| p.get(&b.identifier()).map(|s| s.scale)).unwrap_or(1.0).max(1.0);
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
            let mut sure = true;
            PAGES.with_borrow_mut(|pages| {
                let Some(page) = pages.get_mut(&id) else { return };
                page.paints += 1;
                page.last_paint = Some(Instant::now());
                // a picture of the document a reload replaced (going back in time) can still come: its marker is not
                // the page's
                match page.load {
                    Load::Ready => {}
                    Load::Loading | Load::Failed(_) => return,
                }
                // the picture is the whole view: the page at its top left
                let origin = [0, 0];
                let row = w as usize * 4;
                let Some((seen, webgl)) = marker_in(w as i32, h as i32, origin, page.css[1], page.scale, |x, y| {
                    let px = y * row + x * 4;
                    [pixels[px], pixels[px + 1], pixels[px + 2]]
                }) else { return };
                if !page.painted(seen, webgl) {
                    return;
                }
                let Some(want) = page.want.as_ref() else { return };
                if !takes(want.asked, want.after, seen) {
                    return;
                }
                match &want.target {
                    Target::Texture { device, queue, texture } => {
                        let size = wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 };
                        let src = device.create_texture(&wgpu::TextureDescriptor {
                            label: Some("moga-gpu outside picture"),
                            size,
                            mip_level_count: 1,
                            sample_count: 1,
                            dimension: wgpu::TextureDimension::D2,
                            format: wgpu::TextureFormat::Bgra8Unorm,
                            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                            view_formats: &[],
                            texture_binding_view_dimension: None,
                        });
                        queue.write_texture(
                            src.as_image_copy(),
                            pixels,
                            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * 4), rows_per_image: Some(h) },
                            size,
                        );
                        copy_in(device, queue, texture, &src, origin);
                    }
                    Target::Pixels(target) => target.take_bgra(pixels, row, [0, 0]),
                }
                sure = !page.copied(seen);
            });
            if !sure {
                ask_held(b);
            }
        }
    }
}

/// Asks a page whose picture was just taken whether it still has its WebGL contexts: a loss is told to the page after
/// it happened, and a blank picture can come before. The answer comes to [`Says`].
fn ask_held(browser: &Browser) {
    let Some(ask) = PAGES.with_borrow(|p| Some(p.get(&browser.identifier())?.unsure?.ask)) else {
        return;
    };
    if let Some(frame) = browser.main_frame() {
        let js = format!("window.__moga && window.__moga.held({ask})");
        frame.execute_java_script(Some(&js.as_str().into()), Some(&"".into()), 0);
    }
}

wrap_load_handler! {
    struct Loads { _x: (), }
    impl LoadHandler {
        fn on_load_end(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, _status: ::std::os::raw::c_int) {
            let (Some(b), Some(f)) = (browser, frame) else { return };
            if f.is_main() == 1 {
                // after a load error CEF ends the load too (of its error page): the failure stands
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) {
                    s.load = std::mem::take(&mut s.load).ended();
                });
            }
        }
        fn on_load_error(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, code: Errorcode, text: Option<&CefString>, url: Option<&CefString>) {
            let (Some(b), Some(f)) = (browser, frame) else { return };
            if f.is_main() == 1 {
                let why = format!("{} did not load: {}", url.map(|u| u.to_string()).unwrap_or_default(), text.map(|t| t.to_string()).unwrap_or_default());
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.load_failed(why, code == Errorcode::ABORTED); });
            }
        }
    }
}

wrap_resource_request_handler! {
    struct Fetches { own: std::sync::Arc<super::OwnSheets>, three: Option<PathBuf>, domains: std::sync::Arc<Vec<String>>, }
    impl ResourceRequestHandler {
        // a load goes ahead unless it is from the web and the project does not let its pages read there: the page then
        // fails and says which domain (super::domains). A load sent on to another address is asked about again.
        fn on_before_resource_load(&self, browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut cef::Request>, _callback: Option<&mut Callback>) -> ReturnValue {
            if let (Some(b), Some(request)) = (browser, request) {
                let url = CefString::from(&request.url()).to_string();
                let web = ["http://", "https://", "ws://", "wss://"].iter().any(|s| url.starts_with(s));
                if web && let Some(why) = super::domains::refused(&url, &self.domains) {
                    let url: String = url.chars().take(200).collect();
                    // on CEF's IO thread, as below
                    let mut task = FetchFailed::new(b.identifier(), format!("{url}: {why}"));
                    post_task(ThreadId::UI, Some(&mut task));
                    return ReturnValue::CANCEL;
                }
                if web && !super::fixed_address(&url) {
                    let url: String = url.chars().take(200).collect();
                    // on CEF's IO thread, as below
                    let mut task = SeenLive::new(b.identifier(), format!("loads {url}"));
                    post_task(ThreadId::UI, Some(&mut task));
                } else if let Some(sheet) = self.own.instead_of(&url) {
                    // MOGA's own sheet by the path it had where the page was written: read from this MOGA
                    request.set_url(Some(&sheet.into()));
                } else if url.starts_with("file://") && !self.own.holds(&url) {
                    let mut task = SeenFile::new(b.identifier(), url);
                    post_task(ThreadId::UI, Some(&mut task));
                }
            }
            ReturnValue::CONTINUE
        }
        // The three.js MOGA ships is read from this MOGA, by the addresses its pages name it by.
        fn resource_handler(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut cef::Request>) -> Option<ResourceHandler> {
            let url = CefString::from(&request?.url()).to_string();
            let file = super::three::file_of(&url)?;
            let found = super::three::path_of(self.three.as_deref()?, file)
                .and_then(|f| stream_reader_create_for_file(Some(&f.to_string_lossy().as_ref().into())));
            let (status, text) = if found.is_some() { (200, "OK") } else { (404, "Not Found") };
            let mime = super::three::mime_type(file).into();
            Some(Shared::new(StreamResourceHandler::new(status, text.into(), mime, None, found)))
        }
        fn resource_response_filter(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut cef::Request>, response: Option<&mut Response>) -> Option<ResponseFilter> {
            let html = CefString::from(&response?.mime_type()).to_string() == "text/html";
            (html && request?.resource_type() == ResourceType::MAIN_FRAME).then(|| Names::new(Default::default()))
        }
        // A file a page asks for (a module, a picture, a stylesheet, a fetch) that does not come is a failure of the
        // page, as its document not loading is: Chromium tells the page's script nothing of a missing module, and
        // CEF's console gets no network error, so the page would draw without it and nothing would say why (#1515).
        // A load cancelled (by a reload going back in time) is no failure; the document itself is on_load_error's.
        fn on_resource_load_complete(&self, browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut cef::Request>, response: Option<&mut Response>, status: UrlrequestStatus, _received_content_length: i64) {
            let (Some(b), Some(request)) = (browser, request) else { return };
            if request.resource_type() == ResourceType::MAIN_FRAME || status == UrlrequestStatus::CANCELED {
                return;
            }
            let http = response.as_ref().map(|r| r.status()).unwrap_or(0);
            let failed = status == UrlrequestStatus::FAILED || http >= 400;
            if !failed {
                return;
            }
            let url = CefString::from(&request.url()).to_string();
            let error = response.map(|r| r.error()).unwrap_or_default();
            // Chromium's name for it (ERR_FILE_NOT_FOUND), as the document's own load error says it
            let why = if http >= 400 { format!("HTTP {http}") } else { format!("{:?}", error.as_ref()) };
            // this runs on CEF's IO thread; the pages' state is the UI thread's (the one that pumps CEF's message loop)
            let mut task = FetchFailed::new(b.identifier(), format!("{url} did not load ({why})"));
            post_task(ThreadId::UI, Some(&mut task));
        }
    }
}

wrap_resource_handler! {
    // What any page may read, whichever origin it is of.
    struct Shared { file: ResourceHandler, }
    impl ResourceHandler {
        fn open(&self, request: Option<&mut cef::Request>, handle_request: Option<&mut ::std::os::raw::c_int>, callback: Option<&mut Callback>) -> ::std::os::raw::c_int {
            self.file.open(request, handle_request, callback)
        }
        fn response_headers(&self, response: Option<&mut Response>, response_length: Option<&mut i64>, redirect_url: Option<&mut CefString>) {
            if let Some(response) = response {
                self.file.response_headers(Some(&mut *response), response_length, redirect_url);
                response.set_header_by_name(Some(&"Access-Control-Allow-Origin".into()), Some(&"*".into()), 1);
            }
        }
        fn read(&self, data_out: *mut u8, bytes_to_read: ::std::os::raw::c_int, bytes_read: Option<&mut ::std::os::raw::c_int>, callback: Option<&mut ResourceReadCallback>) -> ::std::os::raw::c_int {
            self.file.read(data_out, bytes_to_read, bytes_read, callback)
        }
    }
}

/// A page's document on its way to the page: read to its end, then given on with MOGA's names in it.
#[derive(Default)]
struct Document {
    html: Vec<u8>,
    /// how much of it was given on, once it was all read
    given: Option<usize>,
}

wrap_response_filter! {
    struct Names { document: std::sync::Arc<std::sync::Mutex<Document>>, }
    impl ResponseFilter {
        fn init_filter(&self) -> ::std::os::raw::c_int { 1 }
        // called with each part of the document, then with none for as long as there is more to give
        fn filter(&self, data_in: Option<&mut Vec<u8>>, data_in_read: Option<&mut usize>, data_out: Option<&mut Vec<u8>>, data_out_written: Option<&mut usize>) -> ResponseFilterStatus {
            let mut document = self.document.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            let (Some(read), Some(out), Some(written)) = (data_in_read, data_out, data_out_written) else {
                return ResponseFilterStatus::ERROR;
            };
            (*read, *written) = (0, 0);
            if let Some(part) = data_in {
                document.html.extend_from_slice(part);
                *read = part.len();
                return ResponseFilterStatus::NEED_MORE_DATA;
            }
            if document.given.is_none() {
                document.html = super::three::with_names(std::mem::take(&mut document.html));
            }
            let from = document.given.unwrap_or(0);
            let n = out.len().min(document.html.len() - from);
            out[..n].copy_from_slice(&document.html[from..from + n]);
            *written = n;
            document.given = Some(from + n);
            if from + n < document.html.len() { ResponseFilterStatus::NEED_MORE_DATA } else { ResponseFilterStatus::DONE }
        }
    }
}

wrap_task! {
    struct FetchFailed { id: i32, why: String, }
    impl Task {
        fn execute(&self) {
            PAGES.with_borrow_mut(|p| {
                if let Some(s) = p.get_mut(&self.id)
                    && !matches!(s.load, Load::Failed(_))
                {
                    s.load = Load::Failed(self.why.clone());
                }
            });
        }
    }
}

wrap_task! {
    struct SeenLive { id: i32, what: String, }
    impl Task {
        fn execute(&self) {
            seen_live(self.id, &self.what);
        }
    }
}

wrap_task! {
    struct SeenFile { id: i32, url: String, }
    impl Task {
        // A page's frames are named by the files of its own folder: one read from elsewhere could change and nobody
        // would know.
        fn execute(&self) {
            let outside = PAGES.with_borrow(|p| {
                let folder = p.get(&self.id)?.folder.as_ref()?;
                let inside = self.url.strip_prefix(folder.as_str()).is_some_and(|rest| rest.starts_with('/'));
                (!inside).then(|| self.url.rsplit('/').next().unwrap_or_default().chars().take(200).collect::<String>())
            });
            if let Some(file) = outside {
                seen_live(self.id, &format!("reads {file} from outside its folder"));
            }
        }
    }
}

/// The first thing seen stays: it is what the person is told.
fn seen_live(id: i32, what: &str) {
    PAGES.with_borrow_mut(|p| {
        if let Some(s) = p.get_mut(&id) {
            s.live.get_or_insert_with(|| what.to_owned());
        }
    });
}

wrap_request_handler! {
    struct Requests { fetches: ResourceRequestHandler, }
    impl RequestHandler {
        fn resource_request_handler(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, _request: Option<&mut cef::Request>, _is_navigation: ::std::os::raw::c_int, _is_download: ::std::os::raw::c_int, _request_initiator: Option<&CefString>, _disable_default_handling: Option<&mut ::std::os::raw::c_int>) -> Option<ResourceRequestHandler> {
            Some(self.fetches.clone())
        }
        fn on_render_process_terminated(&self, browser: Option<&mut Browser>, _status: TerminationStatus, _code: ::std::os::raw::c_int, _why: Option<&CefString>) {
            let Some(b) = browser else { return };
            PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.process_ended(); });
        }
    }
}

wrap_display_handler! {
    struct Says { _x: (), }
    impl DisplayHandler {
        fn on_console_message(&self, browser: Option<&mut Browser>, _level: LogSeverity, message: Option<&CefString>, source: Option<&CefString>, _line: ::std::os::raw::c_int) -> ::std::os::raw::c_int {
            let (Some(b), Some(m)) = (browser, message) else { return 0 };
            let m = m.to_string();
            if m == "moga:seeks" {
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.seeks = true; });
                return 1;
            }
            if let Some(ask) = m.strip_prefix("moga:lost ").and_then(|ask| ask.parse().ok()) {
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.lost_context(ask); });
                return 1;
            }
            if let Some((ask, whole)) = m.strip_prefix("moga:held ").and_then(|said| said.split_once(' ')) {
                if let Ok(ask) = ask.parse() {
                    PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.held(ask, whole == "1"); });
                }
                return 1;
            }
            if let Some((ask, said)) = m.strip_prefix("moga:parts ").and_then(|said| said.split_once(' ')) {
                if let Ok(ask) = ask.parse() {
                    let said = said.strip_prefix("failed ").map_or(Ok(said), Err);
                    PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.parts = Some((ask, said.map(str::to_owned).map_err(str::to_owned))); });
                }
                return 1;
            }
            if let Some(what) = m.strip_prefix("moga:live ") {
                seen_live(b.identifier(), what);
                return 1;
            }
            if let Some(m) = m.strip_prefix("moga: ") {
                let mut m = m.lines().take(3).collect::<Vec<_>>().join(" | ");
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) {
                    // the shim knows that a script did not load, not why (shim.js `missed`)
                    if let Some(why) = s.no_module.as_ref().filter(|_| m.ends_with(" did not load")) {
                        m = format!("{m}: {why}");
                    }
                    s.said = Some(m);
                });
            } else if let Some(why) = m.strip_prefix("Failed to load module script: ") {
                let why = format!("{}: {why}", source.map(|s| s.to_string()).unwrap_or_default());
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.no_module = Some(why); });
            }
            0
        }
    }
}

wrap_client! {
    struct PageClient { paints: RenderHandler, loads: LoadHandler, says: DisplayHandler, requests: RequestHandler, }
    impl Client {
        fn request_handler(&self) -> Option<RequestHandler> { Some(self.requests.clone()) }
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
    /// how many asks it was sent, each with a number of its own on its picture
    asks: u16,
    /// the picture a preview's page is drawing, and those after it. A page placed several times (a card with other
    /// words) has one browser, which draws one placement after another, each whole.
    turn: Option<Turn>,
    turns: VecDeque<Turn>,
    /// it was asked for a picture that no [`OutsideRenderer::pump`] has seen it give yet. From the ask on: a quick page
    /// has drawn by the time the pump first looks, and is one that is done all the same (#2730)
    waits: bool,
    /// what each preview target holds: a bake's is thrown away, and not here
    shown: HashMap<Target, Shown>,
    /// a preview's last begin-frame: when, and the page's paints then
    begun: Option<(Instant, u64)>,
    /// the frame it was last asked for in ([`Cef::frames`])
    used: u64,
}

/// A placement's picture, asked of its page by a preview.
struct Turn {
    target: Target,
    /// everything the picture depends on ([`super::preview_name`])
    input: String,
    frame: i64,
    fps: f64,
    state: String,
    /// the ask it was sent as (0: not yet)
    ask: u16,
    /// the pictures asked for after this one are its own
    after: Option<u16>,
    /// its page was loaded again for what it lost while it drew this
    again: bool,
}

impl Turn {
    fn asked(&self) -> Seen {
        Seen {
            marker: marker_of(self.frame),
            ask: self.ask,
        }
    }
}

/// What a preview's texture holds.
#[derive(Default)]
struct Shown {
    /// the input of its picture, when that is one a turn asked for, whole
    input: Option<String>,
    /// a picture came since it was last asked about
    moved: bool,
    /// the input the page failed at, and why
    failed: Option<(String, String)>,
    /// the frame it was last asked about in ([`Cef::frames`])
    used: u64,
}

/// A browser of the renderer: its page, size and scale, and whether it is there to be asked what it draws
/// ([`OutsideRenderer::parts`]).
type Key = (String, [u32; 2], u32, bool);

/// The CEF outside renderer: a browser per page (its source, size and scale), kept between frames.
pub struct Cef {
    base: PathBuf,
    settings: PathBuf,
    own: std::sync::Arc<super::OwnSheets>,
    three: Option<PathBuf>,
    cache: PathBuf,
    pages: HashMap<Key, Page>,
    reloads: usize,
    opened: usize,
    /// frames drawn so far ([`OutsideRenderer::end_frame`]): a page not asked for in [`IDLE_FRAMES`] of them is closed
    frames: u64,
}

/// The job [`end_children_with_this_process`] made, as its raw handle: [`end_children`] ends the processes in it.
#[cfg(windows)]
static JOB: std::sync::OnceLock<usize> = std::sync::OnceLock::new();

/// Ends CEF's processes (every other process in this one's job) now, for a page server told to stop (its stdin
/// closed). Measured on Windows (BEAR-PC, #1550): this process, killed, took 3–14 s to end in the kernel, and the job
/// only ended CEF's processes then; ended here first, they go at once, whatever this process takes after. Elsewhere
/// CEF's processes end with this one, and nothing is done.
pub fn end_children() {
    #[cfg(windows)]
    if let Some(&job) = JOB.get() {
        use windows::Win32::Foundation::{CloseHandle, HANDLE};
        use windows::Win32::System::JobObjects::{
            JOBOBJECT_BASIC_PROCESS_ID_LIST, JobObjectBasicProcessIdList, QueryInformationJobObject,
        };
        use windows::Win32::System::Threading::{
            GetCurrentProcessId, OpenProcess, PROCESS_TERMINATE, TerminateProcess,
        };
        // room for this many processes: CEF starts a handful (GPU, network, storage, a renderer a page)
        const MOST: usize = 256;
        let mut buf = vec![0usize; 2 + MOST];
        // SAFETY: the buffer is a JOBOBJECT_BASIC_PROCESS_ID_LIST (two u32 counts, then ULONG_PTR ids) with room for
        // MOST ids, its size is passed with it, and the job handle stays open for the life of the process.
        unsafe {
            let list = buf.as_mut_ptr() as *mut JOBOBJECT_BASIC_PROCESS_ID_LIST;
            if QueryInformationJobObject(
                Some(HANDLE(job as *mut std::ffi::c_void)),
                JobObjectBasicProcessIdList,
                list as *mut std::ffi::c_void,
                (buf.len() * std::mem::size_of::<usize>()) as u32,
                None,
            )
            .is_err()
            {
                return;
            }
            let n = ((*list).NumberOfProcessIdsInList as usize).min(MOST);
            let ids = std::slice::from_raw_parts((*list).ProcessIdList.as_ptr(), n);
            let me = GetCurrentProcessId() as usize;
            for &id in ids.iter().filter(|&&id| id != me) {
                if let Ok(h) = OpenProcess(PROCESS_TERMINATE, false, id as u32) {
                    let _ = TerminateProcess(h, 0);
                    let _ = CloseHandle(h);
                }
            }
        }
    }
}

/// Puts this process in a job of its own that ends every process in it once this one ends (#1550). CEF's renderer,
/// GPU and utility processes are this process's children; on Windows a child outlives its parent, and Node starts
/// this process in a job that lets its children break away (libuv: JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK). So when the
/// desktop's server killed the page server, CEF's processes lived on for 30 s to minutes, holding the engine's folder
/// open. Jobs nest (Windows 8 on), so this works inside Node's. The job's handle is kept for the life of the process:
/// the system closes it when the process ends, which ends the rest. Failing only costs that, so it is logged, not fatal.
#[cfg(windows)]
fn end_children_with_this_process() {
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };
    use windows::Win32::System::Threading::GetCurrentProcess;
    // SAFETY: plain Win32 calls on a job handle created here and the current process's pseudo handle; the info struct
    // outlives the call that reads it, and its size is passed with it.
    let made = unsafe {
        CreateJobObjectW(None, None).and_then(|job| {
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )?;
            AssignProcessToJobObject(job, GetCurrentProcess())?;
            // the handle is not closed: closing it would end this process
            let _ = JOB.set(job.0 as usize);
            Ok(())
        })
    };
    if let Err(e) = made {
        eprintln!("moga-gpu: CEF's processes may outlive this one: {e}");
    }
}

/// Chromium connects to an address it expects to be asked for before anything is asked of it, and so before a load can
/// be refused ([`Fetches`]): not here, where a page reaches only the domains its project names. In Chromium's
/// preferences, 2 is never.
fn foresee_nothing() -> Result<(), String> {
    let context = request_context_get_global_context().ok_or("CEF has no request context")?;
    let name = CefString::from("net.network_prediction_options");
    let mut never = value_create().ok_or("CEF made no value")?;
    never.set_int(2);
    // CEF refuses a call with no string to say why in, and a default one is none
    let mut why = CefString::from("");
    let set = context.set_preference(Some(&name), Some(&mut never), Some(&mut why));
    (set == 1)
        .then_some(())
        .ok_or_else(|| format!("Chromium's network prediction stays on: {why}"))
}

/// How many frames a page may go unasked before its browser is closed. A film of many pages (kumomado-launch converted
/// with live components: 104) cannot keep a browser open for each: Chromium ran out of shared images.
const IDLE_FRAMES: u64 = 30;

/// What comes with MOGA for its pages to read.
#[derive(Default)]
pub struct Shipped {
    /// MOGA's own style sheets ([`crate::fonts::stage_sheets`]), which a converted component's page links
    sheets: Vec<PathBuf>,
    /// the folder of the three.js package
    three: Option<PathBuf>,
}

impl Shipped {
    /// What is there for the MOGA whose runtime folder this is; nothing without one.
    pub fn with(runtime: Option<&Path>) -> Result<Self, String> {
        let Some(runtime) = runtime else {
            return Ok(Self::default());
        };
        Ok(Shipped {
            sheets: crate::fonts::stage_sheets(runtime)?,
            three: crate::fonts::installed(runtime, "../node_modules/three/package.json")
                .and_then(|f| f.parent().map(Path::to_owned)),
        })
    }
}

impl Cef {
    /// The folder whose moga.json says which domains a page may read, in place of the project's: an export's own copy.
    pub fn settings(mut self, dir: impl Into<PathBuf>) -> Self {
        self.settings = dir.into();
        self
    }

    /// Starts CEF in this process. `base` is the project's folder, which .html sources are found in. Once a process:
    /// CEF cannot start again after it has shut down. `shipped`: what a page may read that comes with MOGA.
    pub fn new(base: impl Into<PathBuf>, shipped: &Shipped) -> Result<Self, String> {
        static STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if STARTED.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return Err("CEF runs once a process".into());
        }
        let runtime = load()?;
        #[cfg(windows)]
        end_children_with_this_process();
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let temp = std::env::temp_dir();
        let cache = temp.join(format!("{}{}", leftovers::CACHE, std::process::id()));
        // one left by an earlier process that had this id
        let _ = std::fs::remove_dir_all(&cache);
        // sched: upkeep (a few small folders deleted; without a thread for it the next start does it)
        let _ = crate::parallel::spawn("moga-cef-sweep".into(), move || leftovers::sweep(&temp));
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
        let base = base.into();
        let own = super::OwnSheets::new(
            (shipped.sheets.iter())
                .filter_map(|s| Some(file_url(&s.canonicalize().ok()?.to_string_lossy()))),
            base.canonicalize()
                .ok()
                .map(|b| file_url(&b.to_string_lossy())),
        );
        Ok(Cef {
            settings: base.clone(),
            base,
            own: own.into(),
            three: shipped.three.clone(),
            cache,
            pages: HashMap::new(),
            reloads: 0,
            opened: 0,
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

    fn open(&mut self, src: &str, css: [u32; 2], scale: f32, picks: bool) -> Result<Key, String> {
        let key = (src.to_string(), css, scale.to_bits(), picks);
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
        let mut client = PageClient::new(
            Paints::new(()),
            Loads::new(()),
            Says::new(()),
            Requests::new(Fetches::new(
                self.own.clone(),
                self.three.clone(),
                super::domains::of_project(&self.settings).into(),
            )),
        );
        // the page's size must be known before CEF first asks for it: held under a placeholder id until the
        // browser has one
        PAGES.with_borrow_mut(|p| {
            p.insert(
                0,
                PageState {
                    css,
                    scale,
                    folder: url
                        .strip_prefix("file://")
                        .and_then(|_| Some(url.rsplit_once('/')?.0.to_owned())),
                    ..Default::default()
                },
            )
        });
        foresee_nothing()?;
        let mut extra = picks.then(dictionary_value_create).flatten();
        if let Some(extra) = &extra {
            extra.set_bool(Some(&PICKS.into()), 1);
        }
        let browser = browser_host_create_browser_sync(
            Some(&info),
            Some(&mut client),
            Some(&url.as_str().into()),
            Some(&settings),
            extra.as_mut(),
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
            if scale < 1.0 {
                paint_smaller(&host, css, scale)
                    .ok_or_else(|| format!("{src}: CEF did not take its smaller size"))?;
            }
        }
        self.opened += 1;
        self.pages.insert(
            key.clone(),
            Page {
                browser,
                id,
                at: -1,
                asks: 0,
                turn: None,
                turns: VecDeque::new(),
                waits: false,
                shown: HashMap::new(),
                begun: None,
                used: self.frames,
            },
        );
        Ok(key)
    }

    fn close(&mut self, key: &Key) {
        if let Some(page) = self.pages.remove(key) {
            if let Some(host) = page.browser.host() {
                host.close_browser(1);
            }
            PAGES.with_borrow_mut(|p| p.remove(&page.id));
        }
    }

    fn wait_loaded(id: i32, limit: Duration, left: &mut dyn FnMut() -> bool) -> Result<(), String> {
        let start = Instant::now();
        loop {
            let (load, loss) = PAGES.with_borrow(|p| {
                p.get(&id)
                    .map(|s| (s.load.clone(), s.loss))
                    .unwrap_or_default()
            });
            match load {
                Load::Failed(why) => return Err(why),
                Load::Ready => return Ok(()),
                // its process ended: this load does not
                Load::Loading if loss.is_some() => return Ok(()),
                Load::Loading => {}
            }
            if start.elapsed() > limit {
                return Err("the page did not load".into());
            }
            if left() {
                return Err(LEFT.into());
            }
            do_message_loop_work();
        }
    }

    /// A preview's page, asked for `request` in `target`: its picture when `target` holds it already, else a turn of
    /// the page. The page goes on in [`Cef::step`]; nothing is waited for here.
    fn preview(&mut self, key: &Key, request: &Request, target: &Target) -> Result<Got, String> {
        let frames = self.frames;
        self.step(key);
        let Some(page) = self.pages.get_mut(key) else {
            return Ok(Got::Stale);
        };
        // a page still loading keeps what its texture has: the preview goes on without it
        if let Load::Failed(why) =
            PAGES.with_borrow(|p| p.get(&page.id).map(|s| s.load.clone()).unwrap_or_default())
        {
            return Err(why);
        }
        let input = super::preview_name(request, 0);
        let shown = page.shown.entry(target.clone()).or_default();
        shown.used = frames;
        let moved = std::mem::take(&mut shown.moved);
        if shown.input.as_ref() == Some(&input) {
            page.turns.retain(|t| t.target != *target);
            return Ok(Got::Fresh);
        }
        if let Some((at, why)) = &shown.failed
            && *at == input
        {
            return Err(why.clone());
        }
        let got = if moved { Got::Behind } else { Got::Stale };
        let own = |t: &Turn| t.target == *target;
        if page
            .turn
            .as_ref()
            .is_some_and(|t| own(t) && t.input == input)
        {
            // still working on it: asked again, its onFrame would start again
            page.turns.retain(|t| !own(t));
            return Ok(got);
        }
        let mut turn = Turn {
            target: target.clone(),
            input,
            frame: frame_of(request),
            fps: rate_of(request),
            state: super::page_state(request).to_string(),
            ask: 0,
            after: None,
            again: false,
        };
        if let Some(waiting) = page.turns.iter_mut().find(|t| own(t)) {
            // the same picture is still that turn's, which may have loaded its page again already
            if waiting.input != turn.input {
                *waiting = turn;
            }
        } else if page.turn.as_ref().is_some_and(own) && page.turns.is_empty() {
            // alone, a page is sent on at once, and each picture it finishes on the way is shown
            turn.after = page.turn.take().and_then(|t| t.after);
            page.turns.push_back(turn);
        } else {
            page.turns.push_back(turn);
        }
        page.waits = true;
        self.step(key);
        Ok(got)
    }

    /// Moves a preview's page on: takes the picture that came, starts the turn after it, and asks Chromium for the
    /// next picture. True while there is something to wait for.
    fn step(&mut self, key: &Key) -> bool {
        let Some(page) = self.pages.get_mut(key) else {
            return false;
        };
        let id = page.id;
        let (load, got, last, paints, loss, unsure) = PAGES.with_borrow_mut(|p| {
            p.get_mut(&id).map_or_else(Default::default, |s| {
                let got = std::mem::take(&mut s.done).then_some(s.got);
                let unsure = s.unsure.is_some();
                (s.load.clone(), got, s.last_paint, s.paints, s.loss, unsure)
            })
        });
        if let Some(got) = got
            && let Some(turn) = page.turn.as_mut()
        {
            let shown = page.shown.entry(turn.target.clone()).or_default();
            shown.moved = true;
            shown.failed = None;
            let exact = got == turn.asked();
            shown.input = exact.then(|| turn.input.clone());
            if exact {
                page.turn = None;
            } else {
                // still behind: wait for a newer one
                turn.after = Some(got.ask);
                want(id, turn);
            }
        }
        if let Some(turn) = &page.turn
            && let Some(why) = PAGES.with_borrow(|p| {
                let s = p.get(&id)?;
                let why = match s.marker_of(turn.ask) {
                    FAILED => "its seek or moga.onFrame failed",
                    LATE => "moga.onFrame or a video did not settle",
                    _ => return None,
                };
                Some(s.said.clone().unwrap_or_else(|| why.into()))
            })
        {
            page.shown.entry(turn.target.clone()).or_default().failed =
                Some((turn.input.clone(), why));
            page.turn = None;
        }
        if let Some(loss) = loss
            && let Some(mut turn) = page.turn.take()
        {
            if turn.again {
                page.shown.entry(turn.target.clone()).or_default().failed =
                    Some((turn.input, loss.again().into()));
            } else {
                turn.again = true;
                page.turns.push_front(turn);
            }
        }
        // a page whose process ended as it loaded has no load to end
        if (load == Load::Ready || loss.is_some())
            && page.turn.is_none()
            && let Some(mut turn) = page.turns.pop_front()
        {
            if page.go_back(turn.frame, &mut self.reloads) {
                turn.after = None;
                page.turns.push_front(turn);
                return true;
            }
            turn.after.get_or_insert(page.asks);
            page.send(turn.frame, turn.fps, &turn.state);
            turn.ask = page.asks;
            want(id, &turn);
            page.turn = Some(turn);
        }
        match load {
            // a page still loading has no frame asked of it yet, but loads only while CEF is pumped: it is waited on
            // too (on Linux a page pumped once an ask never finished loading)
            Load::Loading => return true,
            Load::Failed(_) => return false,
            Load::Ready => {}
        }
        if page.turn.is_none() {
            return false;
        }
        if unsure {
            // its picture is there, and the page's word on it is on its way
            return true;
        }
        // a begin-frame too soon after the last paint is dropped; one with no paint after it is sent again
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
        true
    }

    /// The page `key` at exactly `request`'s frame, its picture in `target`; given up once nobody waits (`left`).
    fn exact(
        &mut self,
        key: &Key,
        request: &Request,
        target: &Target,
        left: &mut dyn FnMut() -> bool,
    ) -> Result<Got, String> {
        let mut start = Instant::now();
        let n = frame_of(request);
        let marker = marker_of(n);
        let page = self.pages.get_mut(key).unwrap();
        let id = page.id;
        // a preview's turn is taken again after this
        if let Some(mut turn) = page.turn.take() {
            turn.after = None;
            page.turns.push_front(turn);
        }
        PAGES.with_borrow_mut(|p| {
            if let Some(s) = p.get_mut(&id) {
                s.wants(None);
            }
        });
        let state = super::page_state(request).to_string();
        // the page at the frame: loaded, sent there, and its picture wanted. The ask it was sent as, and whether it was
        // at that frame already, which changes nothing in the page: an export then asks for a repaint
        let mut send = |page: &mut Page, left: &mut dyn FnMut() -> bool| {
            page.go_back(n, &mut self.reloads);
            Self::wait_loaded(id, Duration::from_secs(20), left)?;
            let again = page.at == n;
            page.send(n, rate_of(request), &state);
            let ask = page.asks;
            PAGES.with_borrow_mut(|p| {
                if let Some(s) = p.get_mut(&id) {
                    s.wants(Some(Want {
                        asked: Seen { marker, ask },
                        after: None,
                        target: target.clone(),
                    }));
                }
            });
            Ok::<_, String>((ask, again))
        };
        let (mut ask, mut again) = send(page, left)?;
        let host = page.browser.host().ok_or("the page has no host")?;
        let mut lost = false;
        let result = loop {
            // a file asked for while it draws did not come, or its project does not let it read there
            if let Some(why) = PAGES.with_borrow(|p| match &p.get(&id)?.load {
                Load::Failed(why) => Some(why.clone()),
                _ => None,
            }) {
                break Err(why);
            }
            let (done, last, seen) = PAGES.with_borrow(|p| {
                p.get(&id)
                    .map(|s| (s.done, s.last_paint, s.marker_of(ask)))
                    .unwrap_or((false, None, 0))
            });
            if done {
                break Ok(Got::Fresh);
            }
            if left() {
                break Err(LEFT.into());
            }
            if let Some(loss) = PAGES.with_borrow(|p| p.get(&id).and_then(|s| s.loss)) {
                if lost {
                    break Err(format!("frame {n}: {}", loss.again()));
                }
                lost = true;
                // it steps to the frame from its beginning
                start = Instant::now();
                (ask, again) = send(page, left)?;
                continue;
            }
            if seen == FAILED || seen == LATE {
                // the page logs why before its marker shows it, but the log comes over its own channel and can land
                // after the paint: an export waits a moment for it
                let said_now = || PAGES.with_borrow(|p| p.get(&id).and_then(|s| s.said.clone()));
                let asked = Instant::now();
                while said_now().is_none() && asked.elapsed() < SAID_LIMIT {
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
                break Err(format!("frame {n}: {why}"));
            }
            // a page that shows LOST says so too, on a channel of its own
            if seen > marker && seen != LOST {
                break Err(format!(
                    "the page went past frame {n} (it shows frame {})",
                    seen as i64 - 1
                ));
            }
            if start.elapsed() > EXPORT_LIMIT {
                break Err(format!(
                    "the page did not reach frame {n} (it shows frame {})",
                    seen as i64 - 1
                ));
            }
            // its picture is there: what is waited for is the page's word on it, not another
            if PAGES.with_borrow(|p| p.get(&id).is_some_and(|s| s.unsure.is_some())) {
                do_message_loop_work();
                continue;
            }
            // a begin-frame too soon after the last paint is dropped
            if let Some(last) = last {
                let since = last.elapsed();
                if since < GAP {
                    Self::pump(GAP - since);
                }
            }
            if again {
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

    /// Pumps CEF for `d`.
    fn pump(d: Duration) {
        let start = Instant::now();
        while start.elapsed() < d {
            do_message_loop_work();
        }
    }
}

/// The frame a request's time falls in.
fn frame_of(request: &Request) -> i64 {
    (request.t * rate_of(request) + 1e-6).floor().max(0.0) as i64
}

fn rate_of(request: &Request) -> f64 {
    if request.fps > 0.0 { request.fps } else { 30.0 }
}

fn marker_of(frame: i64) -> u32 {
    (frame + 1) as u32
}

/// The paints of page `id` that are of `turn` go into its texture.
fn want(id: i32, turn: &Turn) {
    PAGES.with_borrow_mut(|p| {
        if let Some(s) = p.get_mut(&id) {
            s.wants(Some(Want {
                asked: turn.asked(),
                after: turn.after,
                target: turn.target.clone(),
            }));
        }
    });
}

impl Page {
    /// whether a preview waits for a picture of it
    fn owes(&self) -> bool {
        self.turn.is_some() || !self.turns.is_empty()
    }

    /// Before frame `n` is sent: a page that lost what it draws with is loaded again, and an earlier frame than the clock
    /// is at is reached by the page's `seek`, or by loading it again. True when it loads again, and has to be waited for.
    fn go_back(&mut self, n: i64, reloads: &mut usize) -> bool {
        let (lost, seeks) = PAGES.with_borrow(|p| {
            p.get(&self.id)
                .map_or((false, false), |s| (s.loss.is_some(), s.seeks))
        });
        if n >= self.at && !lost {
            return false;
        }
        let loads = lost || !seeks;
        PAGES.with_borrow_mut(|p| {
            if let Some(s) = p.get_mut(&self.id) {
                s.went_back();
                if loads {
                    s.loads_again(self.asks);
                }
            }
        });
        self.at = -1;
        if loads {
            self.browser.reload();
            *reloads += usize::from(!lost);
        }
        loads
    }

    /// Sends the page to frame `n` with what it reads there (html-pages.md, section 3).
    fn send(&mut self, n: i64, fps: f64, state: &str) {
        // 0 is a page no one asked yet
        self.asks = self.asks.checked_add(1).unwrap_or(1);
        let ask = self.asks;
        if let Some(frame) = self.browser.main_frame() {
            frame.execute_java_script(
                Some(
                    &format!("window.__moga && window.__moga.goto({n}, {fps}, {state}, {ask})")
                        .as_str()
                        .into(),
                ),
                Some(&"".into()),
                0,
            );
        }
        self.at = n;
    }
}

impl OutsideRenderer for Cef {
    fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String> {
        let start = Instant::now();
        let key = self.open(request.src, request.css, request.scale, false)?;
        self.pages.get_mut(&key).unwrap().used = self.frames;
        if let Mode::Preview { budget } = request.mode {
            let mut moved = false;
            loop {
                match self.preview(&key, request, target)? {
                    Got::Fresh => return Ok(Got::Fresh),
                    Got::Behind => moved = true,
                    Got::Stale => {}
                }
                if start.elapsed() >= budget {
                    return Ok(if moved { Got::Behind } else { Got::Stale });
                }
                do_message_loop_work();
            }
        }
        self.exact(&key, request, target, &mut || false)
    }

    fn parts(
        &mut self,
        request: &Request,
        area: [f64; 4],
        left: &mut dyn FnMut() -> bool,
    ) -> Result<String, String> {
        // one copy however near the preview is zoomed: a page opened for each scale would start from its beginning
        let key = self.open(request.src, request.css, 1.0, true)?;
        let page = self.pages.get_mut(&key).unwrap();
        page.used = self.frames;
        let id = page.id;
        let size = request.css.map(|v| v.max(1));
        let target = Target::Pixels(super::Pixels::new(size[0], size[1]));
        self.exact(&key, request, &target, left)?;
        let page = self.pages.get_mut(&key).unwrap();
        let asked = page.asks;
        let frame = page.browser.main_frame().ok_or("the page is gone")?;
        PAGES.with_borrow_mut(|p| p.get_mut(&id).map(|s| s.parts = None));
        let js = format!(
            "window.__moga?.tell ? window.__moga.tell({asked}, {}) : console.debug('moga:parts {asked} failed the page has no picker')",
            serde_json::json!(area)
        );
        frame.execute_java_script(Some(&js.as_str().into()), Some(&"moga:ask".into()), 0);
        let start = Instant::now();
        while start.elapsed() < PARTS_LIMIT {
            do_message_loop_work();
            let said = PAGES.with_borrow_mut(|p| p.get_mut(&id).and_then(|s| s.parts.take()));
            match said {
                Some((of, Ok(parts))) if of == asked => return Ok(parts),
                Some((of, Err(why))) if of == asked => return Err(why),
                _ => {}
            }
        }
        Err("the page did not say what it draws there".into())
    }

    fn pump(&mut self, budget: Duration, first: bool) {
        // one pass of CEF's work may wait on the display (about a refresh, under a window's event loop): pages are
        // pumped together, not each in turn
        let start = Instant::now();
        let keys: Vec<_> = self.pages.keys().cloned().collect();
        loop {
            do_message_loop_work();
            let (mut waiting, mut done) = (false, false);
            for key in &keys {
                let waits = self.step(key);
                if let Some(page) = self.pages.get_mut(key) {
                    done |= page.waits && !waits;
                    // one that loads with no one asking for it any more is waited on, and gives nothing
                    page.waits = waits && page.owes();
                }
                waiting |= waits;
            }
            if !waiting || (first && done) || start.elapsed() >= budget {
                return;
            }
        }
    }

    fn overwritten(&mut self, target: &Target) {
        for page in self.pages.values_mut() {
            if let Some(shown) = page.shown.get_mut(target) {
                shown.input = None;
            }
        }
    }

    fn reloads(&self) -> usize {
        self.reloads
    }

    fn opened(&self) -> usize {
        self.opened
    }

    fn end_frame(&mut self) {
        self.frames += 1;
        let frames = self.frames;
        for page in self.pages.values_mut() {
            // a placement no longer shown: its texture, and its turn
            page.shown.retain(|_, s| s.used + 1 >= frames);
            page.turns.retain(|t| page.shown.contains_key(&t.target));
            if page
                .turn
                .as_ref()
                .is_some_and(|t| !page.shown.contains_key(&t.target))
            {
                page.turn = None;
                PAGES.with_borrow_mut(|p| {
                    if let Some(s) = p.get_mut(&page.id) {
                        s.wants(None);
                    }
                });
            }
            page.waits &= page.owes();
        }
        let idle: Vec<_> = self
            .pages
            .iter()
            .filter(|(_, p)| p.used + IDLE_FRAMES < frames)
            .map(|(k, _)| k.clone())
            .collect();
        for key in idle {
            self.close(&key);
        }
    }

    fn live(&self, src: &str) -> Option<String> {
        PAGES.with_borrow(|p| {
            (self.pages.iter())
                .filter(|((of, ..), _)| of == src)
                .find_map(|(_, page)| p.get(&page.id)?.live.clone())
        })
    }

    fn edited(&mut self, src: &str) {
        // closed, not reloaded: the next frame opens it at its beginning, with no picture of the old document to come
        let open: Vec<_> = (self.pages.keys())
            .filter(|(of, ..)| of == src)
            .cloned()
            .collect();
        for key in open {
            self.close(&key);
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

#[cfg(test)]
mod load_tests {
    use super::{FAILED, LOST, Load, Loss, PageState, Seen, newer, takes};

    #[test]
    fn a_picture_from_before_going_back_is_not_the_pages() {
        let of = |marker, ask| Seen { marker, ask };
        let mut s = PageState::default();
        assert!(s.painted(of(35, 1), false));
        s.went_back();
        assert_eq!(s.seen, of(0, 0));
        // the old document (or the page before its seek ran) still shows frame 34
        assert!(!s.painted(of(35, 1), false));
        assert_eq!(s.seen, of(0, 0));
        // the page's own pictures: loading (0), then the frame asked for
        assert!(s.painted(of(0, 2), false));
        assert!(s.painted(of(34, 2), false));
        assert_eq!((s.marker_of(2), s.marker_of(1)), (34, 0));
        // once the page drew anew, the same marker again is the page's own
        assert!(s.painted(of(35, 1), false));
        assert_eq!(s.seen, of(35, 1));
    }

    #[test]
    fn a_picture_is_taken_once_its_page_still_has_its_context() {
        let of = |marker, ask| Seen { marker, ask };
        let mut s = PageState::default();
        assert!(s.painted(of(5, 1), true) && s.copied(of(5, 1)));
        assert!(!s.done);
        // the word on another picture says nothing of this one
        s.held(9, true);
        assert!(!s.done);
        s.held(1, true);
        assert!(s.done && s.loss.is_none());
        // wanted no more before the page answered
        s.copied(of(5, 1));
        s.wants(None);
        s.held(1, true);
        assert!(!s.done);
        // it lost it: its picture is not taken
        s.copied(of(5, 1));
        s.held(1, false);
        assert_eq!((s.done, s.loss), (false, Some(Loss::Context)));
    }

    #[test]
    fn a_load_cut_off_by_the_end_of_its_process_is_that_loss() {
        let ends = |order: [bool; 2], aborted| {
            let mut s = PageState::default();
            for load in order {
                if load {
                    s.load_failed("no".into(), aborted);
                } else {
                    s.process_ended();
                }
            }
            (s.load, s.loss)
        };
        for order in [[true, false], [false, true]] {
            assert_eq!(ends(order, true), (Load::Loading, Some(Loss::Process)));
            assert_eq!(ends(order, false).0, Load::Failed("no".into()));
        }
        let mut s = PageState::default();
        s.load_failed("no".into(), true);
        assert_eq!(s.load, Load::Failed("no".into()));
    }

    #[test]
    fn a_loss_is_of_the_document_that_said_it() {
        let of = |marker, ask| Seen { marker, ask };
        let mut s = PageState::default();
        assert!(s.painted(of(5, 1), true));
        assert!(s.painted(of(LOST, 2), true));
        s.lost_context(2);
        assert_eq!(s.loss, Some(Loss::Context));
        s.loads_again(2);
        assert_eq!(s.loss, None);
        // the document before, or the new one before it was sent anywhere: it says so again once it is
        s.lost_context(2);
        s.lost_context(0);
        assert_eq!(s.loss, None);
        s.lost_context(3);
        assert_eq!(s.loss, Some(Loss::Context));
        // loaded again without a context where it had one: no picture of the page
        s.loads_again(3);
        s.painted(of(5, 4), false);
        assert!(!s.copied(of(5, 4)));
        assert_eq!((s.done, s.loss), (false, Some(Loss::Context)));
        // but one it draws before it makes its context is
        s.loads_again(4);
        s.painted(of(3, 5), false);
        assert!(!s.copied(of(3, 5)));
        assert!(s.done && s.loss.is_none());
    }

    #[test]
    fn a_picture_of_an_ask_goes_nowhere_else() {
        assert!(newer(1, 0xffff) && !newer(0xffff, 1) && !newer(7, 7));
        // of the same frame, but asked with other parameters
        let of = |marker, ask| Seen { marker, ask };
        for (after, seen, taken) in [
            (None, of(5, 9), true),
            (None, of(5, 8), false),
            (None, of(4, 9), false),
            (Some(7), of(5, 9), true),
            (Some(7), of(4, 8), true),
            (Some(7), of(5, 7), false),
            (Some(7), of(0, 8), false),
            (Some(7), of(6, 8), false),
            (Some(7), of(FAILED, 9), false),
        ] {
            assert_eq!(takes(of(5, 9), after, seen), taken, "{after:?} {seen:?}");
        }
    }

    #[test]
    fn a_page_loads_goes_back_and_loads_again() {
        let l = Load::default();
        assert_eq!(l, Load::Loading);
        let l = l.ended();
        assert_eq!(l, Load::Ready);
        let l = l.reloaded();
        assert_eq!(l, Load::Loading);
        assert_eq!(l.ended(), Load::Ready);
    }

    #[test]
    fn a_failed_load_stays_failed() {
        let failed = Load::Failed("no such page".into());
        // CEF ends the load of its error page after the error
        assert_eq!(failed.clone().ended(), failed);
        assert_eq!(failed.clone().reloaded(), failed);
    }
}
