//! The Studio's baked preview frames (`out/baked/frames/<key>.rgba.z`, [`crate::baked`]) as a clip the engine draws:
//! one file a frame, in the film's order, at its rate. Each frame decodes on its own, so they are read ahead by several
//! threads at once ([`super::Frames`]), each with its own Zstandard context, into buffers kept for reuse.

use std::path::PathBuf;
use std::sync::Arc;

use super::{Decoder, Error, Frames, Layout, Picture, Pool, Timing, err};
use crate::baked;

pub struct Baked {
    files: Arc<Vec<PathBuf>>,
    width: u32,
    height: u32,
    timing: Timing,
    pool: Pool,
}

impl Baked {
    /// `files` one a frame, in order, each `width` × `height` RGBA, shown at `fps`.
    pub fn new(files: Vec<PathBuf>, width: u32, height: u32, fps: f64) -> Self {
        let n = files.len();
        Self {
            files: Arc::new(files),
            width,
            height,
            timing: Timing {
                times: (0..n).map(|i| i as f64 / fps).collect(),
                end: n as f64 / fps,
            },
            pool: Pool::default(),
        }
    }

    /// The buffers its frames are decoded into, kept for reuse.
    pub fn pool(&self) -> &Pool {
        &self.pool
    }
}

impl Frames for Baked {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn decoder(&self) -> Box<dyn Decoder> {
        Box::new(Reader {
            files: self.files.clone(),
            width: self.width,
            height: self.height,
            timing: self.timing.clone(),
            pool: self.pool.clone(),
            zstd: baked::Decoder::new(),
            more: Vec::new(),
        })
    }
}

struct Reader {
    files: Arc<Vec<PathBuf>>,
    width: u32,
    height: u32,
    timing: Timing,
    pool: Pool,
    zstd: baked::Decoder,
    /// contexts for the other threads an urgent frame's chunks are spread over, made when first needed
    more: Vec<baked::Decoder>,
}

impl Reader {
    fn read(&self, index: usize) -> Result<(String, Vec<u8>), Error> {
        let path = self
            .files
            .get(index)
            .ok_or_else(|| err(format!("no baked frame {index}")))?;
        let bytes = std::fs::read(path).map_err(|e| err(format!("{}: {e}", path.display())))?;
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        Ok((name, bytes))
    }

    fn miss(&self, name: &str, m: baked::Miss) -> Error {
        err(match m {
            baked::Miss::Corrupt => format!("{name}: fails its checksum"),
            baked::Miss::Unreadable => format!(
                "{name}: not a {}×{} frame this reader unpacks",
                self.width, self.height
            ),
        })
    }

    fn picture(&self, px: Vec<u8>) -> Picture {
        let mut p = Picture::new(self.width, self.height, Layout::Rgba8, px, 0);
        p.pool = Some(self.pool.clone());
        p
    }
}

