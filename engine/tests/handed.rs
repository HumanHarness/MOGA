//! Pages handed in (engine/src/outside/handed.rs): an engine with no browser of its own draws an `<Html>` page from
//! the frames its host hands in through the protocol's `outside`, says which pages a frame still owes, and keeps a
//! late page's last frame.

use moga_gpu::gpu::{self, Renderer};
use moga_gpu::protocol::{self, Request, Session, Step};
use serde_json::{Value, json};

const FILM: &str = r##"export default (
  <Composition id="film" width={64} height={32} fps={30} duration={1} background="#000000">
    <Html id="page" x={32} y={16} w={64} h={32} src="page.html" />
  </Composition>
);"##;

struct Engine {
    session: Session,
    gpu: Renderer,
}

impl Engine {
    fn new() -> Engine {
        let (_, device, queue) = pollster::block_on(gpu::device(None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        let session = Session::new(false);
        session.attach(&mut gpu);
        let mut e = Engine { session, gpu };
        e.ask(
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } }),
            None,
        );
        e
    }

    fn ask(&mut self, req: Value, bytes: Option<&[u8]>) -> Value {
        let req: Request = serde_json::from_value(req).unwrap();
        match self.session.answer(req, bytes).unwrap() {
            Step::Done(v) => v,
            Step::Show(frame) => {
                let (prims, tally) = self.session.painter.paint(&frame);
                let target = self.gpu.target(prims.width, prims.height);
                self.gpu
                    .draw_target(&prims, &target.create_view(&Default::default()));
                self.session.drawn(tally)
            }
            Step::Read(..) | Step::Planes(..) | Step::Data(..) => unreachable!(),
        }
    }

    /// Asks for bytes back (`encodePage`).
    fn bytes(&mut self, req: Value, bytes: &[u8]) -> Vec<u8> {
        let req: Request = serde_json::from_value(req).unwrap();
        match self.session.answer(req, Some(bytes)).unwrap() {
            Step::Data(_, b) => b,
            _ => panic!("no bytes"),
        }
    }

    /// Draws frame `f`; answers its `pages` and the pixel at the middle.
    fn draw(&mut self, f: i64) -> (Vec<Value>, [u8; 4]) {
        let at = json!({ "frame": f, "rate": { "num": 30, "den": 1 } });
        let shown = self.ask(json!({ "op": "draw", "at": at }), None);
        let pages = shown["pages"].as_array().cloned().unwrap_or_default();
        let req: Request = serde_json::from_value(json!({ "op": "pixels", "at": at })).unwrap();
        let Ok(Step::Read(frame, None)) = self.session.answer(req, None) else {
            panic!("pixels")
        };
        let (w, h, px) = pollster::block_on(protocol::read(
            &mut self.session.painter,
            &mut self.gpu,
            &frame,
            None,
        ))
        .unwrap();
        let i = ((h / 2 * w + w / 2) * 4) as usize;
        (pages, px[i..i + 4].try_into().unwrap())
    }
}

#[test]
fn a_page_handed_in_is_drawn_and_a_late_page_keeps_its_last_frame() {
    let mut e = Engine::new();
    // nothing handed in yet: the page is owed and drawn as nothing
    let (pages, px) = e.draw(3);
    assert_eq!(pages.len(), 1, "{pages:?}");
    let p = &pages[0];
    assert_eq!(p["key"], json!("page.html#0"));
    assert_eq!(p["owed"], json!(true));
    assert_eq!(p["frame"], json!(3));
    assert_eq!(
        (p["css"].clone(), p["width"].clone()),
        (json!([64, 32]), json!(64))
    );
    assert_eq!(px, [0, 0, 0, 255]);

    // the host hands frame 3 in: drawn, and owed no more
    let (w, h) = (
        p["width"].as_u64().unwrap() as u32,
        p["height"].as_u64().unwrap() as u32,
    );
    let red: Vec<u8> = [255u8, 0, 0, 255].repeat((w * h) as usize);
    let ok = e.ask(
        json!({ "op": "outside", "key": "page.html#0", "frame": 3, "width": w, "height": h }),
        Some(&red),
    );
    assert_eq!(ok, json!({}));
    let (pages, px) = e.draw(3);
    assert_eq!(pages[0]["owed"], json!(false));
    assert_eq!(px, [255, 0, 0, 255]);

    // frame 4's page is late: its last frame is still shown, and it is owed
    let (pages, px) = e.draw(4);
    assert_eq!(pages[0]["owed"], json!(true));
    assert_eq!(px, [255, 0, 0, 255]);

    // bytes of the wrong length are refused
    let req: Request = serde_json::from_value(
        json!({ "op": "outside", "key": "page.html#0", "frame": 4, "width": w, "height": h }),
    )
    .unwrap();
    assert!(e.session.answer(req, Some(&red[4..])).is_err());
}

