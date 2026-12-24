//! A project's own working space (colour::Working): frames are composited on its primaries, so normal compositing
//! comes out as BT.709's working space draws it, and blend modes work on its primaries
//! (docs/decisions/colour.md#working-space-ocio).

use super::*;
use crate::colour::{Working, inverse, mul_vec, srgb_decode, srgb_encode};
use crate::{Painter, gpu::device, protocol, scene::Frame};
use serde_json::{Value, json};

/// ACES AP1 (ACEScg) to BT.709, rows, as an OpenColorIO config writes it (engine/fixture/ocio/mini-v1)
const AP1_TO_BT709: [[f64; 3]; 3] = [
    [1.70505099, -0.62179212, -0.08325887],
    [-0.13025642, 1.14080474, -0.01054832],
    [-0.02400336, -0.12896889, 1.15297225],
];

fn acescg() -> Working {
    Working::from_bt709(inverse(AP1_TO_BT709)).unwrap()
}

fn draw(working: Working, items: Value) -> Vec<u8> {
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    painter.working = working;
    let frame: Frame =
        serde_json::from_value(json!({"width":64,"height":32,"ground":"#3366cc","items":items}))
            .unwrap();
    let (_, _, rgba) =
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None)).unwrap();
    rgba
}

fn at(rgba: &[u8], x: usize, y: usize) -> [u8; 3] {
    let i = (y * 64 + x) * 4;
    [rgba[i], rgba[i + 1], rgba[i + 2]]
}

#[test]
fn the_bt709_working_space_is_the_identity_and_its_matrix_is_not_applied() {
    assert!(Working::default().is_bt709());
    let near =
        Working::from_bt709([[1.0 + 2e-6, 0.0, 0.0], [0.0, 1.0, 0.0], [1e-6, 0.0, 1.0]]).unwrap();
    assert!(near.is_bt709(), "a config's own Linear Rec.709 is BT.709's");
    assert!(!acescg().is_bt709());
    assert!(Working::from_bt709([[1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]]).is_err());
    assert!(Working::from_bt709([[f64::NAN, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]).is_err());
}

#[test]
fn normal_compositing_in_acescg_draws_what_bt709_draws() {
    let items = json!([
        {"kind":"box","place":{"x":4,"y":4},"w":40,"h":20,"radius":6,"fill":"#ff8050"},
        {"kind":"push","matrix":[1,0,0,1,0,0],"opacity":0.65},
        {"kind":"box","place":{"x":24,"y":10},"w":36,"h":18,"fill":"#20c070","stroke":"#ffffff","strokeWidth":2},
        {"kind":"pop"},
        {"kind":"push","matrix":[1,0,0,1,0,0],"blur":3},
        {"kind":"box","place":{"x":48,"y":2},"w":10,"h":10,"fill":"#ffe000"},
        {"kind":"pop"}
    ]);
    let (a, b) = (draw(Working::BT709, items.clone()), draw(acescg(), items));
    let worst = a.iter().zip(&b).map(|(x, y)| x.abs_diff(*y)).max().unwrap();
    // only the half-float working texture's rounding of AP1 values differs
    assert!(worst <= 1, "{worst} codes apart");
}

#[test]
fn multiply_works_on_the_working_space_primaries() {
    let items = json!([
        {"kind":"box","place":{"x":32,"y":16},"w":64,"h":32,"fill":"#3366cc"},
        {"kind":"push","matrix":[1,0,0,1,0,0],"blend":"multiply"},
        {"kind":"box","place":{"x":32,"y":16},"w":64,"h":32,"fill":"#ff8050"},
        {"kind":"pop"}
    ]);
    let lin = |hex: u32| [16, 8, 0].map(|s| srgb_decode(((hex >> s) & 255) as f64 / 255.0));
    let (ground, top) = (lin(0x3366cc), lin(0xff8050));
    let expect = |m: Option<[[f64; 3]; 3]>| -> [u8; 3] {
        let (g, t) = match m {
            Some(m) => (mul_vec(m, ground), mul_vec(m, top)),
            None => (ground, top),
        };
        let p = [g[0] * t[0], g[1] * t[1], g[2] * t[2]];
        let p = m.map_or(p, |m| mul_vec(inverse(m), p));
        p.map(|v| (srgb_encode(v.clamp(0.0, 1.0)) * 255.0).round() as u8)
    };
    let bt709 = at(&draw(Working::BT709, items.clone()), 32, 16);
    let ap1 = at(&draw(acescg(), items), 32, 16);
    let close = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 1);
    assert!(
        close(bt709, expect(None)),
        "{bt709:?} vs {:?}",
        expect(None)
    );
    let want = expect(Some(inverse(AP1_TO_BT709)));
    assert!(close(ap1, want), "{ap1:?} vs {want:?}");
    assert!(
        bt709.iter().zip(ap1).any(|(x, y)| x.abs_diff(y) > 3),
        "the primaries change a multiply"
    );
}

#[test]
fn multiply_over_nothing_leaves_the_layer_as_it_is() {
    // inside a picture of its own: over nothing on the left, over an opaque box on the right
    let film = |blend: &str| {
        draw(
            Working::BT709,
            json!([
                {"kind":"push","matrix":[1,0,0,1,0,0],"opacity":0.999},
                {"kind":"box","place":{"x":48,"y":16},"w":32,"h":32,"fill":"#80ff40"},
                {"kind":"push","matrix":[1,0,0,1,0,0],"blend":blend},
                {"kind":"box","place":{"x":32,"y":16},"w":64,"h":32,"fill":"#ff8050"},
                {"kind":"pop"},
                {"kind":"pop"}
            ]),
        )
    };
    let (normal, multiply) = (film("normal"), film("multiply"));
    let close = |x| {
        at(&normal, x, 16)
            .iter()
            .zip(at(&multiply, x, 16))
            .all(|(a, b)| a.abs_diff(b) <= 1)
    };
    assert!(
        close(16),
        "{:?} {:?}",
        at(&normal, 16, 16),
        at(&multiply, 16, 16)
    );
    assert!(!close(48), "over the box it multiplies");
}
