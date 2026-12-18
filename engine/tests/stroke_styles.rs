//! TSX stroke styles are sampled independently of the paths shared between elements.
use moga_gpu::Painter;
use moga_gpu::format::{Comp, Severity, compile};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::protocol;
use moga_gpu::scene::Item;
use std::sync::Arc;

fn film(elements: &str) -> String {
    format!(
        r##"export default (
      <Composition id="strokes" width={{360}} height={{256}} fps={{30}} duration={{2}} background="#000">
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

#[test]
fn invalid_styles_point_to_the_attribute() {
    for attr in [
        r#"lineCap="flat""#,
        r#"lineJoin="sharp""#,
        "miterLimit={0.99}",
        "dash={-1}",
        r#"dash="4 2""#,
        "dash={[4,-2]}",
        r#"dash={[4,"2"]}"#,
        "dash={[1e400,2]}",
        "dash={[{at:0,value:[1,2]}]}",
        "dashOffset={1e400}",
    ] {
        let out = compile(&film(&format!(r#"<Path id="p" d="M0 0H80" {attr} />"#)));
        let name = attr.split_once('=').unwrap().0;
        assert!(
            out.diagnostics
                .iter()
                .any(|d| matches!(d.severity, Severity::Error)
                    && d.param.as_deref() == Some(name)
                    && d.code != "unknown-prop"),
            "{attr}: {:?}",
            out.diagnostics
        );
    }
}

#[test]
fn every_path_maker_takes_the_same_stroke_and_only_plain_rects_use_boxes() {
    for (kind, body) in [
        ("Rect", ""),
        ("Ellipse", ""),
        ("Polygon", ""),
        ("Star", ""),
        ("Path", ""),
        ("Trim", r#"<Rect id="a"/>"#),
        ("Outline", r#"<Text id="a" text="A"/>"#),
        ("Morph", r#"<Rect id="a"/><Ellipse id="b"/>"#),
        ("Union", r#"<Rect id="a"/><Ellipse id="b"/>"#),
        ("Intersect", r#"<Rect id="a"/><Ellipse id="b"/>"#),
        ("Subtract", r#"<Rect id="a"/><Ellipse id="b"/>"#),
        ("Xor", r#"<Rect id="a"/><Ellipse id="b"/>"#),
    ] {
        let d = if kind == "Path" { r#"d="M0 0H80""# } else { "" };
        let comp = checked(&format!(
            r##"
          <Rect id="plain" fill="#fff" />
          <{kind} id="s" {d} stroke="#fff" lineCap="square" lineJoin="miter" miterLimit={{3}}
            dash={{[7,3,2]}} dashOffset={{-2}}>{body}</{kind}>"##
        ));
        let frame = comp.frame(0.);
        assert!(matches!(frame.items[0], Item::Box { .. }));
        let Item::Geometry { style, .. } = &frame.items[1] else {
            panic!("{kind}")
        };
        assert_eq!(style.start_cap, kurbo::Cap::Square);
        assert_eq!(style.join, kurbo::Join::Miter);
        assert_eq!(style.miter_limit, 3.);
        assert_eq!(&style.dash_pattern[..], &[7., 3., 2., 7., 3., 2.]);
        assert_eq!(style.dash_offset, 22.);
    }
}

#[test]
fn a_dash_too_small_to_advance_reports_an_incomplete_frame() {
    let comp = checked(r##"<Path id="p" d="M0 0H80" stroke="#fff" dash={[1e-30,1e-30]} />"##);
    let (prims, _) = Painter::new(false).paint(&comp.frame(0.));
    assert!(prims.missing.iter().any(|m| m.contains("dashed stroke")));
}

#[test]
fn shared_paths_keep_their_own_caps_joins_patterns_and_animated_phases() {
    let comp = checked(
        r##"
      <Path id="round" x={20} y={20} points={[[0,0],[80,0]]} stroke="#fff" strokeWidth={16}/>
      <Path id="butt" x={140} y={20} points={[[0,0],[80,0]]} stroke="#fff" strokeWidth={16} lineCap="butt"/>
      <Path id="square" x={260} y={20} points={[[0,0],[80,0]]} stroke="#fff" strokeWidth={16} lineCap="square"/>
      <Polygon id="soft" x={60} y={92} sides={3} radius={32} stroke="#fff" strokeWidth={16}/>
      <Polygon id="sharp" x={180} y={92} sides={3} radius={32} stroke="#fff" strokeWidth={16} lineJoin="miter"/>
      <Polygon id="limited" x={300} y={92} sides={3} radius={32} stroke="#fff" strokeWidth={16} lineJoin="miter" miterLimit={1.5}/>
      <Rect id="d" x={60} y={160} w={80} h={40} stroke="#fff" strokeWidth={8} lineCap="butt" dash={[12,8]}/>
      <Rect id="moving" x={180} y={160} w={80} h={40} stroke="#fff" strokeWidth={8} lineCap="butt" dash={[12,8]} dashOffset={[{at:0,value:0},{at:1,value:20}]}/>
      <Rect id="short" x={300} y={160} w={80} h={40} stroke="#fff" strokeWidth={8} lineCap="butt" dash={[4,16]}/>
      <Path id="dots" d="M20 210 H100" stroke="#fff" strokeWidth={8} dash={[0,20]}/>
      <Path id="solid" d="M140 210 H220" stroke="#fff" strokeWidth={8} dash={[0,0]}/>
      <Path id="empty" d="M260 210 H340" stroke="#fff" strokeWidth={8} dash={[]}/>
      <Polygon id="bevel" x={180} y={244} sides={3} radius={16} stroke="#fff" strokeWidth={16} lineJoin="bevel"/>
    "##,
    );
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |n| {
        let frame = comp.frame(comp.time_of(n));
        let paths: Vec<_> = frame
            .items
            .iter()
            .filter_map(|item| match item {
                Item::Geometry { path, .. } => Some(path),
                _ => None,
            })
            .collect();
        for row in paths[..9].chunks_exact(3) {
            assert!(row.iter().all(|p| Arc::ptr_eq(p, row[0])));
        }
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let first = draw(0);
    let half = draw(15);
    assert_eq!(first, draw(30));
    let lit = |pixels: &[u8], x: usize, y: usize| pixels[(y * 360 + x) * 4] > 128;
    let row = |pixels: &[u8], x: usize, y: usize| [0, 120, 240].map(|dx| lit(pixels, x + dx, y));
    // The square extends to the corner, the round cap only along the centre line.
    assert_eq!(row(&first, 14, 20), [true, false, true]);
    assert_eq!(row(&first, 13, 13), [false, false, true]);
    // At a 60° tip the miter extends two half widths. A low limit cuts it back to a bevel.
    assert_eq!(row(&first, 60, 54), [true, true, false]);
    assert_eq!(row(&first, 60, 48), [false, true, false]);
    assert!(!lit(&first, 180, 222));
    assert_eq!(row(&first, 28, 140), [true, true, false]);
    assert_eq!(row(&half, 28, 140), [true, false, false]);
    assert_eq!(row(&half, 36, 140), [false, true, false]);
    assert_eq!(row(&first, 40, 210), [true, true, true]);
    assert_eq!(row(&first, 50, 210), [false, true, true]);
}
