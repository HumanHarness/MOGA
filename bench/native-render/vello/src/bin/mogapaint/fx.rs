// The compositor's passes: what CSS filters do to an element after Vello has drawn it on a layer of its own. A layer
// comes in as Vello's straight-alpha RGBA8, is premultiplied into RGBA16F, filtered step by step (a Gaussian, a
// motion streak, a perspective warp, a colour change), and goes out premultiplied RGBA8 for Vello to draw as an image.
// All arithmetic is on sRGB-encoded values, as Chrome's CSS and SVG filters (color-interpolation-filters: sRGB) do.
use std::collections::{HashMap, HashSet};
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
    /// An adjustment element's grade (core/grade.ts).
    Grade(Box<Grade>),
}

/// A grade as core/grade.ts gradePixel takes it, worked out for the shader: white balance gains, 2^exposure,
/// 1 + contrast, saturation, the curve's 256 samples, a LUT, how much of the LUT and how much of the whole to take.
#[derive(Clone)]
pub struct Grade {
    pub wb: [f32; 3],
    pub exposure: f32,
    pub contrast: f32,
    pub saturation: f32,
    pub curve: Vec<f32>,
    pub lut: Option<std::sync::Arc<Cube>>,
    pub lut_mix: f32,
    pub mix: f32,
}

/// A 3D LUT (.cube): size³ RGB triples, red fastest, and its input range.
pub struct Cube {
    pub size: u32,
    pub data: Vec<f32>,
    pub min: [f32; 3],
    pub max: [f32; 3],
}

/// Reads a .cube file (Adobe / Resolve 3D LUT), as core/grade.ts parseCube does.
pub fn parse_cube(text: &str) -> Option<Cube> {
    let (mut size, mut min, mut max, mut data) = (0u32, [0f32; 3], [1f32; 3], Vec::new());
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut w = line.split_whitespace();
        let key = w.next()?;
        let nums = |w: std::str::SplitWhitespace| -> Vec<f32> {
            w.filter_map(|x| x.parse().ok()).collect()
        };
        match key {
            "LUT_3D_SIZE" => size = w.next()?.parse().ok()?,
            "DOMAIN_MIN" => min.copy_from_slice(nums(w).get(..3)?),
            "DOMAIN_MAX" => max.copy_from_slice(nums(w).get(..3)?),
            k if k
                .starts_with(|c: char| c == '-' || c == '+' || c == '.' || c.is_ascii_digit()) =>
            {
                data.push(k.parse().ok()?);
                data.extend(nums(w).into_iter().take(2));
            }
            _ => {}
        }
    }
    (2..=128).contains(&size).then_some(())?;
    (data.len() == (size * size * size * 3) as usize).then_some(Cube {
        size,
        data,
        min,
        max,
    })
}

