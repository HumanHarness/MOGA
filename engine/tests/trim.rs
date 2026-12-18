//! Directed trims are geometry shared by every consumer of a TSX path.
use kurbo::{BezPath, ParamCurve, PathEl, Point, Shape};
use moga_gpu::format::{Comp, compile, trim};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::scene::Item;
use moga_gpu::{Painter, protocol};

fn film(body: &str) -> String {
    format!(
        r##"export default (<Composition id="r" width={{320}} height={{200}} fps={{30}} duration={{2}} background="#000">{body}</Composition>);"##
    )
}

fn checked(body: &str) -> Comp {
    let out = compile(&film(body));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn paths(c: &Comp, t: f64) -> Vec<BezPath> {
    c.frame(t)
        .items
        .into_iter()
        .filter_map(|item| match item {
            Item::Geometry { path, .. } => Some((*path).clone()),
            _ => None,
        })
        .collect()
}

fn ends(p: &BezPath, a: (f64, f64), b: (f64, f64)) {
    let first = p.segments().next().unwrap().start();
    let last = p.segments().last().unwrap().end();
    assert!(first.distance(Point::from(a)) < 0.01, "{first:?} != {a:?}");
    assert!(last.distance(Point::from(b)) < 0.01, "{last:?} != {b:?}");
}

#[test]
fn reverse_follows_the_same_curves_backwards_and_keeps_contours_separate() {
    let p =
        BezPath::from_svg("M20 50 C20 300 40 300 340 200 Q360 300 400 50 M400 50 H600").unwrap();
    let forward = trim(&p, 0.2, 0.8);
    let back = trim(&p, 0.8, 0.2);
    assert_eq!(back.subpaths().count(), 2);
    let mut expected: Vec<_> = forward.segments().map(|s| s.reverse()).collect();
    expected.reverse();
    assert_eq!(back.segments().collect::<Vec<_>>(), expected);
    assert!(trim(&p, 0.3, 0.3).is_empty());
    let closed = BezPath::from_svg("M0 0 H100 V100 H0 Z").unwrap();
    let full = trim(&closed, 1., 0.);
    assert!(matches!(full.elements().last(), Some(PathEl::ClosePath)));
    assert_eq!(full.area(), -closed.area());
    ends(&trim(&closed, 0.875, 0.375), (0., 50.), (100., 50.));
}

#[test]
fn parameter_divides_segments_equally_then_uses_the_local_bezier_parameter() {
    let c = checked(
        r##"
        <Path id="length" d="M0 0 C0 0 0 0 160 0" trimEnd={0.5} stroke="#fff" />
        <Path id="param" d="M0 0 C0 0 0 0 160 0" trimEnd={0.5} trimBy="parameter" stroke="#fff" />
        <Path id="explicit" d="M0 0 C0 0 0 0 160 0" trimBy="length" trimEnd={0.5} stroke="#fff" />
        <Trim id="op" trimBy="parameter" start={0.75} end={0.25} stroke="#fff">
          <Path id="multi" d="M0 0 C0 0 0 0 160 0 H200"/>
        </Trim>
        <Trim id="each" trimBy="parameter" each start={0.5} end={0} stroke="#fff">
          <Path id="contours" d="M0 0 Q0 0 100 0 M120 0 H200"/>
        </Trim>
    "##,
    );
    let p = paths(&c, 0.);
    ends(&p[0], (0., 0.), (80., 0.));
    ends(&p[1], (0., 0.), (20., 0.));
    assert_eq!(p[0], p[2]);
    ends(&p[3], (180., 0.), (20., 0.));
    assert_eq!(p[4].subpaths().count(), 2);
    ends(&p[4], (25., 0.), (120., 0.));
    let bad = compile(&film(r#"<Ellipse id="bad" trimBy="angle" />"#));
    assert!(
        bad.errors() > 0
            && bad
                .diagnostics
                .iter()
                .any(|d| d.param.as_deref() == Some("trimBy"))
    );
}

#[test]
fn the_same_offset_turns_a_shape_or_trim_without_growing_it() {
    let c = checked(
        r##"
        <Ellipse id="normal" w={80} h={120} trimEnd={0.25} stroke="#fff" />
        <Ellipse id="shift" w={80} h={120} trimEnd={0.25} trimOffset={t => -0.25*t} stroke="#fff" />
        <Trim id="op" offset={0.75} end={0.25} stroke="#fff"><Ellipse id="ring" w={80} h={120}/></Trim>
        <Path id="back" d="M0 0 H200" trimStart={0.5} trimEnd={0} trimOffset={1.75} stroke="#fff" />
        <Trim id="empty" start={0.4} end={0.4} offset={0.8} stroke="#fff"><Path id="line" d="M0 0 H200" /></Trim>
    "##,
    );
    let p = paths(&c, 1.);
    ends(&p[0], (40., 0.), (0., 60.));
    ends(&p[1], (0., -60.), (40., 0.));
    assert_eq!(p[1], p[2]);
    assert_eq!(paths(&c, 0.)[1], p[0]);
    ends(&p[3], (50., 0.), (150., 0.));
    assert_eq!(p[3].subpaths().count(), 2);
    assert!(p[4].is_empty());
}

#[test]
fn reverse_stroke_pixels_match_an_explicitly_reversed_path() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |attrs: &str| {
        let frame = checked(&format!(r##"<Path id="p" {attrs} stroke="#fff" strokeWidth={{20}} lineCap="butt" lineJoin="bevel" dash={{[32,12]}} taper={{{{startLength:50,startWidth:0}}}} />"##)).frame(0.);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let back = draw(r#"d="M20 120 H120 V20" trimStart={0.75} trimEnd={0.25}"#);
    let expected = draw(r#"d="M120 70 V120 H70""#);
    assert!(back == expected);
    assert!(back != draw(r#"d="M70 120 H120 V70""#));
}

#[test]
fn a_line_in_depth_maps_shifted_segment_parameters_to_world_distance() {
    let c = checked(
        r##"
        <Camera id="cam" lens={1000} z={1000} />
        <Path id="line" points={[[0,0,0],[40,0,0],[240,0,0]]} stroke="#fff" strokeWidth={4}
              trimBy="parameter" trimStart={0.75} trimEnd={0.25} trimOffset={-0.25} />
    "##,
    );
    // The first of two segments is 40 px long, with a 2 px round cap at either end.
    let p = paths(&c, 0.);
    assert_eq!(p.len(), 1);
    assert!((p[0].bounding_box().width() - 44.).abs() < 0.01);
}
