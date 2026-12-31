//! The camera panel's picture (#1503): a GPU view (`moga/camera`, nsh-gpu) that shows a camera's live frames on the
//! Studio's own wgpu device, in place of a web view's `getUserMedia` page. The camera panel itself
//! (`studio/features/camera.tsx`) keeps its native controls and its maths; this view only shows the picture it is
//! given room for, mirrored or not, and says what the camera is doing.
//!
//! Props: `run`, how many starts the panel asked (each starts the camera chosen again; 0: not yet); `device`, the
//! camera's id (`null` or none: the system's default); `mirror`, whether the picture shows as in a mirror. Events, in
//! the words the page used (so the panel did not change how it reads them): `devices` `{ devices: [{ id, label }] }`
//! when the cameras are listed (at each start and when one is plugged in or out), `live` `{ width, height, device }`
//! once frames come and whenever their size changes, `error` `{ name }`: `NotAllowedError` (the system or the person
//! refused), `NotFoundError` (no camera, or not the one asked for), `EndedError` (it stopped giving frames) or `Error`.
//!
//! Frames come on the platform's own capture thread into a [`Slot`], the newest kept and the rest dropped, and wake
//! the view; the render thread shows the newest on its next frame. On macOS the frame is the camera's own
//! IOSurface-backed pixel buffer, sampled by wgpu where it is (moga-gpu's `apple_surface`), with nothing copied; on
//! Windows Media Foundation's frame is copied up into a texture. The picture fills the view: the panel sizes the view
//! to the picture's own aspect (camera-view.ts), so nothing here fits or crops.
//!
//! A view taken down hands its camera to a short keep ([`KEEP`]): a panel dragged to another place mounts again at once
//! and takes the camera over, so its light does not blink off and on. Nobody takes it within the moment, and it stops.

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use nsh_gpu::{GpuContext, GpuFrame, GpuRenderer, GpuWaker, wgpu};
use serde_json::{Value as JsonValue, json};

#[cfg(target_os = "macos")]
mod apple;
#[cfg(target_os = "macos")]
use apple as platform;
#[cfg(target_os = "windows")]
mod mf;
#[cfg(target_os = "windows")]
use mf as platform;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod none;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use none as platform;

/// How long a camera let go of waits for a view to take it over before it stops.
const KEEP: Duration = Duration::from_millis(800);

/// A camera as the panel lists it.
pub(crate) struct Device {
    pub id: String,
    pub label: String,
}

/// A frame a camera gave.
pub(crate) enum Picture {
    /// The platform's own frame, sampled where it is (macOS: an IOSurface-backed pixel buffer).
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Shared(platform::Shared),
    /// 8-bit BGRA rows, top first, `width * 4` bytes each.
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    Pixels {
        width: u32,
        height: u32,
        bgra: Vec<u8>,
    },
}

impl Picture {
    fn size(&self) -> (u32, u32) {
        match self {
            Picture::Shared(s) => s.size(),
            Picture::Pixels { width, height, .. } => (*width, *height),
        }
    }
}

/// Where a running camera leaves its newest frame and what it has to say, for the view showing it.
#[derive(Default)]
pub(crate) struct Slot {
    frame: Mutex<Option<Picture>>,
    events: Mutex<Vec<(&'static str, JsonValue)>>,
    waker: Mutex<Option<GpuWaker>>,
    /// The id of the camera giving frames, once it is open.
    device: Mutex<String>,
}

impl Slot {
    /// The newest frame, in place of one not shown yet.
    #[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
    pub(crate) fn put(&self, picture: Picture) {
        *self.frame.lock().unwrap_or_else(|e| e.into_inner()) = Some(picture);
        self.wake();
    }

    /// An event for the panel, sent with the view's next frame.
    pub(crate) fn say(&self, name: &'static str, data: JsonValue) {
        self.events
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push((name, data));
        self.wake();
    }

    /// The cameras there are, said to the panel.
    pub(crate) fn list(&self, devices: &[Device]) {
        let devices: Vec<_> = devices
            .iter()
            .map(|d| json!({ "id": d.id, "label": d.label }))
            .collect();
        self.say("devices", json!({ "devices": devices }));
    }

    /// The camera that opened.
    #[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
    pub(crate) fn opened(&self, id: String) {
        *self.device.lock().unwrap_or_else(|e| e.into_inner()) = id;
    }

    /// It cannot give frames: `name` is one of the page's error names (see the module's comment).
    pub(crate) fn fail(&self, name: &'static str) {
        self.say("error", json!({ "name": name }));
    }