const SHADER: &str = r#"
struct P { kind: f32, n: f32, ax: f32, ay: f32, s: f32, h0: f32, h1: f32, h2: f32, h3: f32, h4: f32, h5: f32, h6: f32, h7: f32, h8: f32, w: f32, h: f32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<FORMAT, write>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> p: P;
// grades' curves and LUTs, each pass's at its own offset
@group(0) @binding(4) var<storage, read> gd: array<f32>;

fn to_linear(c: vec3<f32>) -> vec3<f32> { return select(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, c <= vec3(0.04045)); }
fn to_display(c: vec3<f32>) -> vec3<f32> { return select(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3(0.0031308)); }
fn curve(v: f32) -> f32 {
  let x = v * 255.0;
  let i = min(floor(x), 254.0);
  let o = u32(p.n) + u32(i);
  return gd[o] + (gd[o + 1u] - gd[o]) * (x - i);
}
fn lut_at(o: u32, n: u32, q: vec3<u32>) -> vec3<f32> {
  let j = o + 6u + ((q.z * n + q.y) * n + q.x) * 3u;
  return vec3(gd[j], gd[j + 1u], gd[j + 2u]);
}
fn lut(d: vec3<f32>) -> vec3<f32> {
  let o = u32(p.h4);
  let n = u32(p.h3);
  let lo = vec3(gd[o], gd[o + 1u], gd[o + 2u]);
  let hi = vec3(gd[o + 3u], gd[o + 4u], gd[o + 5u]);
  let at = clamp((d - lo) / (hi - lo), vec3(0.0), vec3(1.0)) * f32(n - 1u);
  let i0 = min(floor(at), vec3(f32(n) - 2.0));
  let f = at - i0;
  let q = vec3<u32>(i0);
  let x00 = mix(lut_at(o, n, q), lut_at(o, n, q + vec3(1u, 0u, 0u)), f.x);
  let x10 = mix(lut_at(o, n, q + vec3(0u, 1u, 0u)), lut_at(o, n, q + vec3(1u, 1u, 0u)), f.x);
  let x01 = mix(lut_at(o, n, q + vec3(0u, 0u, 1u)), lut_at(o, n, q + vec3(1u, 0u, 1u)), f.x);
  let x11 = mix(lut_at(o, n, q + vec3(0u, 1u, 1u)), lut_at(o, n, q + vec3(1u, 1u, 1u)), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

fn at(q: vec2<i32>) -> vec4<f32> {
  let d = vec2<i32>(textureDimensions(src));
  if (q.x < 0 || q.y < 0 || q.x >= d.x || q.y >= d.y) { return vec4(0.0); }
  return textureLoad(src, q, 0);
}
// a Gaussian's first pass reads the layer straight from the atlas (h1 > 0): at its corner (h2, h3), within its size
// (h4, h5), premultiplying as it goes
fn fetch(q: vec2<i32>) -> vec4<f32> {
  if (p.h1 > 0.0) {
    if (q.x < 0 || q.y < 0 || q.x >= i32(p.h4) || q.y >= i32(p.h5)) { return vec4(0.0); }
    let c = textureLoad(src, q + vec2<i32>(i32(p.h2), i32(p.h3)), 0);
    return vec4(c.rgb * c.a, c.a);
  }
  return at(q);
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
      o += w * fetch(q + vec2<i32>(round(vec2(p.ax, p.ay) * f32(i))));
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
  } else if (k == 7) {
    // a grade (core/grade.ts GRADE_GLSL): on the colour, the coverage kept
    let s = at(q);
    let rgb = select(vec3(0.0), s.rgb / s.a, s.a > 0.0);
    var c = to_linear(rgb) * vec3(p.ax, p.ay, p.s) * p.h0;
    c = 0.18 * pow(max(c, vec3(0.0)) / 0.18, vec3(p.h1));
    let y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = y + (c - y) * p.h2;
    var d = clamp(to_display(clamp(c, vec3(0.0), vec3(1.0))), vec3(0.0), vec3(1.0));
    d = vec3(curve(d.r), curve(d.g), curve(d.b));
    if (p.h3 > 1.0) { d = mix(d, clamp(lut(d), vec3(0.0), vec3(1.0)), p.h5); }
    o = vec4(mix(rgb, d, p.h6) * s.a, s.a);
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
    sampler: wgpu::Sampler,
    /// intermediate textures by size, two of each, kept while a frame uses that size
    mids: HashMap<(u32, u32), [wgpu::Texture; 2]>,
    used: HashSet<(u32, u32)>,
    /// passes recorded by apply, run by flush: source, destination, parameters
    pending: Vec<(wgpu::Texture, wgpu::Texture, [f32; 16])>,
    /// every pass's parameters in one buffer, at STRIDE apart, and a bind group for each source and destination
    uni: wgpu::Buffer,
    groups: HashMap<(wgpu::Texture, wgpu::Texture), wgpu::BindGroup>,
    /// the grades' curves and LUTs recorded since the last flush, and the buffer they go to
    gdata: Vec<f32>,
    gbuf: wgpu::Buffer,
}

const STRIDE: u64 = 256;

pub fn target(
    device: &wgpu::Device,
    w: u32,
    h: u32,
    format: wgpu::TextureFormat,
    extra: wgpu::TextureUsages,
) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | extra,
        view_formats: &[],
    })
}

fn grades(device: &wgpu::Device, floats: u64) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: floats * 4,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn uniforms(device: &wgpu::Device, n: u64) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: n * STRIDE,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

