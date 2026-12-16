//! Video frames decoded as NV12 ([`crate::media::Layout::Nv12`]) turned into RGB on the GPU: 3 MB to upload for a
//! 1080p frame instead of 8, and no colour conversion on the CPU (Media Foundation's own RGB32 output converted every
//! frame there). The two planes are uploaded and one pass writes an `Rgba8Unorm` texture, which is drawn as a decoded
//! BGRA frame is (`yuv.wgsl`). On Apple the same pass reads the decoder's own planes where it wrote them (an
//! IOSurface, `apple_surface`), of any depth and range [`Planes`] describes, so AVFoundation never converts colour
//! itself: every backend turns Y′CbCr into R′G′B′ by these sums, with the matrix the clip is tagged with.

use crate::media::{Picture, YuvMatrix};

/// Where an NV12 frame's planes lie in a GPU buffer ([`Yuv::convert_buffer`]): Y′ rows from its start, CbCr rows from
/// `uv`, both `pitch` bytes apart (a multiple of 256, as a copy into a texture wants).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BufferRows {
    pub pitch: u32,
    pub uv: u64,
}

/// How a Y′CbCr picture's stored values are read: its matrix, whether a plane holds 16 bits a value (10-bit video in
/// the top bits, or 16-bit) or 8, its range, and how its chroma is spread over the pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Planes {
    pub matrix: YuvMatrix,
    pub sixteen: bool,
    pub full_range: bool,
    pub chroma: Chroma,
}

/// How chroma at half width (or height) is spread over the pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Chroma {
    /// sampled bilinearly between the samples a pixel lies among, centre sited: how the engine turns NV12 on every
    /// platform
    Linear,
    /// as ffmpeg's own conversion to RGB (swscale's default, no full chroma interpolation) spreads it, which is what
    /// the ffmpeg backend sends for any picture but NV12 and what the stage's stills show; the Apple backend's other
    /// Y′CbCr pictures are spread so, to land on ffmpeg's. Two neighbouring pixels of a row share one chroma value.
    /// From 8 bits to 8 (swscale's unscaled converter) it is the sample they lie on, held down the picture too;
    /// otherwise, `filtered` (its scaler: deeper planes, or 16-bit RGB out), it is filtered from the samples around,
    /// bicubic (B 0, C 0.6, swscale's), along the row at the pair's centre (a quarter sample past the sample when the
    /// chroma is `cosited` with the row's first pixel, as H.264 and HEVC site it) and down the picture at the row's
    /// centre.
    Held { cosited: bool, filtered: bool },
}

impl Planes {
    /// NV12 as video decoders write it: 8 bits, limited range.
    pub fn nv12(matrix: YuvMatrix) -> Self {
        Self {
            matrix,
            sixteen: false,
            full_range: false,
            chroma: Chroma::Linear,
        }
    }

    /// The constants `yuv.wgsl` reads: Kr, Kb, the factor turning a sampled value (0 to 1) into code values, 0; Y′'s
    /// offset and span and Cb, Cr's offset and span in those code values; how chroma is spread (0 linear, 1 held, 2
    /// filtered) and how far past a sample a pair of pixels lies, in samples, 0, 0. Limited range is 16–235 and
    /// 16–240 whatever the depth (a 10-bit value in the top bits of 16, or a 16-bit one, is read in 8-bit steps of
    /// 256); full range is 0–255 or 0–1023, chroma centred on 128 or 512.
    pub fn constants(self) -> [f32; 12] {
        let (kr, kb) = self.matrix.k();
        let (scale, y, c) = match (self.sixteen, self.full_range) {
            (false, false) => (255.0, [16.0, 219.0], [128.0, 224.0]),
            (true, false) => (65535.0 / 256.0, [16.0, 219.0], [128.0, 224.0]),
            (false, true) => (255.0, [0.0, 255.0], [128.0, 255.0]),
            (true, true) => (65535.0 / 64.0, [0.0, 1023.0], [512.0, 1023.0]),
        };
        let (spread, past) = match self.chroma {
            Chroma::Linear => (0.0, 0.0),
            Chroma::Held {
                filtered: false, ..
            } => (1.0, 0.0),
            Chroma::Held { cosited, .. } => (2.0, if cosited { 0.25 } else { 0.0 }),
        };
        [
            kr as f32, kb as f32, scale, 0.0, y[0], y[1], c[0], c[1], spread, past, 0.0, 0.0,
        ]
    }

