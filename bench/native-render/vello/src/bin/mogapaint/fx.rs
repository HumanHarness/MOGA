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
  if (q.x < 0 || q.y < 0 || q.x >= i32(p.w) || q.y >= i32(p.h)) { return vec4(0.0); }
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
  if (f32(id.x) >= p.w || f32(id.y) >= p.h) { return; }
  let q = vec2<i32>(id.xy);
  let x = vec2<f32>(id.xy) + 0.5;
  var o = vec4(0.0);
  let k = i32(p.kind);
  if (k == 0) {
    // straight alpha in, premultiplied out
    let c = textureLoad(src, q, 0);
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
        Fx { mid, out, layout, sampler }
    }

    fn pass(&self, device: &wgpu::Device, enc: &mut wgpu::CommandEncoder, src: &wgpu::Texture, dst: &wgpu::Texture, p: [f32; 16]) {
        let (w, h) = (src.width(), src.height());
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

    /// Filters `src` (Vello's straight-alpha layer) by `steps` into `out` (premultiplied RGBA8, the image Vello draws).
    pub fn apply(&self, device: &wgpu::Device, queue: &wgpu::Queue, src: &wgpu::Texture, steps: &[Step], out: &wgpu::Texture) {
        let (w, h) = (src.width(), src.height());
        let a = target(device, w, h, wgpu::TextureFormat::Rgba16Float, wgpu::TextureUsages::empty());
        let b = target(device, w, h, wgpu::TextureFormat::Rgba16Float, wgpu::TextureUsages::empty());
        let mut enc = device.create_command_encoder(&Default::default());
        let base = |kind: f32| { let mut p = [0f32; 16]; p[0] = kind; p[14] = w as f32; p[15] = h as f32; p };
        self.pass(device, &mut enc, src, &a, base(0.0));
        let mut ps: Vec<[f32; 16]> = Vec::new();
        for s in steps {
            match *s {
                Step::Gauss(sx, sy) => {
                    for (sig, dx, dy) in [(sx, 1.0, 0.0), (sy, 0.0, 1.0)] {
                        if sig < 0.05 { continue; }
                        let mut p = base(1.0);
                        p[1] = (sig * 3.0).ceil().min(384.0);
                        p[2] = dx;
                        p[3] = dy;
                        p[4] = sig;
                        ps.push(p);
                    }
                }
                Step::Streak(dx, dy, taps) => {
                    let mut p = base(2.0);
                    p[1] = taps as f32;
                    p[2] = dx;
                    p[3] = dy;
                    ps.push(p);
                }
                Step::Warp(m) => {
                    let mut p = base(3.0);
                    p[5..14].copy_from_slice(&m);
                    ps.push(p);
                }
                Step::Color(c, br) => {
                    let mut p = base(4.0);
                    p[2] = c;
                    p[3] = br;
                    ps.push(p);
                }
            }
        }
        let tex = [&a, &b];
        for (i, p) in ps.iter().enumerate() { self.pass(device, &mut enc, tex[i % 2], tex[(i + 1) % 2], *p); }
        let cur = tex[ps.len() % 2];
        self.pass(device, &mut enc, cur, out, base(5.0));
        queue.submit([enc.finish()]);
    }
}

fn layout_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: if binding == 2 { wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering) } else { wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None } },
        count: None,
    }
}
