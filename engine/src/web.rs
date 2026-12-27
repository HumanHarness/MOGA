//! The same engine in the browser: compiled to Wasm, run in the engine worker (`runtime/engine-worker.ts`), drawing
//! over WebGPU into an `OffscreenCanvas` the page transferred to it, or into no canvas at all (headless: frames are
//! only read back). It speaks the engine protocol (crate::protocol) and nothing else, so a host talks to it as it
//! talks to `moga-gpu --serve` natively.
//!
//!   const engine = await createEngine(offscreen);          // or an HTMLCanvasElement, or undefined for headless
//!   const a = await engine.handle(JSON.stringify({ op: 'load', entry, files }));
//!   JSON.parse(a.json);                                    // the answer; a.bytes holds pixels or is undefined
//!   await engine.handle(JSON.stringify({ op: 'font', family, ranges }), bytes);
//!   await engine.handle(JSON.stringify({ op: 'draw', at: { frame: 30, rate: { num: 30, den: 1 } } }));
//!
//! Requests are answered one at a time: a host waits for each answer before the next (the worker queues them).

use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;
use web_sys::{
    CanvasRenderingContext2d, HtmlCanvasElement, ImageData, OffscreenCanvas,
    OffscreenCanvasRenderingContext2d,
};

use crate::gpu::{self, Renderer};
use crate::mix::{CHANNELS, FilmSound, Samples, Sound};
use crate::protocol::{self, Request, Session, Step};
use crate::scene::Frame;

/// Where frames are shown: a canvas's WebGPU surface, or its 2D context on a fallback adapter.
enum Shown {
    Surface {
        surface: wgpu::Surface<'static>,
        config: wgpu::SurfaceConfiguration,
    },
    /// A fallback adapter (SwiftShader, drawing on the CPU) reads each frame back and puts it on the canvas in 2D:
    /// Chromium's software WebGPU draws and reads back correctly, but a canvas it presents to stays blank and the
    /// adapter stops answering afterwards. Its textures live in CPU memory, so the read back costs a copy, not a
    /// trip across a bus.
    Picture(Canvas2d),
}

/// A canvas's 2D context, on the page or in the engine worker.
enum Canvas2d {
    Element(HtmlCanvasElement, CanvasRenderingContext2d),
    Offscreen(OffscreenCanvas, OffscreenCanvasRenderingContext2d),
}

impl Canvas2d {
    fn new(target: &JsValue) -> Result<Self, JsValue> {
        let none = || js("the canvas has no 2D context");
        if let Some(c) = target.dyn_ref::<OffscreenCanvas>() {
            let cx = c.get_context("2d")?.ok_or_else(none)?;
            Ok(Canvas2d::Offscreen(c.clone(), cx.unchecked_into()))
        } else {
            let c: &HtmlCanvasElement = target.unchecked_ref();
            let cx = c.get_context("2d")?.ok_or_else(none)?;
            Ok(Canvas2d::Element(c.clone(), cx.unchecked_into()))
        }
    }

    /// Sizes the canvas to the frame and puts its pixels (straight RGBA, row by row) on it.
    fn put(&self, w: u32, h: u32, px: &mut [u8]) -> Result<(), String> {
        let picture = ImageData::new_with_u8_clamped_array_and_sh(wasm_bindgen::Clamped(px), w, h)
            .map_err(|e| format!("frame picture: {e:?}"))?;
        let put = match self {
            Canvas2d::Element(c, cx) => {
                if (c.width(), c.height()) != (w, h) {
                    c.set_width(w);
                    c.set_height(h);
                }
                cx.put_image_data(&picture, 0.0, 0.0)
            }
            Canvas2d::Offscreen(c, cx) => {
                if (c.width(), c.height()) != (w, h) {
                    c.set_width(w);
                    c.set_height(h);
                }
                cx.put_image_data(&picture, 0.0, 0.0)
            }
        };
        put.map_err(|e| format!("frame picture: {e:?}"))
    }
}

#[wasm_bindgen]
pub struct WebEngine {
    shown: Option<Shown>,
    session: Session,
    gpu: Renderer,
    /// the pass `planes` reads an export's frames through, made the first time
    convert: Option<crate::encode::Convert>,
}

