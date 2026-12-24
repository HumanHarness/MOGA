//! A display view run once on the finished frame (docs/decisions/colour.md#views): the present pass draws the working
//! space through the view's program in place of the output transform, so a frame's pixels are what the CPU's
//! `Config::view_processor` gives for its colours; without a view nothing changes; the video path hands the encoder
//! those code values and the encoder writes them as they are.

use super::*;
use crate::colour::Output;
use crate::colour::{Working, inverse, mul_vec, srgb_decode};
use crate::encode::{Convert, Layout};
use crate::ocio::{Bundle, Config};
use crate::{Painter, gpu::device, protocol, scene::Frame};
use serde_json::{Value, json};

const AP1_TO_BT709: [[f64; 3]; 3] = [
    [1.70505099, -0.62179212, -0.08325887],
    [-0.13025642, 1.14080474, -0.01054832],
    [-0.02400336, -0.12896889, 1.15297225],
];

fn config() -> Config {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixture/ocio/mini-v1");
    Config::load(&Bundle::read(&dir.join("config.ocio")).unwrap()).unwrap()
}

fn renderer() -> Renderer {
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
    Renderer::new(device, queue)
}

const W: usize = 64;

/// The frame's 8-bit RGBA through `view` (display, view of the fixture, from ACEScg), or the output transform.
fn draw(gpu: &mut Renderer, view: Option<&str>, items: Value) -> Vec<u8> {
    let program = view.map(|v| {
        config()
            .view_processor("ACEScg", "sRGB", v)
            .unwrap()
            .program()
    });
    let mut painter = Painter::new(false);
    painter.working = Working::from_bt709(inverse(AP1_TO_BT709)).unwrap();
    painter.view = program.map(std::sync::Arc::new);
    let frame: Frame =
        serde_json::from_value(json!({"width":W,"height":16,"ground":"#203040","items":items}))
            .unwrap();
    let (_, _, rgba) = pollster::block_on(protocol::read(&mut painter, gpu, &frame, None)).unwrap();
    rgba
}

fn at(rgba: &[u8], x: usize, y: usize) -> [u8; 4] {
    let i = (y * W + x) * 4;
    [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]
}

/// What the CPU gives for an authored sRGB colour through the view: linear BT.709, the working space, the view.
fn expected(view: &str, srgb: [f64; 3]) -> [f64; 3] {
    let lin = srgb.map(srgb_decode);
    let w = mul_vec(inverse(AP1_TO_BT709), lin);
    let p = config().view_processor("ACEScg", "sRGB", view).unwrap();
    p.apply_rgb(w.map(|v| v as f32))
        .map(|v| f64::from(v.clamp(0.0, 1.0)) * 255.0)
}

const COLOURS: [(&str, [f64; 3]); 4] = [
    ("#ff8050", [1.0, 128.0 / 255.0, 80.0 / 255.0]),
    ("#20c070", [32.0 / 255.0, 192.0 / 255.0, 112.0 / 255.0]),
    // the Studio's neutral whites and a mid grey
    ("#ffffff", [1.0, 1.0, 1.0]),
    ("#808080", [128.0 / 255.0; 3]),
];

fn boxes() -> Value {
    Value::Array(
        COLOURS
            .iter()
            .enumerate()
            .map(|(i, (hex, _))| json!({"kind":"box","place":{"x":8 + 16 * i,"y":8},"w":16,"h":16,"fill":hex}))
            .collect(),
    )
}

#[test]
fn a_view_draws_the_cpus_code_values_once_in_place_of_the_output_transform() {
    let mut gpu = renderer();
    let plain = draw(&mut gpu, None, boxes());
    for view in ["Film", "Film (trilinear)"] {
        let rgba = draw(&mut gpu, Some(view), boxes());
        for (i, (hex, c)) in COLOURS.iter().enumerate() {
            let got = at(&rgba, 8 + 16 * i, 8);
            let want = expected(view, *c);
            for k in 0..3 {
                // the half-float working texture, the 8-bit target's rounding and its dither
                assert!(
                    (f64::from(got[k]) - want[k]).abs() <= 1.6,
                    "{view} {hex}: {got:?} against {want:?}"
                );
            }
            assert_eq!(got[3], 255);
        }
        // the view is not the output transform: the frame differs from MOGA's own output
        assert_ne!(rgba, plain);
    }
    // a data view shows the working values as they are, encoded as nothing: not the output transform either
    let raw = draw(&mut gpu, Some("Raw"), boxes());
    assert_ne!(raw, plain);
    // and with no view again, MOGA's own output exactly as before
    assert_eq!(draw(&mut gpu, None, boxes()), plain);
}

