//! Plays MOGA's baked preview frames (`out/baked/frames/<key>.rgba.z`, src/baked.rs) in a window at the film's rate:
//! read and decoded on worker threads, uploaded to one GPU texture and drawn to the screen, with no browser between.
//! What a baked frame costs from the disk to the screen, for the Studio's preview on the wgpu engine
//! (docs/decisions/studio.md, "Live or baked").
//!
//!   moga-baked --list frames.txt --width 3840 --height 2160 --fps 30 [--threads 6] [--loops 1] [--vsync]
//!   moga-baked --list frames.txt --width 3840 --height 2160 --decode-only [--fresh | --chunk-threads 8]
//!
//! `--fresh` decodes every frame into a new buffer with a new Zstandard context, to compare with keeping them;
//! `--chunk-threads` decodes each frame's chunks (MOG2) on that many threads at once, for how soon one frame is back.
//!
//! `frames.txt` names one frame file per line, in the film's order. A read starts
//! only when it can arrive before its frame is due, and never more than
//! `--threads` frames ahead at once. A frame not decoded when it is due is missed: the one before stays on screen.
//! At the end it prints a JSON summary: frames shown and missed, and the median and 95th percentile of reading the
//! file, decoding it, uploading it and drawing it.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Instant;

use moga_gpu::baked;
use moga_gpu::gpu;
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::window::{Window, WindowId};

const SHADER: &str = "
@group(0) @binding(0) var pic: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), uv);
}
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(pic, smp, v.uv); }
";

/// One decoded frame and what it cost on its worker.
struct Decoded {
    px: Vec<u8>,
    read_ms: f64,
    decode_ms: f64,
    steps: baked::Steps,
}

/// What the workers and the window share.
struct Shared {
    files: Vec<String>,
    size: usize,
    threads: usize,
    /// The frame on screen; -1 before the first.
    playhead: AtomicI64,
    /// Frames ahead of the playhead a read must start to arrive in time: the average read, in frames.
    late: AtomicI64,
    next: Mutex<i64>,
    ready: Mutex<HashMap<usize, Option<Decoded>>>,
    /// Frames a worker has started on, so a miss can say whether its read was late or never started.
    started: Mutex<std::collections::HashSet<usize>>,
    /// Pixel buffers the window has uploaded, for the workers to decode into again (`--fresh`: none kept).
    pool: Mutex<Vec<Vec<u8>>>,
    fresh: bool,
    wake: Condvar,
    stop: AtomicBool,
}

impl Shared {
    /// The next frame worth reading: past the playhead by at least `late`, and within `threads * 2` of the first such.
    fn take(&self) -> Option<usize> {
        let mut next = self.next.lock().unwrap();
        loop {
            if self.stop.load(Ordering::Relaxed) {
                return None;
            }
            let at = self.playhead.load(Ordering::Relaxed);
            let first = at + 1 + self.late.load(Ordering::Relaxed);
            if *next < first {
                *next = first;
            }
            // At most `threads * 2` frames from the first still in time. Counted from that frame, not the playhead:
            // once a read took longer than that many frames, a window counted from the playhead lay wholly before
            // the first frame worth starting, nothing started, no read finished to bring `late` down, and playing
            // stalled (bench/live-or-bake section E: 7 of 600 frames shown, once in ten runs at 4K 120 fps).
            // Past the last frame a worker waits: the next loop starts reading from the first again.
            if *next < self.files.len() as i64 && *next < first.max(0) + self.threads as i64 * 2 {
                let n = *next as usize;
                *next += 1;
                self.started.lock().unwrap().insert(n);
                return Some(n);
            }
            next = self
                .wake
                .wait_timeout(next, std::time::Duration::from_millis(2))
                .unwrap()
                .0;
        }
    }
}

