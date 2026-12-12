//! Video frames decoded as NV12 ([`crate::media::Layout::Nv12`]) turned into RGB on the GPU: 3 MB to upload for a
//! 1080p frame instead of 8, and no colour conversion on the CPU (Media Foundation's own RGB32 output converted every
//! frame there). The two planes are uploaded and one pass writes an `Rgba8Unorm` texture, which is drawn as a decoded
//! BGRA frame is (`yuv.wgsl`).

use crate::media::{Picture, YuvMatrix};

pub struct Yuv {
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    matrices: [wgpu::Buffer; 2],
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
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("moga-gpu yuv"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("full_vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("rgb_fs"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba8Unorm,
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
            label: Some("moga-gpu yuv"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let matrix = |k: [f32; 4]| {
            wgpu::util::DeviceExt::create_buffer_init(
                device,
                &wgpu::util::BufferInitDescriptor {
                    label: Some("moga-gpu yuv"),
                    contents: bytemuck::cast_slice(&k),
                    usage: wgpu::BufferUsages::UNIFORM,
                },
            )
        };
        Self {
            pipeline,
            layout,
            sampler,
            matrices: [
                matrix([0.2126, 0.0722, 0.0, 0.0]),
                matrix([0.299, 0.114, 0.0, 0.0]),
            ],
            planes: Vec::new(),
        }
    }

    /// The usages a texture [`Yuv::convert`] writes into must have.
    pub const TARGET: wgpu::TextureUsages = wgpu::TextureUsages::TEXTURE_BINDING
        .union(wgpu::TextureUsages::RENDER_ATTACHMENT)
        .union(wgpu::TextureUsages::COPY_DST);

    /// Uploads `pic` (NV12) and converts it into `target` (`Rgba8Unorm`, its size, [`Yuv::TARGET`]); submitted before
    /// anything submitted after, so a frame drawn next samples it converted.
    pub fn convert(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        pic: &Picture,
        matrix: YuvMatrix,
        target: &wgpu::Texture,
    ) {
        let (w, h) = (pic.width, pic.height);
        let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
        let size = |w, h| wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        };
        let at = self.planes.iter().position(|(y, _)| y.size() == size(w, h));
        let (y, uv) = match at {
            Some(i) => self.planes.swap_remove(i),
            None => {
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
                    })
                };
                (
                    plane(w, h, wgpu::TextureFormat::R8Unorm),
                    plane(cw, ch, wgpu::TextureFormat::Rg8Unorm),
                )
            }
        };
        let luma = (w * h) as usize;
        let write = |t: &wgpu::Texture, bytes: &[u8], row, w, h| {
            queue.write_texture(
                t.as_image_copy(),
                bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row),
                    rows_per_image: Some(h),
                },
                size(w, h),
            )
        };
        write(&y, &pic.pixels[..luma], w, w, h);
        write(&uv, &pic.pixels[luma..], cw * 2, cw, ch);
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(
                        &y.create_view(&Default::default()),
                    ),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(
                        &uv.create_view(&Default::default()),
                    ),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: self.matrices[matrix as usize].as_entire_binding(),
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
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        queue.submit([enc.finish()]);
        // the planes are free again once that is submitted: a later write to them is ordered after it
        self.planes.push((y, uv));
        self.planes.truncate(4);
    }
}
