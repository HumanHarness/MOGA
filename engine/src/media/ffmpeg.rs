//! Video decoded by an ffmpeg process: the desktop fallback where the platform's own decoder is not written yet
//! (Linux, Windows), and what CI checks the seam with. It reads frame times as `ops/references.ts` does (ffprobe's
//! packets, from the stream's start), and keeps one ffmpeg running per clip that sends RGBA frames from where it was
//! last asked to seek, so playing forward decodes each frame once. A clip tagged as anything but sRGB / BT.709 SDR (HDR,
//! wide gamut, linear) comes as 16-bit RGBA with its tags on the picture, for the renderer to convert
//! (crate::colour); anything else as 8-bit RGBA, exactly the stage's stills.

use super::{Backend, Decoder, Error, Layout, Picture, Pool, Timing, YuvMatrix, err, timing_of};
use crate::yuv::Sampling;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};

/// Frames this far ahead of the last one are reached by decoding forward; farther, by seeking.
const AHEAD: usize = 48;
/// Frames no wider than this, as the stage's stills (ops/references.ts stillsArgs): DCI 4K, so a 4096-wide camera
/// original keeps every pixel, as AVFoundation's decode does.
const WIDEST: u32 = 4096;

#[derive(Default)]
pub struct Ffmpeg {
    /// `ffmpeg` and `ffprobe` from PATH unless set
    pub bin: Option<PathBuf>,
}

impl Ffmpeg {
    fn tool(&self, name: &str) -> PathBuf {
        match &self.bin {
            Some(dir) => dir.join(name),
            None => PathBuf::from(name),
        }
    }
}