    fn wake(&self) {
        if let Some(w) = &*self.waker.lock().unwrap_or_else(|e| e.into_inner()) {
            w.wake();
        }
    }
}

/// A camera running: its slot, and the platform's capture, which stops when dropped.
struct Running {
    slot: Arc<Slot>,
    asked: Option<String>,
    _capture: platform::Capture,
}

/// The camera a view let go of last, and which letting go it was (so an older timer does not stop a newer one).
static KEPT: Mutex<Option<(u64, Running)>> = Mutex::new(None);
static LETS_GO: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn keep(running: Running) {
    let n = LETS_GO.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    *running.slot.waker.lock().unwrap_or_else(|e| e.into_inner()) = None;
    // one kept at most: the one before stops now
    let before = KEPT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace((n, running));
    drop(before);
    std::thread::spawn(move || {
        std::thread::sleep(KEEP);
        let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
        if kept.as_ref().is_some_and(|(m, _)| *m == n) {
            let gone = kept.take();
            drop(kept);
            drop(gone);
        }
    });
}

/// The kept camera when it is the one asked for; any other kept one stops.
fn take_kept(asked: &Option<String>) -> Option<Running> {
    let (_, running) = KEPT.lock().unwrap_or_else(|e| e.into_inner()).take()?;
    (running.asked == *asked).then_some(running)
}

/// The shader: the picture over the whole view, turned about its vertical axis when mirrored. The texture holds the
/// camera's sRGB-encoded values as they are (`Bgra8Unorm`); into an sRGB target they are decoded first, as the target
/// encodes again on write.
const SHADER: &str = r#"
struct Look { mirror: f32, decode: f32, pad0: f32, pad1: f32 };
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var linear_sampler: sampler;
@group(0) @binding(2) var<uniform> look: Look;

struct Out { @builtin(position) position: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    var out: Out;
    out.position = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2f(p.x, 1.0 - p.y);
    return out;
}

fn linear(c: vec3f) -> vec3f {
    return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
    var uv = in.uv;
    if look.mirror > 0.5 { uv.x = 1.0 - uv.x; }
    var c = textureSample(picture, linear_sampler, uv).rgb;
    if look.decode > 0.5 { c = linear(c); }
    return vec4f(c, 1.0);
}
"#;

/// What draws, made for the target's format.
struct Gpu {
    format: wgpu::TextureFormat,
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    look: wgpu::Buffer,
}

impl Gpu {
    fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-camera"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-camera"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("moga-camera"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("moga-camera"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vs"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("moga-camera"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let look = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga-camera look"),
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Gpu {
            format,
            pipeline,
            layout,
            sampler,
            look,
        }
    }
}

/// The frame shown: its texture's binding, and the platform's frame it may alias, kept while it is drawn.
struct Shown {
    bind: wgpu::BindGroup,
    /// The texture frames copied up go into, reused while their size stays (Pixels only).
    upload: Option<wgpu::Texture>,
    /// The platform frame the texture aliases (Shared only): it goes back to the camera once the GPU is done with it.
    held: Option<platform::Shared>,
}

/// The `moga/camera` renderer.
pub(crate) struct Camera {
    device: Option<(wgpu::Device, wgpu::Queue)>,
    waker: Option<GpuWaker>,
    /// The camera asked for (None: the default), whether mirrored, the starts asked and the one done.
    asked: Option<String>,
    mirror: bool,
    run: u64,
    started: u64,
    running: Option<Running>,
    gpu: Option<Gpu>,
    shown: Option<Shown>,
    /// The size last said with `live`.
    said: Option<(u32, u32)>,
}

impl Camera {
    pub(crate) fn new() -> Self {
        Camera {
            device: None,
            waker: None,
            asked: None,
            mirror: true,
            run: 0,
            started: 0,
            running: None,
            gpu: None,
            shown: None,
            said: None,
        }
    }

    /// Starts the camera asked for: the kept one when it is that one, else a new capture.
    fn start(&mut self) {
        // the one running stops first, so a camera that can be opened once is free for the next
        self.running = None;
        self.shown = None;
        self.said = None;
        let running = take_kept(&self.asked).unwrap_or_else(|| {
            let slot = Arc::new(Slot::default());
            Running {
                _capture: platform::Capture::start(self.asked.clone(), slot.clone()),
                slot,
                asked: self.asked.clone(),
            }
        });
        *running.slot.waker.lock().unwrap_or_else(|e| e.into_inner()) = self.waker.clone();
        running.slot.wake();
        self.running = Some(running);
    }

