use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{FaceInfo, Painter, protocol};

const ROW: &str = r##"export default (
  <Composition id="words" width={480} height={96} fps={30} duration={3} background="#000">
    <Row id="row" x={240} y={48} w={480}>
      <Text id="a" text="one" font="Fixture Face" size={48} color="#f00" />
      <Text id="b" text="middle" font="Fixture Face" size={48} color="#0f0" lineHeight={0.6} REVEAL />
      <Text id="c" text="two" font="Fixture Face" size={48} color="#00f" />
    </Row>
  </Composition>
);"##;

#[test]
fn text_reveal_reserves_the_visible_fraction_even_without_a_painter() {
    let next = |attr: &str, t| {
        let out = compile(&ROW.replace("REVEAL", attr));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        out.comp.unwrap().boxes(t, &["c"], None)[0].quad[0][0]
    };
    let start = next("w={0}", 0.);
    let end = next("", 0.);
    assert!(end > start);
    assert!((next("w={80}", 0.) - start - 80.).abs() < 1e-6);
    for t in [0., 0.25, 0.5, 0.75, 1., 1.25] {
        let x = next("w={17} reveal={(t) => t}", t);
        assert!((x - (start + (end - start) * t.min(1.))).abs() < 1e-6);
    }
    for attr in ["reveal={-0.1}", "reveal={1.1}"] {
        assert!(
            compile(&ROW.replace("REVEAL", attr))
                .diagnostics
                .iter()
                .any(|d| d.code == "out-of-range")
        );
    }
}

#[test]
fn a_word_opens_from_the_left_without_painting_over_its_neighbours() {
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
    let mut draw = |src: &str, n| {
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let frame = comp.frame_lay(comp.time_of(n), &mut painter);
        let (_, _, pixels) =
            pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None)).unwrap();
        assert!(painter.no_glyph().is_empty());
        pixels
    };
    let animated = ROW.replace(
        "REVEAL",
        r#"reveal={[{at: 0, value: 0, ease: "linear"}, {at: 2, value: 1}]}"#,
    );
    let pair = ROW
        .lines()
        .filter(|l| !l.contains("REVEAL"))
        .collect::<Vec<_>>()
        .join("\n");
    let empty = draw(&pair, 0);
    let full = draw(&ROW.replace("REVEAL", ""), 0);
    assert!(draw(&animated, 0) == empty);
    assert!(draw(&animated, 60) == full);
    // w alone still reserves a box without hiding any glyphs.
    let zero_width = draw(&ROW.replace("REVEAL", "w={0}"), 0);
    assert!(zero_width.chunks_exact(4).any(|p| p[1] > 128));

    let left = |pixels: &[u8], channel: usize| {
        pixels
            .chunks_exact(4)
            .enumerate()
            .filter(|(_, p)| p[channel] > 128)
            .map(|(i, _)| i % 480)
            .min()
            .unwrap()
    };
    let start = left(&empty, 2);
    let end = left(&full, 2);
    assert!(end > start);
    for n in [15, 30, 45] {
        let frame = draw(&animated, n);
        let next = left(&frame, 2);
        let expected = start as f64 + (end - start) as f64 * n as f64 / 60.;
        assert!((next as f64 - expected).abs() <= 1., "frame {n}, x={next}");
        assert_eq!(left(&frame, 1), left(&full, 1));
        for (i, (p, natural)) in frame.chunks_exact(4).zip(full.chunks_exact(4)).enumerate() {
            let x = i % 480;
            assert_eq!(p[0], natural[0]);
            if x >= next {
                assert_eq!(p[1], 0, "frame {n}, x={x}");
            }
            // The visible prefix stays at full size, including ink above the short line box.
            if x < (start + next) / 2 && natural[1] == 255 {
                assert_eq!(p[1], 255, "frame {n}, x={x}");
            }
        }
    }
}
