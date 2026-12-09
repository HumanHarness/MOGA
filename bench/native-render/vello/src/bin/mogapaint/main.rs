// Paints MOGA display lists (bench/native-render/moga/display-list.ts: one JSON frame per line on stdin) with Vello on
// the GPU. Writes each frame as <out>/f<frame>.ppm (or raw RGBA on stdout with --raw) and prints timing on stderr.
//   node display-list.ts <project> <composition> 0 359 | mogapaint <out dir> [--raw] [--matte #rrggbb] [--fonts <dir>]
// Text needs the stage's faces unpacked first: python3 moga/fonts.py /tmp/moga-fonts (the default --fonts).
use serde_json::Value;
use std::io::{BufRead, Write};
use std::time::Instant;
use vbench::{Painter, color, fonts};
use vello::peniko::Color;
use vello::wgpu;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let out = args.get(1).cloned().unwrap_or(".".into());
    let raw = args.iter().any(|a| a == "--raw");
    let matte = args
        .iter()
        .position(|a| a == "--matte")
        .and_then(|i| args.get(i + 1))
        .and_then(|c| color(c, 1.0))
        .unwrap_or(Color::BLACK);
    let font_dir = args
        .iter()
        .position(|a| a == "--fonts")
        .and_then(|i| args.get(i + 1))
        .cloned()
        .unwrap_or("/tmp/moga-fonts".into());
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .expect("adapter");
    let (device, queue) =
        pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
            .expect("device");
    let mut painter = Painter::new(&device, fonts(&font_dir));
    let mut cur: Option<(u32, u32, wgpu::Texture, wgpu::TextureView, wgpu::Buffer)> = None;
    let mut stdout = std::io::BufWriter::with_capacity(1 << 24, std::io::stdout().lock());
    let (mut frames, mut ops, mut t_paint, mut t_parse) = (0u32, 0usize, 0.0, 0.0);
    // MOGAPAINT_PROFILE=1: where a frame's time goes (building the scenes, the filtered layers, the frame, readback),
    // waiting for the GPU after each
    painter.prof = std::env::var("MOGAPAINT_PROFILE").is_ok();
    let t0 = Instant::now();
    for line in std::io::stdin().lock().lines() {
        let a = Instant::now();
        let line = line.unwrap();
        if line.trim().is_empty() {
            continue;
        }
        let fr: Value = serde_json::from_str(&line).unwrap();
        t_parse += a.elapsed().as_secs_f64();
        let b = Instant::now();
        let (w, h) = (
            fr["width"].as_u64().unwrap() as u32,
            fr["height"].as_u64().unwrap() as u32,
        );
        if cur.as_ref().map(|c| (c.0, c.1)) != Some((w, h)) {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: None,
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            });
            let view = tex.create_view(&Default::default());
            let bpr = (w * 4).div_ceil(256) * 256;
            let buf = device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: (bpr * h) as u64,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            cur = Some((w, h, tex, view, buf));
        }
        let (_, _, tex, view, buf) = cur.as_ref().unwrap();
        let f = fr["frame"].as_u64().unwrap();
        ops += painter.render(&device, &queue, fr, view, matte);
        let lap = Instant::now();
        let bpr = (w * 4).div_ceil(256) * 256;
        let mut enc = device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            tex.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bpr),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([enc.finish()]);
        let sl = buf.slice(..);
        sl.map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let data = sl.get_mapped_range().unwrap();
        if painter.prof {
            painter.stage[3] += lap.elapsed().as_secs_f64();
        }
        t_paint += b.elapsed().as_secs_f64();
        if raw {
            for row in 0..h as usize {
                stdout
                    .write_all(&data[row * bpr as usize..row * bpr as usize + w as usize * 4])
                    .unwrap();
            }
        } else {
            let mut file = std::io::BufWriter::new(
                std::fs::File::create(format!("{out}/f{f:05}.ppm")).unwrap(),
            );
            write!(file, "P6 {w} {h} 255\n").unwrap();
            for row in 0..h as usize {
                for p in data[row * bpr as usize..row * bpr as usize + w as usize * 4].chunks(4) {
                    file.write_all(&p[..3]).unwrap();
                }
            }
        }
        drop(data);
        buf.unmap();
        frames += 1;
    }
    stdout.flush().unwrap();
    if painter.prof {
        let stage = painter.stage;
        let n = frames.max(1) as f64 / 1e3;
        eprintln!(
            "{{\"sceneMs\":{:.2},\"atlasMs\":{:.2},\"atlasMpx\":{:.2},\"filterMs\":{:.2},\"frameMs\":{:.2},\"readbackMs\":{:.2}}}",
            stage[0] / n,
            stage[4] / n,
            stage[5] / n / 1e9,
            stage[1] / n,
            stage[2] / n,
            stage[3] / n
        );
    }
    eprintln!(
        "{{\"painter\":\"vello\",\"adapter\":{:?},\"frames\":{frames},\"ops\":{ops},\"paintMs\":{:.2},\"parseMs\":{:.2},\"wallMs\":{:.2}}}",
        adapter.get_info().name,
        t_paint * 1000.0 / frames.max(1) as f64,
        t_parse * 1000.0 / frames.max(1) as f64,
        t0.elapsed().as_secs_f64() * 1000.0 / frames.max(1) as f64
    );
}
