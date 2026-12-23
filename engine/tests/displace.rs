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

/// An adjustment before a displacement (a grade, a blur, a shader filter) is drawn inside it: the displacement's map is
/// not part of what the adjustment takes, so the picture is still drawn and moved.
#[test]
fn an_adjustment_before_a_displacement_keeps_the_picture() {
    let white = |pixels: &[u8]| {
        pixels
            .chunks_exact(4)
            .filter(|p| p[..3].iter().all(|&v| v > 200))
            .count()
    };
    let displaced = draw(&film(
        r#"<Displace id="move" in={ref("draw")} map={ref("map")} x={8} y={8} />
      <Output id="out" in={ref("move")} />"#,
    ));
    assert!(white(&displaced) > 50);
    // the grade and the shader leave a white frame on nothing as it was, so what is drawn is the frame, moved the same;
    // the blur is wide enough to be one, and softens its edges
    for (name, adjustment, same) in [
        (
            "grade",
            r#"<Grade id="a" in={ref("draw")} saturation={0.5} />"#,
            true,
        ),
        (
            "blur",
            r#"<Blur id="a" in={ref("draw")} radius={1} />"#,
            false,
        ),
        (
            "shader",
            r#"<Shader id="a" in={ref("draw")} frag="uniform sampler2D uIn; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes); }" />"#,
            true,
        ),
    ] {
        let adjusted = draw(&film(&format!(
            r#"{adjustment}
      <Displace id="move" in={{ref("a")}} map={{ref("map")}} x={{8}} y={{8}} />
      <Output id="out" in={{ref("move")}} />"#
        )));
        assert!(white(&adjusted) > 50, "{name}: the frame is drawn");
        let most = adjusted
            .iter()
            .zip(&displaced)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        if same {
            assert!(most <= 2, "{name}: differs by {most}");
        } else {
            assert!(most > 2, "{name}: changes the picture");
        }
    }
}