impl Backend for Ffmpeg {
    fn name(&self) -> &'static str {
        "ffmpeg"
    }

    fn open_clip(
        &self,
        path: &Path,
        interpretation: Option<crate::colour::Source>,
    ) -> Result<Box<dyn Decoder>, Error> {
        // ProRes and DNx decode in this process, with no ffmpeg to start
        if let Some(clip) = super::craft::open(path, interpretation) {
            return clip;
        }
        let probe = |args: &[&str]| -> Result<serde_json::Value, Error> {
            let out = Command::new(self.tool("ffprobe"))
                .args(["-v", "error", "-select_streams", "v:0"])
                .args(args)
                .args(["-of", "json"])
                .arg(path)
                .output()
                .map_err(|e| err(format!("ffprobe: {e}")))?;
            if !out.status.success() {
                return Err(err(format!(
                    "ffprobe {}: {}",
                    path.display(),
                    String::from_utf8_lossy(&out.stderr).trim()
                )));
            }
            serde_json::from_slice(&out.stdout).map_err(|e| err(format!("ffprobe: {e}")))
        };
        let stream = probe(&[
            "-show_entries",
            "stream=codec_name,width,height,time_base,start_time,color_primaries,color_transfer,color_space,color_range,pix_fmt:stream_side_data=rotation,max_content,max_luminance",
        ])?;
        let s = &stream["streams"][0];
        #[cfg(windows)]
        if s["codec_name"] == "hevc" {
            static TIP: std::sync::Once = std::sync::Once::new();
            TIP.call_once(|| eprintln!(
                "MOGA is decoding HEVC in software. If HEVC Video Extensions is missing, install it from the Microsoft Store to enable Media Foundation playback."
            ));
        }
        let (w, h) = (
            s["width"].as_u64().unwrap_or(0) as u32,
            s["height"].as_u64().unwrap_or(0) as u32,
        );
        if w == 0 || h == 0 {
            return Err(err(format!("{} has no video", path.display())));
        }
        let (num, den) = s["time_base"]
            .as_str()
            .and_then(|b| b.split_once('/'))
            .and_then(|(a, b)| Some((a.parse::<f64>().ok()?, b.parse::<f64>().ok()?)))
            .unwrap_or((1.0, 1.0));
        let start = (s["start_time"]
            .as_str()
            .and_then(|x| x.parse::<f64>().ok())
            .unwrap_or(0.0)
            * (den / num))
            .round();
        // ffmpeg turns the picture upright as it decodes; the size it sends is the turned one
        let rotation = s["side_data_list"]
            .as_array()
            .into_iter()
            .flatten()
            .find_map(|d| d["rotation"].as_f64())
            .unwrap_or(0.0);
        let (w, h) = if (rotation.abs() as i64 / 90) % 2 == 1 {
            (h, w)
        } else {
            (w, h)
        };
        let (w, h) = if w > WIDEST {
            // scale='min(4096,iw)':-2 keeps the height even
            let h2 = ((h as f64 * WIDEST as f64 / w as f64 / 2.0).round() as u32) * 2;
            (WIDEST, h2)
        } else {
            (w, h)
        };
        let colour = crate::colour::Source::from_ffmpeg(
            s["color_primaries"].as_str(),
            s["color_transfer"].as_str(),
        );
        // a PQ clip's own light (HDR10's MaxCLL, else its mastering display's peak), where its tone mapping into SDR
        // starts: from its index, else from its first frame (an HEVC stream's SEI, which the index need not repeat)
        let colour = if colour.transfer == crate::colour::Transfer::Pq {
            let light = |list: &serde_json::Value| {
                let list = list.as_array().into_iter().flatten();
                let ratio = |v: &serde_json::Value| match v {
                    serde_json::Value::String(r) => {
                        r.split_once('/').map_or(r.parse().ok(), |(a, b)| {
                            Some(a.parse::<f64>().ok()? / b.parse::<f64>().ok()?)
                        })
                    }
                    v => v.as_f64(),
                };
                let (mut cll, mut mastering) = (None, None);
                for d in list {
                    cll = cll.or(d.get("max_content").and_then(ratio));
                    mastering = mastering.or(d.get("max_luminance").and_then(ratio));
                }
                (cll, mastering)
            };
            let (cll, mastering) = match light(&s["side_data_list"]) {
                (None, None) => {
                    let first = probe(&[
                        "-read_intervals",
                        "%+#1",
                        "-show_frames",
                        "-show_entries",
                        "frame=side_data_list",
                    ])?;
                    light(&first["frames"][0]["side_data_list"])
                }
                said => said,
            };
            colour.with_light(cll, mastering)
        } else {
            colour
        };
        // what a person said it was recorded in, over its tags
        let colour = interpretation.unwrap_or(colour);
        // 8-bit 4:2:0 video in limited range comes as NV12, turned into RGB on the GPU: half the bytes down the pipe, and
        // no conversion here. Its matrix as tagged; untagged, BT.601, as ffmpeg's own conversion to RGB took it (the
        // pictures stay what they were)
        let matrix = match s["color_space"].as_str() {
            Some("bt709") => Some(YuvMatrix::Bt709),
            Some("smpte170m" | "bt470bg" | "unknown") | None => Some(YuvMatrix::Bt601),
            _ => None,
        };
        let pix_fmt = s["pix_fmt"].as_str().unwrap_or("");
        let even = w % 2 == 0 && h % 2 == 0;
        let full_range = s["color_range"].as_str() == Some("pc");
        let planes = if colour.is_log() {
            // camera Log as its planes, in all their bits and its own range, which the renderer reads as code values
            // (yuv::Planes::reading)
            let space = s["color_space"].as_str();
            Some(Layout::Yuv(super::log_planes(
                pix_fmt, even, space, full_range,
            )))
        } else {
            matrix
                .filter(|_| {
                    colour.is_srgb() && matches!(pix_fmt, "yuv420p" | "nv12") && !full_range && even
                })
                .map(Layout::Nv12)
        };
        // read once per file (#1542): every packet of the stream, from an ffprobe process
        let packets = super::scanned("ffmpeg", path, || {
            probe(&["-show_entries", "packet=pts,duration,flags"])
        })?;
        let mut keys = Vec::new();
        let samples: Vec<(f64, f64)> = packets["packets"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| {
                let pts = p["pts"].as_f64()?;
                let d = p["duration"].as_f64().unwrap_or(0.0);
                let time = (pts - start) * num / den;
                if p["flags"].as_str().is_some_and(|f| f.contains('K')) {
                    keys.push(time);
                }
                Some((time, d * num / den))
            })
            .collect();
        if samples.is_empty() {
            return Err(err(format!("{} has no video frames", path.display())));
        }
        keys.sort_by(f64::total_cmp);
        Ok(Box::new(Clip {
            keys,
            preview: false,
            ffmpeg: self.tool("ffmpeg"),
            path: path.to_path_buf(),
            timing: timing_of(samples),
            size: (w, h),
            colour,
            planes,
            run: None,
            pool: Pool::default(),
            stop: super::Stop::default(),
            _cpu: super::places::software().hold(),
        }))
    }

    fn has_room(&self, clip: u64, _software: bool) -> bool {
        super::places::software().offer(clip)
    }
}

