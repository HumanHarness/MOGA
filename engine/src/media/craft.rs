//! ProRes and DNxHD/HR decoded in this process by storytold's pure-Rust decoders (craft-video), with the MP4 and
//! QuickTime reader they come with (craft-media), where the platform's own decoders have none: on Windows (Media
//! Foundation decodes neither) and Linux, and on macOS for what AVFoundation cannot open. The ffmpeg backend hands a
//! file here before it starts any process ([`open`]), so these intra-frame codecs, the ones hardware decoders never
//! take, no longer cost an ffprobe scan, an ffmpeg process a clip, a conversion to RGB on the CPU and a pipe (#1669).
//!
//! Every frame of these codecs decodes on its own, so any frame is read and decoded straight from its sample: no
//! seeking, no decoding forward. A frame decodes on the decoding pool ([`pool`]), ProRes's slices spread over it,
//! into buffers its clip keeps; the frame's planes are handed over as they are (`Layout::Yuv`: 4:2:2 or 4:4:4, 16 bits a
//! sample, an alpha plane where ProRes 4444 has one) and turned into RGB on the GPU (`crate::yuv`), chroma spread as
//! ffmpeg's conversion to RGB spread it, so a clip looks as it did when the ffmpeg process decoded it.

use super::{Decoder, Error, Layout, Picture, Pool, Timing, YuvMatrix, err, timing_of};
use crate::yuv::{Chroma, Packed, Planes, Sampling};
use craft_media::{ByteSource, CodecId, FileReader};
use std::path::{Path, PathBuf};

/// A clip in an MP4 or QuickTime file whose video is ProRes or DNxHD/HR, opened; None for any other file, which another
/// decoder takes.
pub(super) fn open(path: &Path) -> Option<Result<Box<dyn Decoder>, Error>> {
    let src = FileReader::open(path).ok()?;
    let file = craft_media::isobmff::open(&src).ok()?;
    let track = file.track_of_kind(craft_media::isobmff::TrackKind::Video)?;
    let codec = match file.tracks[track].codec_params().codec {
        CodecId::ProRes => Codec::ProRes,
        CodecId::Dnxhd => Codec::Dnx,
        _ => return None,
    };
    Some(Clip::new(path, src, file, track, codec).map(|c| Box::new(c) as Box<dyn Decoder>))
}

/// The threads every clip's frames decode on, a slice of a ProRes frame each: one fewer than the computer has, and below
/// the priority of the thread that draws. On BEAR-PC (16 threads) four 4K ProRes HQ clips decoding on rayon's global
/// pool, 16 threads at the drawing thread's own priority, took it off the CPU for a time slice at each of its calls:
/// the player drew 10.7 frames a second, 248 ms at p95; held to 2 threads it drew 59 (#1669). Decoding at a lower
/// priority takes every core the drawing leaves, and the drawing never waits on it.
fn pool() -> &'static rayon::ThreadPool {
    static POOL: std::sync::OnceLock<rayon::ThreadPool> = std::sync::OnceLock::new();
    POOL.get_or_init(|| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(crate::parallel::available().saturating_sub(1).max(1))
            .thread_name(|i| format!("moga-decode-{i}"))
            .start_handler(|_| below_drawing())
            .build()
            .expect("the decoding threads start")
    })
}

/// Lowers the calling thread's scheduling priority below the drawing thread's (which stays at the default).
fn below_drawing() {
    #[cfg(windows)]
    // SAFETY: the pseudo handle of the calling thread, always valid for it.
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
        };
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
    #[cfg(target_os = "linux")]
    // SAFETY: plain system calls on the calling thread's own id; on Linux a thread's nice value is its own.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, libc::gettid() as libc::id_t, 10);
    }
    #[cfg(target_os = "macos")]
    // SAFETY: sets the calling thread's own quality of service.
    unsafe {
        libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0);
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Codec {
    ProRes,
    Dnx,
}

