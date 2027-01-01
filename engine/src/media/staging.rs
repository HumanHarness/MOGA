//! Frames copied, on the thread that decoded them, into buffers the renderer's GPU reads: the drawing thread only
//! records a copy from one into the frame's texture (#1780), and the frame is held in memory once (#1822).
//!
//! Uploaded with `Queue::write_texture`, each frame cost the drawing thread a copy of its bytes into a staging buffer
//! wgpu made for that write, and the submit that carried it the allocation and release of that buffer: on BEAR-PC,
//! four 4K ProRes HQ clips (33 MB a frame) took 8–12 ms in `write_texture` and 10–28 ms (up to 88) in `submit` a frame,
//! with decoding already below the drawing (`cpu`). Here the buffers are made once and kept. One is written while it
//! is mapped, on the decoding thread ([`stage`]), and from then on holds the picture's pixels in their place: their
//! memory goes back to the decoder's pool for the next frame. The renderer unmaps it the first time it uploads the
//! picture and copies from it each time ([`take`]); when the picture is dropped, the buffer is mapped again once the
//! GPU has read it and goes back for the next frame.
//!
//! A decoder that packs its frames row by row packs them straight into such a buffer ([`pack`]): each row is packed
//! where it stays in cache and written out once, where packing into its pixels and staging those after cost two passes
//! over the frame (#1822: 6 ms each for a 4K ProRes HQ frame, a sixth of its decode).
//!
//! Each renderer shares its device ([`share`]) and keeps its buffers, which are the device's: the previews of two projects
//! draw on one, and a frame staged for either is there for both. Frames are staged for the device shared last, the
//! previews', for as long as a renderer of it lives. A device's own memory goes only once nothing holds it (#2936). A frame
//! staged when the buffers were all in use keeps its pixels and is uploaded from them as before. A staged picture read
//! on the CPU ([`Picture::packed`], or drawn by another renderer) is read back from its buffer ([`Staged::read`]): the
//! preview never is, as its renderer copies on the GPU.

// On the web no frame is staged: its device is not shared between threads, and there no thread decodes.
#![cfg_attr(target_arch = "wasm32", allow(dead_code))]

#[cfg(not(target_arch = "wasm32"))]
use std::sync::Weak;
use std::sync::{Arc, Mutex};

use super::{Layout, Picture};

/// The most bytes the buffers take: as many as the decoders may hold read ahead (the process's memory ledger's
/// budget, [`crate::memory::Ledger::shared`]), since each staged frame is one of those, held in its buffer rather than
/// in its pixels.
fn budget() -> u64 {
    crate::memory::Ledger::shared().budget()
}

/// Rows of a buffer copied into a texture start at a multiple of this.
const ROW: u32 = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;

