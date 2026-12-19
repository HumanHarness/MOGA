//! Pictures read in a space of the project's colour configuration (docs/decisions/colour.md#input-space): the
//! engine finds the config through the project's moga.json, resolves `ocio:<space>` once (media::inputs), and draws
//! the picture through the config's own conversion on the GPU as the CPU reads it (`ocio::Input::to_engine_light`).

use super::*;
use crate::colour::{Working, srgb_encode};
use moga_format::ocio::{Bundle, Config};
use std::path::{Path, PathBuf};

const W: u32 = 64;
const H: u32 = 8;

/// A project folder with the fixture's config copied into it (media/colour/mini), moga.json naming it with ACEScg
/// as the working space, a ramp picture and a media table saying what it was recorded in.
fn project(name: &str, colour: Option<&str>) -> PathBuf {
    let root = std::env::temp_dir().join(format!("moga-input-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/ocio/mini-v1");
    let into = root.join("media/colour/mini");
    for rel in [
        "config.ocio",
        "luts/film-curve.spi1d",
        "luts/film-look.cube",
    ] {
        let to = into.join(rel);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::copy(fixture.join(rel), to).unwrap();
    }
    let working = config(&root).working("ACEScg").unwrap();
    std::fs::write(
        root.join("moga.json"),
        serde_json::json!({
            "colour": {"config": "media/colour/mini/config.ocio", "working": "ACEScg", "fromBt709": working.from_engine}
        })
        .to_string(),
    )
    .unwrap();
    std::fs::create_dir_all(root.join("library")).unwrap();
    let mut entry = serde_json::json!({"path": "media/ramp.png", "bytes": 0, "hash": "x"});
    if let Some(c) = colour {
        entry["colour"] = c.into();
    }
    std::fs::write(
        root.join("library/media.json"),
        serde_json::json!({ "m1": entry }).to_string(),
    )
    .unwrap();
    let ramp = image::RgbaImage::from_fn(W, H, |x, y| {
        let [r, g, b] = value(x, y).map(|v| (v * 255.0).round() as u8);
        image::Rgba([r, g, b, 255])
    });
    ramp.save(root.join("media/ramp.png")).unwrap();
    root
}

fn config(root: &Path) -> Config {
    let b = Bundle::read(&root.join("media/colour/mini/config.ocio")).unwrap();
    Config::load(&b).unwrap()
}

/// The ramp's straight values: a sweep across, the channels and rows apart so the gamut and the curve both show.
fn value(x: u32, y: u32) -> [f32; 3] {
    std::array::from_fn(|c| {
        let v = x as f32 / (W - 1) as f32 + (y * 3 + c as u32) as f32 * 0.02;
        (v.min(1.0) * 255.0).round() / 255.0
    })
}

/// The frame drawn from `tsx` in the project, as sRGB bytes.
fn draw(root: &Path, tsx: &str) -> (Vec<u8>, Vec<String>) {
    let mut painter = crate::Painter::new(false);
    painter.working =
        Working::from_bt709(config(root).working("ACEScg").unwrap().from_engine).unwrap();
    painter.media = Some(crate::media::Media::new(
        Box::new(crate::media::ffmpeg::Ffmpeg::default()),
        root,
    ));
    let out = crate::format::compile(tsx);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let frame = out.comp.unwrap().frame_lay(0., &mut painter);
    let (prims, _) = painter.paint(&frame);
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
    let mut r = Renderer::new(device, queue);
    (super::tests::read_square(&mut r, &prims, W), prims.missing)
}

fn film(element: &str) -> String {
    format!(
        r#"export default (
          <Composition id="film" width={{{W}}} height={{{W}}} fps={{24}} duration={{1}}>
            {element}
          </Composition>);"#
    )
}

