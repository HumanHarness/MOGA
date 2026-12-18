//! Text colours and placement, from TSX to the glyphs sent to the GPU (#1935).
use kurbo::Shape;
use moga_gpu::format::{Comp, compile};
use moga_gpu::{FaceInfo, Op, Painter, color, scene::Item};

fn painter() -> Painter {
    let mut p = Painter::new(false);
    p.add_font(
        include_bytes!("../fixture/source/fonts/fixture-face.woff2"),
        FaceInfo {
            family: Some("Fixture Face"),
            ..Default::default()
        },
    )
    .unwrap();
    p
}

fn film(body: &str) -> Comp {
    let src = format!(
        r#"export default (<Composition id="c" width={{640}} height={{360}} duration={{2}} fps={{30}}>{body}</Composition>);"#
    );
    let out = compile(&src);
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    out.comp.unwrap()
}

#[test]
fn marks_follow_utf8_clusters_and_typed_preserves_the_single_mark() {
    let comp = film(
        r##"<Text id="t" text="é A  B A" x={200} y={100} font="Fixture Face" color="#fff"
        mark="B" markColor="#0f0" markLine={0} typed={t => 3 + 4*t}
        marks={[{text:"A",color:"#f00"},{text:"A",color:"#00f"},{text:"absent",color:"#000"}]} />"##,
    );
    let mut p = painter();
    let mut colors = |t| {
        let frame = comp.frame_lay(t, &mut p);
        let (draw, _) = p.paint(&frame);
        assert_eq!(p.no_glyph(), "");
        draw.ops
            .into_iter()
            .filter_map(|op| match op {
                Op::Path(g) if g.text => Some(g.fill_color),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    let expected = ["#fff", "#f00", "#0f0", "#00f"].map(|v| color(v).unwrap());
    assert_eq!(colors(0.0), expected[..2]);
    assert_eq!(colors(1.0), expected);
}

fn on_path(d: &str, args: &str) -> Comp {
    film(&format!(
        r##"<Layer id="words">
      <Path id="line" d={d} />
      <Text id="t" path={{ref("line")}} text="H" size={{28}} align="left" font="Fixture Face" {args} />
      <Outline id="o" in={{ref("t")}} fill="#f00" />
      <Draw id="draw" in={{[ref("t"),ref("o")]}} />
      <Output id="out" in={{ref("draw")}} />
    </Layer>"##
    ))
}

fn position(comp: &Comp, t: f64, p: &mut Painter) -> [f64; 2] {
    let frame = comp.frame_lay(t, p);
    let (draw, _) = p.paint(&frame);
    let glyph = draw
        .ops
        .iter()
        .find_map(|op| match op {
            Op::Path(g) if g.text => Some(g.bounds),
            _ => None,
        })
        .unwrap();
    let b = frame
        .items
        .iter()
        .find_map(|i| match i {
            Item::Geometry { path, .. } => Some(path.bounding_box()),
            _ => None,
        })
        .unwrap();
    let center = b.center();
    for (v, w) in [
        (center.x, glyph[0] + glyph[2]),
        (center.y, glyph[1] + glyph[3]),
    ] {
        assert!((v - w as f64 / 2.0).abs() < 1.0, "{glyph:?} vs {b:?}");
    }
    comp.with_lay(p, |measure| {
        let boxes = comp.boxes(t, &["words"], Some(measure));
        assert_eq!(boxes.len(), 1);
        assert!((boxes[0].w - b.width()).abs() < 0.01, "{boxes:?} vs {b:?}");
        assert!((boxes[0].h - b.height()).abs() < 0.01);
        assert!(
            !comp
                .hit(t, center.x, center.y, &[], &[], Some(measure))
                .is_empty()
        );
    });
    [center.x, center.y]
}

#[test]
fn the_path_doubles_while_only_the_fraction_moves() {
    let d = r#"{[{at:0,value:"M20 180 L220 180"},{at:1,value:"M20 180 L420 180"}]}"#;
    let fixed = on_path(d, r#"pathOffset="50px""#);
    let share = on_path(d, "pathOffset={0.25}");
    let mut p = painter();
    let [x, y] = position(&fixed, 0.0, &mut p);
    assert!((70.0..90.0).contains(&x));
    assert_eq!(position(&share, 0.0, &mut p), [x, y]);
    assert_eq!(position(&fixed, 1.0, &mut p), [x, y]);
    let [end, _] = position(&share, 1.0, &mut p);
    assert!((end - x - 50.0).abs() < 0.01);
}

#[test]
fn a_shift_follows_the_normal_even_with_a_cached_outline() {
    let mut p = painter();
    for (d, dx, dy) in [
        (r#""M40 80 L240 80""#, 0.0, 8.0),
        (r#""M40 80 L40 280""#, -8.0, 0.0),
        (r#""M40 80 L200 200""#, -4.8, 6.4),
    ] {
        let comp = on_path(d, r#"pathOffset="50px" baselineShift={t => t * 8}"#);
        let [x, y] = position(&comp, 0.0, &mut p);
        let [u, v] = position(&comp, 1.0, &mut p);
        assert!((u - x - dx).abs() < 0.01 && (v - y - dy).abs() < 0.01);
        assert_eq!(position(&comp, 0.0, &mut p), [x, y]);
    }
}

#[test]
fn rejects_malformed_marks_and_distances() {
    for attr in [
        r#"marks={[{text:"red"}]}"#,
        r#"marks={[{text:"A",color:"bogus"}]}"#,
        r#"pathOffset="NaNpx""#,
    ] {
        let src = format!(
            r#"export default (<Composition id="c" width={{640}} height={{360}}><Text id="t" text="A" {attr} /></Composition>);"#
        );
        assert!(compile(&src).errors() > 0, "{attr}");
    }
}

#[test]
fn units_move_across_the_path_without_sliding_along_it() {
    let comp = film(
        r##"<Layer id="words">
      <Path id="line" d={[{at:0,value:"M100 20 L100 120"},{at:1,value:"M100 20 L100 220"}]} />
      <Text id="t" path={ref("line")} text="A" size={28} font="Fixture Face" pathOffset="50px" baselineShift={t => -8 * t} />
      <Text id="letter" />
      <Units id="u" of={ref("t")} split="chars" in={[ref("letter")]} />
      <Draw id="draw" in={[ref("u")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>"##,
    );
    let mut p = painter();
    let mut unit = |t| {
        let frame = comp.frame_lay(t, &mut p);
        frame
            .items
            .iter()
            .find_map(|item| match item {
                Item::Push { matrix, .. } if matrix[1] > 0.99 => Some([matrix[4], matrix[5]]),
                _ => None,
            })
            .unwrap()
    };
    let [x, y] = unit(0.0);
    let [u, v] = unit(1.0);
    assert!((y - 70.0).abs() < 0.01 && (v - y).abs() < 0.01 && (u - x - 8.0).abs() < 0.01);
}

#[test]
fn explicit_defaults_keep_the_same_painted_glyphs() {
    let d = r#""M40 80 Q100 20 240 80""#;
    let mut p = painter();
    let mut paint = |args| {
        let comp = on_path(d, args);
        let frame = comp.frame_lay(0.0, &mut p);
        p.paint(&frame).0.segments
    };
    let plain = paint("");
    assert!(!plain.is_empty());
    assert_eq!(plain, paint("marks={[]} pathOffset={0} baselineShift={0}"));
}
