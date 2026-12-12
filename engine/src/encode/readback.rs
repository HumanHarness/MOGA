//! Planes read back to the CPU: for a backend whose encoder takes frames in memory (ffmpeg's pipe, Media Foundation's
//! sink writer fed system-memory samples). The planes live on the engine's device; [`Readback::read`] copies them into
//! one buffer and hands it over packed, Y then CbCr, rows without padding: the raw layout ffmpeg's `nv12`, `p010le`
//! and `p210le` and Media Foundation's NV12 and P010 all take.

use super::{Layout, Planes};

pub struct Readback {
    device: wgpu::Device,
    queue: wgpu::Queue,
    y: wgpu::Texture,
    uv: wgpu::Texture,
    buffer: wgpu::Buffer,
    /// bytes per row of each plane in `buffer`, padded to 256 as wgpu copies them
    rows: (u32, u32),
    layout: Layout,
    size: (u32, u32),
    packed: Vec<u8>,
}

impl Readback {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, layout: Layout, w: u32, h: u32) -> Self {
        let plane = |label, width, height, format| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            })
        };
        let (yf, uvf) = layout.formats();
        let (cw, ch) = layout.chroma(w, h);
        let bytes = layout.bits().div_ceil(8);
        let rows = (
            (w * bytes).div_ceil(256) * 256,
            (cw * 2 * bytes).div_ceil(256) * 256,
        );
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("planes read back"),
            size: (rows.0 * h + rows.1 * ch) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        Self {
            device: device.clone(),
            queue: queue.clone(),
            y: plane("planes y", w, h, yf),
            uv: plane("planes uv", cw, ch, uvf),
            buffer,
            rows,
            layout,
            size: (w, h),
            packed: Vec::new(),
        }
    }

    /// The planes to draw a frame into.
    pub fn planes(&self) -> Planes {
        Planes {
            y: self.y.create_view(&Default::default()),
            uv: self.uv.create_view(&Default::default()),
        }
    }

    /// Bytes in a packed frame.
    pub fn bytes(&self) -> usize {
        let (w, h) = self.size;
        let (cw, ch) = self.layout.chroma(w, h);
        let bytes = self.layout.bits().div_ceil(8) as usize;
        (w * h) as usize * bytes + (cw * 2 * ch) as usize * bytes
    }

    /// The planes as drawn, packed (Y rows, then CbCr rows, no padding).
    pub fn read(&mut self) -> Result<&[u8], String> {
        let (w, h) = self.size;
        let (cw, ch) = self.layout.chroma(w, h);
        let bytes = self.layout.bits().div_ceil(8);
        let mut enc = self.device.create_command_encoder(&Default::default());
        let buffer = &self.buffer;
        let copy =
            |enc: &mut wgpu::CommandEncoder, t: &wgpu::Texture, offset, row, width, height| {
                enc.copy_texture_to_buffer(
                    t.as_image_copy(),
                    wgpu::TexelCopyBufferInfo {
                        buffer,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset,
                            bytes_per_row: Some(row),
                            rows_per_image: Some(height),
                        },
                    },
                    wgpu::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                )
            };
        copy(&mut enc, &self.y, 0, self.rows.0, w, h);
        copy(
            &mut enc,
            &self.uv,
            (self.rows.0 * h) as u64,
            self.rows.1,
            cw,
            ch,
        );
        self.queue.submit([enc.finish()]);
        let slice = self.buffer.slice(..);
        slice.map_async(wgpu::MapMode::Read, |_| {});
        self.device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| format!("poll: {e}"))?;
        {
            let data = slice.get_mapped_range();
            let (yrow, uvrow) = ((w * bytes) as usize, (cw * 2 * bytes) as usize);
            self.packed.clear();
            self.packed.reserve(yrow * h as usize + uvrow * ch as usize);
            for r in 0..h {
                let at = (r * self.rows.0) as usize;
                self.packed.extend_from_slice(&data[at..at + yrow]);
            }
            let base = (self.rows.0 * h) as usize;
            for r in 0..ch {
                let at = base + (r * self.rows.1) as usize;
                self.packed.extend_from_slice(&data[at..at + uvrow]);
            }
        }
        self.buffer.unmap();
        Ok(&self.packed)
    }
}