/// How far the drawn frame is from the CPU's reading of `space` (in 255ths), over the ramp's rows.
fn worst(root: &Path, drawn: &[u8], space: &str) -> f64 {
    let input = config(root).input(space, "ACEScg").unwrap();
    let mut worst = 0.0f64;
    for y in 0..H {
        for x in 0..W {
            let l = input.to_engine_light(value(x, y), true);
            for (c, v) in l.into_iter().enumerate() {
                let want = srgb_encode(v.clamp(0.0, 1.0)) * 255.0;
                let got = drawn[((y * W + x) * 4) as usize + c] as f64;
                worst = worst.max((got - want).abs());
            }
        }
    }
    worst
}

const PICTURE: &str = r#"<Image id="p" src="media/ramp.png" x={32} y={4} w={64} h={8}/>"#;

#[test]
fn a_picture_in_a_config_space_draws_as_the_cpu_reads_it() {
    // a camera's log curve (scene light, rolled off), a 1D table, a CDL with a 3D look, and picture encodings
    for space in [
        "Camera Log",
        "Film Log (table)",
        "Graded Film",
        "sRGB Encoded",
        "Gamma 2.2",
    ] {
        let root = project("draw", Some(&format!("ocio:{space}")));
        let (drawn, missing) = draw(&root, &film(PICTURE));
        assert!(missing.is_empty(), "{missing:?}");
        let off = worst(&root, &drawn, space);
        assert!(
            off <= 1.5,
            "{space}: the GPU is {off:.2} of 255 from the CPU"
        );
        // and the conversion is drawn: sRGB's own curve lands on the file's colours as MOGA draws an untagged picture,
        // nothing rolled off at white; every other space is drawn apart from them
        let plain = project("draw-plain", None);
        let (own, _) = draw(&plain, &film(PICTURE));
        let apart = drawn
            .iter()
            .zip(&own)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        eprintln!(
            "{space}: within {off:.2} of 255 of the CPU, {apart} from the file's own colours"
        );
        if space == "sRGB Encoded" {
            assert!(
                apart <= 1,
                "sRGB Encoded is {apart} of 255 from the file's own colours"
            );
        } else {
            assert!(apart > 8, "{space} draws as the file's own colours");
        }
        std::fs::remove_dir_all(&root).unwrap();
    }
}