/// The buffers frames are staged in for one device: those free (mapped, to be written), and the bytes all of them
/// take, in use or not.
pub struct Ring {
    device: wgpu::Device,
    queue: wgpu::Queue,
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
    /// the drawing thread, and lets go of the pixels (to its pool, for the next frame). Nothing when its pixels are
    /// not uploaded as they are, or the buffers take the whole budget.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn stage(self: &Arc<Self>, pic: &mut Picture) {
        if pic.pixels.is_empty() || pic.pixels.len() != pic.layout.bytes(pic.width, pic.height) {
            return;
        }
        if !uploaded(pic.layout, pic.opaque, self.norm16) {
            return;
        }
        let pixels = &pic.pixels;
        let mut from = 0;
        let Some(staged) = self.write(pic.layout, pic.width, pic.height, |_, _, mut row| {
            let n = row.len();
            row.copy_from_slice(&pixels[from..from + n]);
            from += n;
        }) else {
            return;
        };
        let pixels = std::mem::take(&mut pic.pixels);
        if let Some(pool) = &pic.pool {
            pool.give(pixels);
        }
        pic.staged = Some(staged);
    }

    /// A buffer of this ring with `write` run on each row of a `layout` picture's planes, in order (`write(plane, y,
    /// row)`); None when the buffers take the whole budget.
    #[cfg(not(target_arch = "wasm32"))]
    fn write(
        self: &Arc<Self>,
        layout: Layout,
        width: u32,
        height: u32,
        mut write: impl FnMut(usize, usize, wgpu::WriteOnly<'_, [u8]>),
    ) -> Option<Staged> {
        let mut offset = 0u64;
        let planes: Vec<Plane> = rows(layout, width, height)
            .into_iter()
            .map(|(width, height, texel)| {
                let pitch = (width * texel).next_multiple_of(ROW);
                let plane = Plane {
                    offset,
                    pitch,
                    row: width * texel,
                    width,
                    height,
                };
                offset += (pitch * height).next_multiple_of(ROW) as u64;
                plane
            })
            .collect();
        let buffer = self.buffer(offset)?;
        {
            let mut view = buffer
                .slice(..offset)
                .get_mapped_range_mut()
                .expect("a free staging buffer is mapped");
            for (i, plane) in planes.iter().enumerate() {
                let row = plane.row as usize;
                for y in 0..plane.height as usize {
                    let at = plane.offset as usize + y * plane.pitch as usize;
                    write(i, y, view.slice(at..at + row));
                }
            }
        }
        Some(Staged {
            ring: self.clone(),
            state: Mutex::new(Some((buffer, true))),
            planes,
            size: offset,
        })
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
        let budget = budget();
        while free.bytes + size > budget {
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
static SHARED: Mutex<Vec<Weak<Ring>>> = Mutex::new(Vec::new());

/// The buffers of the device shared last, of those whose renderers keep them.
#[cfg(not(target_arch = "wasm32"))]
fn shared() -> Option<Arc<Ring>> {
    SHARED.lock().unwrap().iter().rev().find_map(Weak::upgrade)
}

/// Makes `device` the one frames are staged for from now on, in the ring returned, until that is dropped. Renderers of
/// one device get one ring: with a ring each, every clip was staged for the renderer made last, and the others read each
/// frame back from the GPU to upload it again (#3266).
pub fn share(device: &wgpu::Device, queue: &wgpu::Queue) -> Arc<Ring> {
    // held until the new one is there: two previews may open at once
    #[cfg(not(target_arch = "wasm32"))]
    let mut shared = SHARED.lock().unwrap();
    #[cfg(not(target_arch = "wasm32"))]
    {
        shared.retain(|r| r.strong_count() > 0);
        let of = |r: &Weak<Ring>| r.upgrade().filter(|r| r.device == *device);
        if let Some(i) = shared.iter().position(|r| of(r).is_some()) {
            // the last from now on
            let ring = shared.remove(i);
            shared.push(ring.clone());
            if let Some(ring) = ring.upgrade() {
                return ring;
            }
        }
    }
    let ring = Arc::new(Ring {
        device: device.clone(),
        queue: queue.clone(),
        norm16: device
            .features()
            .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM),
        free: Mutex::default(),
    });
    #[cfg(not(target_arch = "wasm32"))]
    {
        shared.push(Arc::downgrade(&ring));
    }
    ring
}

/// Where one plane of a staged frame lies in its buffer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Plane {
    pub offset: u64,
    /// Bytes from one row to the next: a multiple of [`wgpu::COPY_BYTES_PER_ROW_ALIGNMENT`].
    pub pitch: u32,
    /// Bytes of a row's pixels, as the picture's pixels pack them.
    pub row: u32,
    pub width: u32,
    pub height: u32,
}

/// The rows a picture's pixels pack, plane by plane, each plane's `(width, height, bytes a texel)`: Y′, Cb and Cr
/// interleaved, then alpha for Y′CbCr; the one plane else.
fn rows(layout: Layout, w: u32, h: u32) -> Vec<(u32, u32, u32)> {
    match layout {
        Layout::Rgba8 | Layout::Bgra8 | Layout::Rgba16 => vec![(w, h, layout.bytes_per_pixel())],
        Layout::Nv12(_) | Layout::Yuv(_) => {
            let packed = layout.yuv().unwrap();
            let b = 1 + u32::from(packed.planes.sixteen);
            let (cw, ch) = packed.sampling.chroma(w, h);
            let mut planes = vec![(w, h, b), (cw, ch, 2 * b)];
            if packed.alpha {
                planes.push((w, h, b));
            }
            planes
        }
    }
}

/// Whether the renderer uploads a picture's bytes as they are (else it converts or premultiplies them on the CPU
/// first, and they are not staged).
fn uploaded(layout: Layout, opaque: bool, norm16: bool) -> bool {
    match layout {
        Layout::Rgba8 | Layout::Bgra8 => opaque,
        Layout::Rgba16 => opaque && norm16,
        Layout::Nv12(_) | Layout::Yuv(_) => !layout.yuv().unwrap().planes.sixteen || norm16,
    }
}

/// A `layout` picture of `width` × `height` whose pixels `fill` packs, row by row in the order the picture holds them
/// ([`rows`]): `fill(plane, y, row)` writes row `y` of `plane` into `row`. When the shared device's renderer uploads
/// such a picture as it is, the rows go straight into one of its buffers, as [`stage`] would have copied them: one
/// pass over the frame's bytes instead of a pack and a copy (#1822). Else they are packed into a buffer of `pool`.
pub fn pack(
    width: u32,
    height: u32,
    layout: Layout,
    opaque: bool,
    pool: &super::Pool,
    mut fill: impl FnMut(usize, usize, &mut [u8]),
) -> Picture {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let ring = shared().filter(|r| uploaded(layout, opaque, r.norm16));
        // each row packed where it stays in cache, then written out once: mapped memory may be write-combined, where
        // the scattered writes a pack makes are slow
        let mut scratch = Vec::new();
        if let Some(staged) = ring.and_then(|r| {
            r.write(layout, width, height, |i, y, mut row| {
                scratch.resize(row.len(), 0);
                fill(i, y, &mut scratch);
                row.copy_from_slice(&scratch);
            })
        }) {
            let mut p = Picture::new(width, height, layout, Vec::new(), 0);
            p.opaque = opaque;
            p.pool = Some(pool.clone());
            p.staged = Some(staged);
            return p;
        }
    }
    let mut px = pool.take(layout.bytes(width, height));
    let mut at = 0;
    for (i, (w, h, texel)) in rows(layout, width, height).into_iter().enumerate() {
        let row = (w * texel) as usize;
        for y in 0..h as usize {
            fill(i, y, &mut px[at..at + row]);
            at += row;
        }
    }
    let mut p = Picture::new(width, height, layout, px, 0);
    p.opaque = opaque;
    p.pool = Some(pool.clone());
    p
}