    /// R′G′B′ (0 to 1) of a pixel from its sampled Y′, Cb and Cr (each 0 to 1 as a texture reads them): the sums
    /// `yuv.wgsl` does, for a picture read on the CPU.
    pub fn rgb(self, y: f64, cb: f64, cr: f64) -> [f64; 3] {
        let k = self.constants().map(f64::from);
        let luma = (y * k[2] - k[4]) / k[5];
        let cb = (cb * k[2] - k[6]) / k[7];
        let cr = (cr * k[2] - k[6]) / k[7];
        let (kr, kb) = (k[0], k[1]);
        let r = luma + 2.0 * (1.0 - kr) * cr;
        let b = luma + 2.0 * (1.0 - kb) * cb;
        let g = (luma - kr * r - kb * b) / (1.0 - kr - kb);
        [r, g, b].map(|v| v.clamp(0.0, 1.0))
    }
}

/// swscale's bicubic weight of a sample `t` samples away (B 0, C 0.6): `cubic` in `yuv.wgsl`.
fn cubic(t: f64) -> f64 {
    let t = t.abs();
    if t < 1.0 {
        (8.4 * t * t * t - 14.4 * t * t + 6.0) / 6.0
    } else if t < 2.0 {
        (-3.6 * t * t * t + 18.0 * t * t - 28.8 * t + 14.4) / 6.0
    } else {
        0.0
    }
}

/// A Y′CbCr picture's pixels as R′G′B′ on the CPU, as the GPU turns them: `luma(x, y)` and `chroma(x, y)` read a
/// plane's value (0 to 1) at a sample, the chroma plane being `cw` × `ch`, spread as `planes.chroma` says (linearly,
/// centre sited and edges clamped, as the GPU's linear sampler does; or as ffmpeg spreads it). `put` is handed each
/// pixel.
pub fn to_rgb(
    planes: Planes,
    (w, h): (usize, usize),
    (cw, ch): (usize, usize),
    luma: impl Fn(usize, usize) -> f64,
    chroma: impl Fn(usize, usize) -> [f64; 2],
    mut put: impl FnMut(usize, usize, [f64; 3]),
) {
    let (sx, sy) = (cw as f64 / w as f64, ch as f64 / h as f64);
    let at = |cx: f64, cy: f64| {
        chroma(
            (cx.max(0.0) as usize).min(cw - 1),
            (cy.max(0.0) as usize).min(ch - 1),
        )
    };
    let k = planes.constants();
    let (spread, past) = (k[8], k[9] as f64);
    for y in 0..h {
        for x in 0..w {
            let c = if spread == 0.0 {
                let fx = (x as f64 + 0.5) * sx - 0.5;
                let fy = (y as f64 + 0.5) * sy - 0.5;
                let (x0, tx) = (fx.floor(), fx - fx.floor());
                let (y0, ty) = (fy.floor(), fy - fy.floor());
                let (a, b) = (at(x0, y0), at(x0 + 1.0, y0));
                let (c, d) = (at(x0, y0 + 1.0), at(x0 + 1.0, y0 + 1.0));
                let mix = |k: usize| {
                    let top = a[k] * (1.0 - tx) + b[k] * tx;
                    let bottom = c[k] * (1.0 - tx) + d[k] * tx;
                    top * (1.0 - ty) + bottom * ty
                };
                [mix(0), mix(1)]
            } else if spread == 1.0 {
                at((x as f64 * sx).floor(), (y as f64 * sy).floor())
            } else {
                let fx = (x as f64 * sx).floor() + if sx < 1.0 { past } else { 0.0 };
                let fy = if sy < 1.0 {
                    (y as f64 + 0.5) * sy - 0.5
                } else {
                    y as f64
                };
                let (x0, y0) = (fx.floor(), fy.floor());
                let mut c = [0.0; 2];
                for j in -1..=2 {
                    let wy = cubic(fy - (y0 + j as f64));
                    for i in -1..=2 {
                        let wt = wy * cubic(fx - (x0 + i as f64));
                        let v = at(x0 + i as f64, y0 + j as f64);
                        c[0] += wt * v[0];
                        c[1] += wt * v[1];
                    }
                }
                c
            };
            put(x, y, planes.rgb(luma(x, y), c[0], c[1]));
        }
    }
}