#[test]
fn a_kept_page_frame_is_named_as_on_the_desktop_and_shown_from_its_file() {
    let mut e = Engine::new();
    // before the host hashed the page's folder, its frames have no names
    let (pages, _) = e.draw(3);
    assert_eq!(pages[0]["names"], json!([]));
    let folder = "0123456789abcdef0123456789abcdef";
    e.ask(
        json!({ "op": "pageFolders", "folders": { "page.html": folder } }),
        None,
    );
    let (pages, _) = e.draw(3);
    let names: Vec<String> = serde_json::from_value(pages[0]["names"].clone()).unwrap();
    // an engine with pages handed in asks for each page's exact frame, as an export does (the page reads `export`):
    // named as the desktop's cache names an export's frame
    assert_eq!(names.len(), 1);
    let params = vec![];
    let request = moga_gpu::outside::Request {
        src: "page.html",
        t: 0.1,
        fps: 30.0,
        css: [64, 32],
        scale: 1.0,
        params: &params,
        duration: 1.0,
        mode: moga_gpu::outside::Mode::Export,
    };
    let hash = u128::from_str_radix(folder, 16).unwrap();
    assert_eq!(
        names[0],
        moga_gpu::outside::frame_name(&request, hash, true)
    );
    // the host drew it (straight alpha) and keeps it; another session shows it from that file
    let (w, h) = (
        pages[0]["width"].as_u64().unwrap() as u32,
        pages[0]["height"].as_u64().unwrap() as u32,
    );
    let mut straight = vec![0u8; (w * h * 4) as usize];
    for p in straight.chunks_mut(4) {
        p.copy_from_slice(&[200, 100, 50, 255]);
    }
    let name = format!("{}.rgba.z", names[0]);
    let file = e.bytes(
        json!({ "op": "encodePage", "name": name, "width": w }),
        &straight,
    );
    let mut other = Engine::new();
    other.ask(
        json!({ "op": "pageFolders", "folders": { "page.html": folder } }),
        None,
    );
    let (pages, _) = other.draw(3);
    assert_eq!(pages[0]["owed"], json!(true));
    let shown = other.ask(
        json!({ "op": "outsideKept", "key": "page.html#0", "frame": 3, "name": name, "width": w, "height": h }),
        Some(&file),
    );
    assert_eq!(shown, json!({}));
    let (pages, px) = other.draw(3);
    assert_eq!(pages[0]["owed"], json!(false));
    assert!(
        px[0].abs_diff(200) <= 2 && px[1].abs_diff(100) <= 2,
        "{px:?}"
    );
    // a file that does not read is a miss
    let mut bad = file.clone();
    let n = bad.len();
    bad[n - 1] ^= 0xff;
    let miss = other.ask(
        json!({ "op": "outsideKept", "key": "page.html#0", "frame": 3, "name": name, "width": w, "height": h }),
        Some(&bad),
    );
    assert!(miss.get("miss").is_some(), "{miss}");
}

#[test]
fn a_page_is_baked_whole_as_an_export_names_each_of_its_frames() {
    let mut e = Engine::new();
    let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
    // a page whose folder is not hashed yet is not kept, so there is nothing to bake
    let none = e.ask(json!({ "op": "pageBake", "at": at, "count": 10 }), None);
    assert_eq!(none["pages"], json!([]));
    assert_eq!(none["unhashed"], json!(["page.html"]));
    let folder = "0123456789abcdef0123456789abcdef";
    e.ask(
        json!({ "op": "pageFolders", "folders": { "page.html": folder } }),
        None,
    );
    let baked = e.ask(json!({ "op": "pageBake", "at": at, "count": 10 }), None);
    assert_eq!(baked["unhashed"], json!([]));
    let pages = baked["pages"].as_array().unwrap();
    // one page frame for each of the 10 frames, in order, each named as a drawing of that frame names it
    assert_eq!(pages.len(), 10, "{baked}");
    for (i, p) in pages.iter().enumerate() {
        assert_eq!(p["frame"], json!(i));
        assert_eq!(p["key"], json!("page.html#0"));
    }
    let (drawn, _) = e.draw(3);
    assert_eq!(pages[3]["names"], drawn[0]["names"]);
    // the same frames asked again name nothing new
    let again = e.ask(
        json!({ "op": "pageBake", "at": { "frame": 3, "rate": { "num": 30, "den": 1 } }, "count": 1 }),
        None,
    );
    assert_eq!(again["pages"][0]["names"], pages[3]["names"]);
}

#[test]
fn a_composition_without_pages_bakes_none_and_lays_nothing_out() {
    let mut e = Engine::new();
    e.ask(
        json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": r##"export default (
  <Composition id="film" width={64} height={32} fps={30} duration={1} background="#000000">
    <Rect id="r" x={32} y={16} w={64} h={32} fill="#ff0000" />
  </Composition>
);"## } }),
        None,
    );
    let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
    let a = e.ask(json!({ "op": "pageBake", "at": at, "count": 10 }), None);
    assert_eq!(a, json!({ "pages": [], "unhashed": [], "none": true }));
}

