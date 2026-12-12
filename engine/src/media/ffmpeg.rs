//! Video decoded by an ffmpeg process: the desktop fallback where the platform's own decoder is not written yet
//! (Linux, Windows), and what CI checks the seam with. It reads frame times as `ops/references.ts` does (ffprobe's
//! packets, from the stream's start), and keeps one ffmpeg running per clip that sends RGBA frames from where it was
//! last asked to seek, so playing forward decodes each frame once.

use super::{Backend, Decoder, Error, Layout, Picture, Timing, err, timing_of};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};

/// Frames this far ahead of the last one are reached by decoding forward; farther, by seeking.
const AHEAD: usize = 48;
/// Frames no wider than this, as the stage's stills (ops/references.ts stillsArgs).
const WIDEST: u32 = 3840;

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

    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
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
            "stream=width,height,time_base,start_time:stream_side_data=rotation",
        ])?;
        let s = &stream["streams"][0];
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
            // scale='min(3840,iw)':-2 keeps the height even
            let h2 = ((h as f64 * WIDEST as f64 / w as f64 / 2.0).round() as u32) * 2;
            (WIDEST, h2)
        } else {
            (w, h)
        };
        let packets = probe(&["-show_entries", "packet=pts,duration"])?;
        let samples: Vec<(f64, f64)> = packets["packets"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| {
                let pts = p["pts"].as_f64()?;
                let d = p["duration"].as_f64().unwrap_or(0.0);
                Some(((pts - start) * num / den, d * num / den))
            })
            .collect();
        if samples.is_empty() {
            return Err(err(format!("{} has no video frames", path.display())));
        }
        Ok(Box::new(Clip {
            ffmpeg: self.tool("ffmpeg"),
            path: path.to_path_buf(),
            timing: timing_of(samples),
            size: (w, h),
            run: None,
        }))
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
    ffmpeg: PathBuf,
    path: PathBuf,
    timing: Timing,
    size: (u32, u32),
    run: Option<Run>,
}

impl Clip {
    /// An ffmpeg sending frames from `index` on: it seeks to halfway between that frame and the one before it, so the
    /// first frame it keeps is that one.
    fn start(&mut self, index: usize) -> Result<Run, Error> {
        let t = &self.timing.times;
        let at = if index == 0 {
            0.0
        } else {
            (t[index - 1] + t[index]) / 2.0
        };
        let (w, h) = self.size;
        let mut child = Command::new(&self.ffmpeg)
            .args(["-v", "error", "-nostdin"])
            .args(["-ss", &format!("{at:.6}")])
            .arg("-i")
            .arg(&self.path)
            .args(["-map", "0:v:0", "-fps_mode", "passthrough"])
            .args(["-vf", &format!("scale={w}:{h}:flags=bicubic")])
            .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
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
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn backend(&self) -> Option<&'static str> {
        Some("ffmpeg")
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
        let mut buf = vec![0u8; w as usize * h as usize * 4];
        let run = self.run.as_mut().unwrap();
        while run.next <= index {
            if let Err(e) = run.out.read_exact(&mut buf) {
                self.run = None;
                return Err(err(format!("{}: frame {index}: {e}", self.path.display())));
            }
            run.next += 1;
        }
        Ok(Picture::new(w, h, Layout::Rgba8, buf, 0))
    }
}
