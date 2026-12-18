use moga_gpu::{fonts, format, protocol::Session};
use std::path::Path;

#[test]
fn a_project_colour_face_reports_only_the_glyphs_it_cannot_draw() {
    for (file, format) in [
        ("noto-color-emoji-subset.ttf", None),
        ("cbdt.ttf", Some("CBDT")),
        ("svg.ttf", Some("OpenType-SVG")),
    ] {
        let dir = std::env::temp_dir().join(format!("moga-glyph-{}-{file}", std::process::id()));
        let fonts = dir.join("fonts");
        std::fs::create_dir_all(&fonts).unwrap();
        std::fs::copy(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("fixture/fonts")
                .join(file),
            fonts.join(file),
        )
        .unwrap();
        std::fs::write(
            fonts.join("fonts.css"),
            format!("@font-face {{ font-family: 'Fixture Emoji'; src: url('{file}'); }}"),
        )
        .unwrap();
        let mut session = Session::new(false);
        assert_eq!(
            fonts::add_used(&mut session.painter, &fonts::project_faces(&dir), "😀 ").unwrap(),
            1
        );
        std::fs::remove_dir_all(dir).unwrap();
        let comp = format::compile(r#"export default (
            <Composition id="c" width={400} height={200} duration={2}>
              <Text id="emoji" x={200} y={100} size={60} text="😀 😀" font="Fixture Emoji" duration={1}/>
            </Composition>);"#).comp.unwrap();
        for time in [0., 1.5, 0.] {
            let (prims, tally) = session.painter.paint(&comp.frame(time));
            let drawn = session.drawn(tally);
            let pixels = session.read_back(400, 200);
            assert!(drawn.get("noGlyph").is_none());
            assert_eq!(drawn["unsupportedGlyphs"], pixels["unsupportedGlyphs"]);
            if let Some(name) = format.filter(|_| time < 1.) {
                assert_eq!(prims.missing.len(), 1);
                assert!(prims.missing[0].contains(name), "{:?}", prims.missing);
                assert_eq!(drawn["unsupportedGlyphs"], serde_json::json!(prims.missing));
            } else {
                assert!(prims.missing.is_empty());
                assert!(drawn.get("unsupportedGlyphs").is_none());
                if time < 1. {
                    assert!(!prims.segments.is_empty());
                }
            }
        }
    }
}
