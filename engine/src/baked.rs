//! MOGA's baked preview frames (`out/baked/frames/<key>.rgba.z`, written by ops/preview-rgba.ts), in either layout:
//!
//! - MOG2: `MOG2`, an XXH3-128 (canonical, big-endian) of the file's name and every byte from 20 on, then the width,
//!   flags (bit 0: each pixel stored as its difference from the one above) and chunk count as u32 LE, each chunk's
//!   packed length as u32 LE, then the chunks: chunk k is a Zstandard frame of rows floor(k·rows/n) to
//!   floor((k+1)·rows/n), predicted on its own (its first row as it is), so the chunks of a frame decode on several
//!   threads at once (`Frame::band`, `Decoder::chunk`).
//! - before it: a SHA-256 of the name and the payload, then a Zstandard frame of the pixels, or `MUP1`, a width and a
//!   Zstandard frame of each pixel's difference from the one above. One chunk.

use std::ops::Range;

use sha2::{Digest, Sha256};
use xxhash_rust::xxh3::Xxh3Default;

const MUP1: &[u8; 4] = b"MUP1";
const MOG2: &[u8; 4] = b"MOG2";

/// Why a frame gave no pixels.
#[derive(Debug, PartialEq, Eq)]
pub enum Miss {
    /// Fails its checksum: the Studio removes it and bakes it again.
    Corrupt,
    /// Its checksum holds but it isn't `size` bytes of pixels this reader knows how to unpack.
    Unreadable,
}

/// The RGBA pixels of the frame read from the file named `name` (its file name alone), `size` bytes of them.
pub fn decode(name: &str, bytes: &[u8], size: usize) -> Result<Vec<u8>, Miss> {
    decode_timed(name, bytes, size, &mut Steps::default())
}

/// How long each step of a decode took, in milliseconds.
#[derive(Debug, Default, Clone, Copy)]
pub struct Steps {
    pub checksum: f64,
    pub zstd: f64,
    pub unfilter: f64,
}

/// `decode`, timing its steps into `steps`.
pub fn decode_timed(
    name: &str,
    bytes: &[u8],
    size: usize,
    steps: &mut Steps,
) -> Result<Vec<u8>, Miss> {
    let mut px = vec![0u8; size];
    Decoder::new().decode_into(name, bytes, &mut px, steps)?;
    Ok(px)
}

/// One chunk of a frame: its packed bytes, and the bytes of the pixels it fills.
struct Chunk {
    packed: Range<usize>,
    out: Range<usize>,
}

/// A frame whose checksum holds, its chunks found: each decodes on its own (`Decoder::chunk`).
pub struct Frame<'a> {
    bytes: &'a [u8],
    /// pixels a row, when each pixel is stored as its difference from the one above
    predicted: Option<usize>,
    chunks: Vec<Chunk>,
}

/// Checks the frame read from the file named `name` and finds its chunks, for `size` bytes of pixels.
pub fn open<'a>(name: &str, bytes: &'a [u8], size: usize) -> Result<Frame<'a>, Miss> {
    let u32_at = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
    if bytes.len() >= 32 && &bytes[..4] == MOG2 {
        let mut h = Xxh3Default::new();
        h.update(name.as_bytes());
        h.update(&bytes[20..]);
        if h.digest128().to_be_bytes() != bytes[4..20] {
            return Err(Miss::Corrupt);
        }
        let (width, flags, n) = (u32_at(20), u32_at(24), u32_at(28));
        let rows = if width > 0 && size.is_multiple_of(4 * width) {
            size / (4 * width)
        } else {
            0
        };
        if n == 0
            || (width > 0 && (rows == 0 || n > rows))
            || (width == 0 && n != 1)
            || bytes.len() < 32 + 4 * n
        {
            return Err(Miss::Unreadable);
        }
        let mut at = 32 + 4 * n;
        let mut chunks = Vec::with_capacity(n);
        for k in 0..n {
            let len = u32_at(32 + 4 * k);
            let out = if width > 0 {
                (k * rows / n) * width * 4..((k + 1) * rows / n) * width * 4
            } else {
                0..size
            };
            if at + len > bytes.len() {
                return Err(Miss::Unreadable);
            }
            chunks.push(Chunk {
                packed: at..at + len,
                out,
            });
            at += len;
        }
        let predicted = (flags & 1 == 1 && width > 0).then_some(width);
        return Ok(Frame {
            bytes,
            predicted,
            chunks,
        });
    }
    if bytes.len() < 32 {
        return Err(Miss::Corrupt);
    }
    let mut h = Sha256::new();
    h.update(name.as_bytes());
    h.update(&bytes[32..]);
    if h.finalize().as_slice() != &bytes[..32] {
        return Err(Miss::Corrupt);
    }
    let packed = &bytes[32..];
    let (predicted, from) = if packed.len() >= 8 && &packed[..4] == MUP1 {
        let width = u32_at(36);
        if width == 0 || !size.is_multiple_of(4 * width) {
            return Err(Miss::Unreadable);
        }
        (Some(width), 40)
    } else {
        (None, 32)
    };
    Ok(Frame {
        bytes,
        predicted,
        chunks: vec![Chunk {
            packed: from..bytes.len(),
            out: 0..size,
        }],
    })
}