/// A Y′CbCr 4:2:0 picture packed as NV12 lays it out (`w` × `h`, 8 or 16 bits a sample as `planes` says) turned into
/// 16-bit RGBA (rgba64le) on the CPU by the sums the GPU does: for a reader of its pixels, or a GPU without 16-bit
/// textures to upload its planes into.
pub fn rgba16(planes: Planes, (w, h): (usize, usize), packed: &[u8]) -> Vec<u8> {
    let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
    let wide = planes.sixteen;
    let at = |i: usize| {
        if wide {
            u16::from_le_bytes([packed[2 * i], packed[2 * i + 1]]) as f64 / 65535.0
        } else {
            packed[i] as f64 / 255.0
        }
    };
    let mut out = vec![0u8; w * h * 8];
    to_rgb(
        planes,
        (w, h),
        (cw, ch),
        |x, y| at(y * w + x),
        |x, y| {
            let i = w * h + (y * cw + x) * 2;
            [at(i), at(i + 1)]
        },
        |x, y, rgb| {
            let px = &mut out[(y * w + x) * 8..(y * w + x + 1) * 8];
            for (k, v) in rgb.into_iter().chain([1.0]).enumerate() {
                let v = (v * 65535.0).round() as u16;
                px[k * 2..k * 2 + 2].copy_from_slice(&v.to_le_bytes());
            }
        },
    );
    out
}

pub struct Yuv {
    /// one for each format converted into
    pipelines: Vec<(wgpu::TextureFormat, wgpu::RenderPipeline)>,
    shader: wgpu::ShaderModule,
    pipeline_layout: wgpu::PipelineLayout,
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    /// the constants of each kind of planes converted
    constants: Vec<(Planes, wgpu::Buffer)>,
    /// planes of frames already converted, to upload the next of their size into
    planes: Vec<(wgpu::Texture, wgpu::Texture)>,
}

