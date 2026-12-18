use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{FaceInfo, Painter, protocol};

const W: usize = 480;
const H: usize = 96;

/// The first and last columns a white word lights, drawn with `attrs` at x = 240.
fn columns(attrs: &str) -> (usize, usize) {
    let src = format!(
        r##"export default (
  <Composition id="c" width={{{W}}} height={{{H}}} fps={{30}} duration={{1}} background="#000">
    <Text id="t" x={{240}} y={{48}} text="Wide words" font="Fixture Face" size={{40}} color="#fff" {attrs} />
  </Composition>
);"##
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    painter
        .add_font(
            include_bytes!("../fixture/source/fonts/fixture-face.woff2"),
            FaceInfo {
                family: Some("Fixture Face"),
                ..Default::default()
            },
        )
        .unwrap();
    let comp = out.comp.unwrap();
    let frame = comp.frame_lay(0.0, &mut painter);
    let px = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
        .unwrap()
        .2;
    let lit = |x: usize| (0..H).any(|y| px[(y * W + x) * 4] > 128);
    let first = (0..W).find(|&x| lit(x)).expect("drawn");
    let last = (0..W).rev().find(|&x| lit(x)).unwrap();
    (first, last)
}

/// A text without a width stands by the edge its align names, as point text does in After Effects, SVG's text-anchor
/// and a canvas's textAlign: left puts its left edge at x, right its right edge, centre (the default) its middle.
#[test]
fn a_text_without_a_width_stands_by_the_edge_its_align_names() {
    let (l0, l1) = columns("");
    let middle = (l0 + l1) as f64 / 2.0;
    assert!((middle - 240.0).abs() <= 3.0, "centred: {l0}..{l1}");
    let width = l1 - l0;
    let (a0, a1) = columns(r#"align="left""#);
    assert!(
        a0.abs_diff(240) <= 4 && (a1 - a0).abs_diff(width) <= 1,
        "left: {a0}..{a1}"
    );
    let (r0, r1) = columns(r#"align="right""#);
    assert!(
        r1.abs_diff(240) <= 4 && (r1 - r0).abs_diff(width) <= 1,
        "right: {r0}..{r1}"
    );
    assert_eq!(columns(r#"align="center""#), (l0, l1));
    // an anchorX of its own wins
    assert_eq!(
        columns(r#"align="left" anchorX={0}"#),
        columns("anchorX={0}")
    );
    // with a width the box stands by its centre and align lays the words inside it, as before
    let (b0, _) = columns(r#"align="left" w={400}"#);
    assert!(b0.abs_diff(40) <= 4, "boxed: {b0}");
}
