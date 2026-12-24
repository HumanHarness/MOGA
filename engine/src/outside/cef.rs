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
/// How long an export waits, once a page shows [`FAILED`] or [`LATE`], for the message that says why.
const SAID_LIMIT: Duration = Duration::from_secs(2);
pub use super::PROMISE_LIMIT;

pub use super::SHIM;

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
            // on Chromium's headless platform. Where there is no GPU, WebGL (three.js) runs on SwiftShader, which
            // Chromium no longer falls back to by itself: without enable-unsafe-swiftshader a page has no WebGL context
            // and draws blank (#1547). "Unsafe" is about untrusted sites reaching a software GPU; these are the
            // project's own pages.
            #[cfg(not(target_os = "macos"))]
            for s in ["disable-gpu-compositing", "enable-unsafe-swiftshader"] {
                line.append_switch(Some(&s.into()));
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
    marker: u32,
    /// the earliest marker taken: `marker` in an export; in a preview, any frame newer than the texture holds, so a
    /// page that is late still moves on
    least: u32,
    target: Target,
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

impl Load {
    /// CEF ended the main frame's load (after a load error too, of its error page: the failure stands)
    fn ended(self) -> Load {
        match self {
            Load::Loading | Load::Ready => Load::Ready,
            Load::Failed(why) => Load::Failed(why),
        }
    }
    /// the page was reloaded to go back in time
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
    /// the marker of the last paint (frame + 1; 0 before the clock runs)
    marker: u32,
    want: Option<Want>,
    done: bool,
    /// the last `moga:` message the page logged (why a frame failed)
    said: Option<String>,
    /// what it was seen doing that its clock does not reach ([`OutsideRenderer::live`])
    live: Option<String>,
    /// the URL of the folder of a page of the project: what its frames are named by
    folder: Option<String>,
    /// whether the page has `window.seek` (it says so once it is ready): it goes back in time without a reload
    seeks: bool,
    /// the marker of the picture last copied into the engine's texture
    got: u32,
    /// the marker the page showed when it went back in time (0: it has not, or a newer picture came since)
    before: u32,
}

impl PageState {
    /// A picture's marker. False for the picture the page showed before it went back in time: it can still come after,
    /// as the page's seek has not run yet, or as Chromium keeps showing a reloaded page's old document until the new
    /// one draws its first frame. Going back asks for an earlier frame, so that marker is never the one wanted, and
    /// taken as the page's it reads as a page gone past the frame.
    fn painted(&mut self, marker: u32) -> bool {
        if self.before != 0 && marker == self.before {
            return false;
        }
        self.before = 0;
        self.marker = marker;
        true
    }

    /// The page goes back in time: pictures carrying the marker it shows now are from before
    fn went_back(&mut self) {
        self.before = self.marker;
        self.marker = 0;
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
) -> Option<u32> {
    let (w, h) = (surface.width() as i32, surface.height() as i32);
    // BGRA: green is byte 1
    read_surface(surface, |bgra, row| {
        marker_in(w, h, origin, css_h, scale, |x, y| bgra[y * row + x * 4 + 1])
    })?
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
                match page.load {
                    Load::Ready => {}
                    Load::Loading | Load::Failed(_) => return,
                }
                let vis = &info.extra.visible_rect;
                let origin = [vis.x, vis.y];
                let Some(marker) = read_marker(surface, origin, page.css[1], page.scale) else { return };
                if !page.painted(marker) {
                    return;
                }
                let Some(want) = page.want.as_ref() else { return };
                if marker < want.least.max(1) || marker > want.marker {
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
                match page.load {
                    Load::Ready => {}
                    Load::Loading | Load::Failed(_) => return,
                }
                // the picture is the whole view: the page at its top left
                let origin = [0, 0];
                let row = w as usize * 4;
                let Some(marker) = marker_in(w as i32, h as i32, origin, page.css[1], page.scale, |x, y| pixels[y * row + x * 4 + 1]) else { return };
                if !page.painted(marker) {
                    return;
                }
                let Some(want) = page.want.as_ref() else { return };
                if marker < want.least.max(1) || marker > want.marker {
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
                // after a load error CEF ends the load too (of its error page): the failure stands
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) {
                    s.load = std::mem::take(&mut s.load).ended();
                });
            }
        }
        fn on_load_error(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, _code: Errorcode, text: Option<&CefString>, url: Option<&CefString>) {
            let (Some(b), Some(f)) = (browser, frame) else { return };
            if f.is_main() == 1 {
                let why = format!("{} did not load: {}", url.map(|u| u.to_string()).unwrap_or_default(), text.map(|t| t.to_string()).unwrap_or_default());
                PAGES.with_borrow_mut(|p| if let Some(s) = p.get_mut(&b.identifier()) { s.load = Load::Failed(why); });
            }
        }
    }
}

