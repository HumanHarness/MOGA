//! Frames copied, on the thread that decoded them, into buffers the renderer's GPU reads: the drawing thread only
//! records a copy from one into the frame's texture (#1780).
//!
//! Uploaded with `Queue::write_texture`, each frame cost the drawing thread a copy of its bytes into a staging buffer
//! wgpu made for that write, and the submit that carried it the allocation and release of that buffer: on BEAR-PC,
//! four 4K ProRes HQ clips (33 MB a frame) took 8–12 ms in `write_texture` and 10–28 ms (up to 88) in `submit` a frame,
//! with decoding already below the drawing (`cpu`). Here the buffers are made once and kept: one is written while it
//! is mapped, on the decoding thread ([`stage`]), unmapped and copied from by the renderer ([`Staged::take`]), then
//! mapped again once the GPU has read it ([`Taken::recycle`]), for the next frame.
//!
//! Each renderer shares its device ([`share`]); frames are staged for the device shared last, the preview's.
//! A frame another renderer draws, or one staged when the buffers were all in use, is uploaded from its pixels as
//! before. A staged frame keeps its pixels too: they are what the CPU reads, and what a frame drawn again once its
//! texture is let go is uploaded from.

// On the web no frame is staged: its device is not shared between threads, and there no thread decodes.
#![cfg_attr(target_arch = "wasm32", allow(dead_code))]

use std::sync::{Arc, Mutex};

use super::{Layout, Picture};

/// The most bytes the buffers take: as many as the decoders may hold read ahead ([`super::AHEAD_BYTES`]), since each
/// staged frame is one of those.
const BUDGET: u64 = super::AHEAD_BYTES as u64;

/// Rows of a buffer copied into a texture start at a multiple of this.
const ROW: u32 = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;

/// The buffers frames are staged in for one device: those free (mapped, to be written), and the bytes all of them
/// take, in use or not.
pub struct Ring {
    device: wgpu::Device,
    norm16: bool,
    free: Mutex<Free>,
}

#[derive(Default)]
struct Free {
    buffers: Vec<wgpu::Buffer>,
    bytes: u64,
}

impl Ring {
    /// Copies `pic`'s pixels into a buffer of this ring, for its renderer to copy into a texture with nothing done on
    /// the drawing thread. Nothing when its pixels are not uploaded as they are, or the buffers take the whole budget.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn stage(self: &Arc<Self>, pic: &mut Picture) {
        if pic.pixels.is_empty() || pic.pixels.len() != pic.layout.bytes(pic.width, pic.height) {
            return;
        }
        let sizes = planes(pic, self.norm16);
        if sizes.is_empty() {
            return;
        }
        let mut offset = 0u64;
        let planes: Vec<Plane> = sizes
            .iter()
            .map(|&(width, height, texel)| {
                let pitch = (width * texel).next_multiple_of(ROW);
                let plane = Plane {
                    offset,
                    pitch,
                    width,
                    height,
                };
                offset += (pitch * height).next_multiple_of(ROW) as u64;
                plane
            })
            .collect();
        let Some(buffer) = self.buffer(offset) else {
            return;
        };
        {
            let mut view = buffer
                .slice(..offset)
                .get_mapped_range_mut()
                .expect("a free staging buffer is mapped");
            let mut from = 0;
            for (plane, &(width, _, texel)) in planes.iter().zip(&sizes) {
                let row = (width * texel) as usize;
                for y in 0..plane.height as usize {
                    let at = plane.offset as usize + y * plane.pitch as usize;
                    view.slice(at..at + row)
                        .copy_from_slice(&pic.pixels[from..from + row]);
                    from += row;
                }
            }
        }
        pic.staged = Some(Staged {
            ring: self.clone(),
            buffer: Mutex::new(Some(buffer)),
            planes,
        });
    }

    /// Its free buffers, and the bytes all its buffers take.
    #[cfg(test)]
    pub(crate) fn kept(&self) -> (usize, u64) {
        let free = self.free.lock().unwrap();
        (free.buffers.len(), free.bytes)
    }

    /// A free buffer of at least `size` bytes, mapped: one kept, else a new one while the budget allows (letting go of
    /// free ones of other sizes to make room).
    fn buffer(&self, size: u64) -> Option<wgpu::Buffer> {
        let mut free = self.free.lock().unwrap();
        // the smallest that holds it: a clip's frames are one size, so one of that size when there is one
        if let Some(i) = (0..free.buffers.len())
            .filter(|&i| free.buffers[i].size() >= size)
            .min_by_key(|&i| free.buffers[i].size())
        {
            return Some(free.buffers.swap_remove(i));
        }
        while free.bytes + size > BUDGET {
            let b = free.buffers.pop()?;
            free.bytes -= b.size();
            b.destroy();
        }
        free.bytes += size;
        drop(free);
        Some(self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga-gpu staged frame"),
            size,
            usage: wgpu::BufferUsages::MAP_WRITE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: true,
        }))
    }

    /// Takes back a buffer, mapped, for the next frame.
    fn give(&self, buffer: wgpu::Buffer) {
        self.free.lock().unwrap().buffers.push(buffer);
    }

    /// Lets go of a buffer that cannot be used again.
    fn lose(&self, buffer: wgpu::Buffer) {
        self.free.lock().unwrap().bytes -= buffer.size();
        buffer.destroy();
    }
}

#[cfg(not(target_arch = "wasm32"))]
static SHARED: Mutex<Option<Arc<Ring>>> = Mutex::new(None);