impl Yuv {
    pub fn new(device: &wgpu::Device) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu yuv"),
            source: wgpu::ShaderSource::Wgsl(include_str!("yuv.wgsl").into()),
        });
        let texture = |binding| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu yuv"),
            entries: &[
                texture(0),
                texture(1),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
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
            label: None,
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("moga-gpu yuv"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        Self {
            pipelines: Vec::new(),
            shader,
            pipeline_layout,
            layout,
            sampler,
            constants: Vec::new(),
            planes: Vec::new(),
        }
    }

    fn pipeline(&mut self, device: &wgpu::Device, format: wgpu::TextureFormat) -> usize {
        if let Some(i) = self.pipelines.iter().position(|(f, _)| *f == format) {
            return i;
        }
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("moga-gpu yuv"),
            layout: Some(&self.pipeline_layout),
            vertex: wgpu::VertexState {
                module: &self.shader,
                entry_point: Some("full_vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &self.shader,
                entry_point: Some("rgb_fs"),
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
        self.pipelines.push((format, pipeline));
        self.pipelines.len() - 1
    }

    fn constants(&mut self, device: &wgpu::Device, planes: Planes) -> usize {
        if let Some(i) = self.constants.iter().position(|(p, _)| *p == planes) {
            return i;
        }
        let buffer = wgpu::util::DeviceExt::create_buffer_init(
            device,
            &wgpu::util::BufferInitDescriptor {
                label: Some("moga-gpu yuv"),
                contents: bytemuck::cast_slice(&planes.constants()),
                usage: wgpu::BufferUsages::UNIFORM,
            },
        );
        self.constants.push((planes, buffer));
        self.constants.len() - 1
    }

    /// The usages a texture [`Yuv::convert`] writes into must have.
    pub const TARGET: wgpu::TextureUsages = wgpu::TextureUsages::TEXTURE_BINDING
        .union(wgpu::TextureUsages::RENDER_ATTACHMENT)
        .union(wgpu::TextureUsages::COPY_DST);

    /// Uploads `pic` (Y′CbCr 4:2:0 packed as NV12 lays it out, 8 or 16 bits a sample as `planes` says: its bytes or its
    /// surface's) and converts it into `target` (its size, [`Yuv::TARGET`]); submitted before anything submitted after,
    /// so a frame drawn next samples it converted. 16-bit planes need `TEXTURE_FORMAT_16BIT_NORM`.
    pub fn convert(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        pic: &Picture,
        planes: Planes,
        target: &wgpu::Texture,
    ) {
        let (w, h) = (pic.width, pic.height);
        let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
        let b = 1 + u32::from(planes.sixteen);
        let (y, uv) = self.plane_textures(device, w, h, planes.sixteen);
        let luma = (w * h * b) as usize;
        let write = |t: &wgpu::Texture, bytes: &[u8], row, w, h| {
            queue.write_texture(
                t.as_image_copy(),
                bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row),
                    rows_per_image: Some(h),
                },
                wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
            )
        };
        let pixels = pic.packed();
        write(&y, &pixels[..luma], w * b, w, h);
        write(&uv, &pixels[luma..], cw * 2 * b, cw, ch);
        self.convert_planes(device, queue, &y, &uv, planes, target);
        // the planes are free again once that is submitted: a later write to them is ordered after it
        self.keep_planes(y, uv);
    }

    /// Converts an NV12 frame of `w`×`h` held in a GPU buffer (`rows` says where its planes are) into `target`, as
    /// [`Yuv::convert`] converts one in memory: the planes are copied into textures on the GPU, then converted. Returns
    /// the submission that reads `buffer`, after which it can be written again (none if the queue did not take it).
    #[allow(clippy::too_many_arguments)]
    pub fn convert_buffer(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        buffer: &wgpu::Buffer,
        rows: BufferRows,
        (w, h): (u32, u32),
        matrix: YuvMatrix,
        target: &wgpu::Texture,
    ) -> Option<wgpu::SubmissionIndex> {
        let (y, uv) = self.plane_textures(device, w, h, false);
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("moga-gpu yuv planes"),
        });
        for (texture, offset) in [(&y, 0), (&uv, rows.uv)] {
            enc.copy_buffer_to_texture(
                wgpu::TexelCopyBufferInfo {
                    buffer,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset,
                        bytes_per_row: Some(rows.pitch),
                        rows_per_image: None,
                    },
                },
                texture.as_image_copy(),
                texture.size(),
            );
        }
        let read = queue.submit([enc.finish()]);
        self.convert_planes(device, queue, &y, &uv, Planes::nv12(matrix), target);
        self.keep_planes(y, uv);
        read
    }

    /// Keeps a frame's planes, submitted, for the next frame of their size: a few, the oldest. One let go is destroyed
    /// at once rather than dropped: on WebGPU a dropped texture holds its memory until the page's garbage collector
    /// finds it (wgpu's web backend does nothing on drop), which at 1080p planes a frame piled up hundreds of MB.
    fn keep_planes(&mut self, y: wgpu::Texture, uv: wgpu::Texture) {
        self.planes.push((y, uv));
        if self.planes.len() > 4 {
            for (y, uv) in self.planes.drain(4..) {
                y.destroy();
                uv.destroy();
            }
        }
    }

    /// Spare Y′ and CbCr textures for a `w`×`h` frame (R8, and RG8 at half size; R16 and RG16 when `sixteen`), or new
    /// ones.
    fn plane_textures(
        &mut self,
        device: &wgpu::Device,
        w: u32,
        h: u32,
        sixteen: bool,
    ) -> (wgpu::Texture, wgpu::Texture) {
        use wgpu::TextureFormat as F;
        let size = |w, h| wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        };
        let (yf, uvf) = if sixteen {
            (F::R16Unorm, F::Rg16Unorm)
        } else {
            (F::R8Unorm, F::Rg8Unorm)
        };
        if let Some(i) = self
            .planes
            .iter()
            .position(|(y, _)| y.size() == size(w, h) && y.format() == yf)
        {
            return self.planes.swap_remove(i);
        }
        let plane = |w, h, format| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some("moga-gpu yuv plane"),
                size: size(w, h),
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
        };
        (plane(w, h, yf), plane(w.div_ceil(2), h.div_ceil(2), uvf))
    }

    /// Converts a picture's two planes, Y′ and Cb Cr interleaved (any size, as [`Planes`] reads them), into `target`
    /// (its size, [`Yuv::TARGET`], 8 or 16 bits a channel); submitted before anything submitted after.
    pub fn convert_planes(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        y: &wgpu::Texture,
        uv: &wgpu::Texture,
        planes: Planes,
        target: &wgpu::Texture,
    ) {
        self.convert_views(
            device,
            queue,
            &y.create_view(&Default::default()),
            &uv.create_view(&Default::default()),
            planes,
            target,
        );
    }

    /// As [`Yuv::convert_planes`], from views of the planes: those of one two-plane texture (an NV12 frame shared by a
    /// decoder, `crate::windows_surface`) are views of its plane aspects.
    pub fn convert_views(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        y: &wgpu::TextureView,
        uv: &wgpu::TextureView,
        planes: Planes,
        target: &wgpu::Texture,
    ) {
        let pipeline = self.pipeline(device, target.format());
        let constants = self.constants(device, planes);
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(y),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(uv),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: self.constants[constants].1.as_entire_binding(),
                },
            ],
        });
        let view = target.create_view(&Default::default());
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("moga-gpu yuv"),
        });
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
            pass.set_pipeline(&self.pipelines[pipeline].1);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        queue.submit([enc.finish()]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Black and white land on 0 and 1 at every depth and range, and NV12's sums are the ones `yuv.wgsl` always did.
    #[test]
    fn black_and_white_at_every_depth_and_range() {
        let px = |sixteen, full_range, y: f64, c: f64| {
            let planes = Planes {
                matrix: YuvMatrix::Bt709,
                sixteen,
                full_range,
                chroma: Chroma::Linear,
            };
            planes.rgb(y, c, c)
        };
        let near = |a: [f64; 3], b: f64| a.iter().all(|v| (v - b).abs() < 1e-3);
        assert!(near(px(false, false, 16.0 / 255.0, 128.0 / 255.0), 0.0));
        assert!(near(px(false, false, 235.0 / 255.0, 128.0 / 255.0), 1.0));
        // 10 bits in the top of 16: 64 and 940, chroma 512
        let ten = |v: f64| v * 64.0 / 65535.0;
        assert!(near(px(true, false, ten(64.0), ten(512.0)), 0.0));
        assert!(near(px(true, false, ten(940.0), ten(512.0)), 1.0));
        assert!(near(px(false, true, 0.0, 128.0 / 255.0), 0.0));
        assert!(near(px(false, true, 1.0, 128.0 / 255.0), 1.0));
        assert!(near(px(true, true, ten(1023.0), ten(512.0)), 1.0));
        assert_eq!(
            &Planes::nv12(YuvMatrix::Bt709).constants()[..8],
            &[0.2126, 0.0722, 255.0, 0.0, 16.0, 219.0, 128.0, 224.0]
        );
    }

    /// The weights swscale gave a lone chroma row, measured (`scale=flags=bicubic` from 10-bit 4:2:0 to RGB48): 0.869
    /// on the two rows it lies between, 0.239, -0.084 and -0.028 farther out.
    #[test]
    fn the_chroma_filter_is_swscales_bicubic() {
        for (t, w) in [(0.25, 0.869), (0.75, 0.239), (1.25, -0.084), (1.75, -0.028)] {
            assert!((cubic(t) - w).abs() < 0.003, "{t}: {}", cubic(t));
        }
        for t in [0.0, 0.25, 0.5] {
            let sum: f64 = (-1..=2).map(|i| cubic(t - i as f64)).sum();
            assert!((sum - 1.0).abs() < 1e-9);
        }
    }

    /// P010 in BT.2020's matrix, limited range: black, white and BT.2020's own red come out as ffmpeg's rgba64le has
    /// them, and an 8-bit sample (NV12) is read as a tenth bit's worth of 10.
    #[test]
    fn p010_turns_into_rgba16() {
        let one = |y: u16, cb: u16, cr: u16, sixteen: bool| -> [u16; 4] {
            // a 2 × 2 picture of one colour: four Y′ samples, then one Cb Cr pair
            let mut packed = Vec::new();
            for v in [y, y, y, y, cb, cr] {
                if sixteen {
                    packed.extend_from_slice(&(v << 6).to_le_bytes());
                } else {
                    packed.push((v >> 2) as u8);
                }
            }
            let planes = Planes {
                matrix: YuvMatrix::Bt2020,
                sixteen,
                full_range: false,
                chroma: Chroma::Linear,
            };
            let out = rgba16(planes, (2, 2), &packed);
            assert!(out.chunks(8).all(|px| px == &out[..8]), "every pixel alike");
            std::array::from_fn(|k| u16::from_le_bytes([out[k * 2], out[k * 2 + 1]]))
        };
        assert_eq!(one(64, 512, 512, true), [0, 0, 0, 65535]);
        assert_eq!(one(940, 512, 512, true), [65535, 65535, 65535, 65535]);
        // R′ = 1, G′ = B′ = 0: Y′ 0.2627, Cb −0.1396, Cr 0.5
        let red = one(294, 387, 960, true);
        assert!(red[0] > 65000 && red[1] < 300 && red[2] < 300, "{red:?}");
        assert_eq!(one(940, 512, 512, false), [65535, 65535, 65535, 65535]);
        assert_eq!(one(64, 512, 512, false), [0, 0, 0, 65535]);
    }
}