wrap_resource_request_handler! {
    struct Fetches { _x: (), }
    impl ResourceRequestHandler {
        // every load goes ahead: the trait's default answer is RV_CANCEL (0), which would cancel the page itself
        fn on_before_resource_load(&self, browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut cef::Request>, _callback: Option<&mut Callback>) -> ReturnValue {
            if let (Some(b), Some(request)) = (browser, request) {
                let url = CefString::from(&request.url()).to_string();
                let web = ["http://", "https://", "ws://", "wss://"].iter().any(|s| url.starts_with(s));
                if web && !super::fixed_address(&url) {
                    let url: String = url.chars().take(200).collect();
                    // on CEF's IO thread, as below
                    let mut task = SeenLive::new(b.identifier(), format!("loads {url}"));
                    post_task(ThreadId::UI, Some(&mut task));
                } else if url.starts_with("file://") {
                    let mut task = SeenFile::new(b.identifier(), url);
                    post_task(ThreadId::UI, Some(&mut task));
                }
            }
            ReturnValue::CONTINUE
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
            if let Some(what) = m.strip_prefix("moga:live ") {
                seen_live(b.identifier(), what);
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
    /// the marker of the picture its texture holds (0: none yet)
    held: u32,
    /// Only a preview keeps its target between asks. A bake uses a disposable texture.
    preview_target: Option<Target>,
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
        let mut client = PageClient::new(
            Paints::new(()),
            Loads::new(()),
            Says::new(()),
            Requests::new(Fetches::new(())),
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
                preview_target: None,
                begun: None,
                used: self.frames,
            },
        );
        Ok(key)
    }

    fn close(&mut self, key: &(String, [u32; 2], u32)) {
        if let Some(page) = self.pages.remove(key) {
            if let Some(host) = page.browser.host() {
                host.close_browser(1);
            }
            PAGES.with_borrow_mut(|p| p.remove(&page.id));
        }
    }

    fn wait_loaded(id: i32, limit: Duration) -> Result<(), String> {
        let start = Instant::now();
        loop {
            match PAGES.with_borrow(|p| p.get(&id).map(|s| s.load.clone()).unwrap_or_default()) {
                Load::Failed(why) => return Err(why),
                Load::Ready => return Ok(()),
                Load::Loading => {}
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
    fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String> {
        let start = Instant::now();
        let fps = if request.fps > 0.0 { request.fps } else { 30.0 };
        let n = (request.t * fps + 1e-6).floor().max(0.0) as i64;
        let key = self.open(request.src, request.css, request.scale)?;
        let page = self.pages.get_mut(&key).unwrap();
        page.used = self.frames;
        let id = page.id;
        let preview = matches!(request.mode, Mode::Preview { .. });
        let marker = (n + 1) as u32;
        // A paint's marker describes just the texture it was copied into. Neither a completed
        // bake nor a late callback for another preview target fills this one.
        let changed = preview && page.preview_target.as_ref() != Some(target);
        if changed || !preview {
            page.preview_target = preview.then(|| target.clone());
            page.held = 0;
            PAGES.with_borrow_mut(|p| {
                if let Some(s) = p.get_mut(&id) {
                    s.want = None;
                    s.done = false;
                }
            });
        }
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
                s.went_back();
                if !s.seeks {
                    s.load = std::mem::take(&mut s.load).reloaded();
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
            match PAGES.with_borrow(|p| p.get(&id).map(|s| s.load.clone()).unwrap_or_default()) {
                Load::Failed(why) => return Err(why),
                Load::Ready => {}
                Load::Loading => return Ok(Got::Stale),
            }
        } else {
            Self::wait_loaded(id, Duration::from_secs(20))?;
        }
        let host = page.browser.host().ok_or("the page has no host")?;
        // the frame, and what the page reads at it (html-pages.md, section 3)
        let state = super::page_state(request);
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
                    target: target.clone(),
                });
            }
        });
        if let Mode::Preview { budget } = request.mode {
            if changed && again {
                host.invalidate(PaintElementType::default());
            }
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
                let (pending, loading, last, paints) = PAGES.with_borrow(|p| {
                    p.get(&page.id)
                        .map(|s| {
                            (
                                s.want.is_some() && !s.done,
                                match s.load {
                                    Load::Loading => true,
                                    Load::Ready | Load::Failed(_) => false,
                                },
                                s.last_paint,
                                s.paints,
                            )
                        })
                        .unwrap_or((false, false, None, 0))
                });
                // a page still loading has no frame asked of it yet, but loads only while CEF is pumped: it is waited
                // on too (on Linux a page pumped once an ask never finished loading)
                if loading {
                    waiting = true;
                    continue;
                }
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
        for page in self.pages.values_mut() {
            if page.used + 1 < frames {
                page.preview_target = None;
            }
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
    use super::{Load, PageState};

    #[test]
    fn a_picture_from_before_going_back_is_not_the_pages() {
        let mut s = PageState::default();
        assert!(s.painted(35));
        s.went_back();
        assert_eq!(s.marker, 0);
        // the old document (or the page before its seek ran) still shows frame 34
        assert!(!s.painted(35));
        assert_eq!(s.marker, 0);
        // the page's own pictures: loading (0), then the frame asked for
        assert!(s.painted(0));
        assert!(s.painted(34));
        assert_eq!(s.marker, 34);
        // once the page drew anew, the same marker again is the page's own
        assert!(s.painted(35));
        assert_eq!(s.marker, 35);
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