/// An answer: its JSON, and the bytes beside it (a frame's pixels) when there are any.
#[wasm_bindgen(getter_with_clone)]
pub struct Answer {
    pub json: String,
    pub bytes: Option<Vec<u8>>,
}

fn answer(json: serde_json::Value) -> Answer {
    Answer {
        json: json.to_string(),
        bytes: None,
    }
}

/// The clock shim a page drawn by HTML-in-Canvas runs before its own scripts, as CEF runs it (engine/src/outside/shim.js).
#[wasm_bindgen(js_name = pageShim)]
pub fn page_shim() -> String {
    crate::outside::SHIM.to_owned()
}

/// The host's decoded sounds (stereo floats at 48 kHz, interleaved), read as the mix needs them.
struct HostSamples {
    /// how many frames each file has, by src
    frames: std::collections::HashMap<String, usize>,
    /// `(src, from, frames) => Float32Array`
    read: js_sys::Function,
}

impl Samples for HostSamples {
    fn frames(&mut self, src: &str) -> Result<usize, String> {
        Ok(self.frames.get(src).copied().unwrap_or(0))
    }

    fn read(&mut self, src: &str, at: usize, out: &mut [f32]) -> Result<(), String> {
        let frames = out.len() / CHANNELS;
        let read = self
            .read
            .call3(
                &JsValue::NULL,
                &src.into(),
                &(at as f64).into(),
                &(frames as f64).into(),
            )
            .map_err(|e| format!("{src}: {}", js_error(&e)))?;
        let pcm = read
            .dyn_into::<js_sys::Float32Array>()
            .ok()
            .filter(|pcm| pcm.length() as usize == out.len())
            .ok_or_else(|| format!("{src}: {frames} frames from {at} did not come"))?;
        pcm.copy_to(out);
        Ok(())
    }
}

/// What a thrown value says.
fn js_error(e: &JsValue) -> String {
    match e.dyn_ref::<js_sys::Error>() {
        Some(e) => e.message().into(),
        None => format!("{e:?}"),
    }
}

/// What [`open_mix`] is asked to mix.
#[derive(serde::Deserialize)]
struct MixAsked {
    sounds: Vec<Sound>,
    /// how many frames each file has, by src (none: a video with no sound of its own)
    frames: std::collections::HashMap<String, usize>,
    from: f64,
    len: f64,
    #[serde(default)]
    master: crate::sounds::Master,
}

/// A film's sound mixed as an export writes it ([`FilmSound`]). It needs no engine and no GPU, and holds a few blocks
/// of each sound heard, however long the film and its files are.
#[wasm_bindgen]
pub struct FilmMix {
    sound: FilmSound,
    samples: HostSamples,
    pcm: Vec<f32>,
}

/// Opens the mix `asked` for (JSON: [`MixAsked`]), its files read through `read(src, from, frames)`, which answers
/// at once with their samples; undefined when nothing sounds there.
#[wasm_bindgen(js_name = openMix)]
pub fn open_mix(asked: &str, read: js_sys::Function) -> Result<Option<FilmMix>, JsError> {
    let asked: MixAsked = serde_json::from_str(asked)?;
    let mut samples = HostSamples {
        frames: asked.frames,
        read,
    };
    let (from, len) = (asked.from, asked.len);
    let sound = FilmSound::new(&asked.sounds, &mut samples, from, len, &asked.master)
        .map_err(|e| JsError::new(&e))?;
    Ok(sound.map(|sound| FilmMix {
        sound,
        samples,
        pcm: Vec::new(),
    }))
}

#[wasm_bindgen]
impl FilmMix {
    /// Its next samples, interleaved; undefined once it is over.
    pub fn next(&mut self) -> Result<Option<Vec<f32>>, JsError> {
        let more = self
            .sound
            .next(&mut self.samples, &mut self.pcm)
            .map_err(|e| JsError::new(&e))?;
        Ok(more.then(|| self.pcm.clone()))
    }

    /// What it came to, once it is over: `{ loudness, limited }`.
    pub fn finish(self) -> String {
        let (loudness, limited) = self.sound.finish();
        serde_json::json!({ "loudness": loudness, "limited": limited }).to_string()
    }
}