fn worker(s: Arc<Shared>, fps: f64) {
    let mut avg = 0.0f64;
    let mut decoder = baked::Decoder::new();
    while let Some(n) = s.take() {
        let t0 = Instant::now();
        let path = &s.files[n];
        let bytes = std::fs::read(path);
        let read_ms = t0.elapsed().as_secs_f64() * 1e3;
        let t1 = Instant::now();
        let mut steps = baked::Steps::default();
        let name = std::path::Path::new(path)
            .file_name()
            .and_then(|f| f.to_str())
            .unwrap_or("");
        let mut px = if s.fresh {
            None
        } else {
            s.pool.lock().unwrap().pop()
        }
        .unwrap_or_else(|| vec![0u8; s.size]);
        let px = bytes
            .ok()
            .and_then(|b| decoder.decode_into(name, &b, &mut px, &mut steps).ok())
            .map(|()| px);
        let decode_ms = t1.elapsed().as_secs_f64() * 1e3;
        let total = read_ms + decode_ms;
        avg = if avg == 0.0 {
            total
        } else {
            avg * 0.8 + total * 0.2
        };
        s.late
            .store((avg * fps / 1e3).ceil() as i64, Ordering::Relaxed);
        s.ready.lock().unwrap().insert(
            n,
            px.map(|px| Decoded {
                px,
                read_ms,
                decode_ms,
                steps,
            }),
        );
    }
}

struct Run {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    device: wgpu::Device,
    queue: wgpu::Queue,
    texture: wgpu::Texture,
    pipeline: wgpu::RenderPipeline,
    group: wgpu::BindGroup,
    adapter: String,
}

#[derive(Default)]
struct Stats {
    shown: usize,
    missed: usize,
    /// of the missed: due while the window was still drawing an earlier frame, though decoded in time
    missed_decoded: usize,
    /// due while its read was still running
    missed_in_flight: usize,
    /// due before any worker started its read (too late to start, or every worker busy)
    missed_not_started: usize,
    unreadable: usize,
    draw_ms: Vec<f64>,
    read_ms: Vec<f64>,
    decode_ms: Vec<f64>,
    steps: Vec<baked::Steps>,
    upload_ms: Vec<f64>,
    gpu_ms: Vec<f64>,
    frame_ms: Vec<f64>,
}

struct App {
    shared: Arc<Shared>,
    width: u32,
    height: u32,
    fps: f64,
    loops: usize,
    vsync: bool,
    run: Option<Run>,
    start: Option<Instant>,
    last: Option<Instant>,
    shown: i64,
    stats: Stats,
    error: Option<String>,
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
                    r.surface.configure(&r.device, &r.config);
                }
            }
            WindowEvent::RedrawRequested => match self.draw() {
                Err(e) => {
                    self.error = Some(e);
                    el.exit();
                }
                Ok(false) => el.exit(),
                Ok(true) => {
                    if let Some(r) = &self.run {
                        r.window.request_redraw();
                    }
                }
            },
            _ => {}
        }
    }
}

