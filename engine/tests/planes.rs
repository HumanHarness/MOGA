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
    let Ok(Step::Planes(frame)) = session.answer(req, None) else {
        panic!("planes")
    };
    let mut convert = None;
    let (w, h, px) = pollster::block_on(protocol::planes(
        &mut session.painter,
        &mut gpu,
        &mut convert,
        &frame,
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
