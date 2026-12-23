use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{FaceInfo, Painter, protocol};

const W: usize = 480;
const H: usize = 96;

/// The first and last columns a white word lights, drawn with `attrs` at x = 240.
fn columns(attrs: &str) -> (usize, usize) {
    lit(&text(attrs))
}

/// The word drawn with `attrs` at x = 240.
fn text(attrs: &str) -> String {
    format!(
        r##"<Text id="t" x={{240}} y={{48}} text="Wide words" font="Fixture Face" size={{40}} color="#fff" {attrs} />"##
    )
}

/// The first and last columns `body` lights in white.
fn lit(body: &str) -> (usize, usize) {
    let src = format!(
        r##"export default (
  <Composition id="c" width={{{W}}} height={{{H}}} fps={{30}} duration={{1}} background="#000">
    {body}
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

/// An `<Outline>` of such a text is its glyphs where the text draws them: by the edge its align names too.
#[test]
fn an_outline_of_a_text_without_a_width_stands_where_the_text_does() {
    for align in ["left", "right", "center"] {
        let attrs = format!(r#"align="{align}""#);
        let drawn = columns(&attrs);
        let outlined = lit(&format!(
            r##"<Outline id="o" fill="#fff">{}</Outline>"##,
            text(&attrs)
        ));
        assert!(
            outlined.0.abs_diff(drawn.0) <= 2 && outlined.1.abs_diff(drawn.1) <= 2,
            "{align}: outline {outlined:?}, text {drawn:?}"
        );
    }
}

/// A text split into units in a `<Row>` takes the room its box takes where its align stands it, as the text alone
/// does: the units are drawn where the text would be.
#[test]
fn units_of_a_text_without_a_width_in_a_row_stand_where_the_text_does() {
    for align in ["left", "right"] {
        let word = format!(
            r##"<Text id="w" text="Wide words" font="Fixture Face" size={{40}} color="#fff" align="{align}" />"##
        );
        let row = |inner: &str| {
            lit(&format!(
                r##"<Row id="r" x={{240}} y={{48}} gap={{0}}><Rect id="pad" w={{60}} h={{10}} fill="#000" />{inner}</Row>"##
            ))
        };
        let alone = row(&word);
        let split = row(&format!(
            r##"<Units id="u" split="chars">{word}<Text id="unit" /></Units>"##
        ));
        assert!(
            split.0.abs_diff(alone.0) <= 2 && split.1.abs_diff(alone.1) <= 2,
            "{align}: units {split:?}, text {alone:?}"
        );
    }
}

/// `anchorX="50%"` stands a text by its own middle whatever its `align`, which goes on laying its lines out: each copy
/// of a `<Repeat>` and each text of one id by its own size.
#[test]
fn a_share_of_the_width_anchors_each_text_by_its_own_size() {
    let word = |attrs: &str| {
        format!(
            r##"<Text id="t" x={{240}} y={{48}} text="Wide words" font="Fixture Face" color="#fff" {attrs} />"##
        )
    };
    for align in ["left", "right"] {
        for size in [14, 24, 40] {
            assert_eq!(
                lit(&word(&format!(
                    r#"size={{{size}}} align="{align}" anchorX="50%""#
                ))),
                lit(&word(&format!("size={{{size}}}"))),
                "{align}, {size}px"
            );
        }
        // each copy by its own width, not one looked up by the id they share
        let copies = |attrs: &str| {
            lit(&format!(
                r##"<Repeat id="r" count={{3}} gapY={{0}}>{}</Repeat>"##,
                word(&format!("size={{(t, p) => 40 - 10 * p.i}} {attrs}"))
            ))
        };
        assert_eq!(
            copies(&format!(r#"align="{align}" anchorX="50%""#)),
            copies("")
        );
    }
    assert_eq!(columns(r#"anchorX="0%""#), columns(r#"align="left""#));
    // it wins over a width's own middle too
    assert_eq!(
        columns(r#"w={200} align="left" anchorX="0%""#),
        columns(r#"w={200} align="left" anchorX={0}"#)
    );
}

/// A share of the width is a text's: another element's anchor is px, and is told so.
#[test]
fn a_share_is_refused_where_it_would_do_nothing() {
    let codes = |body: &str| {
        let src = format!(
            r##"export default (<Composition id="c" width={{64}} height={{64}} fps={{30}} duration={{1}}>{body}</Composition>);"##
        );
        let out = compile(&src);
        out.diagnostics.iter().map(|d| d.code).collect::<Vec<_>>()
    };
    assert!(codes(r#"<Rect id="r" w={10} h={10} anchorX="50%" />"#).contains(&"wrong-type"));
    assert!(codes(r#"<Text id="t" text="a" anchorX="wide%" />"#).contains(&"wrong-type"));
    assert!(codes(r#"<Text id="t" text="a" anchorX="50%" />"#).is_empty());
}
