use moga_format::format::{Output, compile};

fn film(child: &str) -> Output {
    compile(&format!(
        r#"export default <Composition id="r" fps={{30}} duration={{3}}>{child}</Composition>;"#
    ))
}

#[test]
fn suggest_effects_particles_text_and_layer_wiring() {
    for tag in [
        "Grade",
        "Blur",
        "Glow",
        "Displace",
        "Shadow",
        "Emitter",
        "Solver",
        "Instances",
        "Units",
        "Outline",
        "Trim",
        "Draw",
        "Output",
    ] {
        let typo = if tag == "Grade" {
            "Graed".to_owned()
        } else {
            format!("{tag}x")
        };
        let out = film(&format!(r#"<Layer id="l"><{typo} id="x" /></Layer>"#));
        let d = out
            .diagnostics
            .iter()
            .find(|d| d.code == "unknown-element")
            .unwrap();
        assert_eq!(d.suggestion, Some(format!("did you mean <{tag}>?")));
    }
    let out = compile(include_str!("../../fixture/source/layers.tsx"));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
}

#[test]
fn every_key_kind_names_an_unknown_field_at_its_source() {
    for (tag, name, value) in [
        ("Rect", "x", "20"),
        ("Rect", "position", "[20,50]"),
        ("Rect", "fill", "'#abc'"),
        ("Text", "text", "'hello'"),
        ("Path", "d", "'M0 0 L10 10'"),
    ] {
        let source = |extra: &str| {
            format!(r#"<{tag} id="a" {name}={{[{{at:"1f",value:{value},ease:"hold"{extra}}}]}} />"#)
        };
        let valid = film(&source(""));
        assert_eq!(valid.errors(), 0, "{tag} {name}: {:?}", valid.diagnostics);
        let quoted = source("")
            .replace("at:", r#""at":"#)
            .replace("value:", r#""value":"#);
        assert_eq!(film(&quoted).errors(), 0, "{quoted}");
        let invalid = film(&source(",eas:1"));
        let d = invalid
            .diagnostics
            .iter()
            .find(|d| d.code == "unknown-prop")
            .unwrap();
        assert_eq!(d.param.as_deref(), Some(name));
        assert_eq!(d.element.as_deref(), Some("a"));
        assert!(d.message.contains("`eas`"));
        assert_eq!(d.suggestion.as_deref(), Some("did you mean `ease`?"));
        for extra in [",...other", ",[field]:1"] {
            assert!(film(&source(extra)).errors() > 0, "{tag} {name} {extra}");
        }
    }
}

#[test]
fn spatial_tangents_are_distinct_from_bezier_timing_handles() {
    let source = r#"<Rect id="box" position={[{at:0,value:[20,50],out:[40,0]},{at:1,value:[120,90],in:[-40,0]}]} />"#;
    let out = film(source);
    for side in ["out", "in"] {
        assert!(
            out.diagnostics
                .iter()
                .any(|d| d.param.as_deref() == Some("position")
                    && d.suggestion
                        .as_deref()
                        .is_some_and(|s| s.contains(&format!("path.{side}")))),
            "{:?}",
            out.diagnostics
        );
    }
    let spatial = source
        .replace("out:[40,0]", "path:{out:[40,0]}")
        .replace("in:[-40,0]", "path:{in:[-40,0]}");
    let timing = source
        .replace("40,0", "0.2,0")
        .replace("at:1", r#"at:1,ease:"bezier""#);
    for valid in [
        spatial.as_str(),
        timing.as_str(),
        r#"<Rect id="r" x={[{at:0,value:0,out:[0.2,0]},{at:1,value:50,in:[-0.2,0],ease:"bezier"}]} />"#,
    ] {
        let out = film(valid);
        assert_eq!(out.errors(), 0, "{valid}: {:?}", out.diagnostics);
    }
    for bad in ["otu:[40,0]", "...other"] {
        assert!(film(&spatial.replace("out:[40,0]", bad)).errors() > 0);
    }
}

#[test]
fn key_diagnostics_keep_loop_options_and_colour_spaces_distinct() {
    let src = r#"<Rect id="r" x={{keys:[{at:"0f",value:0},{at:"5f",value:100}],loop:"cycle"}}
        fill={[{at:"0f",value:"red"},{at:"5f",value:"blue",colorSpace:"oklab"}]} />"#;
    let out = film(src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let typo = film(&src.replace("colorSpace", "colorSpce"));
    assert!(typo.diagnostics.iter().any(|d| {
        d.code == "unknown-prop"
            && d.param.as_deref() == Some("fill")
            && d.suggestion.as_deref() == Some("did you mean `colorSpace`?")
    }));
    let misplaced = film(&src.replace("value:100", "value:100,loop:'cycle'"));
    assert!(misplaced.diagnostics.iter().any(|d| {
        d.code == "unknown-prop" && d.param.as_deref() == Some("x") && d.message.contains("`loop`")
    }));
}

#[test]
fn a_display_name_is_any_text_on_a_track_a_layer_a_group_and_a_clip() {
    let layers = film(
        r#"<Group id="g" displayName="片头 字幕"><Rect id="a" displayName="Opening title" w={10} h={10} /></Group>"#,
    );
    assert_eq!(layers.diagnostics.len(), 0, "{:?}", layers.diagnostics);
    let tracks = compile(
        r#"export default <Composition id="r" fps={30} duration={3} timeline="tracks"><Track id="v1" displayName="主片"><Rect id="a" displayName="镜头 1" duration={3} w={10} h={10} /></Track></Composition>;"#,
    );
    assert_eq!(tracks.diagnostics.len(), 0, "{:?}", tracks.diagnostics);
}