#[test]
fn a_page_edited_in_place_changes_the_key_and_owes_its_frame_again() {
    let mut e = Engine::new();
    let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
    let key = |e: &mut Engine| e.ask(json!({ "op": "key", "at": at, "stamp": "s" }), None);
    // no key covers a page whose files the host has not hashed
    assert_eq!(key(&mut e), json!({ "unhashed": ["page.html"] }));
    let folder = |e: &mut Engine, hash: Value| {
        e.ask(
            json!({ "op": "pageFolders", "folders": { "page.html": hash } }),
            None,
        )
    };
    let (a, b) = ("a".repeat(32), "b".repeat(32));
    folder(&mut e, json!(a));
    let first = key(&mut e);
    assert_eq!(first["pages"], json!({ "page.html": a }));

    // its frame handed in is taken while its files stay, and not once they changed
    let red = [255u8, 0, 0, 255].repeat(64 * 32);
    e.draw(0);
    e.ask(
        json!({ "op": "outside", "key": "page.html#0", "frame": 0, "width": 64, "height": 32 }),
        Some(&red),
    );
    folder(&mut e, json!(a));
    let (pages, _) = e.draw(0);
    assert_eq!(pages[0]["owed"], false);
    assert_eq!(pages[0]["folder"], json!(a));
    folder(&mut e, json!(b));
    let (pages, _) = e.draw(0);
    assert_eq!(pages[0]["owed"], true);
    assert_eq!(pages[0]["folder"], json!(b));
    let second = key(&mut e);
    assert_ne!(first["key"], second["key"]);

    // the old files back: the old key again; a page that is gone has none
    folder(&mut e, json!(a));
    assert_eq!(key(&mut e), first);
    folder(&mut e, Value::Null);
    assert_eq!(key(&mut e), json!({ "unhashed": ["page.html"] }));
}

/// What a frame will want is known before a renderer draws it: the same as is wanted once it is drawn.
#[test]
fn a_frame_not_drawn_yet_says_which_pages_it_will_want() {
    let mut e = Engine::new();
    let at = protocol::At {
        frame: 3,
        rate: protocol::RateIn { num: 30, den: 1 },
    };
    let frame = e.session.frame_at(at).unwrap();
    let (prims, _) = e.session.painter.paint(&frame);
    let before = e
        .session
        .handed
        .borrow()
        .wants(&prims.outside, e.gpu.outside_mode);
    let target = e.gpu.target(prims.width, prims.height);
    e.gpu
        .draw_target(&prims, &target.create_view(&Default::default()));
    let drawn = e.session.handed.borrow_mut().take_wanted();
    assert_eq!(before.len(), 1);
    assert!(before[0].owed);
    assert_eq!(json!(before), json!(drawn));

    let (w, h) = (before[0].width, before[0].height);
    let page = vec![255; (w * h * 4) as usize];
    let mut handed = e.session.handed.borrow_mut();
    handed
        .hand(&before[0].key, before[0].frame, w, h, page)
        .unwrap();
    assert!(!handed.wants(&prims.outside, e.gpu.outside_mode)[0].owed);
}

/// A preview shown smaller draws its page smaller. Until that picture is here, the one it had stands in.
#[test]
fn a_page_keeps_its_picture_until_it_is_drawn_at_another_size() {
    let mut e = Engine::new();
    let mut draw = |e: &mut Engine, share: f64, pages: u32| {
        let at = protocol::At {
            frame: 3,
            rate: protocol::RateIn { num: 30, den: 1 },
        };
        let mut frame = e.session.frame_at(at).unwrap();
        frame.lay_in(
            [share, 0.0, 0.0, share, 0.0, 0.0],
            (64.0 * share, 32.0 * share),
        );
        frame.shown_at(share, pages);
        let (w, h, px) = pollster::block_on(protocol::read(
            &mut e.session.painter,
            &mut e.gpu,
            &frame,
            None,
        ))
        .unwrap();
        let wanted = e.session.handed.borrow_mut().take_wanted().remove(0);
        let i = ((h / 2 * w + w / 2) * 4) as usize;
        (wanted, <[u8; 4]>::try_from(&px[i..i + 4]).unwrap())
    };
    let hand = |e: &mut Engine, p: &moga_gpu::outside::handed::Wanted, colour: [u8; 4]| {
        let picture = colour.repeat((p.width * p.height) as usize);
        let mut handed = e.session.handed.borrow_mut();
        handed
            .hand(&p.key, p.frame, p.width, p.height, picture)
            .unwrap();
    };
    let red = [255, 0, 0, 255];
    let green = [0, 255, 0, 255];
    let (whole, _) = draw(&mut e, 1.0, 1);
    hand(&mut e, &whole, red);
    assert_eq!(draw(&mut e, 1.0, 1).1, red);

    let (half, px) = draw(&mut e, 0.5, 2);
    assert_eq!((half.css, half.scale), (whole.css, 0.5));
    assert_eq!(
        (half.width * 2, half.height * 2),
        (whole.width, whole.height)
    );
    assert!(half.owed);
    assert_eq!(px, red);
    hand(&mut e, &half, green);
    let (half, px) = draw(&mut e, 0.5, 2);
    assert_eq!((half.owed, px), (false, green));

    // and back
    let (_, px) = draw(&mut e, 1.0, 1);
    assert_eq!(px, green);
}