impl App {
    fn open(&mut self, el: &ActiveEventLoop) -> Result<Run, String> {
        let attrs = Window::default_attributes()
            .with_title("moga-baked")
            .with_inner_size(LogicalSize::new(
                self.width as f64 / 2.0,
                self.height as f64 / 2.0,
            ));
        let window = Arc::new(el.create_window(attrs).map_err(|e| e.to_string())?);
        let instance = gpu::instance();
        let surface = instance
            .create_surface(window.clone())
            .map_err(|e| e.to_string())?;
        let (adapter, device, queue) = pollster::block_on(gpu::device(Some(&surface)))?;
        let caps = surface.get_capabilities(&adapter);
        // a non-sRGB format: the frames hold sRGB-encoded values, drawn as they are
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| !f.has_srgb_suffix())
            .unwrap_or(caps.formats[0]);
        let size = window.inner_size();
        let present_mode = if self.vsync {
            wgpu::PresentMode::AutoVsync
        } else {
            wgpu::PresentMode::AutoNoVsync
        };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            color_space: wgpu::SurfaceColorSpace::Auto,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode,
            desired_maximum_frame_latency: 2,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
        };
        surface.configure(&device, &config);
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("baked frame"),
            size: wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("baked frame"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("baked frame"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });
        let info = adapter.get_info();
        window.request_redraw();
        Ok(Run {
            window,
            surface,
            config,
            device,
            queue,
            texture,
            pipeline,
            group,
            adapter: format!("{} ({:?}, {:?})", info.name, info.backend, present_mode),
        })
    }

    /// Shows the frame due now; false once the last loop has ended.
    fn draw(&mut self) -> Result<bool, String> {
        let Some(r) = &mut self.run else {
            return Ok(true);
        };
        let frames = self.shared.files.len() as i64;
        let now = Instant::now();
        let start = *self.start.get_or_insert(now);
        let due = ((now - start).as_secs_f64() * self.fps).floor() as i64;
        if due >= frames * self.loops as i64 {
            return Ok(false);
        }
        let n = due % frames;
        if n == self.shown {
            return Ok(true);
        }
        if n < self.shown {
            // a new loop: read from the start again
            *self.shared.next.lock().unwrap() = 0;
        }
        // frames due since the last one shown and passed over count as missed, as does this one if not decoded yet
        let passed = if n > self.shown {
            n - self.shown - 1
        } else {
            n
        };
        self.stats.missed += passed.max(0) as usize;
        self.shown = n;
        self.shared.playhead.store(n, Ordering::Relaxed);
        self.shared.wake.notify_all();
        let got = {
            let mut ready = self.shared.ready.lock().unwrap();
            let mut pool = self.shared.pool.lock().unwrap();
            ready.retain(|&k, d| {
                if k as i64 >= n {
                    return true;
                }
                self.stats.missed_decoded += 1;
                if let Some(d) = d.take() {
                    pool.push(d.px);
                }
                false
            });
            ready.remove(&(n as usize))
        };
        let Some(got) = got else {
            self.stats.missed += 1;
            if self.shared.started.lock().unwrap().contains(&(n as usize)) {
                self.stats.missed_in_flight += 1;
            } else {
                self.stats.missed_not_started += 1;
            }
            return Ok(true);
        };
        let Some(d) = got else {
            self.stats.unreadable += 1;
            return Ok(true);
        };
        if let Some(last) = self.last {
            self.stats.frame_ms.push((now - last).as_secs_f64() * 1e3);
        }
        self.last = Some(now);
        self.stats.shown += 1;
        self.stats.read_ms.push(d.read_ms);
        self.stats.decode_ms.push(d.decode_ms);
        self.stats.steps.push(d.steps);
        let t0 = Instant::now();
        r.queue.write_texture(
            r.texture.as_image_copy(),
            &d.px,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(self.width * 4),
                rows_per_image: Some(self.height),
            },
            wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
        );
        self.stats.upload_ms.push(t0.elapsed().as_secs_f64() * 1e3);
        // write_texture copied the pixels: the buffer goes back to the workers
        if !self.shared.fresh {
            self.shared.pool.lock().unwrap().push(d.px);
        }
        let texture = match r.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                r.surface.configure(&r.device, &r.config);
                return Ok(true);
            }
            _ => {
                // a lost device never gives a picture again
                moga_gpu::gpu::wait(&r.device, &r.queue, wgpu::PollType::Poll)?;
                return Ok(true);
            }
        };
        let t1 = Instant::now();
        let view = texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let mut enc = r
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&r.pipeline);
            pass.set_bind_group(0, &r.group, &[]);
            pass.draw(0..3, 0..1);
        }
        r.queue.submit([enc.finish()]);
        // the upload and the draw, done on the GPU
        moga_gpu::gpu::wait(&r.device, &r.queue, wgpu::PollType::wait_indefinitely())?;
        self.stats.gpu_ms.push(t1.elapsed().as_secs_f64() * 1e3);
        r.window.pre_present_notify();
        r.queue.present(texture);
        self.stats.draw_ms.push(now.elapsed().as_secs_f64() * 1e3);
        Ok(true)
    }
}

fn pct(v: &[f64], p: f64) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    let mut v = v.to_vec();
    v.sort_by(f64::total_cmp);
    v[((v.len() - 1) as f64 * p).round() as usize]
}

