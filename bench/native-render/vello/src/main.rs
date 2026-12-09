// The same "heavy poster" as scene.mjs (1350 rounded rects + 8 lines of text, 1920x1080), drawn by Vello on the GPU.
// Modes: render (GPU work only, wait each frame), readback (+ copy pixels to CPU), pipe (readback + raw RGBA to stdout for ffmpeg).
use skrifa::{FontRef, MetadataProvider, instance::Size};
use std::io::Write;
use std::time::Instant;
use vello::kurbo::{Affine, RoundedRect};
use vello::peniko::{Blob, Color, Fill, FontData};
use vello::wgpu;
use vello::{AaConfig, Glyph, RenderParams, Renderer, RendererOptions, Scene};

const W: u32 = 1920;
const H: u32 = 1080;
const FPS: f64 = 60.0;
const COLS: usize = 50;
const ROWS: usize = 27;

fn hsl(h: f64, s: f64, l: f64) -> [f32; 3] {
    let a = s * l.min(1.0 - l);
    let f = |n: f64| {
        let k = (n + h / 30.0) % 12.0;
        l - a * (-1f64).max((k - 3.0).min(9.0 - k).min(1.0))
    };
    [f(0.0) as f32, f(8.0) as f32, f(4.0) as f32]
}

struct Text {
    font: FontData,
    glyphs: Vec<(u32, f32)>,
}
fn layout(font: &FontData, s: &str, size: f32) -> Vec<(u32, f32)> {
    let fr = FontRef::from_index(font.data.as_ref(), font.index).unwrap();
    let cm = fr.charmap();
    let gm = fr.glyph_metrics(Size::new(size), skrifa::instance::LocationRef::default());
    let mut x = 0.0;
    let mut out = vec![];
    for c in s.chars() {
        let g = cm.map(c).unwrap_or_default();
        out.push((g.to_u32(), x));
        x += gm.advance_width(g).unwrap_or(size * 0.5);
    }
    out
}