struct Run {
    child: Child,
    out: ChildStdout,
    /// the frame it sends next
    next: usize,
}

impl Drop for Run {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct Clip {
    keys: Vec<f64>,
    preview: bool,
    ffmpeg: PathBuf,
    path: PathBuf,
    timing: Timing,
    size: (u32, u32),
    /// its colour from its tags; sRGB is decoded to 8 bits as before, anything else to 16
    colour: crate::colour::Source,
    /// decoded as its planes (`Layout::Nv12`; camera Log's as `Layout::Yuv`, 16 bits), or as RGBA
    planes: Option<Layout>,
    run: Option<Run>,
    /// buffers of frames let go, to decode the next into (as `windows::Clip`'s)
    pool: Pool,
    /// set once the reader decoding it went ([`Decoder::cancel_with`])
    stop: super::Stop,
    /// its place among the software decoders ([`super::places::software`])
    _cpu: super::places::Place,
}

impl Clip {
    fn layout(&self) -> Layout {
        if let Some(l) = self.planes {
            l
        } else if self.colour.is_srgb() {
            Layout::Rgba8
        } else {
            Layout::Rgba16
        }
    }
}

impl Clip {
    /// An ffmpeg sending frames from `index` on: it seeks to three quarters of the way from the frame before to that
    /// one, so the first frame it keeps is that one. Not halfway: in a file timed in whole frames (VideoToolbox's, at a
    /// time scale of the frame rate) ffmpeg rounds the seek to the nearest tick, and 0.983333 s at 30 fps is 29.49999,
    /// frame 29.
    fn start(&mut self, index: usize) -> Result<Run, Error> {
        let t = &self.timing.times;
        // Seeking to a B-frame just before an open GOP can land at the *next*
        // keyframe. Then the whole run is shifted and its last frame never arrives.
        // In preview seek to a known preceding keyframe and count in presentation
        // order inside ffmpeg, so only the requested frames cross the pipe.
        let anchor = if self.preview && !self.keys.is_empty() {
            let n = self.keys.partition_point(|&time| time <= t[index]);
            if n == 0 {
                0
            } else {
                t.partition_point(|&time| time < self.keys[n - 1])
            }
        } else {
            index
        };
        let at = if anchor == 0 {
            0.0
        } else {
            t[anchor - 1] + (t[anchor] - t[anchor - 1]) * 0.75
        };
        let trim = if anchor < index {
            format!("trim=start_frame={},", index - anchor)
        } else {
            String::new()
        };
        let (w, h) = self.size;
        // planes stay in their own range, not expanded to the other
        let range = match self.layout() {
            Layout::Yuv(p) if p.planes.full_range => ":in_range=pc:out_range=pc",
            Layout::Yuv(_) => ":in_range=tv:out_range=tv",
            _ => "",
        };
        // below the drawing thread, as every decoder (`cpu`)
        let mut child = super::cpu::spawn(
            Command::new(&self.ffmpeg)
                .args(["-v", "error", "-nostdin"])
                .args(["-ss", &format!("{at:.6}")])
                .arg("-i")
                .arg(&self.path)
                .args(["-map", "0:v:0", "-fps_mode", "passthrough"])
                // accurate rounding and chroma read at full resolution: without them swscale takes 10-bit and 4:2:2 clips
                // through its fast path, 10 to 20 dB from their decode on detailed footage (engine/footage-check.ts)
                .args([
                    "-vf",
                    &format!(
                        "{trim}scale={w}:{h}:flags=bicubic+accurate_rnd+full_chroma_int{range}"
                    ),
                ])
                .args(["-f", "rawvideo", "-pix_fmt"])
                .arg(match self.layout() {
                    Layout::Rgba16 => "rgba64le",
                    Layout::Nv12(_) => "nv12",
                    Layout::Yuv(p) => match (p.sampling, p.planes.sixteen) {
                        (Sampling::S420, true) => "p016le",
                        (Sampling::S422, true) => "p216le",
                        (Sampling::S444, true) => "p416le",
                        (Sampling::S420, false) => "nv12",
                        (Sampling::S422, false) => "nv16",
                        (Sampling::S444, false) => "nv24",
                    },
                    _ => "rgba",
                })
                .arg("-")
                .stdout(Stdio::piped())
                .stderr(Stdio::null()),
        )
        .map_err(|e| err(format!("ffmpeg: {e}")))?;
        let out = child.stdout.take().unwrap();
        Ok(Run {
            child,
            out,
            next: index,
        })
    }
}

impl Decoder for Clip {
    fn start_preview(&mut self) {
        self.preview = true;
    }

    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn frame_bytes(&self) -> u64 {
        self.layout().bytes(self.size.0, self.size.1) as u64
    }

