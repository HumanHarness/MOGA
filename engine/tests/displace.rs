use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

/// A white frame in a layer, graded and displaced in the order `chain` writes them.
fn film(chain: &str) -> String {
    format!(
        r##"export default (
  <Composition id="r" width={{64}} height={{48}} fps={{30}} duration={{1}} background="#204080">
    <Layer id="l">
      <Rect id="box" x={{32}} y={{24}} w={{30}} h={{20}} fill="none" stroke="#fff" strokeWidth={{4}} />
      <Group id="map"><Rect id="fill" x={{32}} y={{24}} w={{200}} h={{200}} fill="#c08040" /></Group>
      <Draw id="draw" in={{[ref("box")]}} />
      {chain}
    </Layer>
  </Composition>
);"##
    )
}

fn draw(source: &str) -> Vec<u8> {
    let out = compile(source);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let frame = out.comp.unwrap().frame(0.);
    pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
        .unwrap()
        .2
}

/// A grade before a displacement is drawn inside it: the displacement's map is not part of what the grade takes,
/// so the graded picture is still moved, as it is when the grade comes after.
#[test]
fn a_grade_before_a_displacement_keeps_the_picture() {
    let graded_first = draw(&film(
        r#"<Grade id="g" in={ref("draw")} saturation={0.5} />
      <Displace id="move" in={ref("g")} map={ref("map")} x={8} y={8} />
      <Output id="out" in={ref("move")} />"#,
    ));
    let displaced_first = draw(&film(
        r#"<Displace id="move" in={ref("draw")} map={ref("map")} x={8} y={8} />
      <Grade id="g" in={ref("move")} saturation={0.5} />
      <Output id="out" in={ref("g")} />"#,
    ));
    let white = |pixels: &[u8]| {
        pixels
            .chunks_exact(4)
            .filter(|p| p[..3].iter().all(|&v| v > 200))
            .count()
    };
    assert!(white(&displaced_first) > 50);
    assert!(
        white(&graded_first) > 50,
        "the frame is drawn when the grade comes first"
    );
    // the same picture either way: a grade of a white frame on nothing is still that frame, moved the same
    let most = graded_first
        .iter()
        .zip(&displaced_first)
        .map(|(a, b)| a.abs_diff(*b))
        .max()
        .unwrap();
    assert!(most <= 2, "differs by {most}");
}
