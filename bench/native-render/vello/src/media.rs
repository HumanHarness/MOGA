//! Pictures and footage for image and video ops: a picture decoded once (and once more for each size it is drawn
//! smaller than half its own, resampled on the CPU as a browser's mipmaps would), a clip's frames streamed from one
//! ffmpeg per clip, sequentially, restarted only when a frame asked for is behind or far ahead of it.

use std::collections::HashMap;
use std::io::Read;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::Arc;
use vello::peniko::{Blob, ImageAlphaType, ImageData, ImageFormat};

#[derive(Default)]
pub struct Media {
    pictures: HashMap<String, Option<image::RgbaImage>>,
    sized: HashMap<(String, u32, u32), ImageData>,
    clips: HashMap<String, Clip>,
    /// a clip's frame for the next render, handed in already on the GPU (the web build: a decoded VideoFrame copied
    /// to a texture); taken in place of decoding it here
    shown: HashMap<String, ImageData>,
    raws: Vec<(String, ImageData)>,
}

struct Clip {
    size: (u32, u32),
    fps: f64,
    proc: Option<(Child, ChildStdout)>,
    /// the frame the stream gives next
    next: i64,
    last: Option<(i64, ImageData)>,
}

/// Premultiplied RGBA as vello takes it.
fn data(mut px: Vec<u8>, w: u32, h: u32) -> ImageData {
    for p in px.chunks_exact_mut(4) {
        let a = p[3] as u16;
        if a < 255 {
            for c in &mut p[..3] {
                *c = ((*c as u16 * a + 127) / 255) as u8;
            }
        }
    }
    ImageData {
        data: Blob::new(Arc::new(px)),
        format: ImageFormat::Rgba8,
        alpha_type: ImageAlphaType::AlphaPremultiplied,
        width: w,
        height: h,
    }
}

/// The size to keep a picture at when it is drawn `want` px across: its own, or that size when smaller (resampled
/// here as a browser's high-quality downscale does, so the GPU only places it).
fn level(own: (u32, u32), want: (f64, f64)) -> (u32, u32) {
    let (w, h) = (
        want.0.round().max(1.0) as u32,
        want.1.round().max(1.0) as u32,
    );
    if w < own.0 && h < own.1 { (w, h) } else { own }
}

fn shrink(
    px: &image::RgbaImage,
    w: u32,
    h: u32,
    filter: image::imageops::FilterType,
) -> image::RgbaImage {
    if (w, h) == px.dimensions() {
        px.clone()
    } else {
        image::imageops::resize(px, w, h, filter)
    }
}

impl Media {
    /// A picture decoded elsewhere (the web build: the browser decodes it), kept under its src.
    pub fn add_picture(&mut self, src: &str, img: image::RgbaImage) {
        self.pictures.insert(src.to_string(), Some(img));
        self.sized.retain(|k, _| k.0 != src);
    }

    /// A picture handed over as a file, a PNG or raw straight RGBA w × h: a code layer's canvases at one frame, which the
    /// host writes for each frame (ops/native-code.ts). Read once and removed; the latest few are kept for a frame that
    /// draws the layer more than once (motion blur's sub-frames).
    pub fn raw(&mut self, file: &str, w: u32, h: u32) -> Option<ImageData> {
        if let Some((_, d)) = self.raws.iter().find(|r| r.0 == file) {
            return Some(d.clone());
        }
        let bytes = std::fs::read(file).ok()?;
        let _ = std::fs::remove_file(file);
        // a PNG (a screenshot of the layer's page), else the pixels themselves
        let (px, w, h) = if file.ends_with(".png") {
            let img = image::load_from_memory(&bytes).ok()?.to_rgba8();
            let (w, h) = img.dimensions();
            (img.into_raw(), w, h)
        } else {
            (bytes, w, h)
        };
        if px.len() != (w as usize) * (h as usize) * 4 {
            return None;
        }
        let d = data(px, w, h);
        if self.raws.len() >= 16 {
            self.raws.remove(0);
        }
        self.raws.push((file.to_string(), d.clone()));
        Some(d)
    }

