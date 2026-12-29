//! Planes read back to the CPU: for a backend whose encoder takes frames in memory (ffmpeg's pipe, Media Foundation's
//! sink writer fed system-memory samples). The planes live on the engine's device; [`Readback::push`] copies them into
//! one of a few buffers and hands a frame over packed once it is back, Y then CbCr, rows without padding: the raw layout
//! ffmpeg's `nv12`, `p010le`, `p210le` and (one plane) `rgba64le` and Media Foundation's NV12 and P010 all take.
//!
//! The copies run behind: a frame is handed over [`SLOTS`] − 1 frames after it was pushed, so the GPU draws, converts
//! and copies the next frames while the encoder takes this one, and nothing waits on the GPU but the oldest copy.

use super::{Layout, Planes};

/// Frames in flight between the GPU and the encoder.
pub const SLOTS: usize = 3;

pub struct Readback {
    device: wgpu::Device,
    queue: wgpu::Queue,
    y: wgpu::Texture,
    /// none for a layout of one plane
    uv: Option<wgpu::Texture>,
    /// the copies in flight, oldest first: a frame's number, its buffer and the submission that fills it
    flight: std::collections::VecDeque<(u64, wgpu::Buffer, wgpu::SubmissionIndex)>,
    /// buffers back from the encoder, to copy into again
    spare: Vec<wgpu::Buffer>,
    /// bytes per row of each plane in `buffer`, padded to 256 as wgpu copies them
    rows: (u32, u32),
    layout: Layout,
    size: (u32, u32),
    packed: Vec<u8>,
    /// the command buffers the system had stopped when the frames in flight were begun ([`crate::gpu::stopped`])
    stopped: u64,
}

impl Readback {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: Layout,
        w: u32,
        h: u32,
        usage: wgpu::TextureUsages,
    ) -> Self {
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
                usage: usage | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
        };
        let (yf, uvf) = layout.formats();
        let (cw, ch) = layout.chroma(w, h);
        let bytes = layout.bits().div_ceil(8);
        let rows = (
            (w * layout.pixel()).div_ceil(256) * 256,
            (cw * 2 * bytes).div_ceil(256) * 256,
        );
        let spare = (0..SLOTS)
            .map(|_| {
                device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("planes read back"),
                    size: (rows.0 * h + rows.1 * ch) as u64,
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                })
            })
            .collect();
        Self {
            device: device.clone(),
            queue: queue.clone(),
            y: plane("planes y", w, h, yf),
            uv: (cw > 0).then(|| plane("planes uv", cw, ch, uvf)),
            flight: Default::default(),
            spare,
            rows,
            layout,
            size: (w, h),
            packed: Vec::new(),
            stopped: 0,
        }
    }

    /// The planes to draw a frame into.
    pub fn planes(&self) -> Planes {
        Planes {
            y: self.y.create_view(&Default::default()),
            uv: self
                .uv
                .as_ref()
                .map(|uv| uv.create_view(&Default::default())),
        }
    }

    /// Copies the planes as drawn (frame `n`) back; once every slot is in flight, the oldest frame comes back packed
    /// to `take` (its number and bytes).
    pub fn push(
        &mut self,
        n: u64,
        take: impl FnOnce(u64, &[u8]) -> Result<(), String>,
    ) -> Result<(), String> {
        if self.spare.is_empty() {
            self.pop(take)?;
        }
        let buffer = self.spare.pop().ok_or("no buffer to read back into")?;
        let (w, h) = self.size;
        let (cw, ch) = self.layout.chroma(w, h);
        let mut enc = self.device.create_command_encoder(&Default::default());
        let copy =
            |enc: &mut wgpu::CommandEncoder, t: &wgpu::Texture, offset, row, width, height| {
                enc.copy_texture_to_buffer(
                    t.as_image_copy(),
                    wgpu::TexelCopyBufferInfo {
                        buffer: &buffer,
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
        if let Some(uv) = &self.uv {
            copy(&mut enc, uv, (self.rows.0 * h) as u64, self.rows.1, cw, ch);
        }
        let index = crate::gpu::taken(
            &self.queue,
            self.queue.submit([enc.finish()]),
            &format!("frame {n}'s copy"),
        )?;
        buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        self.flight.push_back((n, buffer, index));
        Ok(())
    }

    /// Lets go of the frames in flight, once the GPU is done with them: they are drawn again
    /// ([`super::Backend::go_back`]).
    pub fn go_back(&mut self, stopped: u64) {
        for (_, buffer, _) in self.flight.drain(..) {
            buffer.unmap();
            self.spare.push(buffer);
        }
        self.stopped = stopped;
    }

    /// The oldest frame in flight, waited for and packed, to `take`; false when none is.
    pub fn pop(
        &mut self,
        take: impl FnOnce(u64, &[u8]) -> Result<(), String>,
    ) -> Result<bool, String> {
        let Some((n, buffer, index)) = self.flight.pop_front() else {
            return Ok(false);
        };
        // a GPU that never finishes fails the export instead of hanging it
        crate::gpu::wait(
            &self.device,
            &self.queue,
            wgpu::PollType::Wait {
                submission_index: Some(index),
                timeout: Some(crate::gpu::PATIENCE),
            },
        )
        .map_err(|e| format!("frame {n}: the GPU did not finish copying it back: {e}"))?;
        if crate::gpu::stopped(&self.queue) != self.stopped {
            buffer.unmap();
            self.spare.push(buffer);
            return Err(crate::gpu::STOPPED.into());
        }
        let (w, h) = self.size;
        let (cw, ch) = self.layout.chroma(w, h);
        let bytes = self.layout.bits().div_ceil(8);
        let (yrow, uvrow) = (
            (w * self.layout.pixel()) as usize,
            (cw * 2 * bytes) as usize,
        );
        let result = {
            let data = buffer
                .slice(..)
                .get_mapped_range()
                .map_err(|e| format!("frame {n}: the copy could not be read: {e}"))?;
            if (yrow, uvrow) == (self.rows.0 as usize, self.rows.1 as usize) {
                // rows already a multiple of 256 bytes (1280 or 3840 wide): packed as copied, handed over in place
                take(n, &data[..yrow * h as usize + uvrow * ch as usize])
            } else {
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
                take(n, &self.packed)
            }
        };
        buffer.unmap();
        self.spare.push(buffer);
        result?;
        Ok(true)
    }
}
