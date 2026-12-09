// The compositor's passes: what CSS filters do to an element after Vello has drawn it on a layer of its own. A layer
// comes in as Vello's straight-alpha RGBA8, is premultiplied into RGBA16F, filtered step by step (a Gaussian, a
// motion streak, a perspective warp, a colour change), and goes out premultiplied RGBA8 for Vello to draw as an image.
// All arithmetic is on sRGB-encoded values, as Chrome's CSS and SVG filters (color-interpolation-filters: sRGB) do.
use vello::wgpu;

/// One step of an element's filter, in screen pixels.
pub enum Step {
    /// CSS blur() / feGaussianBlur: standard deviations along x and y.
    Gauss(f32, f32),
    /// The motion streak (runtime/depth.ts streakFilter): `taps` copies spread along (dx, dy), averaged.
    Streak(f32, f32, u32),
    /// A perspective warp: the inverse homography (screen → source), row-major 3 × 3.
    Warp([f32; 9]),
    /// CSS contrast() then brightness().
    Color(f32, f32),
}

const SHADER: &str = r#"
struct P { kind: f32, n: f32, ax: f32, ay: f32, s: f32, h0: f32, h1: f32, h2: f32, h3: f32, h4: f32, h5: f32, h6: f32, h7: f32, h8: f32, w: f32, h: f32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<FORMAT, write>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> p: P;

fn at(q: vec2<i32>) -> vec4<f32> {
  let d = vec2<i32>(textureDimensions(src));
  if (q.x < 0 || q.y < 0 || q.x >= d.x || q.y >= d.y) { return vec4(0.0); }
  return textureLoad(src, q, 0);
}
// bilinear, transparent outside the layer
fn smp(x: vec2<f32>) -> vec4<f32> {
  let f = x - 0.5;
  let i = vec2<i32>(floor(f));
  let t = f - floor(f);
  let a = mix(at(i), at(i + vec2(1, 0)), t.x);
  let b = mix(at(i + vec2(0, 1)), at(i + vec2(1, 1)), t.x);
  return mix(a, b, t.y);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dd = textureDimensions(dst);
  if (id.x >= dd.x || id.y >= dd.y) { return; }
  let q = vec2<i32>(id.xy);
  let x = vec2<f32>(id.xy) + 0.5;
  var o = vec4(0.0);
  let k = i32(p.kind);
  if (k == 0) {
    // straight alpha in (at its place on the atlas), premultiplied out
    let c = textureLoad(src, q + vec2<i32>(i32(p.ax), i32(p.ay)), 0);
    o = vec4(c.rgb * c.a, c.a);
  } else if (k == 1) {
    // one direction of a Gaussian
    let r = i32(p.n);
    var sum = 0.0;
    for (var i = -r; i <= r; i++) {
      let w = exp(-f32(i * i) / (2.0 * p.s * p.s));
      o += w * at(q + vec2<i32>(round(vec2(p.ax, p.ay) * f32(i))));
      sum += w;
    }
    o /= sum;
  } else if (k == 2) {
    // a streak: copies at offsets from -v/2 to v/2, averaged
    let n = i32(p.n);
    for (var i = 0; i < n; i++) {
      let u = select(0.0, f32(i) / f32(n - 1) - 0.5, n > 1);
      o += smp(x - vec2(p.ax, p.ay) * u);
    }
    o /= f32(n);
  } else if (k == 3) {
    let s = vec3(p.h0 * x.x + p.h1 * x.y + p.h2, p.h3 * x.x + p.h4 * x.y + p.h5, p.h6 * x.x + p.h7 * x.y + p.h8);
    if (s.z > 0.0) { o = smp(s.xy / s.z); }
  } else if (k == 4) {
    let c = at(q);
    if (c.a > 0.0) {
      let u = clamp(((c.rgb / c.a - 0.5) * p.ax + 0.5) * p.ay, vec3(0.0), vec3(1.0));
      o = vec4(u * c.a, c.a);
    }
  } else if (k == 6) {
    // resample: the source at this pixel's centre times (s, h0) (0.5 a halving: the mean of two texels; above 1 bilinear up)
    o = smp(x / vec2(p.s, p.h0));
  } else {
    o = at(q);
  }
  textureStore(dst, q, o);
}
"#;

pub struct Fx {
    mid: wgpu::ComputePipeline,
    out: wgpu::ComputePipeline,
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    mids: std::collections::HashMap<(u32, u32), [wgpu::Texture; 2]>,
    used: std::collections::HashSet<(u32, u32)>,
}

pub fn target(device: &wgpu::Device, w: u32, h: u32, format: wgpu::TextureFormat, extra: wgpu::TextureUsages) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | extra,
        view_formats: &[],
    })
}