    /// A picture, at the size `want` gives for its own (px on the output) when that is smaller.
    pub fn picture(
        &mut self,
        src: &str,
        want: impl Fn((u32, u32)) -> (f64, f64),
    ) -> Option<ImageData> {
        // a picture the host supplies (a code layer's canvases) stands in for a file
        if let Some(d) = self.shown.get(src) {
            return Some(d.clone());
        }
        let img = self
            .pictures
            .entry(src.to_string())
            .or_insert_with(|| match image::open(src) {
                Ok(i) => Some(i.to_rgba8()),
                Err(e) => {
                    eprintln!("{{\"warn\":\"image {src}: {e}\"}}");
                    None
                }
            })
            .as_ref()?;
        let (w, h) = level(img.dimensions(), want(img.dimensions()));
        let key = (src.to_string(), w, h);
        if let Some(d) = self.sized.get(&key) {
            return Some(d.clone());
        }
        let px = shrink(img, w, h, image::imageops::FilterType::Triangle);
        let d = data(px.into_raw(), w, h);
        self.sized.insert(key, d.clone());
        Some(d)
    }

    /// The frame a clip shows in the next render, as an image whose pixels are a GPU texture's (or none: decode it).
    pub fn show(&mut self, src: &str, img: Option<ImageData>) {
        match img {
            Some(i) => self.shown.insert(src.to_string(), i),
            None => self.shown.remove(src),
        };
    }

    /// Frame n (at fps) of a clip, counted from its start.
    pub fn frame(
        &mut self,
        src: &str,
        fps: f64,
        n: i64,
        want: impl Fn((u32, u32)) -> (f64, f64),
    ) -> Option<ImageData> {
        if let Some(d) = self.shown.get(src) {
            return Some(d.clone());
        }
        if !self.clips.contains_key(src) {
            let size = probe(src)?;
            self.clips.insert(
                src.to_string(),
                Clip {
                    size,
                    fps,
                    proc: None,
                    next: 0,
                    last: None,
                },
            );
        }
        let c = self.clips.get_mut(src)?;
        if let Some((m, d)) = &c.last {
            if *m == n {
                return Some(d.clone());
            }
        }
        if c.proc.is_none() || n < c.next || n > c.next + 90 || c.fps != fps {
            if let Some((mut ch, _)) = c.proc.take() {
                let _ = ch.kill();
                let _ = ch.wait();
            }
            c.fps = fps;
            // as MOGA's stills are made (ops/references.ts): the clip's own times kept, the fps filter counting
            // frames from them, everything before frame n trimmed, decoding from a second before it
            let mut ch = Command::new("ffmpeg")
                .args([
                    "-nostdin",
                    "-v",
                    "error",
                    "-copyts",
                    "-start_at_zero",
                    "-ss",
                ])
                .arg(format!("{:.6}", (n as f64 / fps - 1.0).max(0.0)))
                .args(["-i", src, "-an", "-vf"])
                .arg(format!(
                    "fps={fps},trim=start={:.6}",
                    (n as f64 - 0.5) / fps
                ))
                .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-"])
                // (the painter's own stdin is the frames it paints)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .ok()?;
            let out = ch.stdout.take()?;
            c.proc = Some((ch, out));
            c.next = n;
        }
        let (w, h) = c.size;
        let mut buf = vec![0u8; (w * h * 4) as usize];
        let (_, out) = c.proc.as_mut()?;
        while c.next <= n {
            if out.read_exact(&mut buf).is_err() {
                // past its end: the clip holds its last frame
                c.proc = None;
                return c.last.as_ref().map(|(_, d)| d.clone());
            }
            c.next += 1;
        }
        // footage is drawn as the GPU scales it (as the browser draws a still), unless it shows at under half its size
        let (gw, gh) = want((w, h));
        let (lw, lh) = if gw * 2.0 < w as f64 {
            level((w, h), (gw, gh))
        } else {
            (w, h)
        };
        let d = if (lw, lh) == (w, h) {
            data(buf, w, h)
        } else {
            let px = image::RgbaImage::from_raw(w, h, buf)?;
            data(
                shrink(&px, lw, lh, image::imageops::FilterType::CatmullRom).into_raw(),
                lw,
                lh,
            )
        };
        c.last = Some((n, d.clone()));
        Some(d)
    }
}

fn probe(src: &str) -> Option<(u32, u32)> {
    let o = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "csv=p=0",
            src,
        ])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    let s = String::from_utf8_lossy(&o.stdout);
    let mut it = s.trim().split(',').map(|x| x.parse::<u32>().ok());
    Some((it.next()??, it.next()??))
}