fn build(scene: &mut Scene, f: u32, text: &Text) {
    scene.reset();
    let t = f as f64 / FPS;
    let cw = W as f64 / COLS as f64;
    let ch = H as f64 / ROWS as f64;
    scene.fill(
        Fill::NonZero,
        Affine::IDENTITY,
        Color::from_rgb8(0x10, 0x14, 0x18),
        None,
        &vello::kurbo::Rect::new(0.0, 0.0, W as f64, H as f64),
    );
    for i in 0..COLS * ROWS {
        let (c, r) = (i % COLS, i / COLS);
        let ph = t * 2.0 + c as f64 * 0.15 + r as f64 * 0.2;
        let (x, y, w, h) = (c as f64 * cw + 3.0, r as f64 * ch + 3.0, cw - 6.0, ch - 6.0);
        let rot = (ph.sin() * 35.0).to_radians();
        let s = 0.75 + 0.25 * (ph * 1.3).sin();
        let o = 0.55 + 0.45 * ph.cos();
        let [rr, gg, bb] = hsl(((i * 7) % 360) as f64, 0.7, 0.55);
        let tr =
            Affine::translate((x + w / 2.0, y + h / 2.0)) * Affine::rotate(rot) * Affine::scale(s);
        scene.fill(
            Fill::NonZero,
            tr,
            Color::new([rr, gg, bb, o as f32]),
            None,
            &RoundedRect::new(-w / 2.0, -h / 2.0, w / 2.0, h / 2.0, 8.0),
        );
    }
    for k in 0..8 {
        let y = 160.0 + k as f64 * 110.0 + (t * 3.0 + k as f64).sin() * 20.0;
        let o = 0.6 + 0.4 * (t * 4.0 + k as f64).sin();
        scene
            .draw_glyphs(&text.font)
            .font_size(64.0)
            .transform(Affine::translate((120.0, y)))
            .brush(Color::new([1.0, 1.0, 1.0, o as f32]))
            .draw(
                Fill::NonZero,
                text.glyphs.iter().map(|&(id, x)| Glyph { id, x, y: 0.0 }),
            );
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mode = args.get(1).map(String::as_str).unwrap_or("render");
    let frames: u32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(120);
    let font_path = args
        .get(3)
        .cloned()
        .unwrap_or("/System/Library/Fonts/Supplemental/Arial Bold.ttf".into());
    let font = FontData::new(
        Blob::new(std::sync::Arc::new(
            std::fs::read(&font_path).expect("font"),
        )),
        0,
    );
    let text = Text {
        glyphs: layout(&font, "Code to video · line N · frame", 64.0),
        font,
    };

    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .expect("adapter");
    eprintln!("adapter: {:?}", adapter.get_info().name);
    let (device, queue) =
        pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
            .expect("device");
    let mut renderer = Renderer::new(
        &device,
        RendererOptions {
            antialiasing_support: vello::AaSupport::area_only(),
            ..Default::default()
        },
    )
    .unwrap();
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d {
            width: W,
            height: H,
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
    let bpr = W * 4; // 7680, already a multiple of 256
    let buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: (bpr * H) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let params = RenderParams {
        base_color: Color::BLACK,
        width: W,
        height: H,
        antialiasing_method: AaConfig::Area,
    };
    let mut scene = Scene::new();
    let mut out = std::io::BufWriter::with_capacity(1 << 24, std::io::stdout().lock());
    let (mut t_build, mut t_gpu, mut t_read) = (0.0, 0.0, 0.0);
    let run = |f: u32,
               scene: &mut Scene,
               renderer: &mut Renderer,
               read: bool,
               tb: &mut f64,
               tg: &mut f64,
               trd: &mut f64|
     -> Option<Vec<u8>> {
        let a = Instant::now();
        build(scene, f, &text);
        *tb += a.elapsed().as_secs_f64();
        let b = Instant::now();
        renderer
            .render_to_texture(&device, &queue, scene, &view, &params)
            .unwrap();
        if !read {
            queue.submit([]);
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            *tg += b.elapsed().as_secs_f64();
            return None;
        }
        let mut enc = device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            tex.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bpr),
                    rows_per_image: Some(H),
                },
            },
            wgpu::Extent3d {
                width: W,
                height: H,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([enc.finish()]);
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        *tg += b.elapsed().as_secs_f64();
        let c = Instant::now();
        let sl = buf.slice(..);
        sl.map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let v = sl.get_mapped_range().unwrap().to_vec();
        buf.unmap();
        *trd += c.elapsed().as_secs_f64();
        Some(v)
    };
    let read = mode != "render";
    for f in 0..3 {
        run(
            f,
            &mut scene,
            &mut renderer,
            read,
            &mut 0.0,
            &mut 0.0,
            &mut 0.0,
        );
    } // warm up shaders
    let t0 = Instant::now();
    for f in 0..frames {
        let px = run(
            f,
            &mut scene,
            &mut renderer,
            read,
            &mut t_build,
            &mut t_gpu,
            &mut t_read,
        );
        if mode == "pipe" {
            out.write_all(&px.unwrap()).unwrap();
        }
    }
    out.flush().unwrap();
    let wall = t0.elapsed().as_secs_f64();
    let n = frames as f64;
    eprintln!(
        "{{\"engine\":\"vello gpu\",\"mode\":\"{mode}\",\"frames\":{frames},\"msPerFrame\":{:.2},\"buildMs\":{:.2},\"gpuMs\":{:.2},\"readbackMs\":{:.2}}}",
        wall * 1000.0 / n,
        t_build * 1000.0 / n,
        t_gpu * 1000.0 / n,
        t_read * 1000.0 / n
    );
    if mode == "shot" {
        let px = run(
            30,
            &mut scene,
            &mut renderer,
            true,
            &mut 0.0,
            &mut 0.0,
            &mut 0.0,
        )
        .unwrap();
        let mut f = std::fs::File::create("vello-frame30.ppm").unwrap();
        write!(f, "P6 {W} {H} 255\n").unwrap();
        for p in px.chunks(4) {
            f.write_all(&p[..3]).unwrap();
        }
    }
}
