//! A stretch played from its bake (the protocol's `key`, `encode` and `show`): a frame read back, kept as a baked file
//! under its key, and shown again draws the same pixels as the frame itself.

use moga_gpu::gpu::{self, Renderer};
use moga_gpu::protocol::{self, Request, Session, Step};
use serde_json::{Value, json};

const FILM: &str = r##"export default (
  <Composition id="film" width={96} height={54} fps={30} duration={2} background="#203040">
    <Rect id="box" x={48} y={27} w={40} h={20} fill="#ff8800" rotate={10} />
    <Group id="later" start={0.5} duration={1} offset={0}>
      <Text id="t" x={48} y={40} text="Hi" size={12} color="#ffffff" />
    </Group>
  </Composition>
);"##;

fn answer(s: &mut Session, req: Value, bytes: Option<&[u8]>) -> Step {
    let req: Request = serde_json::from_value(req).unwrap();
    s.answer(req, bytes).unwrap()
}

fn at(frame: i64) -> Value {
    json!({ "frame": frame, "rate": { "num": 30, "den": 1 } })
}

fn key(s: &mut Session, frame: i64, stamp: &str) -> String {
    let Step::Done(v) = answer(
        s,
        json!({ "op": "key", "at": at(frame), "stamp": stamp }),
        None,
    ) else {
        panic!("key")
    };
    v["key"].as_str().unwrap().to_owned()
}

#[test]
fn a_frame_shown_from_its_bake_draws_as_the_frame_does() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut s = Session::new(false);
    let load = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } });
    let Step::Done(loaded) = answer(&mut s, load, None) else {
        panic!("load")
    };
    assert!(
        loaded["diagnostics"]
            .as_array()
            .is_none_or(|d| d.is_empty()),
        "{loaded}"
    );

    // the same frame, the same key; a frame that draws something else, or other files, another; a frame that draws
    // the same as another (nothing moved) is kept once
    let k = key(&mut s, 0, "rev-1");
    assert_eq!(k.len(), 32);
    assert_eq!(k, key(&mut s, 0, "rev-1"));
    assert_ne!(k, key(&mut s, 0, "rev-2"));
    assert_ne!(k, key(&mut s, 15, "rev-1"));
    assert_eq!(k, key(&mut s, 50, "rev-1"));

    let Step::Read(frame) = answer(&mut s, json!({ "op": "pixels", "at": at(0) }), None) else {
        panic!("pixels")
    };
    let (w, h, px) = pollster::block_on(protocol::read(&mut s.painter, &mut gpu, &frame)).unwrap();
    assert_eq!((w, h), (96, 54));
    let name = format!("{k}.rgba.z");
    let Step::Data(_, file) = answer(
        &mut s,
        json!({ "op": "encode", "name": name, "width": w }),
        Some(&px),
    ) else {
        panic!("encode")
    };
    assert!(file.len() < px.len());

    let Step::Show(shown) = answer(
        &mut s,
        json!({ "op": "show", "name": name, "width": w, "height": h }),
        Some(&file),
    ) else {
        panic!("show")
    };
    let (sw, sh, again) =
        pollster::block_on(protocol::read(&mut s.painter, &mut gpu, &shown)).unwrap();
    assert_eq!((sw, sh), (w, h));
    let worst = px
        .iter()
        .zip(&again)
        .map(|(a, b)| a.abs_diff(*b))
        .max()
        .unwrap();
    assert!(worst <= 1, "a baked frame drawn again is off by {worst}");

    // a damaged file is a miss, which the host bakes again
    let mut broken = file.clone();
    let last = broken.len() - 1;
    broken[last] ^= 0xff;
    let Step::Done(miss) = answer(
        &mut s,
        json!({ "op": "show", "name": name, "width": w, "height": h }),
        Some(&broken),
    ) else {
        panic!("a damaged file is answered, not drawn")
    };
    assert_eq!(miss["miss"], "corrupt");
}

#[test]
fn a_key_says_how_many_pages_the_frame_shows() {
    const PAGES: &str = r##"export default (
  <Composition id="film" width={96} height={54} fps={30} duration={2} background="#203040">
    <Group id="later" start={1} duration={1} offset={0}>
      <Html id="page" x={48} y={27} w={64} h={32} src="page.html" />
    </Group>
  </Composition>
);"##;
    let mut s = Session::new(false);
    let load = json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": PAGES, "page.html": "<p>hi</p>" } });
    let Step::Done(_) = answer(&mut s, load, None) else {
        panic!("load")
    };
    let pages = |s: &mut Session, frame| {
        let Step::Done(v) = answer(
            s,
            json!({ "op": "key", "at": at(frame), "stamp": "" }),
            None,
        ) else {
            panic!("key")
        };
        v["pages"].as_u64().unwrap()
    };
    assert_eq!(pages(&mut s, 0), 0);
    assert_eq!(pages(&mut s, 40), 1);
}