/// Median and 95th percentile of each decode step.
fn steps(v: &[baked::Steps]) -> serde_json::Value {
    let of = |f: fn(&baked::Steps) -> f64| {
        let x: Vec<f64> = v.iter().map(f).collect();
        serde_json::json!({ "median": pct(&x, 0.5), "p95": pct(&x, 0.95) })
    };
    serde_json::json!({
        "checksum": of(|s| s.checksum),
        "zstd": of(|s| s.zstd),
        "unfilter": of(|s| s.unfilter),
    })
}

/// `--decode-only`: every frame read and decoded on this one thread, one after another, with no window; what one
/// decode costs when nothing else runs.
fn decode_alone(files: &[String], size: usize, fresh: bool, spread: usize) -> Result<(), String> {
    let (mut read, mut all, mut each) = (vec![], vec![], vec![]);
    let mut decoder = baked::Decoder::new();
    let mut more: Vec<baked::Decoder> = (1..spread).map(|_| baked::Decoder::new()).collect();
    let mut px = vec![0u8; size];
    for path in files {
        let t = Instant::now();
        let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
        read.push(t.elapsed().as_secs_f64() * 1e3);
        let name = std::path::Path::new(path)
            .file_name()
            .and_then(|f| f.to_str())
            .unwrap_or("");
        let mut s = baked::Steps::default();
        let t = Instant::now();
        if fresh {
            // a new buffer and Zstandard context for every frame, as before buffers were kept
            baked::decode_timed(name, &bytes, size, &mut s).map(drop)
        } else if spread > 1 {
            spread_frame(name, &bytes, &mut px, &mut decoder, &mut more, &mut s)
        } else {
            decoder.decode_into(name, &bytes, &mut px, &mut s)
        }
        .map_err(|e| format!("{path}: {e:?}"))?;
        all.push(t.elapsed().as_secs_f64() * 1e3);
        each.push(s);
    }
    let ms = |v: &[f64]| serde_json::json!({ "median": pct(v, 0.5), "p95": pct(v, 0.95) });
    let summary = serde_json::json!({
        "frames": files.len(),
        "freshBuffers": fresh,
        "chunkThreads": spread,
        "readMs": ms(&read),
        "decodeMs": ms(&all),
        "decodeSteps": steps(&each),
    });
    println!("{summary}");
    Ok(())
}