impl Frame<'_> {
    /// How many chunks it has.
    pub fn chunks(&self) -> usize {
        self.chunks.len()
    }

    /// The bytes of the frame's pixels that chunk `k` fills.
    pub fn band(&self, k: usize) -> Range<usize> {
        self.chunks[k].out.clone()
    }
}

/// Decodes on one thread, keeping its Zstandard context, into buffers the caller keeps.
pub struct Decoder {
    zstd: zstd::bulk::Decompressor<'static>,
}

impl Default for Decoder {
    fn default() -> Self {
        Self::new()
    }
}

impl Decoder {
    pub fn new() -> Self {
        Self {
            zstd: zstd::bulk::Decompressor::new().expect("a Zstandard context"),
        }
    }

    /// Decodes chunk `k` of `frame` into `out`, exactly its `band`; times it into `steps` (adding).
    pub fn chunk(
        &mut self,
        frame: &Frame,
        k: usize,
        out: &mut [u8],
        steps: &mut Steps,
    ) -> Result<(), Miss> {
        let c = &frame.chunks[k];
        if out.len() != c.out.len() {
            return Err(Miss::Unreadable);
        }
        let t = crate::clock::Instant::now();
        let n = self
            .zstd
            .decompress_to_buffer(&frame.bytes[c.packed.clone()], out)
            .map_err(|_| Miss::Unreadable)?;
        if n != out.len() {
            return Err(Miss::Unreadable);
        }
        steps.zstd += t.elapsed().as_secs_f64() * 1e3;
        let t = crate::clock::Instant::now();
        if let Some(width) = frame.predicted {
            unfilter(out, width);
        }
        steps.unfilter += t.elapsed().as_secs_f64() * 1e3;
        Ok(())
    }

    /// Checks and decodes the whole frame into `out`, exactly the frame's size, chunk after chunk on this thread.
    pub fn decode_into(
        &mut self,
        name: &str,
        bytes: &[u8],
        out: &mut [u8],
        steps: &mut Steps,
    ) -> Result<(), Miss> {
        let t = crate::clock::Instant::now();
        let frame = open(name, bytes, out.len())?;
        steps.checksum = t.elapsed().as_secs_f64() * 1e3;
        steps.zstd = 0.0;
        steps.unfilter = 0.0;
        for k in 0..frame.chunks() {
            let band = frame.band(k);
            self.chunk(&frame, k, &mut out[band], steps)?;
        }
        Ok(())
    }
}

/// The pixels of the frame read from the file named `name`, `size` bytes of them, its chunks decoded on several
/// threads at once ([`crate::parallel::each`]).
pub fn decode_bands(name: &str, bytes: &[u8], size: usize) -> Result<Vec<u8>, Miss> {
    let frame = open(name, bytes, size)?;
    let mut px = vec![0u8; size];
    let mut rest: &mut [u8] = &mut px;
    let mut parts = vec![];
    let mut at = 0;
    for k in 0..frame.chunks() {
        let band = frame.band(k);
        let (part, tail) = std::mem::take(&mut rest).split_at_mut(band.end - at);
        rest = tail;
        at = band.end;
        parts.push(part);
    }
    let done = crate::parallel::each(parts.into_iter().enumerate().collect(), |(k, out)| {
        Decoder::new().chunk(&frame, k, out, &mut Steps::default())
    });
    done.into_iter().collect::<Result<Vec<()>, Miss>>()?;
    Ok(px)
}

/// How many chunks a frame of rows is written in: as many as a frame is decoded on (moga-baked, 8 threads).
const CHUNKS: usize = 8;

/// A frame of fewer bytes than this is packed on the calling thread: that takes under about 4 ms whatever it shows
/// (measured on Linux), the most its own threads could save, and where starting a thread is slow they cost far more
/// (47 ms a frame of 460 KB under an agent's console on Windows, #2336).
const SPLIT: usize = 1 << 20;

