//! The colour configuration subset against OpenColorIO itself: engine/fixture/ocio/mini-v1 converted by
//! PyOpenColorIO 2.6.0 (engine/fixture/ocio/reference.py wrote reference.json), and the bundle's boundary.

use super::*;
use std::path::PathBuf;

fn fixture() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../fixture/ocio/mini-v1")
}

fn bundle() -> Bundle {
    Bundle::read(&fixture().join("config.ocio")).expect("the fixture reads")
}

fn reference() -> serde_json::Value {
    serde_json::from_str(&std::fs::read_to_string(fixture().join("reference.json")).unwrap())
        .unwrap()
}

fn triple(v: &serde_json::Value) -> [f32; 3] {
    let a = v.as_array().unwrap();
    // reference.py writes what JSON cannot hold as text
    std::array::from_fn(|i| match a[i].as_str() {
        Some("inf") => f32::INFINITY,
        Some("-inf") => f32::NEG_INFINITY,
        Some(s) => panic!("{s} in the reference"),
        None => a[i].as_f64().unwrap() as f32,
    })
}

/// How close MOGA must land to OpenColorIO: 1e-6 of the value (of 1 below 1). Both evaluate the same ops in single
/// precision, and on Linux the 300 colours land within 6e-8 (a last bit of a power, a logarithm or a matrix
/// product); the margin is for another platform's maths library.
const TOLERANCE: f32 = 1e-6;

fn off(a: [f32; 3], b: [f32; 3]) -> f32 {
    (0..3)
        .map(|i| {
            if a[i] == b[i] {
                0.0
            } else {
                (a[i] - b[i]).abs() / a[i].abs().max(1.0)
            }
        })
        .fold(0.0, f32::max)
}

#[test]
fn the_fixture_matches_the_pinned_opencolorio_reference() {
    let r = reference();
    // the reference was made from these very files
    for (path, sha) in r["files"].as_object().unwrap() {
        let bytes = std::fs::read(fixture().join(path)).unwrap();
        let hex: String = sha2_hex(&bytes);
        assert_eq!(
            &hex,
            sha.as_str().unwrap(),
            "{path} changed since reference.py ran: pin a new fixture version"
        );
    }
    let samples: Vec<[f32; 3]> = r["samples"]
        .as_array()
        .unwrap()
        .iter()
        .map(triple)
        .collect();
    let b = bundle();
    let mut worst = 0.0f32;
    let mut compared = 0;
    for c in r["conversions"].as_array().unwrap() {
        let (from, to) = (c["from"].as_str().unwrap(), c["to"].as_str().unwrap());
        let config = match c["defaultViewTransform"].as_str() {
            Some(vt) => {
                let text = b.config.replace(
                    "default_view_transform: Film Look",
                    &format!("default_view_transform: {vt}"),
                );
                Config::load(&Bundle {
                    config: text,
                    files: b.files.clone(),
                })
                .unwrap()
            }
            None => Config::load(&b).unwrap(),
        };
        let p = match config.processor(from, to) {
            Ok(p) => p,
            Err(e) => {
                // a display space back to a scene one goes through the view transform's 3D table inverted
                assert_eq!(
                    (from, to, e.code),
                    ("sRGB Display", "Film Log", ErrorCode::Unsupported),
                    "{e}"
                );
                assert!(
                    e.message
                        .contains("film-look.cube is a 3D LUT used inverted"),
                    "{e}"
                );
                continue;
            }
        };
        for (s, want) in samples
            .iter()
            .zip(c["rgb"].as_array().unwrap().iter().map(triple))
        {
            let got = p.apply_rgb(*s);
            let d = off(want, got);
            assert!(
                d <= TOLERANCE,
                "{from} → {to} of {s:?}: OpenColorIO {want:?}, MOGA {got:?} ({d:e})"
            );
            worst = worst.max(d);
            compared += 1;
        }
    }
    assert!(compared >= 17 * 15, "{compared}");
    eprintln!("{compared} colours within {worst:e} of OpenColorIO 2.6.0");
}

