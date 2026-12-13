//! The same engine in the browser: compiled to Wasm, drawing into a canvas over WebGPU. The page hands it a source
//! (the TSX format, compiled and sampled here, as natively) or display lists as JSON (the bridge from current
//! projects), and the stage's faces.
//!
//!   const engine = await createEngine(canvas);
//!   engine.addFont(bytes, 'Noto Sans SC', new Uint32Array([0x4e00, 0x9fff, …]), 700, false);
//!   const { errors } = JSON.parse(engine.load(sourceText));   // diagnostics as JSON, as `moga-gpu --check`
//!   engine.drawAt(1.25);                                       // seconds

use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

use crate::format::{self, Comp};
use crate::gpu::{self, Renderer};
use crate::scene::Frame;
use crate::{FaceInfo, Painter};

#[wasm_bindgen]
pub struct WebEngine {
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    painter: Painter,
    gpu: Renderer,
    comp: Option<Comp>,
    /// the Studio's solo and hide: only these elements drawn (none: all), and these left out
    solo: Vec<String>,
    hidden: Vec<String>,
}

fn js(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}

fn parse(frame: &str) -> Result<Frame, JsValue> {
    serde_json::from_str(frame).map_err(|e| js(format!("frame: {e}")))
}

/// Opens WebGPU on `canvas` and builds the renderer's pipelines. Fails where the browser has no WebGPU.
#[wasm_bindgen(js_name = createEngine)]
pub async fn create_engine(canvas: HtmlCanvasElement) -> Result<WebEngine, JsValue> {
    console_error_panic_hook::set_once();
    let (w, h) = (canvas.width().max(1), canvas.height().max(1));
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas))
        .map_err(|e| js(format!("surface: {e}")))?;
    let (adapter, device, queue) = gpu::device(&instance, Some(&surface)).await.map_err(js)?;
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
        width: w,
        height: h,
        present_mode: wgpu::PresentMode::AutoVsync,
        desired_maximum_frame_latency: 2,
        alpha_mode: alpha,
        view_formats: vec![],
    };
    surface.configure(&device, &config);
    // a browser page names its fonts itself (addFont); the device's are not reachable from Wasm
    Ok(WebEngine {
        surface,
        config,
        painter: Painter::new(false),
        gpu: Renderer::with_output(device, queue, format),
        comp: None,
        solo: vec![],
        hidden: vec![],
    })
}

#[wasm_bindgen]
impl WebEngine {
    /// Adds a face (TTF, OTF or WOFF2) under `family`, for the code points in `ranges` (pairs, first and last), at
    /// `weight` (absent for a variable face).
    #[wasm_bindgen(js_name = addFont)]
    pub fn add_font(
        &mut self,
        bytes: &[u8],
        family: Option<String>,
        ranges: Vec<u32>,
        weight: Option<f32>,
        italic: Option<bool>,
    ) -> Result<(), JsValue> {
        let pairs: Vec<(u32, u32)> = ranges.chunks_exact(2).map(|p| (p[0], p[1])).collect();
        let face = FaceInfo {
            family: family.as_deref(),
            ranges: &pairs,
            weight,
            italic: italic.unwrap_or(false),
        };
        self.painter.add_font(bytes, face).map(|_| ()).map_err(js)
    }

    /// The faces a stylesheet declares, as JSON (`fonts::CssFace`): each file's url as written, relative to the sheet.
    #[wasm_bindgen(js_name = facesIn)]
    pub fn faces_in(css: &str) -> String {
        serde_json::to_string(&crate::fonts::faces_in(css)).unwrap_or_default()
    }

    /// Compiles a source in the engine's format and keeps it for [`WebEngine::draw_at`]. Answers its diagnostics and
    /// editable values as JSON, as `moga-gpu --check` prints them; with errors nothing is kept.
    pub fn load(&mut self, source: &str) -> String {
        let mut out = format::compile(source);
        self.comp = out.comp.take();
        serde_json::to_string(&out).unwrap_or_default()
    }

    /// As [`WebEngine::load`], for a source that imports components: `files` is JSON, `{ "path": "text", … }`, and
    /// `entry` the path of the composition.
    #[wasm_bindgen(js_name = loadFiles)]
    pub fn load_files(&mut self, entry: &str, files: &str) -> Result<String, JsValue> {
        let files: std::collections::HashMap<String, String> =
            serde_json::from_str(files).map_err(|e| js(format!("files: {e}")))?;
        let mut out = format::compile_files(entry, &|p| files.get(p).cloned());
        self.comp = out.comp.take();
        Ok(serde_json::to_string(&out).unwrap_or_default())
    }

    /// The loaded composition's size, frame rate and length, as JSON (`{ width, height, fps, duration }`); null when
    /// nothing is loaded.
    pub fn meta(&self) -> String {
        match &self.comp {
            Some(c) => serde_json::json!({
                "width": c.width,
                "height": c.height,
                "fps": c.fps,
                "duration": c.duration,
            })
            .to_string(),
            None => "null".into(),
        }
    }

    /// Draws the loaded source at `t` seconds and shows it. Answers the items and glyphs it drew.
    #[wasm_bindgen(js_name = drawAt)]
    pub fn draw_at(&mut self, t: f64) -> Result<JsValue, JsValue> {
        let frame = self.frame_at(t)?;
        self.show(&frame)
    }

    /// The loaded source's pixels at `t` seconds, as [`WebEngine::pixels`].
    #[wasm_bindgen(js_name = pixelsAt)]
    pub async fn pixels_at(&mut self, t: f64) -> Result<Vec<u8>, JsValue> {
        let frame = self.frame_at(t)?;
        self.read(&frame).await
    }

