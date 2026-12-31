//! Checks a media backend against what renders show: for each still of a clip at a frame rate, the frame the backend
//! decodes (engine/src/media) beside the still ffmpeg's fps filter makes (what `moga still` and renders paint).
//!
//!   moga-media <clip> [--fps 30] [--backend native|ffmpeg|avfoundation|mediafoundation] [--against <backend>]
//!              [--stills N] [--shuffle] [--jumps N] [--out dir]
//!
//! For each still it finds which of the reference stills around it the decoded frame looks most like: that must be
//! the still itself, or the backend shows the wrong frame. PSNR says how alike they are: ffmpeg's stills turn Y′CbCr
//! into RGB with swscale's chroma filter, the engine with its own (`crate::yuv`), about 30 dB apart on sharp coloured
//! edges. `--against ffmpeg` takes the reference stills from that backend instead, turned into RGB as the engine
//! turns them, so the PSNR is only what the two backends decode differently. `--shuffle` asks for the stills in a
//! scrambled order, so seeking is checked as well as playing forward. `--stills N` takes the clip's first N; `--jumps N`
//! takes N from all over it, scrambled, for what a jump anywhere costs. Prints a JSON summary; exits 1 on a wrong frame.

use std::collections::BTreeMap;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::Instant;

use moga_gpu::media::{self, Layout, Media};

