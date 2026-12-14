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
        let instance =
            wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
        let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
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
            Step::Read(_) | Step::Planes(_) | Step::Data(..) => unreachable!(),
        }
    }

    /// Draws frame `f`; answers its `pages` and the pixel at the middle.
    fn draw(&mut self, f: i64) -> (Vec<Value>, [u8; 4]) {
        let at = json!({ "frame": f, "rate": { "num": 30, "den": 1 } });
        let shown = self.ask(json!({ "op": "draw", "at": at }), None);
        let pages = shown["pages"].as_array().cloned().unwrap_or_default();
        let req: Request = serde_json::from_value(json!({ "op": "pixels", "at": at })).unwrap();
        let Ok(Step::Read(frame)) = self.session.answer(req, None) else {
            panic!("pixels")
        };
        let (w, h, px) = pollster::block_on(protocol::read(
            &mut self.session.painter,
            &mut self.gpu,
            &frame,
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
