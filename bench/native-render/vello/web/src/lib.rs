//! The painter in a page: frames drawn with WebGPU into a canvas, from the same display lists and the same Rust as
//! mogapaint. The page builds each frame's display list (display-list.ts) and calls draw; fonts and pictures are
//! fetched and decoded by the page and handed in.
use serde_json::Value;
use std::collections::HashMap;
use vbench::{Painter, color, fonts_from};
use wasm_bindgen::prelude::*;
mod blit;
use blit::Premul;

#[wasm_bindgen]
pub struct Stage {
    device: wgpu::Device,
    queue: wgpu::Queue,
    surface: wgpu::Surface<'static>,
    format: wgpu::TextureFormat,
    size: (u32, u32),
    painter: Painter,
    blit: Premul,
    target: Option<(u32, u32, wgpu::Texture, wgpu::TextureView)>,
    font_files: HashMap<String, Vec<u8>>,
    /// the playhead's ring: each clip's decoded frames kept as textures (frame number, Vello's handle on it), the ones
    /// farthest from the playhead given up first once a clip holds `ring` of them
    frames: HashMap<String, Vec<(i64, vello::peniko::ImageData, wgpu::Texture)>>,
    ring: usize,
    /// each code layer's last picture of its canvases, as a texture redrawn in place
    codes: HashMap<String, (vello::peniko::ImageData, wgpu::Texture)>,
}

