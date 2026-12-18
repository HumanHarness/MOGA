use moga_gpu::format::{compile, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

fn film(blend: &str, body: &str) -> String {
    format!(
        r##"export default (<Composition id="film" width={{32}} height={{32}} background="#000" {blend}>{body}</Composition>);"##
    )
}

const WHITE: &str =
    r##"<Rect id="white" x={16} y={16} w={32} h={32} fill="#fff" opacity={0.5} />"##;
const SRGB: &str = r#"blend="srgb""#;
const LINEAR: &str = r#"blend="linear""#;

#[test]
fn composition_and_layer_blends_have_separate_vocabularies() {
    assert!(compile(&film(r#"blend="screen""#, WHITE)).errors() > 0);
    assert!(compile(&film("", r#"<Group id="g" blend="srgb" />"#)).errors() > 0);
    assert!(compile(&film("blend={t => t}", WHITE)).errors() > 0);
}

#[test]
fn the_composition_blends_its_contents_and_the_parent_blends_the_result() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    painter
        .add_font(
            include_bytes!("../fixture/source/fonts/fixture-face.woff2"),
            moga_gpu::FaceInfo {
                family: Some("Fixture Face"),
                ..Default::default()
            },
        )
        .unwrap();
    let mut draw = |main: String, child: String| {
        let out = compile_files("main.tsx", &|file| match file {
            "main.tsx" => Some(main.clone()),
            "child.tsx" => Some(child.clone()),
            _ => None,
        });
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(0.);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let direct = |blend| film(blend, WHITE);
    let nested = |blend, opacity| {
        format!(
            "import Child from \"./child.tsx\";\n{}",
            film(
                blend,
                &format!(r#"<Child id="child" opacity={{{opacity}}} />"#)
            )
        )
    };
    let linear = draw(direct(""), String::new());
    let srgb = draw(direct(SRGB), String::new());
    let grey = |pixels: &[u8], range: std::ops::RangeInclusive<u8>| {
        for pixel in pixels.chunks_exact(4) {
            assert!(
                pixel[..3].iter().all(|v| range.contains(v)) && pixel[3] == 255,
                "{pixel:?}, expected {range:?}"
            );
        }
    };
    grey(&linear, 187..=188);
    grey(&srgb, 127..=128);
    assert_eq!(draw(direct(LINEAR), String::new()), linear);
    assert_eq!(draw(nested(LINEAR, 1.), direct(SRGB)), srgb);
    assert_eq!(draw(nested(SRGB, 1.), direct("")), srgb);
    grey(&draw(nested(SRGB, 1.), direct(LINEAR)), 187..=188);
    grey(&draw(nested(LINEAR, 0.5), direct(SRGB)), 91..=93);
    grey(&draw(nested(SRGB, 0.5), direct(LINEAR)), 93..=95);

    let screen = WHITE
        .replace("opacity={0.5}", r#"blend="screen""#)
        .replace("#fff", "#808080");
    let pair = format!("{screen}{}", screen.replace("white", "second"));
    grey(&draw(film(SRGB, &pair), String::new()), 191..=193);

    // The parent can still recover a highlight brighter than white after an additive sRGB blend.
    let add = WHITE.replace("opacity={0.5}", r#"blend="add""#);
    let bright = film(SRGB, &add).replace("#000", "#fff");
    grey(&draw(nested(LINEAR, 0.125), bright), 205..=208);
    let negative = WHITE.replace("#fff", "color(srgb -0.5 -0.5 -0.5)");
    grey(
        &draw(film(SRGB, &negative).replace("#000", "#fff"), String::new()),
        63..=65,
    );

    // White glyphs over black should get exactly one coverage correction in either mode.
    let text = r##"<Text id="glyph" x={16} y={16} text="A" size={24} color="#fff" font="Fixture Face" />"##;
    let a = draw(film(LINEAR, text), String::new());
    let b = draw(film(SRGB, text), String::new());
    assert!(a.chunks_exact(4).any(|p| (60..200).contains(&p[0])));
    assert!(a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 1));

    let edge = WHITE
        .replace("opacity={0.5}", "")
        .replace("x={16}", "x={16.5}");
    let aa = draw(film(SRGB, &edge), String::new());
    grey(&aa[..4], 127..=128);

    let blur = r##"<Group id="soft" blur={2}><Rect id="black" x={16} y={16} w={32} h={32} fill="#000" /><Rect id="right" x={24} y={16} w={16} h={32} fill="#fff" /></Group>"##;
    let a = draw(film(LINEAR, blur), String::new());
    let b = draw(film(SRGB, blur), String::new());
    assert!(a.chunks_exact(4).any(|p| (100..200).contains(&p[0])));
    assert!(a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 1));
}

#[test]
fn layer_modes_read_the_backdrop_in_the_parent_space() {
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |src: String, time| {
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(time);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let check = |p: &[u8], expected: [u8; 4]| {
        assert!(
            p.iter().zip(expected).all(|(x, y)| x.abs_diff(y) <= 2),
            "{p:?} expected {expected:?}"
        );
    };
    // Each channel exercises a different branch of soft light, including its cubic below 1/4.
    let base = r##"<Rect id="base" x={16} y={16} w={32} h={32} fill="#2040c0"/>"##;
    let top = r##"<Rect id="source" x={16} y={16} w={32} h={32} fill="#c040c0"/>"##;
    for (mode, expected) in [
        ("multiply", [24, 16, 145, 255]),
        ("screen", [200, 112, 239, 255]),
        ("overlay", [48, 32, 224, 255]),
        ("softLight", [59, 40, 207, 255]),
    ] {
        let group = format!(r#"{base}<Group id="g" blend="{mode}">{top}</Group>"#);
        let single = format!(
            "{base}{}",
            top.replace("<Rect", &format!(r#"<Rect blend="{mode}""#))
        );
        let pixels = draw(film(SRGB, &group), 0.);
        check(&pixels[..4], expected);
        let anchored = group.replace("<Group", "<Group x={8} y={6} anchorX={8} anchorY={6}");
        assert_eq!(pixels, draw(film(SRGB, &anchored), 0.));
        assert_eq!(pixels, draw(film(SRGB, &single), 0.));
        assert_eq!(draw(film("", &group), 0.), draw(film(LINEAR, &group), 0.));
    }
    // Half opacity over a half-covered backdrop inside a cropped, masked group.
    let masked = r##"export default (<Composition id="f" width={320} height={64} blend="srgb">
      <Group id="outer" x={240} y={32} opacity={0.8}>
        <Rect id="under" w={48} h={48} fill="red" opacity={0.5}/>
        <Group id="mix" blend="overlay" opacity={0.5} mask="alpha">
          <Rect id="mask" w={16} h={16} fill="white"/>
          <Rect id="blue" w={48} h={48} fill="blue"/>
        </Group>
      </Group>
    </Composition>);"##;
    let pixels = draw(masked.into(), 0.);
    let at = |x: usize| &pixels[(32 * 320 + x) * 4..][..4];
    check(at(240), [102, 0, 51, 153]);
    check(at(220), [102, 0, 0, 102]);
    check(at(70), [0, 0, 0, 0]);

    for (space, mid) in [
        ("", [128, 0, 128, 255]),
        (r#",colorSpace:"oklab""#, [140, 83, 162, 255]),
        (r#",colorSpace:"lch""#, [245, 0, 134, 255]),
    ] {
        let body = format!(
            r#"<Rect id="key" x={{16}} y={{16}} w={{32}} h={{32}} fill={{[{{at:0,value:"red"}},{{at:1,value:"blue"{space}}}]}}/>"#
        );
        check(&draw(film("", &body), 0.5)[..4], mid);
    }
}