fn main() {
    if let Err(e) = run() {
        eprintln!("moga-media: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let (mut clip, mut fps, mut backend, mut stills, mut shuffle, mut out) = (
        None::<String>,
        30.0f64,
        "native".to_owned(),
        None::<usize>,
        false,
        None::<String>,
    );
    let (mut against, mut jumps) = (None::<String>, None::<usize>);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--fps" => {
                fps = args
                    .next()
                    .and_then(|v| v.parse().ok())
                    .ok_or("--fps <rate>")?
            }
            "--backend" => backend = args.next().ok_or("--backend <name>")?,
            "--against" => against = Some(args.next().ok_or("--against <backend>")?),
            "--stills" => stills = args.next().and_then(|v| v.parse().ok()),
            "--shuffle" => shuffle = true,
            "--jumps" => {
                jumps = Some(
                    args.next()
                        .and_then(|v| v.parse().ok())
                        .filter(|&n| n > 0)
                        .ok_or("--jumps <N>")?,
                )
            }
            "--out" => out = args.next(),
            _ if !a.starts_with("--") && clip.is_none() => clip = Some(a),
            _ => return Err(format!("unknown argument {a}")),
        }
    }
    let clip = clip.ok_or("a clip is required")?;
    if jumps.is_some() && (stills.is_some() || shuffle) {
        return Err("--jumps picks its own stills: not with --stills or --shuffle".into());
    }
    shuffle |= jumps.is_some();
    let path = std::path::Path::new(&clip)
        .canonicalize()
        .map_err(|e| format!("{clip}: {e}"))?;
    let src = path.to_string_lossy().into_owned();
    let mut m = Media::new(media::backend(&backend).map_err(|e| e.to_string())?, "/");

    let t = Instant::now();
    let timing = m.timing(&src).map_err(|e| e.to_string())?;
    let open_ms = t.elapsed().as_secs_f64() * 1e3;
    let plan = media::still_frames(&timing, moga_gpu::time::Rate::from_f64(fps));
    let n = stills.unwrap_or(plan.len()).min(plan.len());

    let first = m.still(&src, 0, fps).map_err(|e| e.to_string())?;
    let (w, h) = first.shown();
    let layout = format!("{:?}", first.layout);

    let mut order: Vec<usize> = (0..n).collect();
    if shuffle {
        // a fixed scramble: every run asks in the same order
        let mut x = 0x9e3779b97f4a7c15u64;
        for i in (1..order.len()).rev() {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            order.swap(i, (x % (i as u64 + 1)) as usize);
        }
    }
    order.truncate(jumps.unwrap_or(n));
    if let Some(dir) = &out {
        std::fs::create_dir_all(dir).map_err(|e| format!("{dir}: {e}"))?;
    }
    let mut m = Media::new(media::backend(&backend).map_err(|e| e.to_string())?, "/");
    m.timing(&src).map_err(|e| e.to_string())?;
    let (mut wrong, mut worst, mut decode_ms) = (vec![], f64::INFINITY, vec![]);
    let mut shown = BTreeMap::new();
    for &k in &order {
        let t = Instant::now();
        let pic = m
            .still(&src, k as i64, fps)
            .map_err(|e| format!("still {k}: {e}"))?;
        decode_ms.push(t.elapsed().as_secs_f64() * 1e3);
        let rgb = upright_rgb(&pic);
        if rgb.len() != (w * h * 3) as usize {
            return Err(format!(
                "still {k}: {}x{} after its turn, not {w}x{h}",
                pic.shown().0,
                pic.shown().1
            ));
        }
        if let Some(dir) = &out {
            write_png(&format!("{dir}/{k:05}.png"), w, h, &rgb)?;
        }
        shown.insert(k, rgb);
    }

    // The reference stills, one at a time, each beside the pictures shown up to 3 stills from it: for each of those, how
    // like its own still it is, and the still it is most like. The stills are ffmpeg's fps filter's, which a render paints.
    let end = (order.iter().max().map_or(0, |k| k + 4)).min(n);
    let mut likes: BTreeMap<usize, (f64, usize, f64)> = BTreeMap::new();
    let mut compare = |j: usize, still: &[u8]| {
        for (&k, rgb) in shown.range(j.saturating_sub(3)..=j + 3) {
            let like = psnr(rgb, still);
            let e = likes.entry(k).or_insert((f64::NAN, j, like));
            if like >= e.2 {
                (e.1, e.2) = (j, like);
            }
            if j == k {
                e.0 = like;
            }
        }
    };
    match &against {
        None => reference(&path, fps, w, h, end, compare)?,
        Some(b) => {
            let mut r = Media::new(media::backend(b).map_err(|e| e.to_string())?, "/");
            for j in 0..end {
                let p = r
                    .still(&src, j as i64, fps)
                    .map_err(|e| format!("{b} still {j}: {e}"))?;
                compare(j, &upright_rgb(&p));
            }
        }
    }
    for &k in &order {
        let (own, best, like) = likes[&k];
        // a still that looks the same as its neighbour (a held frame) is right whichever of them matches best
        if best != k && own + 0.01 < like {
            wrong.push(serde_json::json!({ "still": k, "frame": plan[k], "looksLike": best, "psnr": like, "own": own }));
        }
        worst = worst.min(own);
    }
    decode_ms.sort_by(f64::total_cmp);
    let pct = |p: f64| decode_ms[((decode_ms.len() - 1) as f64 * p) as usize];
    println!(
        "{}",
        serde_json::to_string_pretty(&serde_json::json!({
            "clip": clip,
            "backend": m.clip_backend(&src).map_err(|e| e.to_string())?,
            "against": against.as_deref().unwrap_or("ffmpeg stills"),
            "fps": fps,
            "layout": layout,
            "size": [w, h],
            "frames": timing.times.len(),
            "stills": order.len(),
            "order": if shuffle { "shuffled" } else { "forward" },
            "openMs": open_ms,
            "decodeMs": { "median": pct(0.5), "p90": pct(0.9), "max": pct(1.0) },
            "worstPsnr": worst,
            "wrong": wrong,
        }))
        .unwrap()
    );
    if !wrong.is_empty() {
        std::process::exit(1);
    }
    Ok(())
}

/// Hands `each` the first `n` stills ffmpeg's fps filter makes of the clip, in order, as RGB at w × h.
fn reference(
    path: &std::path::Path,
    fps: f64,
    w: u32,
    h: u32,
    n: usize,
    mut each: impl FnMut(usize, &[u8]),
) -> Result<(), String> {
    let mut child = Command::new("ffmpeg")
        .args(["-v", "error", "-nostdin", "-i"])
        .arg(path)
        .args(["-vf", &format!("fps={fps},scale={w}:{h}:flags=bicubic")])
        .args([
            "-frames:v",
            &n.to_string(),
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ])
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("ffmpeg: {e}"))?;
    let mut out = child.stdout.take().unwrap();
    let mut buf = vec![0u8; (w * h * 3) as usize];
    let made = (0..n)
        .take_while(|&j| {
            let read = out.read_exact(&mut buf).is_ok();
            if read {
                each(j, &buf);
            }
            read
        })
        .count();
    let _ = child.wait();
    if made < n {
        return Err(format!("ffmpeg made {made} stills, not {n}"));
    }
    Ok(())
}