/// `px` (RGBA, `width` pixels a row) as MOG2, for the file named `name`, as ops/preview-rgba.ts `encodeFrame` writes it:
/// each pixel stored as its difference from the one above when neighbouring pixels mostly differ (a photo, a
/// gradient), as it is when they mostly match (flat colour, which Zstandard packs better unpredicted). The chunks, and
/// so the bytes, are the same however many threads pack them.
pub fn encode(name: &str, px: &[u8], width: usize) -> Vec<u8> {
    encode_split(name, px, width, px.len() >= SPLIT)
}

/// [`encode`], its chunks packed at once on threads of their own when `split`, else one after another on this one.
fn encode_split(name: &str, px: &[u8], width: usize, split: bool) -> Vec<u8> {
    let rowed = width > 0 && px.len().is_multiple_of(4 * width);
    let rows = if rowed { px.len() / (4 * width) } else { 0 };
    let n = if rowed { rows.clamp(1, CHUNKS) } else { 1 };
    // adjacent pixels compared at 256 evenly spaced places, before a predicted copy is made
    let changed = if rowed && rows > 1 && px.len() >= 1024 {
        let count = px.len() / 4;
        let at = |i: usize| u32::from_le_bytes(px[4 * i..4 * i + 4].try_into().unwrap());
        (0..256)
            .filter(|j| {
                let i = 1 + j * (count - 1) / 256;
                at(i) != at(i - 1)
            })
            .count()
    } else {
        0
    };
    let predicted = changed > 128;
    let level = if !predicted && changed > 32 { 2 } else { 1 };
    let band = |k: usize| {
        if rowed {
            (k * rows / n) * width * 4..((k + 1) * rows / n) * width * 4
        } else {
            0..px.len()
        }
    };
    let input: std::borrow::Cow<[u8]> = if predicted {
        let src: Vec<u32> = px
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| u32::from_le_bytes(*c))
            .collect();
        let mut delta = Vec::with_capacity(px.len());
        for k in 0..n {
            let (from, to) = (band(k).start / 4, band(k).end / 4);
            for i in from..to {
                let d = if i < from + width {
                    src[i]
                } else {
                    src[i].wrapping_sub(src[i - width])
                };
                delta.extend(d.to_le_bytes());
            }
        }
        delta.into()
    } else {
        px.into()
    };
    let pack = |k| zstd::bulk::compress(&input[band(k)], level).expect("Zstandard packs any bytes");
    let packed = if split {
        crate::parallel::each((0..n).collect(), pack)
    } else {
        (0..n).map(pack).collect()
    };
    let mut rest = Vec::with_capacity(12 + 4 * n + packed.iter().map(Vec::len).sum::<usize>());
    for v in [if rowed { width } else { 0 }, predicted as usize, n] {
        rest.extend((v as u32).to_le_bytes());
    }
    for p in &packed {
        rest.extend((p.len() as u32).to_le_bytes());
    }
    for p in &packed {
        rest.extend(p);
    }
    let mut h = Xxh3Default::new();
    h.update(name.as_bytes());
    h.update(&rest);
    [MOG2.as_slice(), &h.digest128().to_be_bytes(), &rest].concat()
}

