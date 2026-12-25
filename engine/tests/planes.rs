//! The protocol's `planes`: a frame read back as an export encodes it (crate::encode::Convert), what the browser's
//! export hands WebCodecs. BT.709, limited range, NV12: Y then CbCr interleaved at half width and height.

use moga_gpu::gpu::{self, Renderer};
use moga_gpu::protocol::{self, Request, Session, Step};
use serde_json::json;

/// Left half red, right half blue, on a 64 × 32 frame.
const FILM: &str = r##"export default (
  <Composition id="film" width={64} height={32} fps={30} duration={1} background="#ff0000">
    <Rect id="blue" x={48} y={16} w={32} h={32} fill="#0000ff" />
  </Composition>
);"##;

#[test]
fn a_frame_reads_back_as_bt709_limited_nv12() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut session = Session::new(false);
    let load = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } });
    let Ok(Step::Done(_)) = session.answer(serde_json::from_value(load).unwrap(), None) else {
        panic!("load")
    };
    let req: Request = serde_json::from_value(
        json!({ "op": "planes", "at": { "frame": 0, "rate": { "num": 30, "den": 1 } } }),
    )
    .unwrap();
    let Ok(Step::Planes(frame, None)) = session.answer(req, None) else {
        panic!("planes")
    };
    let mut convert = None;
    let (w, h, px) = pollster::block_on(protocol::planes(
        &mut session.painter,
        &mut gpu,
        &mut convert,
        &frame,
        None,
    ))
    .unwrap();
    assert_eq!((w, h), (64, 32));
    assert_eq!(px.len(), 64 * 32 * 3 / 2);
    let y = |x: usize, row: usize| px[row * 64 + x];
    let uv = |x: usize, row: usize| {
        let at = 64 * 32 + row * 64 + x * 2;
        (px[at], px[at + 1])
    };
    // BT.709 limited: red is Y 63, Cb 102, Cr 240; blue is Y 32, Cb 240, Cr 118
    let near = |a: u8, b: u8| a.abs_diff(b) <= 1;
    let (red_y, (red_cb, red_cr)) = (y(8, 8), uv(4, 4));
    assert!(
        near(red_y, 63) && near(red_cb, 102) && near(red_cr, 240),
        "red: {red_y} {red_cb} {red_cr}"
    );
    let (blue_y, (blue_cb, blue_cr)) = (y(56, 8), uv(28, 4));
    assert!(
        near(blue_y, 32) && near(blue_cb, 240) && near(blue_cr, 118),
        "blue: {blue_y} {blue_cb} {blue_cr}"
    );
}

/// With a size, the frame is drawn at it (a render's scale): the composition scaled to fill it, its edges where they
/// fall at that size and its colours unchanged, in one draw.
#[test]
fn a_frame_asked_at_a_size_is_drawn_at_it() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut session = Session::new(false);
    let load = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } });
    let Ok(Step::Done(_)) = session.answer(serde_json::from_value(load).unwrap(), None) else {
        panic!("load")
    };
    let req: Request = serde_json::from_value(json!({
        "op": "planes",
        "at": { "frame": 0, "rate": { "num": 30, "den": 1 } },
        "size": [32, 16],
    }))
    .unwrap();
    let Ok(Step::Planes(frame, Some((32, 16)))) = session.answer(req, None) else {
        panic!("planes at a size")
    };
    let (w, h, px) = pollster::block_on(protocol::planes(
        &mut session.painter,
        &mut gpu,
        &mut None,
        &frame,
        Some((32, 16)),
    ))
    .unwrap();
    assert_eq!((w, h), (32, 16));
    assert_eq!(px.len(), 32 * 16 * 3 / 2);
    // red left of x 16, blue from it: the rectangle's edge at half its place, as sharp as at full size
    let near = |a: u8, b: u8| a.abs_diff(b) <= 1;
    for row in [0, 7, 15] {
        assert!(
            near(px[row * 32 + 15], 63),
            "row {row}: {}",
            px[row * 32 + 15]
        );
        assert!(
            near(px[row * 32 + 16], 32),
            "row {row}: {}",
            px[row * 32 + 16]
        );
    }
}