/// A frame's pixels in a buffer of the renderer's device, in place of the picture's own: mapped as its decoder wrote
/// it until a renderer first takes it, then read by the GPU as often as the picture is uploaded.
pub struct Staged {
    ring: Arc<Ring>,
    /// the buffer, and whether it is still mapped
    state: Mutex<Option<(wgpu::Buffer, bool)>>,
    planes: Vec<Plane>,
    /// bytes of it the planes take
    size: u64,
}

/// Copies `pic`'s pixels into a buffer of the shared device ([`Ring::stage`]), on the calling (decoding) thread.
/// Nothing when no device is shared.
#[cfg(not(target_arch = "wasm32"))]
pub fn stage(pic: &mut Picture) {
    if let Some(ring) = shared() {
        ring.stage(pic);
    }
}

/// The buffer `pic`'s decoder staged it in, unmapped for the GPU to read, when that was in `ring`; else None, and the
/// renderer uploads its pixels ([`Picture::packed`]).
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
    /// Its buffer, unmapped for the GPU to read, when it was staged in `ring`.
    pub fn take(&self, ring: &Arc<Ring>) -> Option<Taken> {
        if !Arc::ptr_eq(&self.ring, ring) {
            return None;
        }
        let mut state = self.state.lock().unwrap();
        let (buffer, mapped) = state.as_mut()?;
        if std::mem::take(mapped) {
            buffer.unmap();
        }
        Some(Taken {
            buffer: buffer.clone(),
            planes: self.planes.clone(),
        })
    }

    /// Its pixels packed as the picture's were, read on the CPU: copied back from the GPU, waiting for it (a mapping
    /// for writing cannot be read; a buffer not yet taken is unmapped for the copy).
    pub fn read(&self) -> Vec<u8> {
        let mut state = self.state.lock().unwrap();
        let Some((buffer, mapped)) = state.as_mut() else {
            return Vec::new();
        };
        if std::mem::take(mapped) {
            buffer.unmap();
        }
        let padded = {
            let (device, queue) = (&self.ring.device, &self.ring.queue);
            let back = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("moga-gpu staged frame read back"),
                size: self.size,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let mut enc = device.create_command_encoder(&Default::default());
            enc.copy_buffer_to_buffer(buffer, 0, &back, 0, self.size);
            queue.submit([enc.finish()]);
            back.slice(..).map_async(wgpu::MapMode::Read, |_| {});
            if let Err(e) = crate::gpu::wait(device, queue, wgpu::PollType::wait_indefinitely()) {
                eprintln!("moga-gpu: a staged frame could not be read back: {e}");
                return Vec::new();
            }
            let bytes = back
                .slice(..)
                .get_mapped_range()
                .expect("mapped once the device was waited on")
                .to_vec();
            back.destroy();
            bytes
        };
        let mut packed = Vec::with_capacity(
            self.planes
                .iter()
                .map(|p| (p.row * p.height) as usize)
                .sum(),
        );
        for p in &self.planes {
            for y in 0..p.height as usize {
                let at = p.offset as usize + y * p.pitch as usize;
                packed.extend_from_slice(&padded[at..at + p.row as usize]);
            }
        }
        packed
    }
}

impl Drop for Staged {
    /// Free for the next frame: at once while still mapped, else mapped again once the GPU has read it (which a
    /// renderer's `Device::poll` runs).
    fn drop(&mut self) {
        let Some((buffer, mapped)) = self.state.get_mut().unwrap().take() else {
            return;
        };
        if mapped {
            self.ring.give(buffer);
            return;
        }
        // the device keeps this until it is polled: holding the ring, and so the device, it would keep both for good
        // when no renderer is left to poll
        let (ring, back) = (Arc::downgrade(&self.ring), buffer.clone());
        buffer
            .slice(..)
            .map_async(wgpu::MapMode::Write, move |mapped| {
                let Some(ring) = ring.upgrade() else { return };
                match mapped {
                    Ok(()) => ring.give(back),
                    Err(_) => ring.lose(back),
                }
            });
    }
}

/// A staged frame's buffer, unmapped, for a renderer to copy its planes from.
pub struct Taken {
    buffer: wgpu::Buffer,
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
                buffer: &self.buffer,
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
}
