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