/// SHA-256 as reference.py writes it.
fn sha2_hex(bytes: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[test]
fn premultiplied_colour_is_converted_unpremultiplied_and_alpha_is_never_touched() {
    let r = reference();
    let c = r["conversions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["from"] == "ACEScg" && c["to"] == "sRGB Display")
        .unwrap();
    let samples: Vec<[f32; 3]> = r["samples"]
        .as_array()
        .unwrap()
        .iter()
        .map(triple)
        .collect();
    let wants: Vec<[f32; 3]> = c["rgb"].as_array().unwrap().iter().map(triple).collect();
    let p = Config::load(&bundle())
        .unwrap()
        .processor("ACEScg", "sRGB Display")
        .unwrap();
    for alpha in [1.0f32, 0.5, 0.125] {
        let mut straight: Vec<f32> = samples
            .iter()
            .flat_map(|s| [s[0], s[1], s[2], alpha])
            .collect();
        let mut premul: Vec<f32> = samples
            .iter()
            .flat_map(|s| [s[0] * alpha, s[1] * alpha, s[2] * alpha, alpha])
            .collect();
        p.apply_rgba(&mut straight, Alpha::Straight);
        p.apply_rgba(&mut premul, Alpha::Premultiplied);
        for (i, want) in wants.iter().enumerate() {
            let s: [f32; 3] = std::array::from_fn(|k| straight[i * 4 + k]);
            let m: [f32; 3] = std::array::from_fn(|k| premul[i * 4 + k] / alpha);
            assert!(off(*want, s) <= TOLERANCE, "straight {s:?} for {want:?}");
            assert!(
                off(*want, m) <= 4.0 * TOLERANCE,
                "premultiplied {m:?} for {want:?} at alpha {alpha}"
            );
            assert_eq!((straight[i * 4 + 3], premul[i * 4 + 3]), (alpha, alpha));
        }
    }
    // nothing can be divided out of a clear pixel: its colour stays as it was
    let mut clear = [0.25, 0.5, 0.75, 0.0];
    p.apply_rgba(&mut clear, Alpha::Premultiplied);
    assert_eq!(clear, [0.25, 0.5, 0.75, 0.0]);
}

#[test]
fn inspection_lists_what_a_person_chooses_from_and_what_moga_cannot_use() {
    let c = Config::load(&bundle()).unwrap();
    let i = c.inspect();
    assert_eq!(
        (i.name.as_str(), i.version.as_str()),
        ("moga-mini-v1", "2.1")
    );
    assert_eq!(i.roles["scene_linear"], "Linear Rec.709");
    assert_eq!(i.roles["compositing_log"], "Film Log");
    let names: Vec<&str> = i.spaces.iter().map(|s| s.name.as_str()).collect();
    assert!(
        names.contains(&"ACEScg") && names.contains(&"sRGB Display"),
        "{names:?}"
    );
    let display = i.spaces.iter().find(|s| s.name == "sRGB Display").unwrap();
    assert_eq!(display.reference, Reference::Display);
    assert!(i.spaces.iter().find(|s| s.name == "Raw").unwrap().is_data);
    // a built-in transform MOGA has (#2007): the space is used like any other
    let builtin = i
        .spaces
        .iter()
        .find(|s| s.name == "ACEScct (built-in)")
        .unwrap();
    assert!(builtin.usable && builtin.input, "{builtin:?}");
    assert!(i.spaces.iter().all(|s| s.usable));
    // media is read in a space that holds colour and reaches the reference; data is not
    let input = |n: &str| i.spaces.iter().find(|s| s.name == n).unwrap().input;
    assert!(input("ACEScg") && input("Film Log") && !input("Raw"));
    assert_eq!(i.displays.len(), 1);
    let views: Vec<&str> = i.displays[0]
        .views
        .iter()
        .map(|v| v.name.as_str())
        .collect();
    assert_eq!(views, ["Film", "Film (trilinear)", "Raw"]);
    assert_eq!(
        i.displays[0].views[0].view_transform.as_deref(),
        Some("Film Look")
    );
    assert_eq!(i.default_view_transform.as_deref(), Some("Film Look"));
    assert_eq!(i.looks[0].name, "Warm");
    assert_eq!(i.environment["LUT_DIR"], "luts");
    let files: Vec<&str> = i.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(files, ["luts/film-curve.spi1d", "luts/film-look.cube"]);
    // the built-in ACEScct decodes its grey, (log2(0.18) + 9.72) / 17.52, to 0.18 in ACEScg
    let code = (0.18f32.log2() + 9.72) / 17.52;
    let grey = c
        .processor("ACEScct (built-in)", "ACEScg")
        .unwrap()
        .apply_rgb([code; 3]);
    assert!(grey.iter().all(|v| (v - 0.18).abs() < 1e-5), "{grey:?}");
    let e = c.processor("ACEScg", "Rec.2020").unwrap_err();
    assert_eq!(e.code, ErrorCode::UnknownSpace);
    // names, aliases and roles, without regard to case
    assert_eq!(
        c.processor("AP1", "COMPOSITING_LOG").unwrap().to,
        "Film Log"
    );
    assert!(c.processor("raw", "acescg").unwrap().is_identity());
}

#[test]
fn a_fingerprint_follows_the_bytes_a_conversion_uses_and_nothing_else() {
    let b = bundle();
    let base = Config::load(&b).unwrap();
    assert_eq!(
        base.fingerprint(),
        Config::load(&bundle()).unwrap().fingerprint(),
        "same bytes, same fingerprint"
    );
    assert_eq!(base.fingerprint().len(), 32);
    // a file the config does not use changes nothing
    let mut extra = b.clone();
    extra
        .files
        .insert("notes.txt".into(), b"unrelated".to_vec());
    assert_eq!(
        Config::load(&extra).unwrap().fingerprint(),
        base.fingerprint()
    );
    // only the 3D LUT changes: the config's text is the same, the fingerprint and the pixels are not
    let mut lut = b.clone();
    let cube = String::from_utf8(lut.files["luts/film-look.cube"].clone()).unwrap();
    lut.files.insert(
        "luts/film-look.cube".into(),
        cube.replacen(
            "\n0.000000 0.000000 0.000000\n",
            "\n0.100000 0.000000 0.000000\n",
            1,
        )
        .into_bytes(),
    );
    let changed = Config::load(&lut).unwrap();
    assert_eq!(lut.config, b.config);
    assert_ne!(changed.fingerprint(), base.fingerprint());
    let (p0, p1) = (
        base.processor("ACEScg", "sRGB Display").unwrap(),
        changed.processor("ACEScg", "sRGB Display").unwrap(),
    );
    assert_ne!(p0.fingerprint(), p1.fingerprint());
    assert_ne!(p0.apply_rgb([0.0, 0.0, 0.0]), p1.apply_rgb([0.0, 0.0, 0.0]));
    // a conversion that never touches the LUT gives the same pixels but is still keyed to the bundle
    assert_eq!(
        base.processor("ACEScg", "Film Log")
            .unwrap()
            .apply_rgb([0.3, 0.2, 0.1]),
        changed
            .processor("ACEScg", "Film Log")
            .unwrap()
            .apply_rgb([0.3, 0.2, 0.1])
    );
    // the two spaces are part of a processor's fingerprint
    assert_ne!(
        p0.fingerprint(),
        base.processor("ACEScg", "Film Log").unwrap().fingerprint()
    );
}

fn with_config(edit: impl Fn(&str) -> String) -> Bundle {
    let b = bundle();
    Bundle {
        config: edit(&b.config),
        files: b.files,
    }
}

#[test]
fn a_bundle_names_only_its_own_files() {
    assert_eq!(
        wants(&bundle().config).unwrap(),
        ["luts/film-curve.spi1d", "luts/film-look.cube"]
    );

    let mut missing = bundle();
    missing.files.remove("luts/film-curve.spi1d");
    let e = Config::load(&missing).unwrap_err();
    assert_eq!(
        (e.code, e.path.as_deref()),
        (ErrorCode::MissingFile, Some("luts/film-curve.spi1d")),
        "{e}"
    );
    assert!(e.message.contains("film-curve.spi1d"), "{e}");

    for (src, why) in [
        ("../outside.cube", "leaves the config's folder"),
        ("luts/../../outside.cube", "leaves the config's folder"),
        ("/etc/colour/film.cube", "is absolute"),
        ("C:\\\\luts\\\\film.cube", "is absolute"),
        ("https://example.com/film.cube", "is a URL"),
    ] {
        let b = with_config(|c| c.replace("src: film-curve.spi1d", &format!("src: \"{src}\"")));
        let e = Config::load(&b).unwrap_err();
        assert_eq!(e.code, ErrorCode::PathEscape, "{src}: {e}");
        assert!(e.message.contains(why), "{src}: {e}");
        assert_eq!(wants(&b.config).unwrap_err().code, ErrorCode::PathEscape);
    }
    // a search path entry may not climb out either
    let e = Config::load(&with_config(|c| {
        c.replace("  LUT_DIR: luts", "  LUT_DIR: ../luts")
    }))
    .unwrap_err();
    assert_eq!(e.code, ErrorCode::PathEscape, "{e}");

    // only the config's own variables, never the machine's
    let e = Config::load(&with_config(|c| {
        c.replace("src: film-curve.spi1d", "src: $HOME/film-curve.spi1d")
    }))
    .unwrap_err();
    assert_eq!(e.code, ErrorCode::Environment, "{e}");
    assert!(e.message.contains("$HOME"), "{e}");

    // a search path holds several places: the first that has the file wins
    let mut two = with_config(|c| {
        c.replace(
            "search_path:\n  - $LUT_DIR",
            "search_path:\n  - looks\n  - $LUT_DIR",
        )
    });
    let spare = two.files["luts/film-curve.spi1d"].clone();
    assert!(Config::load(&two).is_ok());
    two.files.insert("looks/film-curve.spi1d".into(), spare);
    assert_eq!(
        Config::load(&two).unwrap().sources["film-curve.spi1d"],
        "looks/film-curve.spi1d"
    );
}

#[test]
fn what_moga_does_not_evaluate_is_reported_where_it_is() {
    // a LUT kind MOGA does not read leaves the load whole and the spaces that use it unusable
    let mut clf = with_config(|c| c.replace("src: film-curve.spi1d", "src: film-curve.clf"));
    clf.files
        .insert("luts/film-curve.clf".into(), b"<ProcessList/>".to_vec());
    let c = Config::load(&clf).unwrap();
    let space = c
        .inspect()
        .spaces
        .into_iter()
        .find(|s| s.name == "Film Log (table)")
        .unwrap();
    assert!(
        !space.usable && space.why.as_deref().unwrap().contains(".clf"),
        "{space:?}"
    );
    assert_eq!(
        c.processor("Film Log (table)", "ACEScg").unwrap_err().code,
        ErrorCode::Unsupported
    );
    assert!(c.processor("Film Log", "ACEScg").is_ok());

    // a broken LUT fails the load, naming the file and the line
    let mut broken = bundle();
    broken.files.insert(
        "luts/film-look.cube".into(),
        b"LUT_3D_SIZE 2\n0 0 0\n1 1 one\n".to_vec(),
    );
    let e = Config::load(&broken).unwrap_err();
    assert_eq!(
        (e.code, e.path.as_deref()),
        (ErrorCode::Lut, Some("luts/film-look.cube")),
        "{e}"
    );
    assert!(e.message.contains("line 3"), "{e}");

    // a transform that would change alpha
    let alpha = with_config(|c| {
        c.replace(
            "value: 2.2, style: mirror",
            "value: [2.2, 2.2, 2.2, 2], style: mirror",
        )
    });
    let e = Config::load(&alpha)
        .unwrap()
        .processor("Gamma 2.2", "ACEScg")
        .unwrap_err();
    assert!(e.message.contains("changes alpha"), "{e}");

    // versions MOGA does not read
    for v in ["3", "2.9"] {
        let e = Config::load(&with_config(|c| {
            c.replace(
                "ocio_profile_version: 2.1",
                &format!("ocio_profile_version: {v}"),
            )
        }))
        .unwrap_err();
        assert_eq!(e.code, ErrorCode::Version, "{e}");
    }
    // spaces that convert through each other forever
    let looped = with_config(|c| {
        c.replace(
            "to_scene_reference: !<ExponentTransform> {value: 2.2, style: mirror}",
            "to_scene_reference: !<ColorSpaceTransform> {src: Gamma 2.2, dst: Linear Rec.709}",
        )
    });
    assert_eq!(
        Config::load(&looped)
            .unwrap()
            .processor("Gamma 2.2", "ACEScg")
            .unwrap_err()
            .code,
        ErrorCode::Cycle
    );
}

#[test]
fn a_version_1_config_reads_its_reference_both_ways() {
    let v1 = Bundle {
        config: "ocio_profile_version: 1\nsearch_path: luts\nroles:\n  scene_linear: lnf\ncolorspaces:\n  - !<ColorSpace>\n    name: lnf\n  - !<ColorSpace>\n    name: srgb8\n    from_reference: !<GroupTransform>\n      children:\n        - !<ExponentWithLinearTransform> {gamma: 2.4, offset: 0.055, direction: inverse}\n        - !<FileTransform> {src: film-curve.spi1d, direction: inverse}\n".into(),
        files: bundle().files,
    };
    let c = Config::load(&v1).unwrap();
    let there = c
        .processor("lnf", "srgb8")
        .unwrap()
        .apply_rgb([0.18, 0.5, 0.9]);
    let back = c
        .processor("srgb8", "scene_linear")
        .unwrap()
        .apply_rgb(there);
    assert!(off([0.18, 0.5, 0.9], back) < 1e-5, "{back:?}");
}

#[test]
fn a_working_space_is_linear_light_tied_to_the_engine_by_a_matrix() {
    let c = Config::load(&bundle()).unwrap();
    let close = |a: &working::Mat3, b: &working::Mat3, tol: f64| {
        (0..3).all(|i| (0..3).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    };
    let id = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    // the config's own reference is the engine's space: its AP0 matrix was built from BT.709 as the engine builds it
    let rec709 = c.working("lin_rec709").unwrap();
    assert_eq!(rec709.name, "Linear Rec.709");
    assert_eq!(rec709.anchor, "ACES2065-1");
    assert!(
        close(&rec709.from_engine, &id, 2e-6),
        "{:?}",
        rec709.from_engine
    );
    // ACEScg: the inverse of the config's AP1 → Rec.709 matrix, to the config's nine digits
    let ap1_to_709 = [
        [1.70505099, -0.62179212, -0.08325887],
        [-0.13025642, 1.14080474, -0.01054832],
        [-0.02400336, -0.12896889, 1.15297225],
    ];
    let acescg = c.working("ACEScg").unwrap();
    assert!(
        close(&acescg.to_engine, &ap1_to_709, 2e-6),
        "{:?}",
        acescg.to_engine
    );
    assert!(close(
        &working::mul(&acescg.to_engine, &acescg.from_engine),
        &id,
        1e-12
    ));

    let code = |n: &str| c.working(n).unwrap_err().code;
    assert_eq!(
        code("Camera Log"),
        ErrorCode::NotWorking,
        "a Log curve is not linear light"
    );
    assert_eq!(code("Gamma 2.2"), ErrorCode::NotWorking);
    assert_eq!(
        code("sRGB Display"),
        ErrorCode::NotWorking,
        "display-referred"
    );
    assert_eq!(code("Raw"), ErrorCode::NotWorking, "data");
    assert_eq!(
        code("Film Log (table)"),
        ErrorCode::NotWorking,
        "a LUT is not a matrix"
    );
    assert_eq!(code("Nowhere"), ErrorCode::UnknownSpace);
    let ok: Vec<String> = c
        .working_choices()
        .into_iter()
        .filter_map(|(n, w)| w.ok().map(|_| n))
        .collect();
    assert_eq!(ok, ["Linear Rec.709", "ACES2065-1", "ACEScg"]);

    let no_role = with_config(|s| s.replace("  aces_interchange: ACES2065-1\n", ""));
    let e = Config::load(&no_role)
        .unwrap()
        .working("ACEScg")
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::NoAnchor);
    assert!(e.message.contains("aces_interchange"), "{}", e.message);
}

#[test]
fn an_input_space_is_read_into_the_working_space_and_a_camera_s_is_told_apart() {
    let c = Config::load(&bundle()).unwrap();
    let camera = |space: &str| c.input(space, "ACEScg").unwrap().camera;
    // a Log curve reaches far past white at its top value: a camera's encoding, read as codes and rolled off in SDR
    assert!(camera("Camera Log"));
    assert!(camera("Film Log (table)"));
    // a texture's curve reaches white at 1, scene-referred as the config says it is; linear light is the light itself
    assert!(!camera("sRGB Encoded"));
    assert!(!camera("Gamma 2.2"));
    assert!(!camera("ACEScg"));
    assert!(!camera("Linear Rec.709"));
    // a name, alias or role, without regard to case: the space's own name comes back
    let i = c.input("camera log", "scene_linear").unwrap();
    assert_eq!(i.space, "Camera Log");
    // the program is the config's conversion into the working space, and ends where the engine's light starts
    let p = c.processor("Camera Log", "ACEScg").unwrap();
    let probe = [0.41, 0.5, 0.62];
    assert_eq!(
        c.input("Camera Log", "ACEScg")
            .unwrap()
            .program
            .apply_rgb(probe),
        p.apply_rgb(probe)
    );
    let e = c.input("Raw", "ACEScg").unwrap_err();
    assert_eq!(e.code, ErrorCode::NotInput);
    assert_eq!(
        c.input("Nowhere", "ACEScg").unwrap_err().code,
        ErrorCode::UnknownSpace
    );
    assert_eq!(
        c.input("Camera Log", "Camera Log").unwrap_err().code,
        ErrorCode::NotWorking
    );
}

#[test]
fn an_input_s_look_draws_what_the_engine_draws_in_an_srgb_frame() {
    let c = Config::load(&bundle()).unwrap();
    let i = c.input("Camera Log", "ACEScg").unwrap();
    let cube = i.cube(5);
    let mut lines = cube.lines();
    assert!(
        lines
            .next()
            .unwrap()
            .starts_with("TITLE \"Camera Log in linear sRGB\"")
    );
    assert!(cube.contains("code / 1023"));
    let rows: Vec<[f64; 3]> = cube
        .lines()
        .filter(|l| l.starts_with(|ch: char| ch == '-' || ch.is_ascii_digit()))
        .map(|l| {
            let v: Vec<f64> = l.split(' ').map(|x| x.parse().unwrap()).collect();
            [v[0], v[1], v[2]]
        })
        .collect();
    assert_eq!(rows.len(), 125);
    // red fastest: the point (r 1, g 2, b 3) of five
    let want = i.to_engine_light([0.25, 0.5, 0.75], true);
    let got = rows[1 + 5 * (2 + 5 * 3)];
    assert!(
        got.iter().zip(want).all(|(g, w)| (g - w).abs() < 1e-6),
        "{got:?} {want:?}"
    );
    // its brightest light rolled off under the peak a Log clip reaches, onto reference white
    let top = i.to_engine_light([1.0; 3], true);
    let open = i.to_engine_light([1.0; 3], false);
    assert!(top[1] < open[1] && top[1] < crate::light::LOG_PEAK / crate::light::REFERENCE_WHITE);
    // a texture is not rolled off at all
    let srgb = c.input("sRGB Encoded", "ACEScg").unwrap();
    let w = srgb.to_engine_light([1.0; 3], true);
    assert!(w.iter().all(|v| (v - 1.0).abs() < 1e-5), "{w:?}");
}

const SAMPLES: [[f32; 3]; 6] = [
    [0.18, 0.18, 0.18],
    [0.0, 0.0, 0.0],
    [1.0, 1.0, 1.0],
    [4.0, 2.0, 0.5],
    [0.6, 0.1, 0.05],
    [-0.02, 0.3, 0.9],
];

#[test]
fn a_view_is_the_working_space_through_its_view_transform_to_the_display() {
    let c = Config::load(&bundle()).unwrap();
    for from in ["Linear Rec.709", "ACEScg"] {
        // the fixture's default view transform is the Film view's, so a conversion to the display space is the view
        let view = c.view_processor(from, "sRGB", "Film").unwrap();
        let direct = c.processor(from, "sRGB Display").unwrap();
        assert_eq!(view.to, "sRGB Display");
        for s in SAMPLES {
            assert_eq!(view.apply_rgb(s), direct.apply_rgb(s), "{from} {s:?}");
        }
        assert_ne!(view.fingerprint(), direct.fingerprint());
        // the trilinear view reads the same table another way
        let tri = c.view_processor(from, "sRGB", "Film (trilinear)").unwrap();
        assert_ne!(tri.fingerprint(), view.fingerprint());
        // a data view shows the working values as they are
        let raw = c.view_processor(from, "srgb", "raw").unwrap();
        assert!(raw.is_identity());
    }
    // each working space is its own conversion
    let a = c.view_processor("ACEScg", "sRGB", "Film").unwrap();
    let b = c.view_processor("Linear Rec.709", "sRGB", "Film").unwrap();
    assert_ne!(a.fingerprint(), b.fingerprint());
}

#[test]
fn views_are_listed_with_what_they_end_in_and_unknown_ones_are_refused() {
    let c = Config::load(&bundle()).unwrap();
    let v = c.views("ACEScg");
    let names: Vec<(&str, &str, Output, bool)> = v
        .iter()
        .map(|v| (v.display.as_str(), v.view.as_str(), v.output, v.usable))
        .collect();
    assert_eq!(
        names,
        [
            ("sRGB", "Film", Output::Sdr, true),
            ("sRGB", "Film (trilinear)", Output::Sdr, true),
            ("sRGB", "Raw", Output::NotDisplay, true),
        ]
    );
    assert!(v.iter().all(|v| v.active && v.fingerprint.is_some()));
    let e = c
        .view_processor("ACEScg", "Rec.2100-PQ", "Film")
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::UnknownView);
    assert!(e.message.contains("its displays: sRGB"), "{}", e.message);
    let e = c.view_processor("ACEScg", "sRGB", "Video").unwrap_err();
    assert_eq!(e.code, ErrorCode::UnknownView);
    assert!(
        e.message.contains("Film, Film (trilinear), Raw"),
        "{}",
        e.message
    );
}

#[test]
fn a_views_looks_run_in_their_process_space_before_its_view_transform() {
    let b = with_config(|c| {
        c.replace(
            "    - !<View> {name: Raw, colorspace: Raw}",
            "    - !<View> {name: Raw, colorspace: Raw}\n    - !<View> {name: Film Warm, view_transform: Film Look, display_colorspace: sRGB Display, looks: +Warm}\n    - !<View> {name: Film Cool, view_transform: Film Look, display_colorspace: sRGB Display, looks: -Warm}\n    - !<View> {name: Either, view_transform: Film Look, display_colorspace: sRGB Display, looks: Warm|Cold}\n    - !<View> {name: Missing, view_transform: Film Look, display_colorspace: sRGB Display, looks: Cold}",
        )
        .replace("active_views: [Film, Film (trilinear), Raw]", "active_views: []")
    });
    let c = Config::load(&b).unwrap();
    // the look by hand: to Film Log, its CDL, back to the reference, then the view
    let to_log = c.processor("ACEScg", "Film Log").unwrap();
    let from_log = c.processor("Film Log", "sRGB Display").unwrap();
    let warm = c.view_processor("ACEScg", "sRGB", "Film Warm").unwrap();
    let cool = c.view_processor("ACEScg", "sRGB", "Film Cool").unwrap();
    let plain = c.view_processor("ACEScg", "sRGB", "Film").unwrap();
    for s in SAMPLES {
        let mut log = to_log.apply_rgb(s);
        log = [log[0] * 1.05 + 0.01, log[1], log[2] * 0.95 - 0.01];
        let want = from_log.apply_rgb(log);
        assert!(off(warm.apply_rgb(s), want) < 1e-5, "{s:?}");
        assert!(off(cool.apply_rgb(s), plain.apply_rgb(s)) > 1e-4 || s == [0.0; 3]);
    }
    for (view, code) in [
        ("Either", ErrorCode::Unsupported),
        ("Missing", ErrorCode::UnknownView),
    ] {
        assert_eq!(
            c.view_processor("ACEScg", "sRGB", view).unwrap_err().code,
            code
        );
        let listed = c
            .views("ACEScg")
            .into_iter()
            .find(|v| v.view == view)
            .unwrap();
        assert!(!listed.usable && listed.why.is_some());
    }
}

#[test]
fn a_view_ending_in_hdr_or_linear_light_says_so() {
    let b = with_config(|c| {
        c.replace(
            "    - !<View> {name: Raw, colorspace: Raw}",
            "    - !<View> {name: Raw, colorspace: Raw}\n  HDR:\n    - !<View> {name: Film, view_transform: Film Look, display_colorspace: HDR Display}\n  Linear:\n    - !<View> {name: Scene, colorspace: ACEScg}",
        )
        .replace("active_displays: [sRGB]", "active_displays: [sRGB, HDR]")
        .replace(
            "display_colorspaces:\n",
            "display_colorspaces:\n  - !<ColorSpace>\n    name: HDR Display\n    family: Display\n    encoding: hdr-video\n    from_display_reference: !<ExponentTransform> {value: 2.4, style: mirror, direction: inverse}\n\n",
        )
    });
    let c = Config::load(&b).unwrap();
    assert_eq!(c.view_output("HDR", "Film").unwrap(), Output::Hdr);
    assert_eq!(
        c.view_output("Linear", "Scene").unwrap(),
        Output::NotDisplay
    );
    let v = c.views("ACEScg");
    let linear = v.iter().find(|v| v.display == "Linear").unwrap();
    assert!(linear.usable && !linear.active);
}

#[test]
fn views_match_opencolorios_display_view_transform() {
    let r = reference();
    // the views with looks reference.py adds to a copy of the config
    let b = with_config(|c| {
        c.replace(
            "    - !<View> {name: Raw, colorspace: Raw}",
            "    - !<View> {name: Raw, colorspace: Raw}\n    - !<View> {name: Film Warm, view_transform: Film Look, display_colorspace: sRGB Display, looks: +Warm}\n    - !<View> {name: Film Cool, view_transform: Film Look, display_colorspace: sRGB Display, looks: -Warm}",
        )
        .replace("active_views: [Film, Film (trilinear), Raw]", "active_views: []")
    });
    let c = Config::load(&b).unwrap();
    let samples = r["samples"].as_array().unwrap();
    let views = r["views"].as_array().unwrap();
    assert_eq!(views.len(), 6);
    let mut worst = 0.0f32;
    for v in views {
        let (from, d, view) = (
            v["from"].as_str().unwrap(),
            v["display"].as_str().unwrap(),
            v["view"].as_str().unwrap(),
        );
        let p = c.view_processor(from, d, view).unwrap();
        for (s, want) in samples.iter().zip(v["rgb"].as_array().unwrap()) {
            let got = p.apply_rgb(triple(s));
            let e = off(got, triple(want));
            worst = worst.max(e);
            assert!(
                e <= TOLERANCE,
                "{from} {d}/{view} {s}: {got:?} against {want}"
            );
        }
    }
    eprintln!("views within {worst:e} of OpenColorIO");
}

/// A config of two spaces: the reference, and one a built-in transform away from it.
fn builtin_config(style: &str) -> Config {
    Config::load(&Bundle {
        config: format!(
            "ocio_profile_version: 2.6\nroles:\n  aces_interchange: a\ncolorspaces:\n  - !<ColorSpace>\n    name: a\n  - !<ColorSpace>\n    name: b\n    from_scene_reference: !<BuiltinTransform> {{style: {style}}}\n"
        ),
        ..Bundle::default()
    })
    .unwrap()
}

/// How close MOGA's built-in transforms must land to OpenColorIO's: its built-in curves are tables sampled from the
/// formulas MOGA evaluates (fixed.rs), 4096 entries or one a half float, read with linear interpolation. Measured
/// on Linux: 36 styles both ways on 18 colours within 3.5e-5 (ADX's inverse and PQ, where a half float's step is
/// widest against the curve's bend); everything else, matrices and the fixed functions, within 6e-8.
const TABLE_TOLERANCE: f32 = 1e-4;

#[test]
fn apple_log_keeps_the_half_domain_ceiling_finite_in_ap0() {
    let curve = builtin_config("CURVE - APPLE_LOG_to_LINEAR")
        .processor("a", "b")
        .unwrap();
    let processor = builtin_config("APPLE_LOG_to_ACES2065-1")
        .processor("a", "b")
        .unwrap();
    let program = processor.program();
    // The GPU sweep skips magnitudes above 1e30. Fusing the Rec.2020 → AP0
    // green row rounds the second partial sum up one ULP and overflows the last.
    for rgb in [[16.0; 3], [300.0, 150.0, 75.0], [70000.0, 35000.0, 17500.0]] {
        assert_eq!(curve.apply_rgb(rgb), [f32::MAX; 3]);
        for out in [processor.apply_rgb(rgb), program.apply_rgb(rgb)] {
            assert!(out.iter().all(|x| x.is_finite()), "{rgb:?} → {out:?}");
            assert_eq!(out.map(f32::to_bits), [0x7f7ffffe, 0x7f7ffffe, 0x7f7fffff]);
        }
    }
    // Ordinary red from the OpenColorIO built-in fixture.
    let red = [1.0, 0.0, 0.0];
    for out in [processor.apply_rgb(red), program.apply_rgb(red)] {
        for (actual, expected) in out.into_iter().zip([8.130926, 0.49820828, -0.063330576]) {
            assert!((actual - expected).abs() <= TABLE_TOLERANCE, "{out:?}");
        }
    }
}

#[test]
fn built_in_transforms_match_opencolorio_both_ways() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../fixture/ocio");
    let r: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("builtins.json")).unwrap()).unwrap();
    let samples: Vec<[f32; 3]> = r["samples"]
        .as_array()
        .unwrap()
        .iter()
        .map(triple)
        .collect();
    let mut compared = 0;
    for row in r["styles"].as_array().unwrap() {
        let style = row["style"].as_str().unwrap();
        let direction = row["direction"].as_str().unwrap();
        let c = builtin_config(style);
        let p = match direction {
            "forward" => c.processor("a", "b"),
            _ => c.processor("b", "a"),
        }
        .unwrap();
        for (s, want) in samples.iter().zip(row["rgb"].as_array().unwrap()) {
            // a colour past what single precision holds (a Log curve decoding a code of 16) is not compared
            if want.as_array().unwrap().iter().any(|v| v.is_string()) {
                continue;
            }
            let want = triple(want);
            let got = p.apply_rgb(*s);
            assert!(
                off(want, got) <= TABLE_TOLERANCE,
                "{style} ({direction}) of {s:?}: OpenColorIO {want:?}, MOGA {got:?}"
            );
            compared += 1;
        }
    }
    assert!(compared > 1200, "{compared}");
}

#[test]
fn a_built_in_style_moga_lacks_is_reported_with_its_name() {
    // an ACES 1 output transform
    let c = builtin_config("ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - SDR-VIDEO_1.0");
    let e = c.processor("a", "b").unwrap_err();
    assert_eq!(e.code, ErrorCode::Unsupported);
    assert!(e.message.contains("SDR-VIDEO_1.0"), "{}", e.message);
}