/// A frame's planes as its decoder left them: `u16` samples of `depth` significant bits, rows packed.
struct Planar<'a> {
    size: (u32, u32),
    sampling: Sampling,
    depth: u8,
    /// Y′, Cb, Cr; or G, B, R when `rgb`
    planes: [&'a [u16]; 3],
    /// its whole range is `depth`'s, 0 transparent
    alpha: Option<&'a [u16]>,
    rgb: bool,
    /// ITU-T H.273 code points of its primaries, transfer and matrix, as its frame header says (0 or 2: not said)
    tags: [u8; 3],
}

struct Clip {
    path: PathBuf,
    codec: Codec,
    src: FileReader,
    file: craft_media::isobmff::Mp4File,
    track: usize,
    /// the sample behind each frame, in presentation order
    order: Vec<usize>,
    timing: Timing,
    /// quarter turns clockwise it is shown with
    turn: u8,
    /// H.273 code points of its primaries, transfer and matrix and its range from its `colr` box, for a frame whose
    /// header does not say
    colr: Option<([u8; 3], bool)>,
    /// the ProRes frame decoded last, whose buffers the next one is decoded into
    prores: Option<craft_video::prores::Frame>,
    /// a compressed sample's bytes, read into the same buffer each time
    sample: Vec<u8>,
    /// buffers of frames let go, to pack the next into (as the other backends' clips)
    pool: Pool,
    stop: super::Stop,
    /// its place among the software decoders ([`super::places::software`])
    _cpu: super::places::Place,
}

impl Clip {
    fn new(
        path: &Path,
        src: FileReader,
        file: craft_media::isobmff::Mp4File,
        track: usize,
        codec: Codec,
    ) -> Result<Self, Error> {
        let t = &file.tracks[track];
        if t.samples.is_empty() || t.timescale == 0 {
            return Err(err(format!("{} has no video frames", path.display())));
        }
        // each frame's time from the stream's first, as ffprobe's packets give it (`ops/references.ts`)
        let pts: Vec<i64> = (0..t.samples.len())
            .map(|i| t.presentation_pts(i).unwrap_or(0))
            .collect();
        let start = pts.iter().copied().min().unwrap_or(0);
        let scale = f64::from(t.timescale);
        let mut order: Vec<usize> = (0..t.samples.len()).collect();
        order.sort_by_key(|&i| pts[i]);
        let samples = t
            .samples
            .iter()
            .zip(&pts)
            .map(|(s, &p)| ((p - start) as f64 / scale, f64::from(s.duration) / scale))
            .collect();
        let colr = t.video().and_then(|v| match v.color {
            Some(craft_media::isobmff::ColorInfo::Nclx {
                primaries,
                transfer,
                matrix,
                full_range,
            }) => Some((
                [primaries, transfer, matrix].map(|c| c.min(255) as u8),
                full_range,
            )),
            Some(craft_media::isobmff::ColorInfo::Nclc {
                primaries,
                transfer,
                matrix,
            }) => Some((
                [primaries, transfer, matrix].map(|c| c.min(255) as u8),
                false,
            )),
            _ => None,
        });
        Ok(Self {
            path: path.to_path_buf(),
            codec,
            turn: t.display_rotation().unwrap_or(0),
            src,
            track,
            order,
            timing: timing_of(samples),
            colr,
            prores: None,
            sample: Vec::new(),
            pool: Pool::default(),
            stop: super::Stop::default(),
            _cpu: super::places::software().hold(),
            file,
        })
    }

    /// Sample `i`'s compressed bytes, into [`Clip::sample`].
    fn read(&mut self, i: usize) -> Result<(), Error> {
        let s = &self.file.tracks[self.track].samples[i];
        self.sample.resize(s.size as usize, 0);
        self.src
            .read_at(s.offset, &mut self.sample)
            .map_err(|e| err(format!("{}: sample {i}: {e}", self.path.display())))
    }

