//! Reuse the drawn Path for placement, including after a seek or a live edit (#1948).
use moga_gpu::format::{Comp, Severity, compile};
use moga_gpu::{
    Painter,
    gpu::{self, Renderer},
    protocol,
    scene::Item,
};

fn film(body: &str) -> String {
    format!(
        r#"<Composition id="film" width={{640}} height={{360}} fps={{30}} duration={{5}}>{body}</Composition>"#
    )
}

fn checked(body: &str) -> Comp {
    let out = compile(&format!("export default ({});", film(body)));
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn point(comp: &Comp, t: f64) -> [f64; 2] {
    ["x", "y"].map(|k| comp.value_at("box", k, t).unwrap().as_f64().unwrap())
}

#[test]
fn progress_uses_transformed_length_and_each_elements_own_clock() {
    let mut c = checked(
        r##"
        <Rect id="box" start={1} motionPath={ref("route")} motionProgress={[{at:0,value:0},{at:"60f",value:1,ease:"linear"}]} fill="#fff" />
        <Path id="route" parent="rig" x={t => t * 10} scaleX={2} d="M0 0 H100 V100" off={true} />
        <Null id="rig" x={400} y={10} rotate={90} />
        <Rect id="child" parent="box" x={8} fill="#fff" />
    "##,
    );
    assert_eq!(point(&c, 2.), [400., 180.]);
    assert_eq!(point(&c, 1.), [400., 20.]);
    assert_eq!(point(&c, 3.), [300., 240.]);
    let edit = c.tune("route", &[("scaleX", &1.into())]).unwrap();
    assert_eq!(point(&c, 2.), [400., 130.]);
    let frame = c.frame(2.);
    let Item::Box { place, .. } = frame.items.last().unwrap() else {
        panic!()
    };
    assert_eq!([place.x, place.y], [408., 130.]);
    c.untune(edit);
    assert_eq!(point(&c, 2.), [400., 180.]);
}

#[test]
fn layer_guide_can_be_undrawn_and_change_shape() {
    let c = checked(
        r##"
    <Layer id="layer">
      <Path id="route" d={[{at:0,value:"M10 10 H110"},{at:1,value:"M10 10 H310"}]} stroke="#fff" />
      <Rect id="box" motionPath={ref("route")} motionProgress={t => t} fill="#fff" />
      <Draw id="draw" in={[ref("box")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>"##,
    );
    assert_eq!(point(&c, 0.), [10., 10.]);
    assert_eq!(point(&c, 0.5), [110., 10.]);
    assert_eq!(point(&c, 2.), [310., 10.]);
    let frame = c.frame(0.5);
    assert!(
        frame
            .items
            .iter()
            .any(|item| matches!(item, Item::Box { .. }))
    );
    assert!(
        !frame
            .items
            .iter()
            .any(|item| matches!(item, Item::Geometry { .. }))
    );
}

#[test]
fn spring_ratio_stays_critical_and_overshoot_stops_at_the_end() {
    let c = checked(
        r##"
        <Path id="route" d="M0 0 H100" off={true} />
        <Rect id="box" motionPath={ref("route")} motionProgress={[{at:0,value:0},{at:1,value:1,spring:{stiffness:400,damping:1}}]} fill="#fff" />
        <Rect id="bounce" motionPath={ref("route")} motionProgress={[{at:0,value:0},{at:1,value:1,spring:{stiffness:400,damping:0.2}}]} fill="#fff" />
    "##,
    );
    assert!((point(&c, 0.1)[0] - 100. * (1. - 3. * (-2f64).exp())).abs() < 1e-8);
    assert!(
        c.value_at("bounce", "motionProgress", 0.15)
            .unwrap()
            .as_f64()
            .unwrap()
            > 1.
    );
    assert_eq!(c.value_at("bounce", "x", 0.15).unwrap(), 100.);
}

#[test]
fn invalid_placements_and_cycles_have_diagnostics() {
    for (body, code) in [
        (
            r#"<Rect id="box" motionProgress={0.5}/>"#,
            "missing-motion-path",
        ),
        (
            r#"<Rect id="box" motionPath={ref("bad")}/>"#,
            "unknown-motion-path",
        ),
        (
            r#"<Rect id="box" motionPath={ref("a")}/><Rect id="a"/>"#,
            "invalid-motion-path",
        ),
        (
            r#"<Path id="a" d="M0 0 H0"/><Rect id="box" motionPath={ref("a")}/>"#,
            "invalid-motion-path",
        ),
        (
            r#"<Path id="a" d="M0 0 H1" motionPath={ref("a")}/>"#,
            "motion-path-cycle",
        ),
        (
            r#"<Path id="a" d="M0 0 H1" motionPath={ref("b")}/><Path id="b" d="M0 0 H1" motionPath={ref("a")}/>"#,
            "motion-path-cycle",
        ),
        (
            r#"<Path id="a" d="M0 0 H1" parent="box"/><Rect id="box" motionPath={ref("a")}/>"#,
            "motion-path-cycle",
        ),
        (
            r#"<Path id="a" d="M0 0 H1" x={t=>positionOf("box").x}/><Rect id="box" motionPath={ref("a")}/>"#,
            "measure-cycle",
        ),
        (
            r#"<Path id="a" d="M0 0 H1"/><Rect id="box" position={[1,2]} motionPath={ref("a")}/>"#,
            "motion-path-conflict",
        ),
        (
            r#"<Path id="a" d="M0 0 H1"/><Rect id="box" x={2} motionPath={ref("a")}/>"#,
            "motion-path-conflict",
        ),
        (
            r#"<Path id="a" d="M0 0 H1"/><Rect id="box" motionProgress={1.1} motionPath={ref("a")}/>"#,
            "out-of-range",
        ),
        (
            r#"<Rect id="box" x={[{at:0,value:0},{at:1,value:1,spring:{stiffness:400,damping:40}}]}/>"#,
            "out-of-range",
        ),
    ] {
        let out = compile(&format!("export default ({});", film(body)));
        assert!(
            out.diagnostics
                .iter()
                .any(|d| d.code == code && matches!(d.severity, Severity::Error)),
            "{body}: {:?}",
            out.diagnostics
        );
    }
}

#[test]
fn quadratic_pixels_match_a_half_length_point_independent_of_seek_order() {
    let out = compile(include_str!("../fixture/source/motion-path.tsx"));
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    let comp = out.comp.unwrap();
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut renderer = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |n| {
        let frame = comp.frame(comp.time_of(n));
        pollster::block_on(protocol::read(&mut painter, &mut renderer, &frame, None))
            .unwrap()
            .2
    };
    let half = draw(30);
    let white = |p: &[u8], x: usize, y: usize| p[4 * (y * 640 + x)] > 240;
    assert!(white(&draw(0), 20, 180));
    assert!(white(&draw(60), 600, 180));
    assert!(white(&half, 300, 97));
    assert!(!white(&half, 215, 90)); // Bézier parameter 0.5
    assert!(!white(&half, 310, 180)); // halfway along the chord
    assert_eq!(half, draw(30));
}

#[test]
fn trim_and_pen_lifts_change_the_distance_without_adding_connectors() {
    let c = checked(
        r##"
      <Path id="route" d="M10 10 H110 M210 10 H310" trimStart={0.25} trimEnd={0.75} off={true}/>
      <Rect id="box" motionPath={ref("route")} motionProgress={t => t} fill="#fff"/>
    "##,
    );
    for (t, x) in [(0., 60.), (0.25, 85.), (0.75, 235.), (1., 260.)] {
        assert!((point(&c, t)[0] - x).abs() < 0.01);
    }
}

#[test]
fn every_component_instance_uses_its_own_guide() {
    let main = format!(
        "import Dot from './dot.tsx'; export default ({});",
        film(r#"<Dot id="one" left={10} /><Dot id="two" left={50} />"#)
    );
    let dot = r##"
      export const params = { left: { type: "number", default: 10 } };
      export default () => (
        <Group id="body">
          <Path id="route" x={left} d="M10 20 H40" off={true}/>
          <Rect id="box" motionPath={ref("route")} fill="#fff"/>
        </Group>
      );"##;
    let out = moga_gpu::format::compile_files("main.tsx", &|p| match p {
        "main.tsx" => Some(main.clone()),
        "dot.tsx" => Some(dot.to_owned()),
        _ => None,
    });
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    let c = out.comp.unwrap();
    for (id, x) in [("one/box", 20.), ("two/box", 60.)] {
        assert_eq!(c.value_at(id, "x", 0.).unwrap(), x);
    }
}

#[test]
fn camera_focus_follows_a_path_along_the_view_axis() {
    let comp = checked(
        r##"
        <Camera id="cam" lens={400} target={[300,0,0]} aperture={30} focusOn={ref("box")}/>
        <Path id="route" d="M0 0 H100 V100" off={true}/>
        <Rect id="box" motionPath={ref("route")} motionProgress={[{at:0,value:0},{at:2,value:1}]} fill="#fff"/>
    "##,
    );
    for (frame, x) in [(60, 100.), (0, 0.), (30, 100.), (15, 50.), (45, 100.)] {
        let distance = comp
            .value_at("cam", "focusDistance", comp.time_of(frame))
            .unwrap()
            .as_f64()
            .unwrap();
        // The view axis is (0.6, 0, -0.8). The second leg changes only y.
        assert!(
            (distance - (320. + 0.6 * x)).abs() < 1e-8,
            "frame {frame}: {distance}"
        );
    }
}
