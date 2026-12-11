//! Draws frames from a display list file (one JSON frame per line, `engine/display-list.ts` writes it) with wgpu, with
//! no window: each to a PNG, and how long each step took.
//!
//!   moga-gpu --frames out/frames.jsonl --faces out/fonts/faces.json [--out dir] [--repeat N] [--json]
//!
//! `--repeat N` draws the whole list N more times without reading pixels back, for a throughput figure.

use std::time::Instant;

use moga_gpu::scene::Frame;
use moga_gpu::{Gpu, Painter};
use vello::util::RenderContext;
use vello::wgpu;

/// A face as engine/fonts.ts lists it: its file, its @font-face family and unicode-range.
#[derive(serde::Deserialize)]
struct Face {
    file: String,
    family: String,
    ranges: Vec<(u32, u32)>,
}

#[derive(serde::Deserialize)]
struct Line {
    n: u64,
    #[serde(flatten)]
    frame: Frame,
}

fn main() {
    if let Err(e) = run() {
        eprintln!("moga-gpu: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let (mut frames, mut faces, mut out, mut repeat, mut json) =
        (None, None::<String>, None, 0usize, false);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--frames" => frames = args.next(),
            "--faces" => faces = args.next(),
            "--out" => out = args.next(),
            "--repeat" => repeat = args.next().and_then(|v| v.parse().ok()).unwrap_or(0),
            "--json" => json = true,
            _ => return Err(format!("unknown argument {a}")),
        }
    }
    let frames = frames.ok_or("--frames <file> is required")?;
    let text = std::fs::read_to_string(&frames).map_err(|e| format!("{frames}: {e}"))?;
    let list: Vec<Line> = text
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(serde_json::from_str)
        .collect::<Result<_, _>>()
        .map_err(|e| format!("{frames}: {e}"))?;
    if list.is_empty() {
        return Err("no frames".into());
    }

    let mut painter = Painter::new();
    if let Some(list) = &faces {
        let text = std::fs::read_to_string(list).map_err(|e| format!("{list}: {e}"))?;
        let faces: Vec<Face> = serde_json::from_str(&text).map_err(|e| format!("{list}: {e}"))?;
        for f in &faces {
            let bytes = std::fs::read(&f.file).map_err(|e| format!("{}: {e}", f.file))?;
            painter.add_font(&bytes, Some(&f.family), &f.ranges)?;
        }
    }

    let t0 = Instant::now();
    let mut ctx = RenderContext::new();
    let id = pollster::block_on(ctx.device(None)).ok_or("no GPU adapter (wgpu found none)")?;
    let handle = &ctx.devices[id];
    let info = handle.adapter().get_info();
    let mut gpu = Gpu::new(handle.device.clone(), handle.queue.clone())?;
    let init_ms = t0.elapsed().as_secs_f64() * 1e3;

    let (w, h) = (
        list[0].frame.width.round() as u32,
        list[0].frame.height.round() as u32,
    );
    let target = gpu.target(w, h);
    let view = target.create_view(&wgpu::TextureViewDescriptor::default());
    if let Some(dir) = &out {
        std::fs::create_dir_all(dir).map_err(|e| format!("{dir}: {e}"))?;
    }

    // one pass with every frame read back (and written when --out is given), timed step by step
    let mut rows = vec![];
    for line in &list {
        let a = Instant::now();
        let tally = painter.encode(&line.frame);
        let b = Instant::now();
        gpu.draw(&painter.scene, &view, w, h)?;
        let pixels = read_back(&gpu, &target, w, h)?;
        let c = Instant::now();
        if let Some(dir) = &out {
            write_png(&format!("{dir}/{:05}.png", line.n), w, h, &pixels)?;
        }
        rows.push((
            line.n,
            (b - a).as_secs_f64() * 1e3,
            (c - b).as_secs_f64() * 1e3,
            tally,
        ));
    }

    // throughput: draw every frame again, waiting for the GPU once per frame but reading nothing back
    let mut thr = None;
    if repeat > 0 {
        let a = Instant::now();
        for _ in 0..repeat {
            for line in &list {
                painter.encode(&line.frame);
                gpu.draw(&painter.scene, &view, w, h)?;
                gpu.device
                    .poll(wgpu::PollType::wait_indefinitely())
                    .map_err(|e| format!("poll: {e}"))?;
            }
        }
        let n = (repeat * list.len()) as f64;
        thr = Some(n / a.elapsed().as_secs_f64());
    }

    let med = |mut v: Vec<f64>| {
        v.sort_by(f64::total_cmp);
        v[v.len() / 2]
    };
    let encode = med(rows.iter().map(|r| r.1).collect());
    let draw = med(rows.iter().map(|r| r.2).collect());
    if json {
        let frames: Vec<_> = rows.iter().map(|(n, e, d, t)| serde_json::json!({ "n": n, "encodeMs": e, "drawReadMs": d, "items": t.items, "glyphs": t.glyphs })).collect();
        let report = serde_json::json!({
            "adapter": { "name": info.name, "backend": format!("{:?}", info.backend), "type": format!("{:?}", info.device_type), "driver": info.driver },
            "size": [w, h], "initMs": init_ms, "medianEncodeMs": encode, "medianDrawReadMs": draw, "framesPerSecond": thr, "frames": frames,
        });
        println!("{report}");
    } else {
        println!(
            "adapter: {} ({:?}, {:?})",
            info.name, info.backend, info.device_type
        );
        println!(
            "{} frames of {w}×{h}; device and pipelines ready in {init_ms:.0} ms",
            list.len()
        );
        println!("median per frame: encode {encode:.2} ms, draw + read back {draw:.2} ms");
        if let Some(fps) = thr {
            println!("throughput, no read back: {fps:.1} frames/s");
        }
    }
    Ok(())
}

/// Copies the texture to a buffer and waits for it: rows padded to 256 bytes, as wgpu needs them, then unpadded.
fn read_back(gpu: &Gpu, texture: &wgpu::Texture, w: u32, h: u32) -> Result<Vec<u8>, String> {
    let row = w * 4;
    let padded = row.div_ceil(256) * 256;
    let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("moga-gpu read back"),
        size: (padded * h) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut enc = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    enc.copy_texture_to_buffer(
        texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: None,
            },
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );
    gpu.queue.submit([enc.finish()]);
    let slice = buffer.slice(..);
    slice.map_async(wgpu::MapMode::Read, |_| {});
    gpu.device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| format!("poll: {e}"))?;
    let data = slice
        .get_mapped_range()
        .map_err(|e| format!("map: {e:?}"))?;
    let mut out = Vec::with_capacity((row * h) as usize);
    for y in 0..h as usize {
        out.extend_from_slice(&data[y * padded as usize..y * padded as usize + row as usize]);
    }
    Ok(out)
}

fn write_png(path: &str, w: u32, h: u32, rgba: &[u8]) -> Result<(), String> {
    let file = std::fs::File::create(path).map_err(|e| format!("{path}: {e}"))?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    let mut writer = enc.write_header().map_err(|e| format!("{path}: {e}"))?;
    writer
        .write_image_data(rgba)
        .map_err(|e| format!("{path}: {e}"))
}