/// A picture as RGB rows, turned upright.
fn upright_rgb(p: &media::Picture) -> Vec<u8> {
    let (w, h) = (p.width as usize, p.height as usize);
    let (sw, sh) = p.shown();
    let (sw, sh) = (sw as usize, sh as usize);
    // Y′CbCr that NV12 does not describe, as 16-bit RGBA by the GPU's sums
    let (layout, pixels) = match p.layout {
        Layout::Yuv(packed) => (
            Layout::Rgba16,
            std::borrow::Cow::Owned(moga_gpu::yuv::rgba16(packed, (w, h), &p.packed())),
        ),
        l => (l, p.packed()),
    };
    let mut out = vec![0u8; sw * sh * 3];
    for y in 0..sh {
        for x in 0..sw {
            // the stored pixel shown at (x, y)
            let (u, v) = match p.turn {
                1 => (y, h - 1 - x),
                2 => (w - 1 - x, h - 1 - y),
                3 => (w - 1 - y, x),
                _ => (x, y),
            };
            let n = layout.bytes_per_pixel() as usize;
            let i = (v * w + u) * n;
            let px = &pixels[i..i + n];
            let rgb = match layout {
                Layout::Rgba8 => [px[0], px[1], px[2]],
                Layout::Bgra8 => [px[2], px[1], px[0]],
                // the top byte of each 16-bit channel
                Layout::Rgba16 => [px[1], px[3], px[5]],
                Layout::Nv12(m) => nv12_rgb(&pixels, w, h, m, u, v),
                Layout::Yuv(_) => unreachable!("turned into RGBA above"),
            };
            out[(y * sw + x) * 3..(y * sw + x) * 3 + 3].copy_from_slice(&rgb);
        }
    }
    out
}

/// Pixel (x, y) of an NV12 picture as R′G′B′, as `yuv.wgsl` turns it on the GPU: limited range, chroma sampled
/// bilinearly between the four pixels it stands for.
fn nv12_rgb(px: &[u8], w: usize, h: usize, m: media::YuvMatrix, x: usize, y: usize) -> [u8; 3] {
    let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
    let uv = &px[w * h..];
    // chroma sample coordinates of this pixel's centre
    let (fx, fy) = ((x as f64 + 0.5) / 2.0 - 0.5, (y as f64 + 0.5) / 2.0 - 0.5);
    let (x0, y0) = (fx.floor(), fy.floor());
    let (tx, ty) = (fx - x0, fy - y0);
    let at = |cx: f64, cy: f64, k: usize| {
        let cx = (cx.max(0.0) as usize).min(cw - 1);
        let cy = (cy.max(0.0) as usize).min(ch - 1);
        uv[cy * cw * 2 + cx * 2 + k] as f64
    };
    let c = |k| {
        let top = at(x0, y0, k) * (1.0 - tx) + at(x0 + 1.0, y0, k) * tx;
        let bottom = at(x0, y0 + 1.0, k) * (1.0 - tx) + at(x0 + 1.0, y0 + 1.0, k) * tx;
        top * (1.0 - ty) + bottom * ty
    };
    let (kr, kb) = m.k();
    let luma = (px[y * w + x] as f64 - 16.0) / 219.0;
    let (cb, cr) = ((c(0) - 128.0) / 224.0, (c(1) - 128.0) / 224.0);
    let r = luma + 2.0 * (1.0 - kr) * cr;
    let b = luma + 2.0 * (1.0 - kb) * cb;
    let g = (luma - kr * r - kb * b) / (1.0 - kr - kb);
    [r, g, b].map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)
}

fn psnr(a: &[u8], b: &[u8]) -> f64 {
    let se: f64 = a
        .iter()
        .zip(b)
        .map(|(&x, &y)| {
            let d = x as f64 - y as f64;
            d * d
        })
        .sum();
    let mse = se / a.len() as f64;
    if mse == 0.0 {
        f64::INFINITY
    } else {
        10.0 * (255.0 * 255.0 / mse).log10()
    }
}

fn write_png(file: &str, w: u32, h: u32, rgb: &[u8]) -> Result<(), String> {
    let f = std::fs::File::create(file).map_err(|e| format!("{file}: {e}"))?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(f), w, h);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    let mut wr = enc.write_header().map_err(|e| e.to_string())?;
    wr.write_image_data(rgb).map_err(|e| e.to_string())
}
