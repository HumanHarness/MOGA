use super::{Renderer, device};
use crate::{Painter, protocol, scene::Frame};
use serde_json::{Value, json};

// Run consecutive frames before switching strategies so texture reuse and observation resets are exercised.
// Only root siblings can batch in these cases. Each absorbed sibling saves a clear and a full-frame load.
fn compare(cases: &[(&str, Frame, usize)]) {
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    gpu.observe(true);
    let mut painter = Painter::new(false);
    let mut draw = |gpu: &mut Renderer, frame: &Frame| {
        let (_, _, pixels) =
            pollster::block_on(protocol::read(&mut painter, gpu, frame, None)).unwrap();
        (pixels, gpu.observation().unwrap().clone())
    };
    let batched: Vec<_> = cases
        .iter()
        .map(|(_, frame, _)| draw(&mut gpu, frame))
        .collect();
    gpu.set_layer_batching(false);
    for ((name, frame, absorbed), (pixels, work)) in cases.iter().zip(batched) {
        let (reference, separate) = draw(&mut gpu, frame);
        assert!(
            reference.chunks_exact(4).any(|p| p[3] != 0),
            "{name}: empty frame"
        );
        assert_eq!(pixels.len(), reference.len(), "{name}");
        if let Some(i) = pixels.iter().zip(&reference).position(|(a, b)| a != b) {
            panic!(
                "{name}: byte {i} was {} with batching, expected {}",
                pixels[i], reference[i]
            );
        }
        assert_eq!(separate.batched_layers, 0, "{name}");
        assert_eq!(work.batched_layers, *absorbed, "{name}");
        assert_eq!(work.passes + 2 * absorbed, separate.passes, "{name}");
        let saved = *absorbed as u64 * frame.width as u64 * frame.height as u64;
        assert_eq!(work.load_pixels + saved, separate.load_pixels, "{name}");
    }
}

#[test]
fn cards_batch_each_plain_pair_by_default() {
    let comp = crate::format::compile(include_str!("../../fixture/source/cards.tsx"))
        .comp
        .unwrap();
    compare(&[("cards", comp.frame(0.0), 10)]);
}

#[test]
fn sibling_order_and_isolation_survive_batching() {
    let push = json!({"kind":"push","matrix":[1,0,0,1,0,0],"opacity":0.65});
    let pop = json!({"kind":"pop"});
    let card = |x: f64, fill: &str| json!({"kind":"box","place":{"x":x,"y":68.75},"w":28,"h":20,"radius":4,"fill":fill});
    let coral = |x| card(x, "#ff8050");
    let blue = |x| card(x, "#4050ff");
    let a = coral(92.25);
    let b = blue(143.5);
    // each layer starts with an empty box, so a layer holding one card is still a layer to batch (a lone shape at
    // an opacity is drawn at that opacity with no layer at all)
    let frame = |items: Value| {
        let mut held = vec![];
        for item in items.as_array().unwrap() {
            held.push(item.clone());
            if item["kind"] == "push" {
                held.push(json!({"kind":"box","place":{"x":0,"y":0},"w":0,"h":0}));
            }
        }
        serde_json::from_value(json!({"width":384,"height":256,"items":held})).unwrap()
    };
    let pair = |a, b| frame(json!([push, a, pop, push, b, pop]));
    let mut clipped = push.clone();
    clipped["clip"] = json!([110, 96]);
    let path = json!({"kind":"path","place":{"x":143.5,"y":68.75},"w":28,"h":20,
        "d":"M0 0 L28 0 L20 20 Z","fill":"#4050ff"});
    let mut cases = vec![
        ("box and path", pair(a.clone(), path), 1),
        (
            "fifth starts a new batch",
            frame(json!([
                push,
                coral(20.),
                pop,
                push,
                blue(54.),
                pop,
                push,
                coral(88.),
                pop,
                push,
                blue(122.),
                pop,
                push,
                coral(156.),
                pop
            ])),
            3,
        ),
        ("fractional", pair(a.clone(), b.clone()), 1),
        ("near edges", pair(a.clone(), blue(126.75)), 1),
        ("right edge", pair(coral(326.25), blue(377.5)), 1),
        ("overlap", pair(a.clone(), blue(108.5)), 0),
        ("shared antialiasing pixel", pair(a.clone(), blue(120.5)), 0),
        ("too far apart", pair(a.clone(), blue(340.5)), 0),
        (
            "overlap first",
            frame(json!([push, a, pop, push, b, pop, push, blue(95.25), pop])),
            1,
        ),
        (
            "hidden coral under blue",
            frame(json!([clipped, a, coral(136.5), pop, push, b, pop])),
            0,
        ),
        (
            "parent draw",
            frame(json!([push, a, pop, blue(92.25), push, b, pop])),
            0,
        ),
        (
            "nested",
            frame(json!([push, a, pop, push, push, b, pop, pop])),
            0,
        ),
        (
            "backdrop",
            frame(json!([push,a,pop,push,{"kind":"backdrop"},b,pop])),
            0,
        ),
    ];
    let mut mask = push.clone();
    mask["mask"] = json!("alpha");
    cases.push((
        "mask",
        frame(json!([push,a,pop,mask,coral(135.5),{"kind":"maskEnd"},b,pop])),
        0,
    ));
    for (key, value) in [
        ("opacity", json!(0.5)),
        ("blend", json!("multiply")),
        ("blur", json!(2)),
        ("streak", json!([14, -3])),
        ("warp", json!([1, 0, -10, 0, 1, 0, 0, 0, 1])),
    ] {
        let mut effect = push.clone();
        effect[key] = value;
        cases.push((key, frame(json!([push, a, pop, effect, b, pop])), 0));
    }
    compare(&cases);
}
