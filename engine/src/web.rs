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
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use crate::gpu::{self, Renderer};
use crate::protocol::{self, Request, Session, Step};
use crate::scene::Frame;

/// Where frames are shown: a canvas's surface, or nowhere.
struct Shown {
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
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

/// Opens WebGPU and builds the renderer's pipelines, drawing to `target`: an `OffscreenCanvas` (in the engine
/// worker), an `HTMLCanvasElement` (on a page), or undefined for no surface. Fails where the browser has no WebGPU.
#[wasm_bindgen(js_name = createEngine)]
pub async fn create_engine(target: JsValue) -> Result<WebEngine, JsValue> {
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
    let surface = surface
        .map(|s| instance.create_surface(s))
        .transpose()
        .map_err(|e| js(format!("surface: {e}")))?;
    let (adapter, device, queue) = gpu::device(&instance, surface.as_ref()).await.map_err(js)?;
    let Some(surface) = surface else {
        return Ok(WebEngine::new(None, Renderer::new(device, queue)));
    };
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
        Some(Shown { surface, config }),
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
        match self.session.answer(req, bytes)? {
            Step::Done(v) => Ok(answer(v)),
            Step::Data(v, bytes) => Ok(Answer {
                json: v.to_string(),
                bytes: Some(bytes),
            }),
            Step::Show(frame) => self.show(&frame).map(answer),
            Step::Read(frame, width) => {
                let (w, h, px) =
                    protocol::read(&mut self.session.painter, &mut self.gpu, &frame, width).await?;
                Ok(Answer {
                    json: self.session.read_back(w, h).to_string(),
                    bytes: Some(px),
                })
            }
            Step::Planes(frame) => {
                let (w, h, px) = protocol::planes(
                    &mut self.session.painter,
                    &mut self.gpu,
                    &mut self.convert,
                    &frame,
                )
                .await?;
                let mut json = self.session.read_back(w, h);
                json["layout"] = "nv12".into();
                Ok(Answer {
                    json: json.to_string(),
                    bytes: Some(px),
                })
            }
        }
    }

    /// Draws a frame and shows it on the canvas, sized to the frame; headless, draws it into a texture of its own.
    fn show(&mut self, frame: &Frame) -> Result<serde_json::Value, String> {
        self.session.painter.draws_with(&self.gpu);
        let (prims, tally) = self.session.painter.paint(frame);
        let Some(shown) = &mut self.shown else {
            let target = self.gpu.target(prims.width.max(1), prims.height.max(1));
            self.gpu.draw_target(
                &prims,
                &target.create_view(&wgpu::TextureViewDescriptor::default()),
            );
            return Ok(self.session.drawn(tally));
        };
        if (prims.width, prims.height) != (shown.config.width, shown.config.height) {
            shown.config.width = prims.width.max(1);
            shown.config.height = prims.height.max(1);
            shown.surface.configure(&self.gpu.device, &shown.config);
        }
        let texture = match shown.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Err("no surface texture this frame".into()),
        };
        let view = texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        self.gpu.draw(&prims, &view);
        self.gpu.queue.present(texture);
        Ok(self.session.drawn(tally))
    }
}
