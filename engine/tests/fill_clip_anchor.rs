//! Paint, selection and layout must agree on the local coordinates of a TSX element.
use moga_gpu::Painter;
use moga_gpu::format::{Comp, Output, Severity, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::protocol;

#[path = "../format/src/format/testing.rs"]
mod testing;

/// The film, whose `<Part>`s are files of their own.
fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

fn film(elements: &str) -> String {
    format!(
        r##"export default (
          <Composition id="film" width={{360}} height={{240}} fps={{30}} duration={{2}} background="#000">
            {elements}
          </Composition>
        );"##
    )
}

fn checked(elements: &str) -> Comp {
    let out = compile(&film(elements));
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn pixels(comp: &Comp, frames: &[i64]) -> Vec<Vec<u8>> {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    frames
        .iter()
        .map(|&n| {
            let frame = comp.frame(comp.time_of(n));
            pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
                .unwrap()
                .2
        })
        .collect()
}

fn lit(frame: &[u8], x: usize, y: usize) -> bool {
    frame[(y * 360 + x) * 4] > 128
}

fn near(actual: [f64; 2], expected: [f64; 2]) {
    assert!(
        (actual[0] - expected[0]).hypot(actual[1] - expected[1]) < 1e-6,
        "{actual:?} != {expected:?}"
    );
}

#[test]
fn reject_invalid_rules_and_mixed_units_even_across_axes() {
    for (tag, attrs, param) in [
        ("Path", r#"d="M0 0H5V5Z" fillRule="odd""#, "fillRule"),
        ("Group", "clip radius={-1}", "radius"),
        ("Rect", "anchorX={1e400}", "anchorX"),
        ("Row", "anchorX={0} originX={0}", "anchorX"),
        ("Column", "originX={0.25} anchorY={5}", "anchorY"),
    ] {
        let out = compile(&film(&format!(r#"<{tag} id="el" {attrs} />"#)));
        assert!(
            out.diagnostics
                .iter()
                .any(|d| matches!(d.severity, Severity::Error)
                    && d.param.as_deref() == Some(param)
                    && d.code != "unknown-prop"),
            "{attrs}: {:?}",
            out.diagnostics
        );
    }
}

#[test]
fn shared_contours_keep_their_fill_rule_and_stroke() {
    let d = "M0 0H100V100H0Z M20 20H80V80H20Z M40 40H60V60H40Z";
    let comp = checked(&format!(
        r##"
        <Path id="default" x={{10}} y={{10}} d="{d}" fill="#fff" stroke="#fff" strokeWidth={{4}} />
        <Path id="hole" x={{130}} y={{10}} d="{d}" fill="#fff" fillRule="evenodd" stroke="#fff" strokeWidth={{4}} />
        <Path id="solid" x={{250}} y={{10}} d="{d}" fill="#fff" fillRule="nonzero" stroke="#fff" strokeWidth={{4}} />
        <Path id="cancel" x={{10}} y={{130}} d="M0 0H100V100H0Z M0 0H100V100H0Z" fill="#fff" fillRule="evenodd" />
        <Path id="reverse" x={{130}} y={{130}} d="M0 0H100V100H0Z M20 20V80H80V20Z" fill="#fff" />
    "##
    ));
    let frame = &pixels(&comp, &[0])[0];
    for (x, solid) in [(10, true), (130, false), (250, true)] {
        assert!(lit(frame, x + 10, 60));
        assert!(lit(frame, x + 21, 60)); // the inner stroke remains
        assert_eq!(lit(frame, x + 30, 60), solid);
        assert!(lit(frame, x + 50, 60)); // the third contour fills again
        assert_eq!(
            !comp
                .hit(0., (x + 30) as f64, 60., &[], &[], None)
                .is_empty(),
            solid
        );
    }
    assert!(!lit(frame, 60, 180));
    assert!(!lit(frame, 180, 180));
}

#[test]
fn group_clip_matches_both_layouts_and_follows_its_transform() {
    let comp = checked(
        r##"
        <Part id="g" duration={1.1} x={10} y={10} w={100} h={80} clip radius={[{at:0,value:0},{at:1,value:100}]}>
          <Rect id="a" x={50} y={40} w={100} h={80} fill="#fff"/>
        </Part>
        <Row id="r" start={1.1} duration={0.1} x={60} y={50} w={100} h={80} clip radius={100}>
          <Rect id="b" w={100} h={80} fill="#fff"/>
        </Row>
        <Column id="c" start={1.2} x={60} y={50} w={100} h={80} clip radius={100}>
          <Rect id="d" w={100} h={80} fill="#fff"/>
        </Column>
        <Part id="turn" x={90} y={120} rotate={90} w={80} h={60} radius={25} clip>
          <Rect id="big" x={40} y={30} w={100} h={80} fill="#fff"/>
        </Part>
        <Part id="open" x={130} y={120} w={80} h={60} radius={25}>
          <Rect id="e" x={40} y={30} w={100} h={80} fill="#fff"/>
        </Part>
    "##,
    );
    // Compare the same screen coordinates so output dithering is identical.
    let frames = pixels(&comp, &[0, 30, 34, 38, 0]);
    assert!(frames[0] == frames[4]);
    assert!(frames[1] == frames[2]);
    assert!(frames[1] == frames[3]);
    for frame in &frames {
        assert!(!lit(frame, 88, 122));
        assert!(!lit(frame, 95, 160));
        assert!(lit(frame, 60, 160));
        assert!(lit(frame, 125, 122));
    }
    assert!(lit(&frames[0], 12, 12));
    assert!(!lit(&frames[1], 12, 12));
    assert!(lit(&frames[1], 60, 50));
    assert!(comp.hit(1., 12., 12., &[], &[], None).is_empty());
    assert!(comp.hit(1., 88., 122., &[], &[], None).is_empty());
    assert!(!comp.hit(1., 60., 160., &[], &[], None).is_empty());
}

#[test]
fn parent_and_group_transform_the_anchor_with_the_box_and_outline() {
    let comp = checked(
        r##"
        <Part id="g" x={120} y={60} rotate={90} scale={2} anchorX={10} anchorY={5}>
          <Rect id="flat" x={20} y={15} w={40} h={12} anchorX={0} anchorY={0} fill="#fff"/>
          <Rect id="line" x={20} y={35} w={40} h={12} anchorX={0} anchorY={0} fill="#fff" stroke="#fff"/>
        </Part>
        <Null id="rig" x={250} y={40} rotate={90} scale={2}/>
        <Path id="p" parent="rig" x={20} y={15} d="M10 5H50V17H10Z" fill="#fff" anchorX={0} anchorY={0}/>
        <Rect id="centre" x={320} y={120} w={40} h={12} rotate={90} scale={2} fill="#fff"/>
    "##,
    );
    let boxes = comp.boxes(0., &["g/flat", "g/line", "p", "centre", "g"], None);
    assert_eq!(boxes.len(), 5);
    for (id, corner) in [
        ("g/flat", [100., 80.]),
        ("g/line", [60., 80.]),
        ("p", [220., 80.]),
        ("centre", [332., 80.]),
    ] {
        let b = boxes.iter().find(|b| b.id == id).unwrap();
        near(b.quad[0], corner);
        near(b.quad[2], [corner[0] - 24., corner[1] + 80.]);
        near(
            [b.anchor_x, b.anchor_y],
            if id == "centre" { [20., 6.] } else { [0., 0.] },
        );
    }
    let g = boxes.iter().find(|b| b.id == "g").unwrap();
    near([g.anchor_x, g.anchor_y], [-10., -10.]);
    let frame = &pixels(&comp, &[0])[0];
    for x in [100, 60, 220, 332] {
        assert!(lit(frame, x - 12, 150));
        assert!(!lit(frame, x - 12, 70));
        assert!(!lit(frame, x + 5, 120));
    }
}

#[test]
fn layout_origins_keep_their_proportions_and_pixel_anchors_follow_keys() {
    for tag in ["Row", "Column"] {
        let comp = checked(&format!(
            r##"
          <{tag} id="layout" x={{100}} y={{100}} w={{80}} h={{40}} rotate={{90}} originX={{0.25}} originY={{0}}>
            <Rect id="item" w={{80}} h={{40}} fill="#fff"/>
          </{tag}>
          <{tag} id="pixel" x={{220}} y={{100}} w={{80}} h={{40}} rotate={{90}} anchorX={{[{{at:0,value:0}},{{at:1,value:40}}]}}>
            <Rect id="child" anchorX={{0}} anchorY={{0}} w={{80}} h={{40}} fill="#fff"/>
          </{tag}>
        "##
        ));
        for (time, anchor) in [(0., 0.), (0.5, 20.), (1., 40.)] {
            let boxes = comp.boxes(time, &["item", "child", "pixel"], None);
            let find = |id: &str| boxes.iter().find(|b| b.id == id).unwrap();
            near(find("item").quad[0], [80., 60.]);
            near(find("child").quad[0], [240., 100. - anchor]);
            near(
                [find("pixel").anchor_x, find("pixel").anchor_y],
                [anchor, 20.],
            );
        }
    }
}

#[test]
fn a_group_turns_in_perspective_around_its_local_anchor() {
    let comp = checked(
        r##"
        <Part id="card" x={100} y={90} anchorX={30} anchorY={20} rotateY={45} perspective={400}>
          <Rect id="face" x={30} y={20} w={100} h={60} anchorX={0} anchorY={0} fill="#fff" />
        </Part>
    "##,
    );
    let boxes = comp.boxes(0., &["card/face"], None);
    let q = boxes[0].quad;
    near(q[0], [100., 90.]);
    near(q[3], [100., 150.]);
    assert!(q[1][0] > 150. && q[1][0] < 170.);
    assert!(q[2][1] < 150.);
}

#[test]
fn partial_anchors_survive_path_operations_and_nonuniform_scale() {
    let comp = checked(
        r##"
      <Union id="pair" x={120} y={80} scaleX={-2} scaleY={3}>
        <Rect id="left" anchorX={0} w={20} h={10}/>
        <Rect id="right" x={20} anchorX={0} w={20} h={10}/>
      </Union>
    "##,
    );
    let boxes = comp.boxes(0., &["pair"], None);
    near(boxes[0].quad[0], [120., 65.]);
    near(boxes[0].quad[2], [40., 95.]);
}

#[test]
fn a_component_keeps_its_own_radius_and_anchor_inputs() {
    let component = r##"
      export const params = {
        radius: { type: "number", default: 10 },
        anchorX: { type: "number", default: 20 },
        anchorY: { type: "number", default: 30 },
      };
      export default () => (
        <Rect id="marker" x={anchorX} y={anchorY} w={radius*2} h={radius*2} fill="#fff" />
      );
    "##;
    let main = format!(
        "import Spot from './spot.tsx';\n{}",
        film(r#"<Spot id="spot" x={100} y={100} radius={15} anchorX={40} anchorY={60} />"#)
    );
    let out = compile_files("main.tsx", &|path| match path {
        "main.tsx" => Some(main.clone()),
        "spot.tsx" => Some(component.to_string()),
        _ => None,
    });
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    let boxes = out.comp.unwrap().boxes(0., &["spot"], None);
    near(boxes[0].quad[0], [125., 145.]);
    near(boxes[0].quad[2], [155., 175.]);
}

#[test]
fn a_guide_and_its_follower_use_the_same_local_anchor() {
    let comp = checked(
        r##"
        <Path id="route" x={60} y={40} anchorX={0} anchorY={0} d="M10 20H110" stroke="#fff"/>
        <Rect id="box" motionPath={ref("route")} motionProgress={0.5} w={8} h={8} fill="#fff"/>
        <Repeat id="grid" count={2} x={150} y={120} gap={40} anchorX={10} rotateEach={90}>
            <Rect id="card" w={20} h={20} fill="#fff"/>
        </Repeat>
        <Rect id="shadow" x={200} y={160} w={40} h={20} stroke="#fff" fill="#fff" anchorX={0} anchorY={0} boxShadow="0 20px white"/>
    "##,
    );
    let frame = &pixels(&comp, &[0])[0];
    assert!(lit(frame, 120, 120) && lit(frame, 160, 120));
    assert!(!lit(frame, 173, 120));
    assert!(lit(frame, 235, 175) && lit(frame, 235, 195));
    assert!(!lit(frame, 190, 175));
    assert!(lit(frame, 110, 42));
    assert!(!lit(frame, 120, 60));
}