    fn backend(&self) -> Option<&'static str> {
        Some("ffmpeg")
    }

    fn gives_up_on_jumps(&self) -> bool {
        true
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.stop.set(stop);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let index = index.min(self.timing.times.len() - 1);
        let reuse = self
            .run
            .as_ref()
            .is_some_and(|r| index >= r.next && index - r.next <= AHEAD);
        if !reuse {
            self.run = None;
            self.run = Some(self.start(index)?);
        }
        let (w, h) = self.size;
        let layout = self.layout();
        let mut buf = self.pool.take(layout.bytes(w, h));
        let run = self.run.as_mut().unwrap();
        while run.next <= index {
            self.stop.check()?;
            if let Err(e) = run.out.read_exact(&mut buf) {
                self.run = None;
                return Err(err(format!("{}: frame {index}: {e}", self.path.display())));
            }
            run.next += 1;
        }
        let mut p = Picture::new(w, h, layout, buf, 0);
        p.colour = self.colour;
        p.pool = Some(self.pool.clone());
        Ok(p)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The sample project's screen recordings: VP9 in WebM, which only ffmpeg decodes on macOS and Windows.
    #[test]
    fn the_sample_webm_decodes() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/sample/media/app.webm");
        let mut clip = Ffmpeg::default().open_clip(&path, None).unwrap();
        for i in [0, 1, 30, 5] {
            let p = clip.frame(i).unwrap();
            assert_eq!((p.width, p.height), (1440, 880), "frame {i}");
            assert_eq!(p.packed().len(), p.layout.bytes(1440, 880), "frame {i}");
        }
    }