/// Opens WebGPU and builds the renderer's pipelines, drawing to `target`: an `OffscreenCanvas` (in the engine
/// worker), an `HTMLCanvasElement` (on a page), or undefined for no surface. Fails where the browser has no WebGPU.
/// `on_lost` hears why when the browser takes the device away (its GPU process ended, the driver was reset): nothing
/// more is drawn by this engine, and what was being answered may never be.
#[wasm_bindgen(js_name = createEngine)]
pub async fn create_engine(
    target: JsValue,
    on_lost: Option<js_sys::Function>,
) -> Result<WebEngine, JsValue> {
    console_error_panic_hook::set_once();
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let (surface, size) = if let Some(c) = target.dyn_ref::<OffscreenCanvas>() {
        let size = (c.width(), c.height());
        (Some(wgpu::SurfaceTarget::OffscreenCanvas(c.clone())), size)
    } else if let Some(c) = target.dyn_ref::<HtmlCanvasElement>() {
        let size = (c.width(), c.height());
        (Some(wgpu::SurfaceTarget::Canvas(c.clone())), size)
    } else if target.is_undefined() || target.is_null() {
        (None, (1, 1))
    } else {
        return Err(js(
            "an engine draws to an OffscreenCanvas, a canvas or nothing",
        ));
    };
    // the adapter is chosen before the canvas is given a context: a WebGPU context taken on a fallback adapter
    // could not be swapped for the 2D one it then needs (a browser's adapters all present to its canvases)
    let (adapter, device, queue) = gpu::open(&instance, None).await.map_err(js)?;
    if let Some(on_lost) = on_lost {
        device.set_device_lost_callback(move |reason, why| {
            // let go of by this engine's own end
            if reason != wgpu::DeviceLostReason::Destroyed {
                let _ = on_lost.call1(&JsValue::NULL, &js(why));
            }
        });
    }
    let Some(surface) = surface else {
        return Ok(WebEngine::new(None, Renderer::new(device, queue)));
    };
    if adapter.get_info().device_type == wgpu::DeviceType::Cpu {
        return Ok(WebEngine::new(
            Some(Shown::Picture(Canvas2d::new(&target)?)),
            Renderer::new(device, queue),
        ));
    }
    let surface = instance
        .create_surface(surface)
        .map_err(|e| js(format!("surface: {e}")))?;
    let caps = surface.get_capabilities(&adapter);
    // the canvas's preferred format comes first (bgra8unorm on most), so the browser composites it without a copy;
    // the present pass writes it, and frames read back are drawn into the renderer's own format
    let format = caps
        .formats
        .iter()
        .copied()
        .find(|f| {
            matches!(
                f,
                wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Rgba8Unorm
            )
        })
        .ok_or_else(|| js(format!("the canvas offers none of {:?}", caps.formats)))?;
    let alpha = if caps
        .alpha_modes
        .contains(&wgpu::CompositeAlphaMode::PreMultiplied)
    {
        wgpu::CompositeAlphaMode::PreMultiplied
    } else {
        caps.alpha_modes[0]
    };
    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        color_space: wgpu::SurfaceColorSpace::Auto,
        width: size.0.max(1),
        height: size.1.max(1),
        present_mode: wgpu::PresentMode::AutoVsync,
        desired_maximum_frame_latency: 2,
        alpha_mode: alpha,
        view_formats: vec![],
    };
    surface.configure(&device, &config);
    // a browser page names its fonts itself (op `font`); the device's are not reachable from Wasm
    Ok(WebEngine::new(
        Some(Shown::Surface { surface, config }),
        Renderer::with_output(device, queue, format),
    ))
}

fn js(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}

#[wasm_bindgen]
impl WebEngine {
    /// Answers one request of the engine protocol (crate::protocol), with the bytes it carries (a face). An error is
    /// answered as `{ "error": "…" }`, never thrown.
    pub async fn handle(&mut self, request: &str, bytes: Option<Vec<u8>>) -> Answer {
        match self.step(request, bytes.as_deref()).await {
            Ok(a) => a,
            Err(e) => answer(serde_json::json!({ "error": e })),
        }
    }