#[wasm_bindgen]
impl Stage {
    /// A stage drawing into `canvas` with WebGPU.
    pub async fn create(canvas: web_sys::HtmlCanvasElement) -> Result<Stage, JsValue> {
        console_error_panic_hook::set_once();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::BROWSER_WEBGPU,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let surface = instance
            .create_surface(wgpu::SurfaceTarget::Canvas(canvas))
            .map_err(|e| JsValue::from_str(&format!("surface: {e}")))?;
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                ..Default::default()
            })
            .await
            .map_err(|e| JsValue::from_str(&format!("adapter: {e}")))?;
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                required_limits: adapter.limits(),
                ..Default::default()
            })
            .await
            .map_err(|e| JsValue::from_str(&format!("device: {e}")))?;
        // WebGPU errors to the console, where a check reads them
        device.on_uncaptured_error(std::sync::Arc::new(|e: wgpu::Error| {
            web_sys::console::error_1(&JsValue::from_str(&format!("webgpu: {e}")));
        }));
        device.set_device_lost_callback(|reason, msg| {
            web_sys::console::error_1(&JsValue::from_str(&format!(
                "webgpu device lost: {reason:?} {msg}"
            )));
        });
        let caps = surface.get_capabilities(&adapter);
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| !f.is_srgb())
            .unwrap_or(caps.formats[0]);
        let stage = Stage {
            blit: Premul::new(&device, format),
            painter: Painter::new(&device, fonts_from(&Value::Array(vec![]), |_| vec![])),
            device,
            queue,
            surface,
            format,
            size: (0, 0),
            target: None,
            font_files: HashMap::new(),
            frames: HashMap::new(),
            ring: 60,
            codes: HashMap::new(),
        };
        Ok(stage)
    }

    /// One font file fonts.py made, under its file name.
    pub fn add_font_file(&mut self, name: String, bytes: Vec<u8>) {
        self.font_files.insert(name, bytes);
    }

    /// Registers the faces fonts.py's manifest lists, from the files added.
    pub fn load_fonts(&mut self, manifest: &str) -> Result<(), JsValue> {
        let m: Value =
            serde_json::from_str(manifest).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let files = &self.font_files;
        self.painter.tx.fcx = fonts_from(&m, |f| files.get(f).cloned().unwrap_or_default());
        Ok(())
    }

    /// A picture the page decoded (RGBA, straight alpha), under the src its ops name.
    pub fn add_picture(&mut self, src: String, w: u32, h: u32, rgba: Vec<u8>) {
        if let Some(img) = image::RgbaImage::from_raw(w, h, rgba) {
            self.painter.tx.media.add_picture(&src, img);
        }
    }

    /// The last frame drawn, read back from the GPU as RGBA rows (checks; the canvas itself may not be readable).
    pub async fn snapshot(&self) -> Result<Vec<u8>, JsValue> {
        let (w, h, tex, _) = self.target.as_ref().ok_or("nothing drawn yet")?;
        let (w, h) = (*w, *h);
        let bpr = (w * 4).div_ceil(256) * 256;
        let buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: (bpr * h) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = self.device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            tex.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bpr),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit([enc.finish()]);
        let (tx, rx) = futures_channel::oneshot::channel();
        buf.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        rx.await
            .map_err(|_| "map cancelled")?
            .map_err(|e| JsValue::from_str(&format!("map: {e}")))?;
        let data = buf.slice(..).get_mapped_range().unwrap();
        let mut out = Vec::with_capacity((w * h * 4) as usize);
        for row in 0..h as usize {
            out.extend_from_slice(&data[row * bpr as usize..row * bpr as usize + w as usize * 4]);
        }
        Ok(out)
    }

    /// Clears the canvas to one colour (a check that presenting works).
    pub fn clear(&mut self, r: f64, g: f64, b: f64) {
        let out = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return,
        };
        let view = out.texture.create_view(&Default::default());
        let mut enc = self.device.create_command_encoder(&Default::default());
        enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color { r, g, b, a: 1.0 }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        self.queue.submit([enc.finish()]);
        self.queue.present(out);
    }

    /// Draws one frame (a display-list frame as JSON) and shows it.
    pub fn draw(&mut self, frame: &str, matte: &str) -> Result<usize, JsValue> {
        let fr: Value =
            serde_json::from_str(frame).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let (w, h) = (
            fr["width"].as_u64().unwrap_or(1920) as u32,
            fr["height"].as_u64().unwrap_or(1080) as u32,
        );
        self.resize(w, h);
        let view = &self.target.as_ref().unwrap().3;
        let matte = color(matte, 1.0).unwrap_or(vello::peniko::Color::BLACK);
        let ops = self
            .painter
            .render(&self.device, &self.queue, fr, view, matte);
        let out = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Ok(ops),
        };
        let mut enc = self.device.create_command_encoder(&Default::default());
        self.blit.copy(
            &self.device,
            &mut enc,
            view,
            &out.texture.create_view(&Default::default()),
        );
        self.queue.submit([enc.finish()]);
        self.queue.present(out);
        Ok(ops)
    }

    /// How many frames of each clip the ring keeps on the GPU.
    pub fn set_ring(&mut self, n: usize) {
        self.ring = n.max(1);
    }

    /// Whether frame n of a clip is in the ring.
    pub fn has_frame(&self, src: &str, n: f64) -> bool {
        let n = n as i64;
        self.frames
            .get(src)
            .is_some_and(|v| v.iter().any(|f| f.0 == n))
    }

    /// Frame n of a clip, as the browser decoded it (WebCodecs), copied GPU to GPU into a texture of the ring. The
    /// page may close the VideoFrame once this returns.
    pub fn add_frame(&mut self, src: &str, n: f64, frame: &web_sys::VideoFrame) {
        let n = n as i64;
        let (w, h) = (frame.display_width(), frame.display_height());
        let ring = self.ring;
        let v = self.frames.entry(src.to_string()).or_default();
        if v.iter().any(|f| f.0 == n) {
            return;
        }
        // full: give up the frame farthest from this one, and reuse its texture
        let mut reuse = None;
        if v.len() >= ring {
            let far = (0..v.len()).max_by_key(|&i| (v[i].0 - n).abs()).unwrap();
            let (_, img, tex) = v.swap_remove(far);
            self.painter.renderer.unregister_texture(img);
            if (tex.width(), tex.height()) == (w, h) {
                reuse = Some(tex);
            }
        }
        let tex = reuse.unwrap_or_else(|| {
            self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("clip frame"),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::COPY_SRC
                    | wgpu::TextureUsages::COPY_DST
                    | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            })
        });
        self.queue.copy_external_image_to_texture(
            &wgpu::CopyExternalImageSourceInfo {
                source: wgpu::ExternalImageSource::VideoFrame(Clone::clone(frame)),
                origin: wgpu::Origin2d::ZERO,
                flip_y: false,
            },
            wgpu::CopyExternalImageDestInfo {
                texture: &tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
                color_space: wgpu::PredefinedColorSpace::Srgb,
                premultiplied_alpha: true,
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        let img = self.painter.renderer.register_texture(tex.clone());
        v.push((n, img, tex));
    }

    /// Which frame of a clip the next draw shows: one in the ring (true), else none (false: the clip is left out).
    pub fn show_frame(&mut self, src: &str, n: f64) -> bool {
        let n = n as i64;
        let img = self
            .frames
            .get(src)
            .and_then(|v| v.iter().find(|f| f.0 == n))
            .map(|f| f.1.clone());
        let ok = img.is_some();
        self.painter.tx.media.show(src, img);
        ok
    }

    /// A code layer's canvases as the page drew them this frame: copied on the GPU into the layer's texture, which
    /// the next draw shows wherever the list names `code:<id>`.
    pub fn add_code(&mut self, id: &str, bmp: &web_sys::ImageBitmap) {
        let (w, h) = (bmp.width(), bmp.height());
        if w == 0 || h == 0 {
            return;
        }
        let src = format!("code:{id}");
        let fits = self
            .codes
            .get(&src)
            .is_some_and(|(_, t)| (t.width(), t.height()) == (w, h));
        if !fits {
            if let Some((img, _)) = self.codes.remove(&src) {
                self.painter.renderer.unregister_texture(img);
            }
            let tex = self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("code layer"),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::COPY_SRC
                    | wgpu::TextureUsages::COPY_DST
                    | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            });
            let img = self.painter.renderer.register_texture(tex.clone());
            self.codes.insert(src.clone(), (img, tex));
        }
        let (img, tex) = self.codes.get(&src).unwrap();
        // Vello takes straight alpha from a registered texture
        self.queue.copy_external_image_to_texture(
            &wgpu::CopyExternalImageSourceInfo {
                source: wgpu::ExternalImageSource::ImageBitmap(Clone::clone(bmp)),
                origin: wgpu::Origin2d::ZERO,
                flip_y: false,
            },
            wgpu::CopyExternalImageDestInfo {
                texture: tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
                color_space: wgpu::PredefinedColorSpace::Srgb,
                premultiplied_alpha: false,
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        let img = img.clone();
        self.painter.renderer.mark_override_image_dirty(&img);
        self.painter.tx.media.show(&src, Some(img));
    }

    /// Frames the ring holds, all clips together.
    pub fn ring_frames(&self) -> usize {
        self.frames.values().map(Vec::len).sum()
    }

    /// A .cube LUT's text, for grades that name `path`.
    pub fn add_lut(&mut self, path: &str, text: &str) -> bool {
        vbench::add_cube(path, text)
    }

    /// What the last frame's elements cover, in paint order: [[id, x0, y0, x1, y1], …] in frame px (JSON).
    pub fn hits(&self) -> String {
        let v: Vec<Value> = self
            .painter
            .tx
            .hits
            .iter()
            .map(|(id, r)| serde_json::json!([id, r.x0, r.y0, r.x1, r.y1]))
            .collect();
        Value::Array(v).to_string()
    }

    /// Sizes the canvas's surface and the frame texture to w × h.
    pub fn resize(&mut self, w: u32, h: u32) {
        if self.size != (w, h) {
            self.surface.configure(
                &self.device,
                &wgpu::SurfaceConfiguration {
                    usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                    format: self.format,
                    width: w,
                    height: h,
                    present_mode: wgpu::PresentMode::Fifo,
                    desired_maximum_frame_latency: 1,
                    alpha_mode: wgpu::CompositeAlphaMode::PreMultiplied,
                    view_formats: vec![],
                    color_space: Default::default(),
                },
            );
            self.size = (w, h);
        }
        if self.target.as_ref().map(|t| (t.0, t.1)) != Some((w, h)) {
            let tex = self.device.create_texture(&wgpu::TextureDescriptor {
                label: None,
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::STORAGE_BINDING
                    | wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            });
            let view = tex.create_view(&Default::default());
            self.target = Some((w, h, tex, view));
        }
    }
}