/// Undoes the row predictor in place: each 32-bit little-endian pixel adds the one a row above, wrapping.
fn unfilter(px: &mut [u8], width: usize) {
    let row = 4 * width;
    for y in 1..px.len() / row {
        let (above, here) = px.split_at_mut(y * row);
        let above = &above[(y - 1) * row..];
        let (here, _) = here[..row].as_chunks_mut::<4>();
        let (above, _) = above.as_chunks::<4>();
        for (d, a) in here.iter_mut().zip(above) {
            *d = u32::from_le_bytes(*d)
                .wrapping_add(u32::from_le_bytes(*a))
                .to_le_bytes();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, payload: &[u8]) -> Vec<u8> {
        let mut h = Sha256::new();
        h.update(name.as_bytes());
        h.update(payload);
        [h.finalize().as_slice(), payload].concat()
    }

    fn pixels(w: usize, h: usize) -> Vec<u8> {
        (0..w * h * 4).map(|i| (i * 31 % 251) as u8).collect()
    }

    #[test]
    fn reads_plain_and_row_predicted_frames() {
        let (w, h) = (7, 5);
        let px = pixels(w, h);
        let plain = file("a.rgba.z", &zstd::bulk::compress(&px, 1).unwrap());
        assert_eq!(decode("a.rgba.z", &plain, px.len()).unwrap(), px);
        // as ops/preview-rgba.ts encodeFrame writes it: the first row, then each pixel minus the one above
        let words: Vec<u32> = px
            .chunks_exact(4)
            .map(|c| u32::from_le_bytes(c.try_into().unwrap()))
            .collect();
        let delta: Vec<u8> = (0..words.len())
            .flat_map(|i| {
                (if i < w {
                    words[i]
                } else {
                    words[i].wrapping_sub(words[i - w])
                })
                .to_le_bytes()
            })
            .collect();
        let mut payload = MUP1.to_vec();
        payload.extend((w as u32).to_le_bytes());
        payload.extend(zstd::bulk::compress(&delta, 1).unwrap());
        let mup = file("b.rgba.z", &payload);
        assert_eq!(decode("b.rgba.z", &mup, px.len()).unwrap(), px);
        assert_eq!(decode("c.rgba.z", &mup, px.len()), Err(Miss::Corrupt));
        assert_eq!(
            decode("b.rgba.z", &mup, px.len() - 4),
            Err(Miss::Unreadable)
        );
    }

    /// Frames ops/preview-rgba.ts wrote (64×40: one varied, predicted; one flat, stored as it is): the two
    /// implementations agree on the layout and the XXH3-128.
    #[test]
    fn reads_mog2_frames_node_wrote() {
        let (w, h) = (64, 40);
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/baked");
        for (name, px) in [
            (format!("{}.rgba.z", "a".repeat(64)), pixels(w, h)),
            (format!("{}.rgba.z", "b".repeat(64)), vec![103u8; w * h * 4]),
        ] {
            let bytes = std::fs::read(dir.join(&name)).unwrap();
            assert_eq!(&bytes[..4], MOG2);
            let frame = open(&name, &bytes, px.len()).unwrap();
            assert_eq!(frame.chunks(), 8);
            assert_eq!(decode(&name, &bytes, px.len()).unwrap(), px);
            // the chunks on their own, in any order
            let mut out = vec![0u8; px.len()];
            let mut d = Decoder::new();
            for k in (0..8).rev() {
                let band = frame.band(k);
                d.chunk(&frame, k, &mut out[band], &mut Steps::default())
                    .unwrap();
            }
            assert_eq!(out, px);
            let mut bad = bytes.clone();
            *bad.last_mut().unwrap() ^= 1;
            assert_eq!(decode(&name, &bad, px.len()).err(), Some(Miss::Corrupt));
        }
    }

    /// The bytes name nothing about how they were packed: a frame kept by one build is the frame of another.
    #[test]
    fn one_thread_and_several_write_the_same_bytes() {
        // rows that do not divide by the chunks, fewer rows than chunks, and a buffer of no whole rows
        for (w, h) in [(640, 180), (33, 21), (5, 3), (700, 401)] {
            let px = pixels(w, h);
            let flat = vec![103u8; px.len()];
            // one pixel in five changes: packed as it is, a level up
            let some: Vec<u8> = (0..w * h).flat_map(|i| [(i / 5) as u8; 4]).collect();
            for (what, px) in [("varied", &px), ("flat", &flat), ("some", &some)] {
                for width in [w, w + 1] {
                    let one = encode_split("p.rgba.z", px, width, false);
                    let at = format!("{w}x{h} {what}, rows of {width}");
                    assert_eq!(one, encode_split("p.rgba.z", px, width, true), "{at}");
                    assert_eq!(one, encode("p.rgba.z", px, width), "{at}");
                    assert_eq!(&decode("p.rgba.z", &one, px.len()).unwrap(), px, "{at}");
                }
            }
        }
    }

    #[test]
    fn a_frame_written_here_reads_back_whole_predicted_or_not() {
        let (w, h) = (64, 40);
        for (px, predicted) in [(pixels(w, h), 1u8), (vec![103u8; w * h * 4], 0)] {
            let bytes = encode("p.rgba.z", &px, w);
            assert_eq!(&bytes[..4], MOG2);
            assert_eq!(bytes[24], predicted);
            assert_eq!(open("p.rgba.z", &bytes, px.len()).unwrap().chunks(), 8);
            assert_eq!(decode("p.rgba.z", &bytes, px.len()).unwrap(), px);
            assert_eq!(decode("q.rgba.z", &bytes, px.len()), Err(Miss::Corrupt));
        }
        // fewer rows than chunks: a chunk a row
        let px = pixels(3, 2);
        assert_eq!(
            decode("s.rgba.z", &encode("s.rgba.z", &px, 3), px.len()).unwrap(),
            px
        );
    }
}
