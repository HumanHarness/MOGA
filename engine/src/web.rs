//! The same engine in the browser: compiled to Wasm, drawing into a canvas over WebGPU. The page hands it display
//! lists (engine/display-list.ts, which runs in the page as it runs in Node) and the stage's faces.
//!
//!   const engine = await createEngine(canvas);
//!   engine.addFont(bytes, 'Google Sans Flex Variable', new Uint32Array([0, 255, …]));
//!   engine.draw(JSON.stringify(frame));

use vello::util::{RenderContext, RenderSurface};
use vello::wgpu;
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

use crate::scene::Frame;
use crate::{Gpu, Painter};

#[wasm_bindgen]
pub struct WebEngine {
    // kept alive: the surface and device belong to it
    _ctx: RenderContext,
    surface: RenderSurface<'static>,
    painter: Painter,
    gpu: Gpu,
}

/// Opens WebGPU on `canvas` and builds the renderer's pipelines. Fails where the browser has no WebGPU.
#[wasm_bindgen(js_name = createEngine)]
pub async fn create_engine(canvas: HtmlCanvasElement) -> Result<WebEngine, JsValue> {
    console_error_panic_hook::set_once();
    let (w, h) = (canvas.width().max(1), canvas.height().max(1));
    let mut ctx = RenderContext::new();
    let surface = ctx
        .instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas))
        .map_err(|e| JsValue::from_str(&format!("surface: {e}")))?;
    let surface = ctx
        .create_render_surface(surface, w, h, wgpu::PresentMode::AutoVsync)
        .await
        .map_err(|e| JsValue::from_str(&format!("WebGPU: {e}")))?;
    let dev = &ctx.devices[surface.dev_id];
    let gpu = Gpu::new(dev.device.clone(), dev.queue.clone()).map_err(|e| JsValue::from_str(&e))?;
    Ok(WebEngine {
        _ctx: ctx,
        surface,
        painter: Painter::new(),
        gpu,
    })
}

#[wasm_bindgen]
impl WebEngine {
    /// Adds a face (TTF, OTF or WOFF2) under `family`, for the code points in `ranges` (pairs, first and last).
    #[wasm_bindgen(js_name = addFont)]
    pub fn add_font(
        &mut self,
        bytes: &[u8],
        family: Option<String>,
        ranges: Vec<u32>,
    ) -> Result<(), JsValue> {
        let pairs: Vec<(u32, u32)> = ranges.chunks_exact(2).map(|p| (p[0], p[1])).collect();
        self.painter
            .add_font(bytes, family.as_deref(), &pairs)
            .map(|_| ())
            .map_err(|e| JsValue::from_str(&e))
    }

    /// Draws one frame (a display list as JSON) and shows it. Answers the items and glyphs it drew.
    pub fn draw(&mut self, frame: &str) -> Result<JsValue, JsValue> {
        let frame: Frame =
            serde_json::from_str(frame).map_err(|e| JsValue::from_str(&format!("frame: {e}")))?;
        let (w, h) = (frame.width.round() as u32, frame.height.round() as u32);
        if (w, h) != (self.surface.config.width, self.surface.config.height) {
            self._ctx.resize_surface(&mut self.surface, w, h);
        }
        let tally = self.painter.encode(&frame);
        self.gpu
            .draw(&self.painter.scene, &self.surface.target_view, w, h)
            .map_err(|e| JsValue::from_str(&e))?;
        let texture = match self.surface.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Err(JsValue::from_str("no surface texture this frame")),
        };
        let view = texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let mut enc = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        self.surface
            .blitter
            .copy(&self.gpu.device, &mut enc, &self.surface.target_view, &view);
        self.gpu.queue.submit([enc.finish()]);
        self.gpu.queue.present(texture);
        Ok(JsValue::from_str(&format!(
            "{{\"items\":{},\"glyphs\":{}}}",
            tally.items, tally.glyphs
        )))
    }

    /// Draws one frame into a texture of its own and answers its pixels (RGBA, row by row), as the native build's
    /// PNG holds them: what a check compares, since a headless browser does not always composite a WebGPU canvas.
    pub async fn pixels(&mut self, frame: &str) -> Result<Vec<u8>, JsValue> {
        let frame: Frame =
            serde_json::from_str(frame).map_err(|e| JsValue::from_str(&format!("frame: {e}")))?;
        let (w, h) = (frame.width.round() as u32, frame.height.round() as u32);
        self.painter.encode(&frame);
        let target = self.gpu.target(w, h);
        let view = target.create_view(&wgpu::TextureViewDescriptor::default());
        self.gpu
            .draw(&self.painter.scene, &view, w, h)
            .map_err(|e| JsValue::from_str(&e))?;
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
            .map_err(|_| JsValue::from_str("read back dropped"))?
            .map_err(|e| JsValue::from_str(&format!("map: {e}")))?;
        let data = buffer
            .slice(..)
            .get_mapped_range()
            .map_err(|e| JsValue::from_str(&format!("map: {e:?}")))?;
        let mut out = Vec::with_capacity((row * h) as usize);
        for y in 0..h as usize {
            out.extend_from_slice(&data[y * padded as usize..y * padded as usize + row as usize]);
        }
        Ok(out)
    }
}
