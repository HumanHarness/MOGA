//! MOGA's baked preview frames (`out/baked/frames/<key>.rgba.z`, written by ops/preview-rgba.ts): a SHA-256 of the
//! file's name and payload, then the payload. The payload is a Zstandard frame of the RGBA pixels, or `MUP1`, a
//! little-endian width and a Zstandard frame of each row's 32-bit pixel differences from the row above.

use sha2::{Digest, Sha256};

const MAGIC: &[u8; 4] = b"MUP1";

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

/// Decodes frame after frame on one thread, keeping its Zstandard context, into buffers the caller keeps: no
/// allocation per frame (a 4K frame is 33 MB, and fresh memory costs a page fault per page as it is first written).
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

    /// Decodes into `out`, exactly the frame's size; times its steps into `steps`.
    pub fn decode_into(
        &mut self,
        name: &str,
        bytes: &[u8],
        out: &mut [u8],
        steps: &mut Steps,
    ) -> Result<(), Miss> {
        let ms = |t: std::time::Instant| t.elapsed().as_secs_f64() * 1e3;
        let size = out.len();
        let t = std::time::Instant::now();
        if bytes.len() < 32 {
            return Err(Miss::Corrupt);
        }
        let (sum, packed) = bytes.split_at(32);
        let mut h = Sha256::new();
        h.update(name.as_bytes());
        h.update(packed);
        if h.finalize().as_slice() != sum {
            return Err(Miss::Corrupt);
        }
        steps.checksum = ms(t);
        let filtered = packed.len() >= 8 && &packed[..4] == MAGIC;
        let width = if filtered {
            u32::from_le_bytes(packed[4..8].try_into().unwrap()) as usize
        } else {
            0
        };
        if filtered && (width == 0 || !size.is_multiple_of(4 * width)) {
            return Err(Miss::Unreadable);
        }
        let t = std::time::Instant::now();
        let n = self
            .zstd
            .decompress_to_buffer(if filtered { &packed[8..] } else { packed }, out)
            .map_err(|_| Miss::Unreadable)?;
        if n != size {
            return Err(Miss::Unreadable);
        }
        steps.zstd = ms(t);
        let t = std::time::Instant::now();
        if filtered {
            unfilter(out, width);
        }
        steps.unfilter = ms(t);
        Ok(())
    }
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
        let mut payload = MAGIC.to_vec();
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
}