/// One frame's chunks spread over `1 + more.len()` threads (MOG2 frames have 8): how soon one frame is back when
/// threads are free, as on a jump or the start of play. `steps` adds every chunk's time, so it is CPU, not latency.
fn spread_frame(
    name: &str,
    bytes: &[u8],
    px: &mut [u8],
    first: &mut baked::Decoder,
    more: &mut [baked::Decoder],
    steps: &mut baked::Steps,
) -> Result<(), baked::Miss> {
    let t = Instant::now();
    let frame = baked::open(name, bytes, px.len())?;
    steps.checksum = t.elapsed().as_secs_f64() * 1e3;
    // the frame's bands, cut from `px` in order
    let mut bands = Vec::with_capacity(frame.chunks());
    let mut rest = px;
    let mut at = 0;
    for k in 0..frame.chunks() {
        let b = frame.band(k);
        let (_, tail) = std::mem::take(&mut rest).split_at_mut(b.start - at);
        let (band, tail) = tail.split_at_mut(b.len());
        bands.push((k, band));
        rest = tail;
        at = b.end;
    }
    let threads = 1 + more.len();
    let mut lanes: Vec<Vec<(usize, &mut [u8])>> = (0..threads).map(|_| vec![]).collect();
    for (i, b) in bands.into_iter().enumerate() {
        lanes[i % threads].push(b);
    }
    let frame = &frame;
    let decoders = std::iter::once(first).chain(more.iter_mut());
    let results: Vec<Result<baked::Steps, baked::Miss>> = std::thread::scope(|scope| {
        let handles: Vec<_> = decoders
            .zip(lanes)
            .map(|(d, lane)| {
                scope.spawn(move || {
                    let mut s = baked::Steps::default();
                    for (k, band) in lane {
                        d.chunk(frame, k, band, &mut s)?;
                    }
                    Ok(s)
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    });
    for r in results {
        let s = r?;
        steps.zstd += s.zstd;
        steps.unfilter += s.unfilter;
    }
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("moga-baked: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let (mut list, mut width, mut height, mut fps, mut threads, mut loops, mut vsync) =
        (None::<String>, 0u32, 0u32, 30.0, 6usize, 1usize, false);
    let mut decode_only = false;
    let mut fresh = false;
    let mut spread = 1usize;
    while let Some(a) = args.next() {
        let mut num = || {
            args.next()
                .and_then(|v| v.parse::<f64>().ok())
                .ok_or(format!("{a} needs a number"))
        };
        match a.as_str() {
            "--list" => list = args.next(),
            "--width" => width = num()? as u32,
            "--height" => height = num()? as u32,
            "--fps" => fps = num()?,
            "--threads" => threads = (num()? as usize).max(1),
            "--loops" => loops = (num()? as usize).max(1),
            "--vsync" => vsync = true,
            "--decode-only" => decode_only = true,
            "--fresh" => fresh = true,
            "--chunk-threads" => spread = (num()? as usize).max(1),
            _ => return Err(format!("unknown argument {a}")),
        }
    }
    let list = list.ok_or("--list <frames.txt> is required")?;
    if width == 0 || height == 0 || width % 64 != 0 {
        return Err("--width (a multiple of 64) and --height are required".into());
    }
    let files: Vec<String> = std::fs::read_to_string(&list)
        .map_err(|e| format!("{list}: {e}"))?
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(String::from)
        .collect();
    if files.is_empty() {
        return Err(format!("{list} names no frames"));
    }
    if decode_only {
        return decode_alone(&files, (width * height * 4) as usize, fresh, spread);
    }
    let shared = Arc::new(Shared {
        files,
        size: (width * height * 4) as usize,
        threads,
        playhead: AtomicI64::new(-1),
        late: AtomicI64::new(0),
        next: Mutex::new(0),
        ready: Mutex::new(HashMap::new()),
        started: Mutex::new(Default::default()),
        pool: Mutex::new(vec![]),
        fresh,
        wake: Condvar::new(),
        stop: AtomicBool::new(false),
    });
    let workers: Vec<_> = (0..threads)
        .map(|_| {
            let s = shared.clone();
            std::thread::spawn(move || worker(s, fps))
        })
        .collect();
    let el = EventLoop::new().map_err(|e| e.to_string())?;
    el.set_control_flow(ControlFlow::Poll);
    let mut app = App {
        shared: shared.clone(),
        width,
        height,
        fps,
        loops,
        vsync,
        run: None,
        start: None,
        last: None,
        shown: -1,
        stats: Stats::default(),
        error: None,
    };
    let ran = el.run_app(&mut app).map_err(|e| e.to_string());
    shared.stop.store(true, Ordering::Relaxed);
    shared.wake.notify_all();
    for w in workers {
        let _ = w.join();
    }
    ran?;
    if let Some(e) = app.error {
        return Err(e);
    }
    let r = app.run.as_ref().ok_or("no window")?;
    let s = &app.stats;
    let ms = |v: &[f64]| serde_json::json!({ "median": pct(v, 0.5), "p95": pct(v, 0.95), "max": pct(v, 1.0) });
    let summary = serde_json::json!({
        "adapter": r.adapter,
        "frame": [width, height],
        "fps": fps,
        "threads": threads,
        "due": shared.files.len() * loops,
        "shown": s.shown,
        "missed": s.missed,
        "missedDecodedButPassed": s.missed_decoded,
        "missedInFlight": s.missed_in_flight,
        "missedNotStarted": s.missed_not_started,
        "drawMs": ms(&s.draw_ms),
        "freshBuffers": shared.fresh,
        "unreadable": s.unreadable,
        "readMs": ms(&s.read_ms),
        "decodeMs": ms(&s.decode_ms),
        "decodeSteps": steps(&s.steps),
        "uploadMs": ms(&s.upload_ms),
        "gpuMs": ms(&s.gpu_ms),
        "betweenShownMs": ms(&s.frame_ms),
    });
    println!("{summary}");
    Ok(())
}