/// A frame read back to be kept fails when no decoder draws a video it shows; painted for the preview, it goes without.
#[test]
fn a_video_no_decoder_reads_fails_a_frame_read_back_and_not_the_preview() {
    let dir = std::env::temp_dir().join(format!("moga-planes-undecoded-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("broken.mp4"), b"not a video").unwrap();
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut session = Session::new(false);
    session.painter.media = Some(moga_gpu::media::Media::new(
        moga_gpu::media::native(),
        dir.clone(),
    ));
    let film = r##"export default (
  <Composition id="film" width={64} height={32} fps={30} duration={1}>
    <Video id="clip" src="broken.mp4" x={32} y={16} w={64} h={32} />
  </Composition>
);"##;
    let load = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": film } });
    let Ok(Step::Done(_)) = session.answer(serde_json::from_value(load).unwrap(), None) else {
        panic!("load")
    };
    let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
    let mut ask = |op: &str| {
        let req = serde_json::from_value(json!({ "op": op, "at": at })).unwrap();
        match session.answer(req, None) {
            Ok(Step::Read(f, _) | Step::Planes(f, _)) => f,
            _ => panic!("{op}"),
        }
    };
    let (pixels, planes) = (ask("pixels"), ask("planes"));
    let painter = &mut session.painter;
    let read = pollster::block_on(protocol::read(painter, &mut gpu, &pixels, None));
    let made = pollster::block_on(protocol::planes(
        painter, &mut gpu, &mut None, &planes, None,
    ));
    for e in [read.unwrap_err(), made.unwrap_err()] {
        assert!(e.contains("broken.mp4"), "{e}");
    }
    assert_eq!(painter.paint(&pixels).0.missing.len(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// The one-colour film `background` as `planes` reads it back after `deliver`: its first Y, Cb and Cr words or bytes
/// as codes of their own depth, and the layout the answer names. `browser`: on a device with no optional features, as a
/// browser's has no 16-bit normalised textures.
fn delivered(
    browser: bool,
    deliver: serde_json::Value,
    background: &str,
) -> ([f64; 3], &'static str) {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (adapter, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let (device, queue) = if browser {
        pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            required_limits: adapter.limits(),
            ..Default::default()
        }))
        .unwrap()
    } else {
        (device, queue)
    };
    let mut gpu = Renderer::new(device, queue);
    let mut session = Session::new(false);
    let film = format!(
        r##"export default <Composition id="film" width={{64}} height={{32}} fps={{30}} duration={{1}} background="{background}" />;"##
    );
    let load = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": film } });
    for req in [load, deliver] {
        session
            .answer(serde_json::from_value(req).unwrap(), None)
            .map(|_| ())
            .unwrap();
    }
    let req = json!({ "op": "planes", "at": { "frame": 0, "rate": { "num": 30, "den": 1 } } });
    let step = session
        .answer(serde_json::from_value(req).unwrap(), None)
        .unwrap();
    session.leave(&mut gpu, &step);
    let Step::Planes(frame, size) = step else {
        panic!("planes")
    };
    let (_, _, px) = pollster::block_on(protocol::planes(
        &mut session.painter,
        &mut gpu,
        &mut None,
        &frame,
        size,
    ))
    .unwrap();
    let ten = session.layout() == "p010";
    assert_eq!(px.len(), 64 * 32 * 3 / 2 * if ten { 2 } else { 1 });
    let code = |i: usize| {
        if ten {
            f64::from(u16::from_le_bytes([px[i * 2], px[i * 2 + 1]]) >> 6)
        } else {
            f64::from(px[i])
        }
    };
    ([0, 64 * 32, 64 * 32 + 1].map(code), session.layout())
}

/// A film leaves in Display P3 as 8-bit planes and in PQ or HLG as 10-bit ones, with that colour's own values and
/// matrix, as the desktop's export writes them.
#[test]
fn a_film_is_read_back_in_the_colour_it_is_delivered_in() {
    use moga_gpu::colour::{Output, from_working, srgb_decode};
    // sRGB's #ff8000
    let orange = [1.0, srgb_decode(128.0 / 255.0), 0.0];
    for (name, out, layout, depth) in [
        ("srgb", Output::Srgb, "nv12", 1.0),
        ("p3", Output::DisplayP3, "nv12", 1.0),
        ("pq", Output::Pq, "p010", 4.0),
        ("hlg", Output::Hlg, "p010", 4.0),
    ] {
        let [r, g, b] = from_working(orange, out).map(|v| v.clamp(0.0, 1.0));
        let (kr, kb) = out.primaries().luma();
        let y = kr * r + (1.0 - kr - kb) * g + kb * b;
        let want = [
            16.0 + 219.0 * y,
            128.0 + 224.0 * (b - y) / (2.0 * (1.0 - kb)),
            128.0 + 224.0 * (r - y) / (2.0 * (1.0 - kr)),
        ]
        .map(|v| v * depth);
        for browser in [false, true] {
            let deliver = json!({ "op": "deliver", "colour": name });
            let (got, said) = delivered(browser, deliver, "#ff8000");
            assert_eq!(said, layout, "{name}");
            for (g, w) in got.iter().zip(want) {
                assert!(
                    (g - w).abs() <= 1.5,
                    "{name}, browser {browser}: {got:?} against {want:?}"
                );
            }
        }
    }
}
