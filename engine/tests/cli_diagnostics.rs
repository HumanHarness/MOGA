use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
};

struct Project(PathBuf);

impl Project {
    fn new(name: &str, child: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("moga-{name}-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        // Keep the binary's own runtime from supplying fonts to this project.
        fs::create_dir(dir.join("runtime")).unwrap();
        fs::write(dir.join("runtime/stage.html"), "").unwrap();
        let film = format!(
            r##"export default <Composition id="r" width={{160}} height={{80}} fps={{30}} duration="5f" background="#000">
                {child}
            </Composition>;"##
        );
        fs::write(dir.join("r.tsx"), film).unwrap();
        Self(dir)
    }

    fn command(&self) -> Command {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_moga-gpu"));
        cmd.current_dir(&self.0);
        cmd
    }

    fn source(&self, args: &[&str]) -> Output {
        let run = self
            .command()
            .args(["--source", "r.tsx"])
            .args(args)
            .output()
            .unwrap();
        assert!(run.status.success(), "{run:?}");
        run
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn check(run: Output) -> Value {
    serde_json::from_slice(&run.stdout).unwrap()
}

fn ink(path: &Path) -> bool {
    image::open(path)
        .unwrap()
        .into_rgb8()
        .pixels()
        .any(|p| p[0] > 128)
}

#[test]
fn check_and_render_warn_only_without_usable_fonts() {
    let p = Project::new(
        "font-check",
        r##"<Group id="g"><Text id="word" x={80} y={40} text="MOGA" size={28} font="Fixture Face" color="#fff" /></Group>"##,
    );
    let report = check(p.source(&["--check"]));
    let d = &report["diagnostics"][0];
    assert_eq!(d["severity"], "warning");
    assert_eq!(d["code"], "no-fonts");
    assert_eq!(d["element"], "word");
    let run = p.source(&["--to", "0", "--out", "blank", "--json"]);
    let stderr = String::from_utf8(run.stderr).unwrap();
    for hint in ["--device-fonts", "fonts/fonts.css"] {
        assert!(d["suggestion"].as_str().unwrap().contains(hint));
        assert!(stderr.contains(hint), "{stderr}");
    }
    assert!(stderr.contains("no-fonts"));
    assert!(serde_json::from_slice::<Value>(&run.stdout).is_ok());
    assert!(!ink(&p.0.join("blank/00000.png")));

    if moga_gpu::Painter::new(true).has_fonts() {
        let report = check(p.source(&["--check", "--device-fonts"]));
        assert_eq!(report["diagnostics"], serde_json::json!([]));
    }
    let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/fixture/source");
    let report = check(p.source(&["--check", "--media", fixture]));
    assert_eq!(report["diagnostics"], serde_json::json!([]));
    let run = p.source(&["--media", fixture, "--to", "0", "--out", "drawn"]);
    assert!(!String::from_utf8(run.stderr).unwrap().contains("no-fonts"));
    assert!(ink(&p.0.join("drawn/00000.png")));

    fs::write(p.0.join("face.ttf"), "invalid").unwrap();
    fs::write(
        p.0.join("faces.json"),
        r#"[{"family":"Fixture Face","file":"face.ttf","ranges":[]}]"#,
    )
    .unwrap();
    let report = check(p.source(&["--check", "--faces", "faces.json"]));
    assert_eq!(report["diagnostics"][0]["code"], "no-fonts");
    fs::copy(
        Path::new(fixture).join("fonts/fixture-face.woff2"),
        p.0.join("face.ttf"),
    )
    .unwrap();
    let report = check(p.source(&["--check", "--faces", "faces.json"]));
    assert_eq!(report["diagnostics"], serde_json::json!([]));
}

/// A runtime with faces of other families only (as the stage's icon and emoji faces are, without its fontsource
/// packages) still leaves a text blank: the check and the render say which characters no face draws, and a text in a
/// face that has them stays quiet.
#[test]
fn faces_for_other_characters_still_warn() {
    let p = Project::new(
        "font-subset",
        r##"<Text id="word" x={80} y={30} text="MOGA" size={28} color="#fff" />
            <Text id="own" x={80} y={60} text="MOGA" size={28} font="Fixture Face" color="#fff" />"##,
    );
    let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/fixture/source");
    fs::copy(
        Path::new(fixture).join("fonts/fixture-face.woff2"),
        p.0.join("runtime/icons.woff2"),
    )
    .unwrap();
    fs::write(
        p.0.join("runtime/icons.css"),
        "@font-face { font-family: Icons; src: url(icons.woff2); }",
    )
    .unwrap();
    fs::write(
        p.0.join("runtime/stage.html"),
        r#"<link rel="stylesheet" href="icons.css">"#,
    )
    .unwrap();
    let report = check(p.source(&["--check"]));
    let d = &report["diagnostics"][0];
    assert_eq!(d["code"], "no-fonts", "{report}");
    assert!(d["message"].as_str().unwrap().contains("\"MOGA\""), "{d}");
    let run = p.source(&["--to", "0", "--out", "blank"]);
    let stderr = String::from_utf8(run.stderr).unwrap();
    assert!(
        stderr.contains("no-fonts") && stderr.contains("MOGA"),
        "{stderr}"
    );

    // the same texts with the project's face: the one naming it draws, the other still has none
    let report = check(p.source(&["--check", "--media", fixture]));
    assert_eq!(report["diagnostics"].as_array().unwrap().len(), 1);
    assert_eq!(report["diagnostics"][0]["code"], "no-fonts");
}

#[test]
fn choose_one_input_and_sample_source_frames_inclusively() {
    let p = Project::new(
        "frame-input",
        r##"<Rect id="box" start="2f" w={12} h={12} y={40} x={[{at:"0f",value:20},{at:"1f",value:100}]} fill="#fff" />"##,
    );
    fs::write(
        p.0.join("frames.jsonl"),
        r#"{"n":9,"width":32,"height":32,"items":[]}"#,
    )
    .unwrap();
    for args in [
        ["--source", "r.tsx", "--frames", "frames.jsonl"],
        ["--frames", "frames.jsonl", "--source", "r.tsx"],
    ] {
        let run = p.command().args(args).output().unwrap();
        assert_eq!(run.status.code(), Some(1));
        let msg = String::from_utf8(run.stderr).unwrap();
        for flag in ["--source", "--frames", "--from", "--to"] {
            assert!(msg.contains(flag), "{msg}");
        }
    }
    assert_eq!(
        check(p.source(&["--check"]))["diagnostics"],
        serde_json::json!([])
    );
    p.source(&["--from", "1", "--to", "3", "--out", "out"]);
    let out = p.0.join("out");
    assert_eq!(fs::read_dir(&out).unwrap().count(), 3);
    assert!(!ink(&out.join("00001.png")));
    for (frame, x) in [(2, 20), (3, 100)] {
        let img = image::open(out.join(format!("{frame:05}.png")))
            .unwrap()
            .into_rgb8();
        assert!(img.get_pixel(x, 40)[0] > 240);
    }
    assert!(
        p.command()
            .args(["--frames", "frames.jsonl", "--out", "list"])
            .output()
            .unwrap()
            .status
            .success()
    );
    assert!(p.0.join("list/00009.png").is_file());
}

#[cfg(target_os = "linux")]
#[test]
fn missing_vulkan_driver_explains_cpu_rendering() {
    let p = Project::new("adapter", "");
    let run = p
        .command()
        .env("WGPU_BACKEND", "vulkan")
        .env("VK_DRIVER_FILES", p.0.join("missing.json"))
        .env("VK_ICD_FILENAMES", p.0.join("missing.json"))
        .args(["--source", "r.tsx", "--to", "0"])
        .output()
        .unwrap();
    assert_eq!(run.status.code(), Some(1));
    let msg = String::from_utf8(run.stderr).unwrap();
    for hint in ["no GPU adapter", "lavapipe", "mesa-vulkan-drivers"] {
        assert!(msg.contains(hint), "{msg}");
    }
}