    /// Where the elements named (a JSON array of ids) are drawn at `t` seconds, as JSON: core/preview-boxes.ts
    /// `PreviewBox[]`.
    pub fn boxes(&mut self, t: f64, ids: &str) -> Result<String, JsValue> {
        let comp = self.comp.as_ref().ok_or_else(|| js("no source loaded"))?;
        let ids: Vec<String> = serde_json::from_str(ids).map_err(|e| js(&e.to_string()))?;
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        let painter = std::cell::RefCell::new(&mut self.painter);
        let measure = |item: &crate::scene::Item, span| painter.borrow_mut().laid(item, span, None);
        let got = comp.boxes(t, &ids, Some(&measure));
        serde_json::to_string(&got).map_err(|e| js(&e.to_string()))
    }

    /// What attribute `attr` of element `id` is at `t` seconds, at the element's own time, as JSON: a number, a
    /// string, true or false; null when it has no such value (an editor then shows the attribute as written).
    #[wasm_bindgen(js_name = valueAt)]
    pub fn value_at(&self, id: &str, attr: &str, t: f64) -> Result<String, JsValue> {
        let comp = self.comp.as_ref().ok_or_else(|| js("no source loaded"))?;
        Ok(comp
            .value_at(id, attr, t)
            .map_or_else(|| "null".into(), |v| v.to_string()))
    }

    /// The elements under the frame point (x, y) at `t` seconds, front to back, as a JSON array of ids.
    pub fn hit(&mut self, t: f64, x: f64, y: f64) -> Result<String, JsValue> {
        let comp = self.comp.as_ref().ok_or_else(|| js("no source loaded"))?;
        let painter = std::cell::RefCell::new(&mut self.painter);
        let measure = |item: &crate::scene::Item, span| painter.borrow_mut().laid(item, span, None);
        serde_json::to_string(&comp.hit(t, x, y, Some(&measure))).map_err(|e| js(&e.to_string()))
    }

    /// What the next frames draw as the Studio's solo and hide ask (JSON arrays of ids; empty: everything).
    #[wasm_bindgen(js_name = setShown)]
    pub fn set_shown(&mut self, solo: &str, hidden: &str) -> Result<(), JsValue> {
        self.solo = serde_json::from_str(solo).map_err(js)?;
        self.hidden = serde_json::from_str(hidden).map_err(js)?;
        Ok(())
    }

    fn frame_at(&mut self, t: f64) -> Result<Frame, JsValue> {
        let comp = self.comp.as_ref().ok_or_else(|| js("no source loaded"))?;
        if self.solo.is_empty() && self.hidden.is_empty() {
            let painter = &mut self.painter;
            return Ok(comp.frame_with(t, &mut |item, span| painter.laid(item, span, None)));
        }
        let solo: Vec<&str> = self.solo.iter().map(String::as_str).collect();
        let hidden: Vec<&str> = self.hidden.iter().map(String::as_str).collect();
        let painter = std::cell::RefCell::new(&mut self.painter);
        let measure = |item: &crate::scene::Item, span| painter.borrow_mut().laid(item, span, None);
        Ok(comp.frame_shown(t, &solo, &hidden, Some(&measure)))
    }

    /// Draws one frame (a display list as JSON) and shows it. Answers the items and glyphs it drew.
    pub fn draw(&mut self, frame: &str) -> Result<JsValue, JsValue> {
        let frame = parse(frame)?;
        self.show(&frame)
    }

    fn show(&mut self, frame: &Frame) -> Result<JsValue, JsValue> {
        let (prims, tally) = self.painter.paint(frame);
        if (prims.width, prims.height) != (self.config.width, self.config.height) {
            self.config.width = prims.width.max(1);
            self.config.height = prims.height.max(1);
            self.surface.configure(&self.gpu.device, &self.config);
        }
        let texture = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Err(js("no surface texture this frame")),
        };
        let view = texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        self.gpu.draw(&prims, &view);
        texture.present();
        Ok(JsValue::from_str(&format!(
            "{{\"items\":{},\"glyphs\":{}}}",
            tally.items, tally.glyphs
        )))
    }

    /// Draws one frame into a texture of its own and answers its pixels (RGBA, premultiplied, row by row): what a
    /// check compares, since a headless browser does not always composite a WebGPU canvas.
    pub async fn pixels(&mut self, frame: &str) -> Result<Vec<u8>, JsValue> {
        let frame = parse(frame)?;
        self.read(&frame).await
    }
}

impl WebEngine {
    async fn read(&mut self, frame: &Frame) -> Result<Vec<u8>, JsValue> {
        let (prims, _) = self.painter.paint(frame);
        let (w, h) = (prims.width, prims.height);
        let target = self.gpu.target(w, h);
        self.gpu.draw_target(
            &prims,
            &target.create_view(&wgpu::TextureViewDescriptor::default()),
        );
        let row = w * 4;
        let padded = row.div_ceil(256) * 256;
        let buffer = self.gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga-gpu read back"),
            size: (padded * h) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        enc.copy_texture_to_buffer(
            target.as_image_copy(),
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
        self.gpu.queue.submit([enc.finish()]);
        let (tx, rx) = futures_channel::oneshot::channel();
        buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        rx.await
            .map_err(|_| js("read back dropped"))?
            .map_err(|e| js(format!("map: {e}")))?;
        let data = buffer.slice(..).get_mapped_range();
        let mut out = Vec::with_capacity((row * h) as usize);
        for y in 0..h as usize {
            out.extend_from_slice(&data[y * padded as usize..y * padded as usize + row as usize]);
        }
        Ok(out)
    }
}