    /// Takes the newest frame, if one came, as the one shown.
    fn take_frame(&mut self, frame: &mut GpuFrame<'_>) {
        let Some(running) = &self.running else { return };
        let Some(picture) = running
            .slot
            .frame
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        else {
            return;
        };
        let (Some((device, queue)), Some(gpu)) = (&self.device, &self.gpu) else {
            return;
        };
        let size = picture.size();
        let (view, upload, held) = match picture {
            Picture::Shared(shared) => {
                let Some(texture) = shared.texture(device) else {
                    return;
                };
                (texture.create_view(&Default::default()), None, Some(shared))
            }
            Picture::Pixels {
                width,
                height,
                bgra,
            } => {
                let texture = match self.shown.as_mut().and_then(|s| s.upload.take()) {
                    Some(t) if (t.width(), t.height()) == (width, height) => t,
                    _ => device.create_texture(&wgpu::TextureDescriptor {
                        label: Some("moga-camera frame"),
                        size: wgpu::Extent3d {
                            width,
                            height,
                            depth_or_array_layers: 1,
                        },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format: wgpu::TextureFormat::Bgra8Unorm,
                        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                        view_formats: &[],
                        texture_binding_view_dimension: None,
                    }),
                };
                queue.write_texture(
                    texture.as_image_copy(),
                    &bgra,
                    wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(width * 4),
                        rows_per_image: Some(height),
                    },
                    texture.size(),
                );
                (
                    texture.create_view(&Default::default()),
                    Some(texture),
                    None,
                )
            }
        };
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("moga-camera"),
            layout: &gpu.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&gpu.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: gpu.look.as_entire_binding(),
                },
            ],
        });
        // the frame shown before may still be read by the GPU: it goes back to the camera once that is done
        if let Some(before) = self.shown.take().and_then(|s| s.held) {
            frame.on_gpu_done(move || {
                let _held = before;
            });
        }
        self.shown = Some(Shown { bind, upload, held });
        if self.said != Some(size) {
            self.said = Some(size);
            let id = running
                .slot
                .device
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone();
            frame.emit(
                "live",
                json!({ "width": size.0, "height": size.1, "device": id }),
            );
        }
    }
}

impl GpuRenderer for Camera {
    fn preferred_backend() -> Option<wgpu::Backend> {
        crate::PREVIEW_BACKEND
    }

    fn prepare(&mut self, cx: &GpuContext<'_>) {
        self.device = Some((cx.device().clone(), cx.queue().clone()));
        self.waker = Some(cx.waker());
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        match name {
            "run" => self.run = value.and_then(JsonValue::as_u64).unwrap_or(0),
            "device" => self.asked = value.and_then(JsonValue::as_str).map(str::to_owned),
            "mirror" => self.mirror = value.and_then(JsonValue::as_bool).unwrap_or(true),
            _ => {}
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        if self.run != self.started {
            self.started = self.run;
            self.start();
        }
        let format = frame.format();
        if let Some((device, _)) = &self.device
            && self.gpu.as_ref().is_none_or(|g| g.format != format)
        {
            self.gpu = Some(Gpu::new(device, format));
        }
        if let Some(running) = &self.running {
            let events = std::mem::take(
                &mut *running
                    .slot
                    .events
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()),
            );
            for (name, data) in events {
                frame.emit(name, data);
            }
        }
        self.take_frame(frame);
        let (Some((_, queue)), Some(gpu)) = (&self.device, &self.gpu) else {
            return;
        };
        let look = [
            if self.mirror { 1.0f32 } else { 0.0 },
            if format.remove_srgb_suffix() != format {
                1.0
            } else {
                0.0
            },
            0.0,
            0.0,
        ];
        let bytes: Vec<u8> = look.iter().flat_map(|v| v.to_le_bytes()).collect();
        queue.write_buffer(&gpu.look, 0, &bytes);
        let target = frame.target().clone();
        let mut pass = frame
            .encoder()
            .begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("moga-camera"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        // until a frame comes the view's background shows through (the panel's "starting" cover)
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
        if let Some(shown) = &self.shown {
            pass.set_pipeline(&gpu.pipeline);
            pass.set_bind_group(0, &shown.bind, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

impl Drop for Camera {
    fn drop(&mut self) {
        if let Some(running) = self.running.take() {
            keep(running);
        }
    }
}

#[cfg(test)]
mod tests {
    /// The shader compiles only when the view first draws, on the device: a mistake there shows nothing and only
    /// logs. naga at wgpu's version parses and validates it here instead.
    #[test]
    fn shader_is_valid_wgsl() {
        let module = naga::front::wgsl::parse_str(super::SHADER).expect("the camera shader parses");
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .expect("the camera shader validates");
    }
}
