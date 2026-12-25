//! Card shadows use the box's own coordinates and leave layout and the layer clip intact.
use moga_gpu::format::{Output, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

#[path = "../format/src/format/testing.rs"]
mod testing;

/// The film, whose `<Part>`s are files of their own.
fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

fn film(body: &str) -> String {
    format!(
        r#"<Composition id="cards" width={{320}} height={{200}} fps={{30}} duration={{1}} background="transparent">{body}</Composition>"#
    )
}

#[test]
fn rejects_invalid_lengths_and_lists_at_box_shadow() {
    for value in [
        "",
        "red",
        "2px",
        "1 2 -4",
        "1 2 3 4 5",
        "0 NaN",
        "0 1e500",
        "0 1em",
        "0 0 red blue",
        "inset 0 0 inset",
        "0 0,",
    ] {
        let out = compile(&format!(
            "export default ({});",
            film(&format!(r#"<Rect id="card" boxShadow="{value}"/>"#))
        ));
        assert!(
            out.diagnostics
                .iter()
                .any(|d| d.code == "bad-box-shadow" && d.param.as_deref() == Some("boxShadow")),
            "{value}: {:?}",
            out.diagnostics
        );
    }
}

#[test]
fn shadows_follow_the_rounded_box_and_composite_before_opacity() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |body: &str| {
        let out = compile(&format!("export default ({});", film(body)));
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(0.0);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let pixel = |data: &[u8], x: usize, y: usize| -> [u8; 4] {
        let i = (y * 320 + x) * 4;
        data[i..i + 4].try_into().unwrap()
    };
    let cards = draw(
        r##"
      <Rect id="card" x={80} y={60} w={80} h={60} radius={16} fill="#fff" opacity={0.5}
        boxShadow="0 16px 0 4px rgba(255, 0, 0, 0.75), inset 0 6px 0 2px #0f0, 0 26px blue"/>
      <Rect id="glass" x={220} y={60} w={80} h={60} radiusTopLeft={20}
        boxShadow="0 12px 0 -4px #ff0, inset 0 0 0 4px red"/>
      <Rect id="edge" x={80} y={150} w={80} h={40} fill="#fff" stroke="#00f" strokeWidth={6}
        opacity={0.5} boxShadow="inset 0 10px red, 0 12px #0f0"/>
      <Rect id="collapsed" x={220} y={150} w={80} h={40} boxShadow="0 50px 0 -20px red, inset 0 0 0 30px lime"/>
    "##,
    );
    let at = |x, y| pixel(&cards, x, y);
    let half = |p: [u8; 4]| assert!(p[3].abs_diff(128) <= 1, "{p:?}");
    half(at(80, 60));
    half(at(80, 34));
    assert_eq!(at(80, 34)[0], 0);
    assert!(at(80, 38)[0] > 100);
    half(at(80, 100));
    assert!(at(80, 100)[0] > at(80, 100)[2]);
    assert!(at(80, 114)[2] > 100 && at(80, 114)[0] == 0);
    assert_eq!(at(80, 116)[3], 0);
    assert_eq!(at(36, 109)[3], 0);
    assert_eq!(at(220, 60)[3], 0);
    assert_eq!(at(181, 31)[3], 0);
    assert_eq!(at(258, 31), [255, 0, 0, 255]);
    assert_eq!(at(220, 97), [255, 255, 0, 255]);
    assert_eq!(at(220, 98)[3], 0);
    for y in [129, 135, 150, 180] {
        half(at(80, y));
    }
    assert!(at(80, 129)[2] > 100 && at(80, 135)[2] == 0);
    assert_eq!(at(220, 150), [0, 255, 0, 255]);
    assert_eq!(at(220, 190)[3], 0);

    // Local +x turns down. The enclosing layer must include the spread and soft tail.
    let rotated = draw(
        r##"<Part id="g" x={80} y={80} opacity={0.5} rotate={90}>
      <Rect id="r" w={40} h={60} fill="#fff" boxShadow="30px 0 12px 4px #000"/>
    </Part>"##,
    );
    let alpha = |y| pixel(&rotated, 80, y)[3];
    half(pixel(&rotated, 80, 112));
    assert!(alpha(130) > alpha(134) && alpha(134) > alpha(140) && alpha(140) > 0);
    assert_eq!(alpha(160), 0);

    // A clipped card keeps its own shadow. Its child's shadow stops at the parent's edge.
    for tag in ["Row", "Column"] {
        let row = draw(&format!(
            r##"
          <{tag} id="card" x={{100}} y={{80}} padding={{10}} clip={{true}} radius={{12}} fill="#fff"
            opacity={{0.5}} boxShadow="0 16px blue, inset 0 5px lime">
            <Rect id="child" w={{60}} h={{40}} fill="#fff" boxShadow="0 22px red"/>
          </{tag}>"##
        ));
        let at = |y| pixel(&row, 100, y);
        for y in [52, 80, 105, 120] {
            half(at(y));
        }
        assert_eq!(at(52)[0], 0);
        assert_eq!(at(105)[2], 0);
        assert!(at(120)[2] > 100 && at(120)[0] == 0);
        assert_eq!(at(126)[3], 0);
    }

    let plain = |attr: &str| {
        format!(
            r##"<Rect id="card" x={{100}} y={{80}} w={{90}} h={{60}} radius={{20}} fill="#fff" {attr}/>"##
        )
    };
    assert_eq!(draw(&plain("")), draw(&plain(r#"boxShadow="none""#)));
}