    /// Packs a frame's planes as its picture lays them out ([`Layout::Yuv`], 16 bits a sample, the value in the top
    /// bits; an RGB frame's as 16-bit RGBA) into a buffer of the pool.
    fn picture(&self, f: Planar) -> Result<Picture, Error> {
        let (w, h) = f.size;
        let [primaries, transfer, matrix] = f.tags;
        let said = |c: u8| c != 0 && c != 2;
        // the frame's own tags, else its file's; untagged, SDR in BT.601's matrix, as ffmpeg takes it
        let (tags, full_range) = match self.colr {
            Some((c, full)) if !said(primaries) && !said(transfer) && !said(matrix) => (c, full),
            _ => (f.tags, false),
        };
        let colour = colour_of(tags[0], tags[1]);
        let shift = 16 - u32::from(f.depth);
        let top = |v: u16| v << shift;
        let full = |v: u16| {
            if f.depth >= 16 {
                v
            } else {
                ((u32::from(v) * 65535 + (1 << (f.depth - 1))) / ((1 << f.depth) - 1)) as u16
            }
        };
        let layout = if f.rgb {
            Layout::Rgba16
        } else {
            let matrix = match tags[2] {
                1 => YuvMatrix::Bt709,
                9 | 10 => YuvMatrix::Bt2020,
                _ => YuvMatrix::Bt601,
            };
            Layout::Yuv(Packed {
                planes: Planes {
                    matrix,
                    sixteen: true,
                    full_range,
                    // as the ffmpeg process's conversion spread it: the look these clips had before
                    chroma: Chroma::Bicubic,
                    codes: false,
                },
                sampling: f.sampling,
                alpha: f.alpha.is_some(),
            })
        };
        let mut px = self.pool.take(layout.bytes(w, h));
        let out = px.as_chunks_mut::<2>().0;
        let [a, b, c] = f.planes;
        if f.rgb {
            // G, B, R planes into R, G, B, A
            for (i, o) in out.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                let alpha = f.alpha.map_or(65535, |p| full(p[i]));
                *o = [top(c[i]), top(a[i]), top(b[i]), alpha].map(u16::to_le_bytes);
            }
        } else {
            let n = (w * h) as usize;
            let (luma, rest) = out.split_at_mut(n);
            for (o, &v) in luma.iter_mut().zip(a) {
                *o = top(v).to_le_bytes();
            }
            let cn = b.len();
            let (chroma, alpha) = rest.split_at_mut(cn * 2);
            for ((o, &cb), &cr) in chroma.as_chunks_mut::<2>().0.iter_mut().zip(b).zip(c) {
                *o = [top(cb).to_le_bytes(), top(cr).to_le_bytes()];
            }
            if let Some(p) = f.alpha {
                for (o, &v) in alpha.iter_mut().zip(p) {
                    *o = full(v).to_le_bytes();
                }
            }
        }
        let mut p = Picture::new(w, h, layout, px, self.turn);
        p.colour = colour;
        p.opaque = f.alpha.is_none();
        p.pool = Some(self.pool.clone());
        Ok(p)
    }
}

/// A clip's colour from H.273 code points, as the ffmpeg backend reads ffprobe's names for them.
fn colour_of(primaries: u8, transfer: u8) -> crate::colour::Source {
    crate::colour::Source::from_ffmpeg(
        match primaries {
            9 => Some("bt2020"),
            11 => Some("smpte431"),
            12 => Some("smpte432"),
            _ => None,
        },
        match transfer {
            16 => Some("smpte2084"),
            18 => Some("arib-std-b67"),
            8 => Some("linear"),
            _ => None,
        },
    )
}

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn backend(&self) -> Option<&'static str> {
        Some("craft")
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.stop.set(stop);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        self.stop.check()?;
        let index = index.min(self.order.len() - 1);
        self.read(self.order[index])?;
        // decoded and packed on the decoding threads, below the drawing thread
        pool().install(|| self.decode(index))
    }
}