impl Fx {
    pub fn new(device: &wgpu::Device) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[
                wgpu::BindGroupLayoutEntry { binding: 0, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false }, count: None },
                wgpu::BindGroupLayoutEntry { binding: 1, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::StorageTexture { access: wgpu::StorageTextureAccess::WriteOnly, format: wgpu::TextureFormat::Rgba16Float, view_dimension: wgpu::TextureViewDimension::D2 }, count: None },
                wgpu::BindGroupLayoutEntry { binding: 2, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None },
                wgpu::BindGroupLayoutEntry { binding: 3, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None },
            ],
        });
        let mut out_entries = Vec::new();
        out_entries.push(wgpu::BindGroupLayoutEntry { binding: 0, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false }, count: None });
        out_entries.push(wgpu::BindGroupLayoutEntry { binding: 1, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::StorageTexture { access: wgpu::StorageTextureAccess::WriteOnly, format: wgpu::TextureFormat::Rgba8Unorm, view_dimension: wgpu::TextureViewDimension::D2 }, count: None });
        out_entries.push(layout_entry(2));
        out_entries.push(layout_entry(3));
        let out_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &out_entries });
        let pipe = |fmt: &str, bl: &wgpu::BindGroupLayout| {
            let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: None, source: wgpu::ShaderSource::Wgsl(SHADER.replace("FORMAT", fmt).into()) });
            let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(bl)], immediate_size: 0 });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor { label: None, layout: Some(&pl), module: &module, entry_point: Some("main"), compilation_options: Default::default(), cache: None })
        };
        let mid = pipe("rgba16float", &layout);
        let out = pipe("rgba8unorm", &out_layout);
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor { mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default() });
        Fx { mid, out, layout, sampler, mids: Default::default(), used: Default::default() }
    }

    fn pass(&self, device: &wgpu::Device, enc: &mut wgpu::CommandEncoder, src: &wgpu::Texture, dst: &wgpu::Texture, p: [f32; 16]) {
        let (w, h) = (dst.width(), dst.height());
        let bytes: Vec<u8> = p.iter().flat_map(|v| v.to_le_bytes()).collect();
        let buf = device.create_buffer(&wgpu::BufferDescriptor { label: None, size: 64, usage: wgpu::BufferUsages::UNIFORM, mapped_at_creation: true });
        buf.slice(..).get_mapped_range_mut().unwrap().copy_from_slice(&bytes);
        buf.unmap();
        let to8 = dst.format() == wgpu::TextureFormat::Rgba8Unorm;
        let pipe = if to8 { &self.out } else { &self.mid };
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipe.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&src.create_view(&Default::default())) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&dst.create_view(&Default::default())) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: buf.as_entire_binding() },
            ],
        });
        let _ = &self.layout;
        let mut cp = enc.begin_compute_pass(&Default::default());
        cp.set_pipeline(pipe);
        cp.set_bind_group(0, &bg, &[]);
        cp.dispatch_workgroups(w.div_ceil(8), h.div_ceil(8), 1);
    }

    /// Filters the `size` px of `src` at `at` (Vello's straight-alpha layer, on an atlas) by `steps` into `out` (premultiplied RGBA8, the image Vello draws).
    /// A wide Gaussian runs as Skia's does: the layer halved until the blur is at most MAX_SIGMA there, blurred, and
    /// drawn back up bilinearly, so its cost stays about the same whatever the radius.
    /// `pre`: how many times smaller the layer was drawn on the atlas along x and y (`prescale` of its first step).
    pub fn apply(&mut self, device: &wgpu::Device, enc: &mut wgpu::CommandEncoder, src: &wgpu::Texture, at: (u32, u32), size: (u32, u32), pre: (u32, u32), steps: &[Step], out: &wgpu::Texture) {
        let (w, h) = size;
        let mut pre = Some(pre).filter(|&p| p != (1, 1));
        let base = |kind: f32| { let mut p = [0f32; 16]; p[0] = kind; p };
        // each pass: its parameters and the size it writes; the first reads the layer from its place on the atlas
        let mut first = base(0.0);
        first[2] = at.0 as f32;
        first[3] = at.1 as f32;
        let mut ps: Vec<([f32; 16], (u32, u32))> = vec![(first, pre.map_or((w, h), |(kx, ky)| (w / kx, h / ky)))];
        for s in steps {
            match *s {
                Step::Gauss(sx, sy) => {
                    if sx.max(sy) < 0.05 { continue; }
                    // each axis halved on its own: a sideways motion blur keeps its full height
                    let (kx, ky) = (halvings(sx), halvings(sy));
                    // a layer drawn that much smaller already (only the first step) starts there
                    let (mut size, mut fx, mut fy) = match pre.take() { Some(p) => ((w / p.0, h / p.1), p.0, p.1), None => ((w, h), 1, 1) };
                    while fx < kx || fy < ky {
                        let (hx, hy) = (fx < kx, fy < ky);
                        size = (if hx { size.0.div_ceil(2) } else { size.0 }, if hy { size.1.div_ceil(2) } else { size.1 });
                        let mut p = base(6.0);
                        p[4] = if hx { 0.5 } else { 1.0 };
                        p[5] = if hy { 0.5 } else { 1.0 };
                        ps.push((p, size));
                        if hx { fx *= 2; }
                        if hy { fy *= 2; }
                    }
                    for (sig, dx, dy) in [(sx / kx as f32, 1.0, 0.0), (sy / ky as f32, 0.0, 1.0)] {
                        if sig < 0.05 { continue; }
                        let mut p = base(1.0);
                        p[1] = (sig * 3.0).ceil();
                        p[2] = dx;
                        p[3] = dy;
                        p[4] = sig;
                        ps.push((p, size));
                    }
                    if kx > 1 || ky > 1 {
                        // back up to the layer's size, bilinearly
                        let mut p = base(6.0);
                        p[4] = kx as f32;
                        p[5] = ky as f32;
                        ps.push((p, (w, h)));
                    }
                }
                Step::Streak(dx, dy, taps) => {
                    let mut p = base(2.0);
                    p[1] = taps as f32;
                    p[2] = dx;
                    p[3] = dy;
                    ps.push((p, (w, h)));
                }
                Step::Warp(m) => {
                    let mut p = base(3.0);
                    p[5..14].copy_from_slice(&m);
                    ps.push((p, (w, h)));
                }
                Step::Color(c, br) => {
                    let mut p = base(4.0);
                    p[2] = c;
                    p[3] = br;
                    ps.push((p, (w, h)));
                }
            }
        }
        // intermediate textures by size, two of each, kept between calls
        let mut cur: Option<((u32, u32), usize)> = None;
        // a last pass back up to the layer's size writes the output itself
        let fuse = ps.len() > 1 && ps.last().map_or(false, |(p, s)| p[0] == 6.0 && *s == (w, h));
        let mut tail = if fuse { ps.pop() } else { None };
        // an output smaller than the layer (out_scale) skips the way back up: whoever draws it scales it
        if out.width() < w || out.height() < h { tail = None; }
        for (p, size) in &ps {
            let slot = match cur { Some((s, i)) if s == *size => 1 - i, _ => 0 };
            self.used.insert(*size);
            self.mids.entry(*size).or_insert_with(|| [0, 1].map(|_| target(device, size.0, size.1, wgpu::TextureFormat::Rgba16Float, wgpu::TextureUsages::empty())));
            let dst = self.mids[size][slot].clone();
            let from = match cur { Some((s, i)) => self.mids[&s][i].clone(), None => src.clone() };
            self.pass(device, enc, &from, &dst, *p);
            cur = Some((*size, slot));
        }
        let (s, i) = cur.unwrap();
        let last = self.mids[&s][i].clone();
        self.pass(device, enc, &last, out, tail.map_or(base(5.0), |t| t.0));
    }

    /// At a frame's end: drops intermediate textures of sizes that frame did not use.
    pub fn frame_end(&mut self) {
        let used = std::mem::take(&mut self.used);
        self.mids.retain(|k, _| used.contains(k));
    }
}

/// How many times to halve an axis so a Gaussian of `s` on it is at most MAX_SIGMA.
pub fn halvings(s: f32) -> u32 { let mut k = 1u32; while s / k as f32 > MAX_SIGMA && k < 64 { k *= 2; } k }

/// How much smaller a layer whose filter is `steps` can be drawn in the first place: its first step's halvings.
pub fn prescale(steps: &[Step]) -> (u32, u32) {
    match steps.first() { Some(Step::Gauss(sx, sy)) if sx.max(*sy) >= 0.05 => (halvings(*sx), halvings(*sy)), _ => (1, 1) }
}

/// How much smaller than its layer a filter's result can stay: a last step that is a wide blur leaves it that small.
pub fn out_scale(steps: &[Step]) -> (u32, u32) {
    match steps.last() { Some(Step::Gauss(sx, sy)) if sx.max(*sy) >= 0.05 => (halvings(*sx), halvings(*sy)), _ => (1, 1) }
}

/// The widest Gaussian run at full size; wider ones run on a halved layer (Skia's GPU blur keeps σ ≤ 4 the same way).
const MAX_SIGMA: f32 = 4.0;

fn layout_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: if binding == 2 { wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering) } else { wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None } },
        count: None,
    }
}