impl Decoder for Reader {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let (name, bytes) = self.read(index)?;
        let mut px = self
            .pool
            .take(self.width as usize * self.height as usize * 4);
        self.zstd
            .decode_into(&name, &bytes, &mut px, &mut baked::Steps::default())
            .map_err(|m| self.miss(&name, m))?;
        Ok(self.picture(px))
    }

    /// The frame's chunks spread over as many threads as the machine has (8 chunks: a 4K frame in about 6 ms on the
    /// Mac mini against 34 ms on one thread).
    fn urgent(&mut self, index: usize) -> Result<Picture, Error> {
        let (name, bytes) = self.read(index)?;
        let mut px = self
            .pool
            .take(self.width as usize * self.height as usize * 4);
        let frame = baked::open(&name, &bytes, px.len()).map_err(|m| self.miss(&name, m))?;
        let threads = std::thread::available_parallelism()
            .map_or(4, |n| n.get())
            .min(frame.chunks());
        while self.more.len() + 1 < threads {
            self.more.push(baked::Decoder::new());
        }
        // the frame's bands, cut from the buffer in order, dealt round the threads
        let mut lanes: Vec<Vec<(usize, &mut [u8])>> = (0..threads).map(|_| Vec::new()).collect();
        let (mut rest, mut at) = (&mut px[..], 0);
        for k in 0..frame.chunks() {
            let b = frame.band(k);
            let (_, tail) = std::mem::take(&mut rest).split_at_mut(b.start - at);
            let (band, tail) = tail.split_at_mut(b.len());
            lanes[k % threads].push((k, band));
            rest = tail;
            at = b.end;
        }
        let frame = &frame;
        let decoders = std::iter::once(&mut self.zstd).chain(self.more.iter_mut());
        let done: Vec<Result<(), baked::Miss>> = std::thread::scope(|scope| {
            let handles: Vec<_> = decoders
                .zip(lanes)
                .map(|(d, lane)| {
                    scope.spawn(move || {
                        let mut steps = baked::Steps::default();
                        for (k, band) in lane {
                            d.chunk(frame, k, band, &mut steps)?;
                        }
                        Ok(())
                    })
                })
                .collect();
            handles.into_iter().map(|h| h.join().unwrap()).collect()
        });
        for d in done {
            d.map_err(|m| self.miss(&name, m))?;
        }
        Ok(self.picture(px))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::{Media, Pace};
    use sha2::{Digest, Sha256};

    /// Frames of 8 × 4 pixels, frame i all of value i, written as the Studio writes them (unfiltered).
    fn bake(n: usize) -> (tempdir::Dir, Vec<PathBuf>) {
        let dir = tempdir::Dir::new();
        let files = (0..n)
            .map(|i| {
                let name = format!("k{i}.rgba.z");
                let packed = zstd::bulk::compress(&[i as u8; 8 * 4 * 4], 1).unwrap();
                let sum = Sha256::new()
                    .chain_update(name.as_bytes())
                    .chain_update(&packed)
                    .finalize();
                let path = dir.0.join(&name);
                std::fs::write(&path, [sum.as_slice(), &packed].concat()).unwrap();
                path
            })
            .collect();
        (dir, files)
    }

    mod tempdir {
        pub struct Dir(pub std::path::PathBuf);
        impl Dir {
            pub fn new() -> Self {
                use std::sync::atomic::{AtomicU32, Ordering};
                static N: AtomicU32 = AtomicU32::new(0);
                let p = std::env::temp_dir().join(format!(
                    "moga-baked-{}-{}",
                    std::process::id(),
                    N.fetch_add(1, Ordering::Relaxed)
                ));
                std::fs::create_dir_all(&p).unwrap();
                Self(p)
            }
        }
        impl Drop for Dir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
    }

    #[test]
    fn baked_frames_play_as_a_clip_read_ahead_into_kept_buffers() {
        let (_dir, files) = bake(60);
        for pace in [Pace::Asked, Pace::Every] {
            let baked = Arc::new(Baked::new(files.clone(), 8, 4, 30.0));
            let pool = baked.pool().clone();
            let mut m = Media::new(crate::media::native(), "/").pace(pace);
            m.insert_frames("baked", baked);
            for k in 0..60 {
                let p = m.still("baked", k, 30.0).unwrap();
                assert_eq!(
                    (p.width, p.height, p.pixels[0], p.pixels[127]),
                    (8, 4, k as u8, k as u8)
                );
            }
            // pictures let go gave their buffers back, and no more are kept than the pool holds
            assert!(pool.kept() > 0 && pool.kept() <= 16, "{}", pool.kept());
        }
    }

    /// A frame as MOG2: `n` chunks of rows, unpredicted, behind an XXH3-128 of its name and the rest.
    fn mog2(name: &str, px: &[u8], width: usize, n: usize) -> Vec<u8> {
        let rows = px.len() / (4 * width);
        let chunks: Vec<Vec<u8>> = (0..n)
            .map(|k| {
                let band = &px[(k * rows / n) * width * 4..((k + 1) * rows / n) * width * 4];
                zstd::bulk::compress(band, 1).unwrap()
            })
            .collect();
        let mut rest = Vec::new();
        for v in [width as u32, 0, n as u32] {
            rest.extend(v.to_le_bytes());
        }
        for c in &chunks {
            rest.extend((c.len() as u32).to_le_bytes());
        }
        for c in &chunks {
            rest.extend(c);
        }
        let mut h = xxhash_rust::xxh3::Xxh3Default::new();
        h.update(name.as_bytes());
        h.update(&rest);
        [b"MOG2".as_slice(), &h.digest128().to_be_bytes(), &rest].concat()
    }

    #[test]
    fn a_frame_the_playhead_waits_on_decodes_its_chunks_on_several_threads_into_the_same_pixels() {
        let dir = tempdir::Dir::new();
        let (w, h) = (16usize, 40usize);
        let files: Vec<PathBuf> = (0..4)
            .map(|i| {
                let px: Vec<u8> = (0..w * h * 4).map(|b| (b * 7 + i * 13) as u8).collect();
                let name = format!("m{i}.rgba.z");
                let path = dir.0.join(&name);
                std::fs::write(&path, mog2(&name, &px, w, 8)).unwrap();
                path
            })
            .collect();
        let baked = Baked::new(files, w as u32, h as u32, 30.0);
        let mut d = baked.decoder();
        for i in 0..4 {
            let whole = d.frame(i).unwrap();
            let spread = d.urgent(i).unwrap();
            let want: Vec<u8> = (0..w * h * 4).map(|b| (b * 7 + i * 13) as u8).collect();
            assert_eq!(whole.pixels, want);
            assert_eq!(spread.pixels, want);
        }
    }

    #[test]
    fn a_damaged_baked_frame_says_so() {
        let (_dir, files) = bake(3);
        let mut bytes = std::fs::read(&files[1]).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        std::fs::write(&files[1], bytes).unwrap();
        let mut m = Media::new(crate::media::native(), "/").pace(Pace::Every);
        m.insert_frames("baked", Arc::new(Baked::new(files, 8, 4, 30.0)));
        assert!(m.still("baked", 0, 30.0).is_ok());
        let e = m.still("baked", 1, 30.0).unwrap_err();
        assert!(e.0.contains("fails its checksum"), "{e:?}");
        assert_eq!(m.still("baked", 2, 30.0).unwrap().pixels[0], 2);
    }
}