    /// A clip given a camera Log interpretation comes as its 10-bit planes, read by the renderer as code values: a ramp
    /// of codes from black to past limited range's white (64 to 1009) comes back code for code, nothing cut off at 940.
    #[test]
    fn a_log_clip_comes_as_its_codes() {
        let dir = std::env::temp_dir().join(format!("moga-log-codes-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("log.mp4");
        // the codes as raw 10-bit planes, their range and colour said of the input, so nothing converts them on the
        // way into the file: made by a filter graph with its colour given for the output, ffmpeg 8 stored code 1009 as
        // 943 (limited range's white, past which a range expansion cuts off)
        let raw = dir.join("log.yuv");
        let (y, c) = (
            (0..16).flat_map(|_| (0..64u16).map(|x| 64 + x * 15)),
            std::iter::repeat_n(512u16, 32 * 8 * 2),
        );
        let bytes: Vec<u8> = y.chain(c).flat_map(u16::to_le_bytes).collect();
        std::fs::write(&raw, bytes.repeat(6)).unwrap();
        let made = Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "yuv420p10le",
            ])
            .args(["-s", "64x16", "-r", "30", "-color_range", "tv"])
            .args(["-color_primaries", "bt709", "-color_trc", "bt709"])
            .args(["-colorspace", "bt709", "-i"])
            .arg(&raw)
            .args([
                "-c:v",
                "libx265",
                "-x265-params",
                "lossless=1:log-level=error:pools=1",
            ])
            .arg(&path)
            .status()
            .unwrap();
        assert!(made.success());
        // the file holds the codes as made: its Y′ row as stored, not converted on the way out
        let stored = Command::new("ffmpeg")
            .args(["-v", "error", "-i"])
            .arg(&path)
            .args([
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "yuv420p10le",
                "-",
            ])
            .output()
            .unwrap()
            .stdout;
        let code = |x: usize| u16::from_le_bytes([stored[x * 2], stored[x * 2 + 1]]);
        assert_eq!((code(0), code(63)), (64, 1009), "the clip as made");
        let log = crate::colour::Source::interpret("slog3-sgamut3cine").unwrap();
        let mut clip = Ffmpeg::default().open_clip(&path, Some(log)).unwrap();
        let p = clip.frame(0).unwrap();
        assert_eq!(p.colour, log);
        assert!(matches!(p.layout, Layout::Yuv(_)), "{:?}", p.layout);
        let rgba = crate::yuv::rgba16(p.yuv().unwrap(), (64, 16), &p.packed());
        for x in [0usize, 20, 58, 63] {
            let r = u16::from_le_bytes([rgba[x * 8], rgba[x * 8 + 1]]) as f64 / 65535.0;
            let want = (64 + x * 15) as f64 / 1023.0;
            assert!((r - want).abs() < 0.5 / 1023.0, "x {x}: {r} for {want}");
        }
        // by its tags alone it is read as BT.709 SDR: limited range's white is where it clips
        let mut tagged = Ffmpeg::default().open_clip(&path, None).unwrap();
        assert!(tagged.frame(0).unwrap().colour.is_srgb());
        drop((clip, tagged));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// An 8-bit 4:2:0 clip in camera Log reads its codes as stored, its neutral greys neutral: handed on in 8 bits,
    /// where swscale's widening to 16 (v·257) would put chroma half a code off its centre.
    #[test]
    fn an_eight_bit_log_clip_keeps_its_greys_neutral() {
        let dir = std::env::temp_dir().join(format!("moga-log-8bit-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("log.mp4");
        let made = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            // tagged by setparams, not -colorspace: from an untagged source that has ffmpeg 9 convert the planes
            .arg("nullsrc=s=64x16:r=25:d=0.2,geq=lum=16+3*X:cb=128:cr=128,format=yuv420p,setparams=colorspace=bt709:range=tv")
            .args(["-c:v", "libx264", "-qp", "0", "-colorspace", "bt709"])
            .arg(&path)
            .status()
            .unwrap();
        assert!(made.success());
        let log = crate::colour::Source::interpret("slog3-sgamut3cine").unwrap();
        let mut clip = Ffmpeg::default().open_clip(&path, Some(log)).unwrap();
        let p = clip.frame(0).unwrap();
        let Layout::Yuv(packed) = p.layout else {
            panic!("{:?}", p.layout)
        };
        assert!(!packed.planes.sixteen, "8-bit planes stay 8-bit");
        let rgba = crate::yuv::rgba16(p.yuv().unwrap(), (64, 16), &p.packed());
        let at = |x: usize, c: usize| {
            u16::from_le_bytes([rgba[x * 8 + c * 2], rgba[x * 8 + c * 2 + 1]]) as f64 / 65535.0
        };
        for x in [0usize, 20, 40, 63] {
            let want = (16 + 3 * x) as f64 * 4.0 / 1023.0;
            for c in 0..3 {
                assert!(
                    (at(x, c) - want).abs() < 0.5 / 1023.0,
                    "x {x} channel {c}: {} for {want}",
                    at(x, c)
                );
            }
        }
        drop(clip);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A camera Log clip that names no matrix is in BT.709's, as cameras record (Sony's XAVC in MXF reads as untagged),
    /// while other untagged video stays in BT.601's, as ffmpeg takes it.
    #[test]
    fn an_untagged_log_clip_is_in_bt_709_s_matrix() {
        let dir = std::env::temp_dir().join(format!("moga-log-untagged-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("untagged.mp4");
        let made = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .arg(
                "color=red:s=64x16:r=25:d=0.2,format=yuv420p,setparams=colorspace=unknown:range=tv",
            )
            .args(["-c:v", "libx264", "-qp", "0"])
            .arg(&path)
            .status()
            .unwrap();
        assert!(made.success());
        let log = crate::colour::Source::interpret("slog3-sgamut3cine").unwrap();
        let matrix = |colour| match Ffmpeg::default()
            .open_clip(&path, colour)
            .unwrap()
            .frame(0)
            .unwrap()
            .layout
        {
            Layout::Yuv(p) => p.planes.matrix,
            Layout::Nv12(m) => m,
            other => panic!("{other:?}"),
        };
        assert_eq!(matrix(Some(log)), YuvMatrix::Bt709);
        assert_eq!(matrix(None), YuvMatrix::Bt601);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A decoder whose reader went gives up decoding forward to a frame (#1542), and decodes again once wanted.
    #[test]
    fn a_decoder_no_longer_wanted_gives_up() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/sample/media/app.webm");
        let mut clip = Ffmpeg::default().open_clip(&path, None).unwrap();
        let stop = std::sync::Arc::new(AtomicBool::new(true));
        clip.cancel_with(stop.clone());
        let gave_up = clip.frame(5).err().map(|e| e.to_string());
        assert!(gave_up.is_some_and(|e| e.contains(super::super::CANCELLED)));
        stop.store(false, Ordering::Relaxed);
        assert_eq!(clip.frame(5).unwrap().width, 1440);
    }

    #[test]
    fn preview_keeps_the_last_b_frame_before_an_open_gop() {
        let dir = std::env::temp_dir().join(format!("moga-open-gop-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("open.mp4");
        let made = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .arg("nullsrc=s=64x64:r=30:d=1.4,geq=lum=N*5:cb=128:cr=128,format=yuv420p")
            .args(["-c:v", "libx265", "-x265-params"])
            .arg("keyint=12:min-keyint=12:scenecut=0:bframes=2:b-adapt=0:open-gop=1:lossless=1:log-level=error:pools=1")
            .args(["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"])
            .arg(&path)
            .status()
            .unwrap();
        assert!(made.success());
        let mut clip = Ffmpeg::default().open_clip(&path, None).unwrap();
        clip.start_preview();
        for i in [23, 24, 11, 12, 41] {
            let y = clip.frame(i).unwrap().packed()[0];
            assert!(
                y.abs_diff(i as u8 * 5) <= 1,
                "frame {i} came back as Y′ {y}"
            );
        }
        drop(clip);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A clip timed in whole frames (time scale 30 at 30 fps, as VideoToolbox's files are) seeks to the frame asked for,
    /// not the one before: each frame's Y′ is 6 × its number.
    #[test]
    fn a_clip_timed_in_whole_frames_seeks_to_its_own_frame() {
        let dir = std::env::temp_dir().join(format!("moga-whole-frames-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("frames.mp4");
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .arg("nullsrc=s=64x64:r=30:d=1.4,geq=lum=N*6:cb=128:cr=128,format=yuv420p")
            .args(["-c:v", "libx264", "-qp", "0", "-color_primaries", "bt709"])
            .args([
                "-color_trc",
                "bt709",
                "-colorspace",
                "bt709",
                "-video_track_timescale",
                "30",
            ])
            .arg(&path)
            .status()
            .unwrap()
            .success();
        assert!(ok, "ffmpeg could not write the clip");
        let mut clip = Ffmpeg::default().open_clip(&path, None).unwrap();
        for i in [30, 10, 31] {
            let y = clip.frame(i).unwrap().packed()[0];
            assert!(
                y.abs_diff(i as u8 * 6) <= 1,
                "frame {i} came back as Y′ {y}"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