#[test]
fn a_layer_preset_names_a_config_space_as_a_file_does() {
    let root = project("layer", None);
    let (drawn, _) = draw(
        &root,
        &film(
            r#"<Image id="p" src="media/ramp.png" x={32} y={4} w={64} h={8} logPreset="ocio:camera log"/>"#,
        ),
    );
    // a name is found without regard to case, as OpenColorIO finds it
    let off = worst(&root, &drawn, "Camera Log");
    assert!(
        off <= 1.5,
        "the layer's preset is {off:.2} of 255 from the file's"
    );
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_space_the_config_lacks_draws_the_file_by_its_tags() {
    let root = project("missing", Some("ocio:Not In This Config"));
    let (drawn, missing) = draw(&root, &film(PICTURE));
    assert!(missing.is_empty(), "{missing:?}");
    let (plain, _) = draw(&project("plain", None), &film(PICTURE));
    assert_eq!(drawn, plain, "an unknown space is the file's own colours");
    std::fs::remove_dir_all(&root).unwrap();
}

/// The bytes drawn apart from `want` at most, in 255ths.
fn apart(drawn: &[u8], want: &[u8]) -> u8 {
    drawn
        .iter()
        .zip(want)
        .map(|(a, b)| a.abs_diff(*b))
        .max()
        .unwrap()
}

#[test]
fn a_cst_target_in_a_config_space_draws_its_values_as_the_cpu_converts_them() {
    // colour.md, "A colour space transform on a layer": the picture in working light, through the config's
    // conversion from the working space into the target, and its values taken back as display values (a LUT's input)
    let root = project("cst-target", None);
    let c = config(&root);
    let working = c.working("ACEScg").unwrap();
    for (space, strength) in [
        ("Camera Log", 1.0),
        ("Film Log (table)", 1.0),
        ("Graded Film", 1.0),
        ("Camera Log", 0.5),
    ] {
        let to = c.processor("ACEScg", space).unwrap();
        let (drawn, missing) = draw(
            &root,
            &film(&format!(
                r#"<Image id="p" src="media/ramp.png" x={{32}} y={{4}} w={{64}} h={{8}} cstTarget="ocio:{space}" cstStrength={{{}}}/>"#,
                strength * 100.0
            )),
        );
        assert!(missing.is_empty(), "{missing:?}");
        let mut worst = 0.0f64;
        for y in 0..H {
            for x in 0..W {
                let light = value(x, y).map(|v| crate::colour::srgb_decode(v as f64));
                let m = &working.from_engine;
                let w: [f32; 3] = std::array::from_fn(|i| {
                    (m[i][0] * light[0] + m[i][1] * light[1] + m[i][2] * light[2]) as f32
                });
                let codes = to.apply_rgb(w);
                for ch in 0..3 {
                    // the mix is of light: the untouched and converted pictures, both in BT.709 light here
                    let shown = crate::colour::srgb_decode(codes[ch] as f64);
                    let l = light[ch] * (1.0 - strength) + shown * strength;
                    let want = srgb_encode(l.clamp(0.0, 1.0)) * 255.0;
                    let got = drawn[((y * W + x) * 4) as usize + ch] as f64;
                    worst = worst.max((got - want).abs());
                }
            }
        }
        eprintln!("cstTarget {space} at {strength}: within {worst:.2} of 255 of the CPU");
        assert!(
            worst <= 1.5,
            "{space} at {strength}: the GPU is {worst:.2} of 255 from the CPU"
        );
    }
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_cst_source_in_a_config_space_decodes_the_file_once_as_a_preset_does() {
    let root = project("cst-source", None);
    let at = r#"src="media/ramp.png" x={32} y={4} w={64} h={8}"#;
    let (preset, _) = draw(
        &root,
        &film(&format!(
            r#"<Image id="p" {at} logPreset="ocio:Camera Log"/>"#
        )),
    );
    let (source, missing) = draw(
        &root,
        &film(&format!(
            r#"<Image id="p" {at} cstSource="ocio:Camera Log"/>"#
        )),
    );
    assert!(missing.is_empty(), "{missing:?}");
    assert_eq!(
        apart(&source, &preset),
        0,
        "a config source is its preset's decoding"
    );
    assert!(worst(&root, &source, "Camera Log") <= 1.5);
    // from a space and back into it: the file's own values, as display values, for a picture encoding that is not a
    // camera's (a camera's light is rolled off in an SDR film before the transform, as camera Log is)
    let (own, _) = draw(&root, &film(&format!(r#"<Image id="p" {at}/>"#)));
    for space in ["Gamma 2.2", "sRGB Encoded"] {
        let (back, _) = draw(
            &root,
            &film(&format!(
                r#"<Image id="p" {at} cstSource="ocio:{space}" cstTarget="ocio:{space}"/>"#
            )),
        );
        let off = apart(&back, &own);
        eprintln!("{space} and back: {off} of 255 from the file's own colours");
        assert!(off <= 1, "{space} and back is {off} of 255 from the file");
    }
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_cst_target_the_config_lacks_draws_the_layer_without_its_transform() {
    let root = project("cst-missing", None);
    let at = r#"src="media/ramp.png" x={32} y={4} w={64} h={8}"#;
    let (own, _) = draw(&root, &film(&format!(r#"<Image id="p" {at}/>"#)));
    let (lacking, missing) = draw(
        &root,
        &film(&format!(
            r#"<Image id="p" {at} cstTarget="ocio:Not In This Config"/>"#
        )),
    );
    assert!(missing.is_empty(), "{missing:?}");
    assert_eq!(lacking, own);
    std::fs::remove_dir_all(&root).unwrap();
}
