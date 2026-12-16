//! A frame read back at a smaller width (the protocol's `pixels` with `width`, a cover): shrunk on the GPU to that
//! width and its height in proportion, each pixel the mean of the area of the frame it covers.

use moga_gpu::gpu::{self, Renderer};
use moga_gpu::protocol::{self, Request, Session, Step};
use serde_json::{Value, json};

// the left half red (a centred 60-wide rect), the right half blue
const FILM: &str = r##"export default (
  <Composition id="film" width={120} height={60} fps={30} duration={1} background="#0000ff">
    <Rect id="left" x={30} y={30} w={60} h={60} fill="#ff0000" />
  </Composition>
);"##;

fn read(s: &mut Session, gpu: &mut Renderer, width: Option<u32>) -> (u32, u32, Vec<u8>) {
    let mut req = json!({ "op": "pixels", "at": { "frame": 0, "rate": { "num": 30, "den": 1 } } });
    if let Some(w) = width {
        req["width"] = w.into();
    }
    let req: Request = serde_json::from_value(req).unwrap();
    let Step::Read(frame, asked) = s.answer(req, None).unwrap() else {
        panic!("pixels")
    };
    assert_eq!(asked, width);
    pollster::block_on(protocol::read(&mut s.painter, gpu, &frame, asked)).unwrap()
}

fn px(rgba: &[u8], w: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * w + x) * 4) as usize;
    rgba[i..i + 4].try_into().unwrap()
}

#[test]
fn a_frame_read_back_at_a_width_is_shrunk_in_proportion() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut s = Session::new(false);
    let load: Value = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } });
    let req: Request = serde_json::from_value(load).unwrap();
    assert!(matches!(s.answer(req, None), Ok(Step::Done(_))));

    let (w, h, whole) = read(&mut s, &mut gpu, None);
    assert_eq!((w, h, whole.len()), (120, 60, 120 * 60 * 4));

    // a third as wide: 40 × 20, every pixel a whole 3 × 3 of the frame
    let (w, h, small) = read(&mut s, &mut gpu, Some(40));
    assert_eq!((w, h, small.len()), (40, 20, 40 * 20 * 4));
    assert_eq!(px(&small, w, 5, 10), [255, 0, 0, 255]);
    assert_eq!(px(&small, w, 35, 10), [0, 0, 255, 255]);
    // the column across the edge at x = 60 (pixel 20 covers 60..63) is the right's alone; pixel 19 the left's
    assert_eq!(px(&small, w, 19, 10), [255, 0, 0, 255]);

    // a width not dividing the frame's: each pixel blends what it covers, its height rounded
    let (w, h, odd) = read(&mut s, &mut gpu, Some(50));
    assert_eq!((w, h), (50, 25));
    let edge = px(&odd, w, 24, 12); // covers x 57.6..60: all left
    assert_eq!(edge, [255, 0, 0, 255]);
    let mixed = px(&odd, w, 25, 12); // covers x 60..62.4: all right
    assert_eq!(mixed, [0, 0, 255, 255]);

    // as wide as the frame or wider: the frame as it is
    let (w, h, same) = read(&mut s, &mut gpu, Some(400));
    assert_eq!((w, h), (120, 60));
    assert_eq!(same, whole);
}