#[test]
fn the_video_path_hands_the_encoder_the_views_codes_and_it_writes_them_as_they_are() {
    let mut gpu = renderer();
    let program = config()
        .view_processor("ACEScg", "sRGB", "Film")
        .unwrap()
        .program();
    let mut painter = Painter::new(false);
    painter.working = Working::from_bt709(inverse(AP1_TO_BT709)).unwrap();
    painter.view = Some(std::sync::Arc::new(program));
    let frame: Frame =
        serde_json::from_value(json!({"width":W,"height":16,"ground":"#808080","items":[]}))
            .unwrap();
    let (prims, _) = painter.paint(&frame);
    let codes = gpu.draw_working(&prims);
    assert!(gpu.delivers_codes());
    assert_eq!(codes.format(), wgpu::TextureFormat::Rgba16Float);
    let encoded = Convert::new(&gpu.device, Output::Srgb, &gpu.working, Layout::Nv12, true);
    let plain = Convert::new(&gpu.device, Output::Srgb, &gpu.working, Layout::Nv12, false);
    let y = |c: &Convert| crate::encode::tests::luma_plane(&gpu.device, &gpu.queue, c, &codes);
    let want = expected("Film", [128.0 / 255.0; 3])[0] / 255.0;
    // grey: Y′ = 16 + 219 × the code
    let code = 16.0 + 219.0 * want;
    let got = y(&encoded);
    assert!(
        got.iter().all(|&v| (f64::from(v) - code).abs() <= 1.0),
        "{} against {code}",
        got[0]
    );
    // without the flag the encoder would put the codes through the output transform a second time
    assert!(y(&plain).iter().all(|&v| (f64::from(v) - code).abs() > 3.0));
    // the next frame painted without one leaves through the output transform again
    painter.view = None;
    gpu.draw_working(&painter.paint(&frame).0);
    assert!(!gpu.delivers_codes());
}

/// The protocol's `view` op on the config `colourConfig` handed in: frames leave through it, an unknown view is
/// refused, and a config without the view lets it go.
#[test]
fn the_protocol_finds_the_view_in_the_config_it_was_handed() {
    use protocol::{Request, Session, Step};
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixture/ocio/mini-v1");
    let bundle = Bundle::read(&dir.join("config.ocio")).unwrap();
    let (paths, mut lengths, mut bytes) = (Vec::<String>::new(), vec![], vec![]);
    let paths: Vec<String> = bundle
        .files
        .iter()
        .map(|(p, b)| {
            lengths.push(b.len() as u32);
            bytes.extend_from_slice(b);
            p.clone()
        })
        .chain(paths)
        .collect();
    let mut s = Session::new(false);
    let ask = |s: &mut Session, req: Value, bytes: Option<&[u8]>| {
        let req: Request = serde_json::from_value(req).unwrap();
        match s.answer(req, bytes) {
            Ok(Step::Done(v)) => Ok(v),
            Ok(_) => panic!("not answered"),
            Err(e) => Err(e),
        }
    };
    assert!(
        ask(
            &mut s,
            json!({"op":"view","display":"sRGB","view":"Film"}),
            None
        )
        .is_err(),
        "no config yet"
    );
    assert!(s.painter.view.is_none());
    ask(
        &mut s,
        json!({"op":"colourConfig","config":bundle.config,"working":"ACEScg","paths":paths,"lengths":lengths}),
        Some(&bytes),
    )
    .unwrap();
    ask(
        &mut s,
        json!({"op":"view","display":"sRGB","view":"Film"}),
        None,
    )
    .unwrap();
    let want = config()
        .view_processor("ACEScg", "sRGB", "Film")
        .unwrap()
        .program();
    assert_eq!(s.painter.view.as_deref().map(|p| p.key()), Some(want.key()));
    assert!(
        ask(
            &mut s,
            json!({"op":"view","display":"sRGB","view":"Nope"}),
            None
        )
        .is_err()
    );
    assert!(s.painter.view.is_none());
    ask(
        &mut s,
        json!({"op":"view","display":null,"view":null}),
        None,
    )
    .unwrap();
    assert!(s.painter.view.is_none());
}

#[test]
fn highlights_over_white_reach_the_view_as_they_are_composited() {
    // two whites added: twice white in the working space, kept by the half-float working texture until the view
    let items = json!([
        {"kind":"box","place":{"x":8,"y":8},"w":16,"h":16,"fill":"#ffffff"},
        {"kind":"push","matrix":[1,0,0,1,0,0],"blend":"add"},
        {"kind":"box","place":{"x":8,"y":8},"w":16,"h":16,"fill":"#ffffff"},
        {"kind":"pop"},
        {"kind":"box","place":{"x":40,"y":8},"w":16,"h":16,"fill":"#ffffff"}
    ]);
    let mut gpu = renderer();
    let rgba = draw(&mut gpu, Some("Film"), items);
    let white = mul_vec(inverse(AP1_TO_BT709), [1.0; 3]);
    let p = config().view_processor("ACEScg", "sRGB", "Film").unwrap();
    let code = |w: [f64; 3]| {
        p.apply_rgb(w.map(|v| v as f32))
            .map(|v| f64::from(v.clamp(0.0, 1.0)) * 255.0)
    };
    let (twice, once) = (code(white.map(|v| 2.0 * v)), code(white));
    assert!(
        (0..3).any(|k| (twice[k] - once[k]).abs() > 3.0),
        "the view tells a highlight from white: {twice:?} against {once:?}"
    );
    for (x, want) in [(8, twice), (40, once)] {
        let got = at(&rgba, x, 8);
        assert!(
            (0..3).all(|k| (f64::from(got[k]) - want[k]).abs() <= 1.6),
            "{x}: {got:?} against {want:?}"
        );
    }
}