/// Makes `device` the one frames are staged for from now on, in the ring returned.
pub fn share(device: &wgpu::Device) -> Arc<Ring> {
    let ring = Arc::new(Ring {
        device: device.clone(),
        norm16: device
            .features()
            .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM),
        free: Mutex::default(),
    });
    #[cfg(not(target_arch = "wasm32"))]
    {
        *SHARED.lock().unwrap() = Some(ring.clone());
    }
    ring
}

/// Where one plane of a staged frame lies in its buffer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Plane {
    pub offset: u64,
    /// Bytes from one row to the next: a multiple of [`wgpu::COPY_BYTES_PER_ROW_ALIGNMENT`].
    pub pitch: u32,
    pub width: u32,
    pub height: u32,
}

/// The planes a picture is uploaded as, each `(width, height, bytes a texel)`, in the order its pixels hold them: none
/// when the renderer does not upload its bytes as they are (converted or premultiplied on the CPU first).
fn planes(pic: &Picture, norm16: bool) -> Vec<(u32, u32, u32)> {
    let (w, h) = (pic.width, pic.height);
    match pic.layout {
        Layout::Rgba8 | Layout::Bgra8 if pic.opaque => vec![(w, h, 4)],
        Layout::Rgba16 if pic.opaque && norm16 => vec![(w, h, 8)],
        Layout::Rgba8 | Layout::Bgra8 | Layout::Rgba16 => vec![],
        Layout::Nv12(_) | Layout::Yuv(_) => {
            let packed = pic.layout.yuv().unwrap();
            let b = 1 + u32::from(packed.planes.sixteen);
            if b == 2 && !norm16 {
                return vec![];
            }
            let (cw, ch) = packed.sampling.chroma(w, h);
            let mut planes = vec![(w, h, b), (cw, ch, 2 * b)];
            if packed.alpha {
                planes.push((w, h, b));
            }
            planes
        }
    }
}

/// A frame's pixels in a buffer of the renderer's device, written and still mapped until the renderer takes it.
pub struct Staged {
    ring: Arc<Ring>,
    buffer: Mutex<Option<wgpu::Buffer>>,
    planes: Vec<Plane>,
}

/// Copies `pic`'s pixels into a buffer of the shared device ([`Ring::stage`]), on the calling (decoding) thread.
/// Nothing when no device is shared.
#[cfg(not(target_arch = "wasm32"))]
pub fn stage(pic: &mut Picture) {
    let ring = SHARED.lock().unwrap().clone();
    if let Some(ring) = ring {
        ring.stage(pic);
    }
}

/// The buffer `pic`'s decoder staged it in, unmapped for the GPU to read, when that was in `ring` and it was not taken
/// before ([`Staged::take`]); else None, and the renderer uploads its pixels.
pub fn take(pic: &Picture, ring: &Arc<Ring>) -> Option<Taken> {
    #[cfg(not(target_arch = "wasm32"))]
    return pic.staged.as_ref().and_then(|s| s.take(ring));
    #[cfg(target_arch = "wasm32")]
    {
        let _ = (pic, ring);
        None
    }
}

impl Staged {
    /// Its buffer, unmapped for the GPU to read, when it was staged in `ring` and not taken before; else None, and the
    /// renderer uploads the picture's pixels.
    pub fn take(&self, ring: &Arc<Ring>) -> Option<Taken> {
        if !Arc::ptr_eq(&self.ring, ring) {
            return None;
        }
        let buffer = self.buffer.lock().unwrap().take()?;
        buffer.unmap();
        Some(Taken {
            ring: self.ring.clone(),
            buffer: Some(buffer),
            planes: self.planes.clone(),
        })
    }
}

impl Drop for Staged {
    /// Never taken: still mapped, free for the next frame.
    fn drop(&mut self) {
        if let Some(b) = self.buffer.get_mut().unwrap().take() {
            self.ring.give(b);
        }
    }
}

/// A staged frame's buffer, unmapped, for a renderer to copy its planes from.
pub struct Taken {
    ring: Arc<Ring>,
    buffer: Option<wgpu::Buffer>,
    planes: Vec<Plane>,
}

impl Taken {
    /// Where each plane lies: Y′, Cb Cr and alpha for Y′CbCr, the one RGBA plane else.
    pub fn planes(&self) -> &[Plane] {
        &self.planes
    }

    /// Records a copy of plane `i` into `texture` (its size).
    pub fn copy(&self, enc: &mut wgpu::CommandEncoder, i: usize, texture: &wgpu::Texture) {
        let p = self.planes[i];
        enc.copy_buffer_to_texture(
            wgpu::TexelCopyBufferInfo {
                buffer: self.buffer.as_ref().unwrap(),
                layout: wgpu::TexelCopyBufferLayout {
                    offset: p.offset,
                    bytes_per_row: Some(p.pitch),
                    rows_per_image: Some(p.height),
                },
            },
            texture.as_image_copy(),
            wgpu::Extent3d {
                width: p.width,
                height: p.height,
                depth_or_array_layers: 1,
            },
        );
    }

    /// Once the copies are submitted: maps the buffer again, which wgpu does when the GPU has read it, and gives it back
    /// for the next frame (the renderer's `Device::poll` each frame runs that).
    pub fn recycle(mut self) {
        let buffer = self.buffer.take().unwrap();
        let (ring, back) = (self.ring.clone(), buffer.clone());
        buffer
            .slice(..)
            .map_async(wgpu::MapMode::Write, move |mapped| match mapped {
                Ok(()) => ring.give(back),
                Err(_) => ring.lose(back),
            });
    }
}

impl Drop for Taken {
    /// Not recycled (never submitted): it cannot be mapped while unsubmitted copies may read it, so it goes.
    fn drop(&mut self) {
        if let Some(b) = self.buffer.take() {
            self.ring.lose(b);
        }
    }
}