impl Fx {
    pub fn new(device: &wgpu::Device) -> Self {
        let entries = |fmt: wgpu::TextureFormat| {
            [
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: fmt,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: true,
                        min_binding_size: wgpu::BufferSize::new(64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ]
        };
        let pipe = |name: &str, fmt: wgpu::TextureFormat| {
            let bl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: None,
                entries: &entries(fmt),
            });
            let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: None,
                source: wgpu::ShaderSource::Wgsl(SHADER.replace("FORMAT", name).into()),
            });
            let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: None,
                bind_group_layouts: &[Some(&bl)],
                immediate_size: 0,
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: None,
                layout: Some(&pl),
                module: &module,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let mid = pipe("rgba16float", wgpu::TextureFormat::Rgba16Float);
        let out = pipe("rgba8unorm", wgpu::TextureFormat::Rgba8Unorm);
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        Fx {
            mid,
            out,
            sampler,
            mids: Default::default(),
            used: Default::default(),
            pending: Vec::new(),
            uni: uniforms(device, 256),
            groups: Default::default(),
            gdata: Vec::new(),
            gbuf: grades(device, 1024),
        }
    }

    /// Records filtering the `size` px of `src` at `at` (Vello's straight-alpha layer, on an atlas, drawn `pre` times
    /// smaller along x and y: `prescale` of its steps) into `out` (premultiplied RGBA8, the image Vello draws; as small
    /// as `out_scale` lets it be). A wide Gaussian runs as Skia's does: on the layer halved until the blur is at most
    /// MAX_SIGMA there. Nothing runs until flush.
    pub fn apply(
        &mut self,
        device: &wgpu::Device,
        src: &wgpu::Texture,
        at: (u32, u32),
        size: (u32, u32),
        pre: (u32, u32),
        steps: &[Step],
        out: &wgpu::Texture,
    ) {
        let (w, h) = size;
        let mut pre = Some(pre).filter(|&p| p != (1, 1));
        let base = |kind: f32| {
            let mut p = [0f32; 16];
            p[0] = kind;
            p
        };
        let drawn = pre.map_or((w, h), |(kx, ky)| (w / kx, h / ky));
        // each pass: its parameters and the size it writes; the first reads the layer from its place on the atlas
        let mut first = base(0.0);
        first[2] = at.0 as f32;
        first[3] = at.1 as f32;
        let mut ps: Vec<([f32; 16], (u32, u32))> = vec![(first, drawn)];
        for s in steps {
            match *s {
                Step::Gauss(sx, sy) => {
                    if sx.max(sy) < 0.05 {
                        continue;
                    }
                    let (kx, ky) = (halvings(sx), halvings(sy));
                    // a layer drawn that much smaller already (only the first step) starts there
                    let (mut size, mut fx, mut fy) = match pre.take() {
                        Some(p) => ((w / p.0, h / p.1), p.0, p.1),
                        None => ((w, h), 1, 1),
                    };
                    // each axis halved on its own: a sideways motion blur keeps its full height
                    while fx < kx || fy < ky {
                        let (hx, hy) = (fx < kx, fy < ky);
                        size = (
                            if hx { size.0.div_ceil(2) } else { size.0 },
                            if hy { size.1.div_ceil(2) } else { size.1 },
                        );
                        let mut p = base(6.0);
                        p[4] = if hx { 0.5 } else { 1.0 };
                        p[5] = if hy { 0.5 } else { 1.0 };
                        ps.push((p, size));
                        if hx {
                            fx *= 2;
                        }
                        if hy {
                            fy *= 2;
                        }
                    }
                    for (sig, dx, dy) in [(sx / kx as f32, 1.0, 0.0), (sy / ky as f32, 0.0, 1.0)] {
                        if sig < 0.05 {
                            continue;
                        }
                        let mut p = base(1.0);
                        p[1] = (sig * 3.0).ceil();
                        p[2] = dx;
                        p[3] = dy;
                        p[4] = sig;
                        ps.push((p, size));
                    }
                    if (kx > 1 || ky > 1) && (out.width(), out.height()) == (w, h) {
                        // back up to the layer's size, bilinearly (unless the result may stay small)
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
                Step::Grade(ref g) => {
                    let mut p = base(7.0);
                    p[1] = self.gdata.len() as f32;
                    self.gdata.extend_from_slice(&g.curve);
                    p[2..5].copy_from_slice(&g.wb);
                    p[5] = g.exposure;
                    p[6] = g.contrast;
                    p[7] = g.saturation;
                    if let Some(c) = &g.lut {
                        p[8] = c.size as f32;
                        p[9] = self.gdata.len() as f32;
                        self.gdata.extend_from_slice(&c.min);
                        self.gdata.extend_from_slice(&c.max);
                        self.gdata.extend_from_slice(&c.data);
                    }
                    p[10] = g.lut_mix;
                    p[11] = g.mix;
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
        // a Gaussian first reads the atlas itself, premultiplying: no pass of its own for that
        if ps.len() > 1 && ps[1].0[0] == 1.0 && ps[1].1 == drawn {
            let mut g = ps.remove(1).0;
            g[6] = 1.0;
            g[7] = at.0 as f32;
            g[8] = at.1 as f32;
            g[9] = drawn.0 as f32;
            g[10] = drawn.1 as f32;
            ps[0].0 = g;
        }
        // the last pass writes the output itself when it is the output's size; otherwise a copy does
        if ps.last().unwrap().1 != (out.width(), out.height()) {
            ps.push((base(5.0), (out.width(), out.height())));
        }
        let n = ps.len();
        let mut cur: Option<((u32, u32), usize)> = None;
        for (k, (p, size)) in ps.into_iter().enumerate() {
            let from = match cur {
                Some((s, i)) => self.mids[&s][i].clone(),
                None => src.clone(),
            };
            if k + 1 == n {
                self.pending.push((from, out.clone(), p));
                break;
            }
            let slot = match cur {
                Some((s, i)) if s == size => 1 - i,
                _ => 0,
            };
            self.used.insert(size);
            self.mids.entry(size).or_insert_with(|| {
                [0, 1].map(|_| {
                    target(
                        device,
                        size.0,
                        size.1,
                        wgpu::TextureFormat::Rgba16Float,
                        wgpu::TextureUsages::empty(),
                    )
                })
            });
            self.pending.push((from, self.mids[&size][slot].clone(), p));
            cur = Some((size, slot));
        }
    }

    /// Runs every pass recorded since the last flush, in one compute pass of `enc`.
    pub fn flush(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
    ) {
        if self.pending.is_empty() {
            return;
        }
        let n = self.pending.len() as u64;
        if self.uni.size() < n * STRIDE {
            self.uni = uniforms(device, n.next_power_of_two());
            self.groups.clear();
        }
        let mut bytes = vec![0u8; (n * STRIDE) as usize];
        for (i, (_, _, p)) in self.pending.iter().enumerate() {
            for (j, v) in p.iter().enumerate() {
                bytes[i * STRIDE as usize + j * 4..][..4].copy_from_slice(&v.to_le_bytes());
            }
        }
        queue.write_buffer(&self.uni, 0, &bytes);
        if !self.gdata.is_empty() {
            let need = self.gdata.len() as u64;
            if self.gbuf.size() < need * 4 {
                self.gbuf = grades(device, need.next_power_of_two());
                self.groups.clear();
            }
            let g: Vec<u8> = self.gdata.drain(..).flat_map(f32::to_le_bytes).collect();
            queue.write_buffer(&self.gbuf, 0, &g);
        }
        let mut cp = enc.begin_compute_pass(&Default::default());
        for (i, (src, dst, _)) in std::mem::take(&mut self.pending).into_iter().enumerate() {
            let pipe = if dst.format() == wgpu::TextureFormat::Rgba8Unorm {
                &self.out
            } else {
                &self.mid
            };
            let (w, h) = (dst.width(), dst.height());
            let (sampler, uni, gbuf) = (&self.sampler, &self.uni, &self.gbuf);
            let bg = self
                .groups
                .entry((src.clone(), dst.clone()))
                .or_insert_with(|| {
                    device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: None,
                        layout: &pipe.get_bind_group_layout(0),
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: wgpu::BindingResource::TextureView(
                                    &src.create_view(&Default::default()),
                                ),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: wgpu::BindingResource::TextureView(
                                    &dst.create_view(&Default::default()),
                                ),
                            },
                            wgpu::BindGroupEntry {
                                binding: 2,
                                resource: wgpu::BindingResource::Sampler(sampler),
                            },
                            wgpu::BindGroupEntry {
                                binding: 3,
                                resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                                    buffer: uni,
                                    offset: 0,
                                    size: wgpu::BufferSize::new(64),
                                }),
                            },
                            wgpu::BindGroupEntry {
                                binding: 4,
                                resource: gbuf.as_entire_binding(),
                            },
                        ],
                    })
                });
            cp.set_pipeline(pipe);
            cp.set_bind_group(0, &*bg, &[(i as u64 * STRIDE) as u32]);
            cp.dispatch_workgroups(w.div_ceil(8), h.div_ceil(8), 1);
        }
    }

    /// At a frame's end: drops intermediate textures of sizes that frame did not use, and bind groups of textures gone.
    pub fn frame_end(&mut self, alive: impl Fn(&wgpu::Texture) -> bool) {
        let used = std::mem::take(&mut self.used);
        self.mids.retain(|k, _| used.contains(k));
        let mids: HashSet<wgpu::Texture> = self.mids.values().flatten().cloned().collect();
        self.groups
            .retain(|(a, b), _| (mids.contains(a) || alive(a)) && (mids.contains(b) || alive(b)));
    }
}

/// How many times to halve an axis so a Gaussian of `s` on it is at most MAX_SIGMA.
pub fn halvings(s: f32) -> u32 {
    let mut k = 1u32;
    while s / k as f32 > MAX_SIGMA && k < 64 {
        k *= 2;
    }
    k
}

/// How much smaller a layer whose filter is `steps` can be drawn in the first place: its first step's halvings.
pub fn prescale(steps: &[Step]) -> (u32, u32) {
    match steps.first() {
        Some(Step::Gauss(sx, sy)) if sx.max(*sy) >= 0.05 => (halvings(*sx), halvings(*sy)),
        _ => (1, 1),
    }
}

/// How much smaller than its layer a filter's result can stay: a last step that is a wide blur leaves it that small.
pub fn out_scale(steps: &[Step]) -> (u32, u32) {
    match steps.last() {
        Some(Step::Gauss(sx, sy)) if sx.max(*sy) >= 0.05 => (halvings(*sx), halvings(*sy)),
        _ => (1, 1),
    }
}

/// The widest Gaussian run at full size; wider ones run on a halved layer (Skia's GPU blur keeps σ ≤ 4 the same way).
const MAX_SIGMA: f32 = 4.0;