impl Clip {
    /// The frame whose sample was just read ([`Clip::read`]), decoded and packed.
    fn decode(&mut self, index: usize) -> Result<Picture, Error> {
        let failed =
            |e: &dyn std::fmt::Display| err(format!("{}: frame {index}: {e}", self.path.display()));
        match self.codec {
            Codec::ProRes => {
                // decoded at 16 bits, the depth the picture is handed over in, into the last frame's buffers
                let opts = craft_video::prores::DecodeOptions {
                    bit_depth: Some(16),
                    threads: true,
                };
                match &mut self.prores {
                    Some(f) => craft_video::prores::decode_frame_into(&self.sample, &opts, f)
                        .map_err(|e| failed(&e))?,
                    None => {
                        self.prores = Some(
                            craft_video::prores::decode_frame_with(&self.sample, &opts)
                                .map_err(|e| failed(&e))?,
                        )
                    }
                }
                let f = self.prores.as_ref().expect("decoded above");
                let sampling = match f.chroma {
                    craft_video::prores::ChromaFormat::Yuv422 => Sampling::S422,
                    craft_video::prores::ChromaFormat::Yuv444 => Sampling::S444,
                };
                self.picture(Planar {
                    size: (f.width, f.height),
                    sampling,
                    depth: f.bit_depth,
                    planes: [&f.y, &f.cb, &f.cr],
                    alpha: f.alpha.as_deref(),
                    rgb: false,
                    tags: [f.color.primaries, f.color.transfer, f.color.matrix],
                })
            }
            Codec::Dnx => {
                let f = craft_video::dnx::decode_frame(&self.sample).map_err(|e| failed(&e))?;
                let sampling = match f.chroma {
                    craft_video::dnx::ChromaFormat::Yuv420 => Sampling::S420,
                    craft_video::dnx::ChromaFormat::Yuv422 => Sampling::S422,
                    craft_video::dnx::ChromaFormat::Yuv444 => Sampling::S444,
                };
                self.picture(Planar {
                    size: (f.width, f.height),
                    sampling,
                    depth: f.bit_depth,
                    planes: [&f.y, &f.cb, &f.cr],
                    alpha: f.alpha.as_deref(),
                    rgb: f.rgb,
                    // DNx says its colour volume, not code points: its container's tags, else BT.709
                    tags: [2, 2, 2],
                })
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::Backend;
    use super::*;
    use std::process::Command;

    /// A clip ffmpeg encodes from its test pattern with `args`, in a directory of the test's own.
    fn made(name: &str, source: &str, args: &[&str]) -> (PathBuf, PathBuf) {
        let dir = std::env::temp_dir().join(format!("moga-craft-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{name}.mov"));
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", source])
            .args(args)
            .arg(&path)
            .status()
            .unwrap()
            .success();
        assert!(ok, "ffmpeg could not write {name}");
        (dir, path)
    }

    /// Frame `index` as the ffmpeg process sent it before (`ffmpeg::Clip::start`'s conversion): 8-bit RGBA.
    fn ffmpeg_rgba(path: &Path, index: usize, (w, h): (u32, u32)) -> Vec<u8> {
        let out = Command::new("ffmpeg")
            .args(["-v", "error", "-i"])
            .arg(path)
            .args([
                "-vf",
                &format!(
                    "select=eq(n\\,{index}),scale={w}:{h}:flags=bicubic+accurate_rnd+full_chroma_int"
                ),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "-",
            ])
            .output()
            .unwrap();
        assert!(out.status.success());
        out.stdout
    }

    /// A picture's pixels as 8-bit RGBA, alpha not premultiplied, by the sums the GPU does.
    fn rgba8(p: &Picture) -> Vec<u8> {
        let packed = p.layout.yuv().expect("Y′CbCr");
        crate::yuv::rgba16(packed, (p.width as usize, p.height as usize), &p.packed())
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| (u16::from_le_bytes(*c) as f64 / 257.0).round() as u8)
            .collect()
    }

    /// The largest difference of any channel, and how many channels differ by more than one step.
    fn differences(a: &[u8], b: &[u8]) -> (u8, usize) {
        assert_eq!(a.len(), b.len());
        let max = a.iter().zip(b).map(|(x, y)| x.abs_diff(*y)).max().unwrap();
        let far = a.iter().zip(b).filter(|(x, y)| x.abs_diff(**y) > 1).count();
        (max, far)
    }

    /// ProRes 422 HQ decodes in process, every frame as the ffmpeg process sent it: on ffmpeg's colour bars and
    /// gradients all but a few edge pixels within a step of 8 bits, its planes handed over as 4:2:2.
    #[test]
    fn prores_decodes_as_the_ffmpeg_process_sent_it() {
        let (dir, path) = made(
            "hq",
            "testsrc2=size=320x180:rate=30:duration=1",
            &[
                "-c:v",
                "prores_ks",
                "-profile:v",
                "3",
                "-colorspace",
                "bt709",
                "-color_primaries",
                "bt709",
                "-color_trc",
                "bt709",
            ],
        );
        let mut clip = super::super::ffmpeg::Ffmpeg::default()
            .open_clip(&path)
            .unwrap();
        assert_eq!(clip.backend(), Some("craft"));
        assert_eq!(clip.timing().times.len(), 30);
        for i in [0, 29, 7] {
            let p = clip.frame(i).unwrap();
            let Layout::Yuv(packed) = p.layout else {
                panic!("{:?}", p.layout)
            };
            assert_eq!(
                (packed.sampling, packed.alpha, packed.planes.matrix),
                (Sampling::S422, false, YuvMatrix::Bt709)
            );
            assert!(p.opaque);
            let (a, b) = (rgba8(&p), ffmpeg_rgba(&path, i, (320, 180)));
            let (max, far) = differences(&a, &b);
            // the IDCTs round apart by a tenth-bit step, which the colour bars' sharp edges carry a few steps further
            assert!(
                max <= 12 && far < 320 * 180 * 4 / 500,
                "frame {i}: {max} at most, {far} channels past 1"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// ProRes 4444 with alpha keeps its alpha: a plane of its own, drawn as the ffmpeg process's RGBA had it.
    #[test]
    fn prores_4444_keeps_its_alpha() {
        let (dir, path) = made(
            "alpha",
            "testsrc2=size=160x90:rate=30:duration=0.2,format=yuva444p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='X*255/159'",
            &[
                "-c:v",
                "prores_ks",
                "-profile:v",
                "4",
                "-pix_fmt",
                "yuva444p10le",
            ],
        );
        let mut clip = super::super::ffmpeg::Ffmpeg::default()
            .open_clip(&path)
            .unwrap();
        let p = clip.frame(2).unwrap();
        let Layout::Yuv(packed) = p.layout else {
            panic!("{:?}", p.layout)
        };
        assert_eq!((packed.sampling, packed.alpha), (Sampling::S444, true));
        assert!(!p.opaque);
        let ours = rgba8(&p);
        let theirs = ffmpeg_rgba(&path, 2, (160, 90));
        // alpha runs from transparent at the left edge to opaque at the right
        let alpha = |px: &[u8], x: usize| px[(45 * 160 + x) * 4 + 3];
        assert_eq!((alpha(&ours, 0), alpha(&ours, 159)), (0, 255));
        let (max, _) = differences(&ours, &theirs);
        assert!(max <= 3, "{max}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// DNxHR HQX (10-bit 4:2:2) decodes in process too, frames asked out of order each its own.
    #[test]
    fn dnxhr_decodes_each_frame_asked_for() {
        let (dir, path) = made(
            "dnx",
            "nullsrc=s=256x144:r=25:d=1,geq=lum=N*8+16:cb=128:cr=128,format=yuv422p10le",
            &["-c:v", "dnxhd", "-profile:v", "dnxhr_hqx"],
        );
        let mut clip = super::super::ffmpeg::Ffmpeg::default()
            .open_clip(&path)
            .unwrap();
        assert_eq!(clip.backend(), Some("craft"));
        assert_eq!(clip.timing().times.len(), 25);
        for i in [20, 3, 4, 0] {
            let p = clip.frame(i).unwrap();
            // Y′ in the top 10 bits of 16: frame i was coded at 8 × i + 16
            let y = u16::from_le_bytes([p.pixels[0], p.pixels[1]]) >> 6;
            assert!(
                y.abs_diff(i as u16 * 8 + 16) <= 1,
                "frame {i} came back as Y′ {y}"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A file of any other codec is left to the decoders that take it.
    #[test]
    fn other_codecs_are_left_to_ffmpeg() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/sample/media/app.webm");
        assert!(open(&path).is_none());
    }
}