    /// A new document cannot inherit another document's held textures or folder hashes.
    #[wasm_bindgen(js_name = resetPages)]
    pub fn reset_pages(&mut self, preview: bool) {
        let mut pages = self.session.handed.borrow_mut();
        *pages = Default::default();
        pages.preview_pages = preview;
    }

    /// The protocol's `outside` with a browser picture in place of bytes: a page's frame for `key` (a drawn frame's
    /// `pages`), copied to its texture on the GPU, transferred, never read back.
    #[wasm_bindgen(js_name = handPage)]
    pub fn hand_page(&mut self, key: &str, frame: f64, bitmap: web_sys::ImageBitmap) {
        self.session
            .handed
            .borrow_mut()
            .hand_bitmap(key, frame as i64, bitmap);
    }
}

impl WebEngine {
    /// An engine whose `<Html>` pages are the frames the page hands in (`outside`): a browser runs no outside renderer.
    fn new(shown: Option<Shown>, mut gpu: Renderer) -> Self {
        let session = Session::new(false);
        session.attach(&mut gpu);
        WebEngine {
            shown,
            session,
            gpu,
            convert: None,
        }
    }

    async fn step(&mut self, request: &str, bytes: Option<&[u8]>) -> Result<Answer, String> {
        let req: Request = serde_json::from_str(request).map_err(|e| format!("request: {e}"))?;
        let step = self.session.answer(req, bytes)?;
        self.session.leave(&mut self.gpu, &step);
        match step {
            Step::Done(v) => Ok(answer(v)),
            Step::Data(v, bytes) => Ok(Answer {
                json: v.to_string(),
                bytes: Some(bytes),
            }),
            Step::Show(frame) => self.show(&frame).await.map(answer),
            Step::Read(frame, width) => {
                let (w, h, px) =
                    protocol::read(&mut self.session.painter, &mut self.gpu, &frame, width).await?;
                Ok(Answer {
                    json: self.session.read_back(w, h).to_string(),
                    bytes: Some(px),
                })
            }
            Step::Planes(frame, size) => {
                let (w, h, px) = protocol::planes(
                    &mut self.session.painter,
                    &mut self.gpu,
                    &mut self.convert,
                    &frame,
                    size,
                )
                .await?;
                let mut json = self.session.read_back(w, h);
                json["layout"] = self.session.layout().into();
                Ok(Answer {
                    json: json.to_string(),
                    bytes: Some(px),
                })
            }
        }
    }

    /// Draws a frame and shows it on the canvas, sized to the frame; headless, draws it into a texture of its own.
    async fn show(&mut self, frame: &Frame) -> Result<serde_json::Value, String> {
        self.session.painter.draws_with(&self.gpu);
        let (prims, tally) = self.session.painter.paint(frame);
        let (surface, config) = match &mut self.shown {
            Some(Shown::Surface { surface, config }) => (surface, config),
            shown => {
                let (w, h) = (prims.width.max(1), prims.height.max(1));
                let target = self.gpu.target(w, h);
                self.gpu.draw_target(
                    &prims,
                    &target.create_view(&wgpu::TextureViewDescriptor::default()),
                );
                if let Some(why) = self.gpu.refused_frame() {
                    return Err(why.to_owned());
                }
                if let Some(Shown::Picture(canvas)) = shown {
                    let mut enc = self
                        .gpu
                        .device
                        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
                    let copy = protocol::Copy::new(&self.gpu.device, &mut enc, &[(&target, 4)]);
                    self.gpu.queue.submit([enc.finish()]);
                    let mut px = copy.take(&self.gpu.device, &self.gpu.queue).await?;
                    crate::outside::handed::unpremultiply(&mut px);
                    canvas.put(w, h, &mut px)?;
                }
                return Ok(self.session.drawn(tally));
            }
        };
        if (prims.width, prims.height) != (config.width, config.height) {
            config.width = prims.width.max(1);
            config.height = prims.height.max(1);
            surface.configure(&self.gpu.device, config);
        }
        let texture = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Err("no surface texture this frame".into()),
        };
        let view = texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        self.gpu.draw(&prims, &view);
        if let Some(why) = self.gpu.refused_frame() {
            return Err(why.to_owned());
        }
        self.gpu.queue.present(texture);
        Ok(self.session.drawn(tally))
    }
}
