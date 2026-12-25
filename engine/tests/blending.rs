use moga_gpu::format::{Output, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

#[path = "../format/src/format/testing.rs"]
mod testing;

/// The film, whose `<Part>`s are files of their own.
fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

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
    assert!(compile(&film("", r#"<Rect id="g" blend="srgb" />"#)).errors() > 0);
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
        let files = testing::expand([("main.tsx", &*main), ("child.tsx", &*child)]);
        let out = compile_files("main.tsx", &|file| files.get(file).cloned());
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

    let blur = r##"<Part id="soft" blur={2}><Rect id="black" x={16} y={16} w={32} h={32} fill="#000" /><Rect id="right" x={24} y={16} w={16} h={32} fill="#fff" /></Part>"##;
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
        let group = format!(r#"{base}<Part id="g" blend="{mode}">{top}</Part>"#);
        let single = format!(
            "{base}{}",
            top.replace("<Rect", &format!(r#"<Rect blend="{mode}""#))
        );
        let pixels = draw(film(SRGB, &group), 0.);
        check(&pixels[..4], expected);
        let anchored = group.replace("<Part", "<Part x={8} y={6} anchorX={8} anchorY={6}");
        assert_eq!(pixels, draw(film(SRGB, &anchored), 0.));
        assert_eq!(pixels, draw(film(SRGB, &single), 0.));
        assert_eq!(draw(film("", &group), 0.), draw(film(LINEAR, &group), 0.));
    }
    // Half opacity over a half-covered backdrop inside a cropped, masked group.
    let masked = r##"export default (<Composition id="f" width={320} height={64} blend="srgb">
      <Part id="outer" x={240} y={32} opacity={0.8}>
        <Rect id="under" w={48} h={48} fill="red" opacity={0.5}/>
        <Rect id="mask" w={16} h={16} fill="white" off/>
        <Rect id="blue" w={48} h={48} fill="blue" blend="overlay" opacity={0.5} matte={ref("mask")}/>
      </Part>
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

/// The W3C reference of each mode that reads its backdrop, on straight colours in 0..1.
fn reference(mode: &str, b: [f64; 3], s: [f64; 3]) -> [f64; 3] {
    let lum = |c: [f64; 3]| 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    let clip = |c: [f64; 3]| {
        let y = lum(c);
        let (n, x) = (
            c.iter().cloned().fold(1e9, f64::min),
            c.iter().cloned().fold(-1e9, f64::max),
        );
        c.map(|v| {
            let mut v = v;
            if n < 0. {
                v = y + (v - y) * y / (y - n);
            }
            if x > 1. {
                v = y + (v - y) * (1. - y) / (x - y);
            }
            v
        })
    };
    let set_lum = |c: [f64; 3], y: f64| {
        let d = y - lum(c);
        clip(c.map(|v| v + d))
    };
    let sat = |c: [f64; 3]| {
        c.iter().cloned().fold(-1e9, f64::max) - c.iter().cloned().fold(1e9, f64::min)
    };
    let set_sat = |c: [f64; 3], s: f64| {
        let (n, x) = (
            c.iter().cloned().fold(1e9, f64::min),
            c.iter().cloned().fold(-1e9, f64::max),
        );
        if x <= n {
            [0.; 3]
        } else {
            c.map(|v| (v - n) * s / (x - n))
        }
    };
    let each = |f: fn(f64, f64) -> f64| [f(b[0], s[0]), f(b[1], s[1]), f(b[2], s[2])];
    match mode {
        "difference" => each(|b, s| (b - s).abs()),
        "exclusion" => each(|b, s| b + s - 2. * b * s),
        "darken" => each(f64::min),
        "lighten" => each(f64::max),
        "colorDodge" => each(|b, s| {
            if b <= 0. {
                0.
            } else if s >= 1. {
                1.
            } else {
                (b / (1. - s)).min(1.)
            }
        }),
        "colorBurn" => each(|b, s| {
            if b >= 1. {
                1.
            } else if s <= 0. {
                0.
            } else {
                1. - ((1. - b) / s).min(1.)
            }
        }),
        "hardLight" => each(|b, s| {
            if s <= 0.5 {
                2. * b * s
            } else {
                1. - 2. * (1. - b) * (1. - s)
            }
        }),
        "subtract" => each(|b, s| (b - s).max(0.)),
        "divide" => each(|b, s| {
            if s <= 0. {
                if b <= 0. { 0. } else { 1. }
            } else {
                b / s
            }
        }),
        "hue" => set_lum(set_sat(s, sat(b)), lum(b)),
        "saturation" => set_lum(set_sat(b, sat(s)), lum(b)),
        "color" => set_lum(s, lum(b)),
        "luminosity" => set_lum(b, lum(s)),
        _ => unreachable!(),
    }
}

/// Every mode past the four fixed-function ones and overlay and soft light reads its backdrop as the W3C defines it,
/// in sRGB here so the reference is the arithmetic on the written colours.
#[test]
fn the_compositing_modes_match_their_reference() {
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let (b, s) = ([0x99, 0x4d, 0x33], [0x40, 0x80, 0xc0]);
    let hex = |c: [u8; 3]| format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]);
    for mode in [
        "difference",
        "exclusion",
        "darken",
        "lighten",
        "colorDodge",
        "colorBurn",
        "hardLight",
        "subtract",
        "divide",
        "hue",
        "saturation",
        "color",
        "luminosity",
    ] {
        let body = format!(
            r#"<Rect id="base" x={{16}} y={{16}} w={{32}} h={{32}} fill="{}"/><Part id="g" blend="{mode}"><Rect id="top" x={{16}} y={{16}} w={{32}} h={{32}} fill="{}"/></Part>"#,
            hex(b),
            hex(s)
        );
        let out = compile(&film(SRGB, &body));
        assert_eq!(out.errors(), 0, "{mode}: {:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(0.);
        let pixels = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2;
        let want = reference(mode, b.map(|v| v as f64 / 255.), s.map(|v| v as f64 / 255.))
            .map(|v| (v.clamp(0., 1.) * 255.).round() as u8);
        assert!(
            pixels[..3]
                .iter()
                .zip(want)
                .all(|(x, y)| x.abs_diff(y) <= 2),
            "{mode}: {:?}, expected {want:?}",
            &pixels[..3]
        );
    }
    let bad = compile(&film("", r#"<Rect id="g" blend="dodge" />"#));
    assert!(
        bad.diagnostics
            .iter()
            .any(|d| d.message.contains("colorDodge"))
    );
}
