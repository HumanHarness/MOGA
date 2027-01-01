//! The CEF outside renderer gives the same frames every run: the fixture page (engine/fixture/outside), 0–2 s at
//! 30 fps, exported twice, is the same bytes frame for frame, and frames reached by skipping ahead (`--step 7`) are
//! the ones a full run draws. The page contract (docs/decisions/html-pages.md) on pages.tsx: parameters as CSS
//! variables and through `moga.onFrame`, a promise from `onFrame`, `window.seek`, a video at the page's time, the
//! same in either order (`--unexact`); and a page that is not exact, or whose `onFrame` throws, is named.
//!
//! Needs CEF (CEF_PATH), on macOS or Linux, so it is ignored by default; CI's `cef` job runs it on Linux:
//!
//!     CEF_PATH=… cargo test --release --features cef --test outside_cef -- --ignored --nocapture
#![cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]

use std::path::{Path, PathBuf};
use std::process::Command;

fn export(out: &Path, step: u32) -> Vec<(String, Vec<u8>)> {
    export_of("film.tsx", out, step)
}

fn export_of(film: &str, out: &Path, step: u32) -> Vec<(String, Vec<u8>)> {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("fixture/outside")
        .join(film);
    let status = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--source")
        .arg(&fixture)
        .args(["--outside", "cef", "--step", &step.to_string(), "--out"])
        .arg(out)
        .status()
        .expect("moga-gpu runs");
    assert!(status.success(), "moga-gpu --outside cef failed on {film}");
    let mut frames: Vec<_> = std::fs::read_dir(out)
        .unwrap()
        .map(|e| e.unwrap().path())
        .map(|p| {
            (
                p.file_name().unwrap().to_string_lossy().into_owned(),
                std::fs::read(&p).unwrap(),
            )
        })
        .collect();
    frames.sort();
    frames
}

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moga-outside-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

#[test]
#[ignore = "needs CEF"]
fn a_page_gives_the_same_frames_every_run() {
    let (a, b, c) = (scratch("a"), scratch("b"), scratch("c"));
    let first = export(&a, 1);
    let second = export(&b, 1);
    assert_eq!(first.len(), 60);
    let same = first.iter().zip(&second).filter(|(x, y)| x == y).count();
    assert_eq!(
        same,
        first.len(),
        "frames that differ between two runs: {}",
        first.len() - same
    );
    let skipped = export(&c, 7);
    for (name, bytes) in &skipped {
        let full = first
            .iter()
            .find(|(n, _)| n == name)
            .expect("frame in the full run");
        assert!(
            &full.1 == bytes,
            "{name}: stepping ahead drew another frame"
        );
    }
    for d in [a, b, c] {
        let _ = std::fs::remove_dir_all(d);
    }
}

/// moga-gpu on a fixture film with these arguments: whether it succeeded, and what it printed on stderr.
fn run(film: &str, args: &[&str]) -> (bool, String) {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("fixture/outside")
        .join(film);
    let out = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--source")
        .arg(&fixture)
        .args(["--outside", "cef"])
        .args(args)
        .output()
        .expect("moga-gpu runs");
    (
        out.status.success(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

/// A frame's pixels (RGBA) and width.
fn pixels(png_bytes: &[u8]) -> (Vec<u8>, usize) {
    let mut reader = png::Decoder::new(std::io::Cursor::new(png_bytes))
        .read_info()
        .unwrap();
    let mut buf = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut buf).unwrap();
    assert_eq!(info.color_type, png::ColorType::Rgba);
    buf.truncate(info.buffer_size());
    (buf, info.width as usize)
}

fn at(frame: &(Vec<u8>, usize), x: usize, y: usize) -> [u8; 3] {
    let i = (y * frame.1 + x) * 4;
    [frame.0[i], frame.0[i + 1], frame.0[i + 2]]
}

fn near(got: [u8; 3], want: [u8; 3], name: &str) {
    assert!(
        got.iter().zip(want).all(|(a, b)| a.abs_diff(b) <= 3),
        "{name}: {got:?}, expected {want:?}"
    );
}

#[test]
#[ignore = "needs CEF"]
fn the_page_contract_draws_each_frame_exactly() {
    let (a, b) = (scratch("pages-a"), scratch("pages-b"));
    let first = export_of("pages.tsx", &a, 1);
    let second = export_of("pages.tsx", &b, 1);
    assert_eq!(first.len(), 60);
    let differ: Vec<_> = first
        .iter()
        .zip(&second)
        .filter(|(x, y)| x != y)
        .map(|(x, _)| x.0.clone())
        .collect();
    assert!(
        differ.is_empty(),
        "frames that differ between two runs: {differ:?}"
    );
    let frame = |n: usize| pixels(&first[n].1);
    let (f0, f30, f59) = (frame(0), frame(30), frame(59));

    // parameters: CSS alone (the left half follows var(--color), keyed red to blue) and moga.onFrame (a bar `size`
    // px wide, 40 + 60 t, in moga.params.color)
    near(at(&f0, 80, 120), [255, 0, 0], "var(--color) at 0 s");
    assert!(
        at(&f59, 80, 120)[2] > 240 && at(&f59, 80, 120)[0] < 15,
        "var(--color) at 1.97 s: {:?}",
        at(&f59, 80, 120)
    );
    near(at(&f0, 190, 90), [255, 0, 0], "onFrame's bar at 0 s");
    near(
        at(&f0, 210, 90),
        [0, 0, 0],
        "past onFrame's bar at 0 s (40 px)",
    );
    assert!(
        at(&f59, 310, 90)[2] > 240,
        "onFrame's bar at 1.97 s (158 px): {:?}",
        at(&f59, 310, 90)
    );

    // a promise from onFrame: the frame waits for its ImageBitmap (its colour steps with the frame)
    near(
        at(&f0, 330, 10),
        [0, 200, 255],
        "onFrame's promise at frame 0",
    );
    near(
        at(&f30, 330, 10),
        [120, 200, 135],
        "onFrame's promise at frame 30",
    );

    // seek: the yellow bar is 150 t px wide, and the page's own requestAnimationFrame loop is never stepped
    near(at(&f30, 140, 230), [255, 204, 0], "seek(1.0)'s bar");
    near(
        at(&f30, 160, 230),
        [0, 0, 0],
        "past seek(1.0)'s bar (150 px)",
    );
    near(at(&f30, 2, 300), [0, 0, 0], "a rAF loop with seek");

    // the video at the page's time: clip.webm's grey is its frame number × 4 (limited range), frames 5 on above black
    for (n, (name, png)) in first.iter().enumerate().skip(5) {
        let v = at(&pixels(png), 480, 270)[0] as f64;
        let shown = (v * 219.0 / 255.0 + 16.0) / 4.0;
        assert!(
            (shown - n as f64).abs() < 0.3,
            "{name}: the video shows frame {shown:.2}"
        );
    }

    // and the same in either order
    let (ok, said) = run("pages.tsx", &["--unexact"]);
    assert!(ok, "pages.tsx is not exact:\n{said}");
    for d in [a, b] {
        let _ = std::fs::remove_dir_all(d);
    }
}

#[test]
#[ignore = "needs CEF"]
fn a_page_that_is_not_exact_or_fails_is_named() {
    let (ok, said) = run("unexact.tsx", &["--unexact"]);
    assert!(!ok, "unexact.html passed --unexact");
    assert!(
        said.contains("html/unexact: frame") && said.contains("unexact.html"),
        "{said}"
    );
    let (ok, said) = run("throws.tsx", &[]);
    assert!(!ok, "a page whose onFrame throws exported");
    assert!(
        said.contains("throws.html") && said.contains("moga.onFrame failed: Error: no picture"),
        "{said}"
    );
}

#[test]
#[ignore = "needs CEF"]
fn a_failed_page_stops_the_encode_at_its_first_bad_frame() {
    let dir = scratch("failed-encode");
    std::fs::create_dir_all(&dir).unwrap();
    let result = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside"))
        .args([
            "--source",
            "throws.tsx",
            "--outside",
            "cef",
            "--encoder",
            "ffmpeg",
            "--encode",
        ])
        .arg(dir.join("bad.mp4"))
        .output()
        .unwrap();
    let _ = std::fs::remove_dir_all(dir);
    let err = String::from_utf8_lossy(&result.stderr);
    assert!(!result.status.success(), "{err}");
    assert!(
        err.contains("throws.html") && err.contains("frame 15:") && err.contains("no picture"),
        "{err}"
    );
    assert_eq!(err.matches("html throws.html at").count(), 1, "{err}");
    assert!(!String::from_utf8_lossy(&result.stdout).contains(" frames of "));
}

#[test]
#[ignore = "needs CEF"]
fn a_page_whose_file_does_not_load_is_named() {
    let (ok, said) = run("missing.tsx", &[]);
    assert!(!ok, "a page whose module is missing exported");
    assert!(said.contains("gone.js did not load"), "{said}");
    // the web version draws such a page without them and says which (docs/web-page-capture.md)
    for (film, file) in [
        ("missing-picture.tsx", "gone.png"),
        ("missing-style.tsx", "gone.css"),
    ] {
        let (ok, said) = run(film, &[]);
        assert!(!ok, "{film} exported");
        assert!(said.contains(&format!("{file} did not load")), "{said}");
    }
}

/// A project with a film of `pages` (name, html), 80 px wide each and side by side.
fn film_of(name: &str, pages: &[(&str, &str)]) -> PathBuf {
    let project = scratch(name);
    std::fs::create_dir_all(&project).unwrap();
    let mut layers = String::new();
    for (i, (page, html)) in pages.iter().enumerate() {
        std::fs::write(project.join(format!("{page}.html")), html).unwrap();
        let x = i * 80 + 40;
        layers += &format!(
            r#"<Html id="{page}" x={{{x}}} y={{40}} w={{80}} h={{80}} src="{page}.html" />"#
        );
    }
    let width = pages.len() * 80;
    let film = format!(
        r##"export default (<Composition id="film" width={{{width}}} height={{80}} fps={{30}} duration={{0.1}} background="#000000">{layers}</Composition>);"##
    );
    std::fs::write(project.join("film.tsx"), film).unwrap();
    project
}

/// A script that is not JavaScript is named, with its line (#3113): a server's "not found" page kept as one, which a
/// script of the page's imports. A `%` in its name stands for itself.
#[test]
#[ignore = "needs CEF"]
fn a_script_that_does_not_read_is_named() {
    let project = film_of(
        "mistake",
        &[(
            "card",
            r#"<!doctype html><script type=module src="lib/start.js"></script>"#,
        )],
    );
    std::fs::create_dir_all(project.join("lib")).unwrap();
    std::fs::write(project.join("lib/start.js"), "import './100%.js'").unwrap();
    std::fs::write(project.join("lib/100%.js"), "\n<!doctype html>").unwrap();
    let (ok, said) = run(project.join("film.tsx").to_str().unwrap(), &[]);
    let _ = std::fs::remove_dir_all(&project);
    assert!(!ok, "a page whose script does not read exported");
    assert!(
        said.contains("SyntaxError") && said.contains("(lib/100%.js:2)"),
        "{said}"
    );
}

/// A page imports three.js by name with no import map of its own (#3029), and MOGA's own copy is what it gets: there is
/// no network here. A page's own import map still says what the names it has are.
#[test]
#[ignore = "needs CEF"]
fn a_page_has_the_three_js_moga_ships_by_name() {
    use std::io::Write;
    use std::process::Stdio;
    let scene = "<!doctype html><style>body{margin:0}</style><script type=module>
        import * as THREE from 'three';
        import { Pass } from 'three/addons/postprocessing/Pass.js';
        const scene = new THREE.Scene(), gl = new THREE.WebGLRenderer();
        scene.background = new THREE.Color(new Pass().isPass ? 0xff0000 : 0xffffff);
        gl.setSize(80, 84);
        document.body.append(gl.domElement);
        moga.onFrame(() => gl.render(scene, new THREE.PerspectiveCamera()));
        </script>";
    let own = r#"<!doctype html>
        <script type="importmap">{"imports":{"three":"data:text/javascript,export default 'rgb(0,0,255)'"}}</script>
        <script type="module">import colour from 'three'; document.documentElement.style.background = colour;</script>"#;
    let pages = [("scene", scene, [255, 0, 0]), ("own", own, [0, 0, 255])];
    let project = film_of("three", &pages.map(|(name, html, _)| (name, html)));
    let offline = |command: &mut Command| {
        for proxy in ["http_proxy", "https_proxy"] {
            command.env(proxy, "http://127.0.0.1:9");
        }
        command.env_remove("no_proxy");
    };

    let out = project.join("out");
    let mut export = Command::new(env!("CARGO_BIN_EXE_moga-gpu"));
    offline(&mut export);
    let done = export
        .arg("--source")
        .arg(project.join("film.tsx"))
        .args(["--outside", "cef", "--out"])
        .arg(&out)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&done.stderr);
    assert!(done.status.success(), "{said}");
    for frame in frames_in(&out) {
        let frame = pixels(&frame);
        for (i, (name, _, colour)) in pages.iter().enumerate() {
            near(at(&frame, i * 80 + 40, 40), *colour, name);
        }
    }

    let mut preview = Command::new(env!("CARGO_BIN_EXE_moga-gpu"));
    offline(&mut preview);
    let mut child = preview
        .arg("--pages")
        .arg(&project)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    for (name, _, colour) in pages {
        let ask = serde_json::json!({ "budget": 200, "pages": [{
            "key": name, "src": format!("{name}.html"), "t": 0.1, "frame": 3, "fps": 30.0, "css": [80, 80],
            "scale": 1.0, "width": 80, "height": 80, "params": [], "duration": 2.0, "owed": true,
        }]});
        let (answer, bytes) = (0..150)
            .find_map(|_| {
                stdin.write_all(&framed(&ask, &[])).unwrap();
                stdin.flush().unwrap();
                let (answer, bytes) = read_framed(&mut stdout).expect("an answer");
                assert_eq!(answer["errors"], serde_json::json!([]), "{name}");
                (answer["pages"][0]["frame"] == 3).then_some((answer, bytes))
            })
            .unwrap_or_else(|| panic!("{name}: no picture"));
        let from = answer["pages"][0]["offset"].as_u64().unwrap() as usize;
        near(at(&(bytes[from..].to_vec(), 80), 40, 40), colour, name);
    }
    drop(stdin);
    let _ = child.wait();
    let _ = std::fs::remove_dir_all(&project);
}

/// A page goes on without a script the browser cannot load, so the picture lacks what the script draws (#3029).
#[test]
#[ignore = "needs CEF"]
fn a_page_whose_script_cannot_load_says_why() {
    let module = |script: &str| format!("<!doctype html><script type=module>{script}</script>");
    let export = |name: &str, html: &str| {
        let project = film_of(name, &[(name, html)]);
        let said = run(project.join("film.tsx").to_str().unwrap(), &[]);
        let _ = std::fs::remove_dir_all(&project);
        said
    };
    for (name, script, why) in [
        ("name", "import 'nobody-has-this'", "nobody-has-this"),
        ("late-name", "import('nobody-has-this')", "nobody-has-this"),
        (
            "export",
            "import { gone } from 'data:text/javascript,export default 1'",
            "gone",
        ),
        ("written", "const a = ;", "Unexpected token"),
        ("addon", "import 'three/addons/gone.js'", "gone.js"),
        (
            "stackless",
            "Error.stackTraceLimit = 0; import('nobody-has-this')",
            "nobody-has-this",
        ),
        // a file that came, but is no JavaScript (#3039): the browser says so only in its console
        ("kind", "import 'data:text/plain,1'", "text/plain"),
        (
            "json",
            "import a from 'data:text/javascript,1' with { type: 'json' }",
            "JSON module",
        ),
    ] {
        let (ok, said) = export(name, &module(script));
        assert!(!ok, "{name} exported");
        assert!(said.contains(&format!("{name}.html")), "{said}");
        assert!(said.contains(why), "{said}");
    }
    // what the page's own code meets, or waits for, is the page's affair, with its call in the error's stack or not (#3034)
    let own = [
        "import('nobody-has-this').catch(() => {}); JSON.parse('{')",
        "WebAssembly.instantiateStreaming(fetch('data:text/plain,x'))",
        "new Response('x', { headers: { 'content-type': 'multipart/form-data; boundary=a' } }).formData()",
        "import.meta.resolve('nobody-has-this')",
        "Error.stackTraceLimit = 0; null.x",
    ];
    let (ok, said) = export("own", &own.map(module).concat());
    assert!(ok, "{said}");
}

#[test]
#[ignore = "needs CEF"]
fn a_page_with_seek_goes_back_in_time_without_a_reload() {
    // --unexact draws every frame again in reverse order: each an earlier frame than the one before
    let (ok, said) = run("seek.tsx", &["--unexact"]);
    assert!(ok, "{said}");
    assert!(
        said.contains("pages loaded again to go back in time: 0"),
        "{said}"
    );
    let (ok, said) = run("film.tsx", &["--unexact"]);
    assert!(ok, "{said}");
    assert!(
        !said.contains("pages loaded again to go back in time: 0"),
        "a page without seek must load again: {said}"
    );
    // a reloaded page that draws its first frame late: Chromium shows the old document's last picture until then (#1433)
    let (ok, said) = run("slow.tsx", &["--unexact"]);
    assert!(ok, "{said}");
}

#[test]
#[ignore = "needs CEF"]
fn a_page_sized_by_moga_height_fills_its_element_exactly() {
    // the viewport is 4 px taller than the element (the frame marker under it); --moga-height is the element's own
    let out = scratch("size");
    let frames = export_of("size.tsx", &out, 1);
    let mut reader = png::Decoder::new(std::io::Cursor::new(&frames[0].1))
        .read_info()
        .unwrap();
    let mut buf = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut buf).unwrap();
    let at = |x: usize, y: usize| {
        let i = (y * info.width as usize + x) * 4;
        [buf[i], buf[i + 1], buf[i + 2]]
    };
    // red down to the element's last row (179) and no further; the white line at half its height
    assert_eq!(at(100, 0), [255, 0, 0]);
    assert_eq!(
        at(100, 179),
        [255, 0, 0],
        "the page ends before its element does"
    );
    assert_eq!(at(100, 180), [0, 0, 0]);
    assert_eq!(
        at(100, 90),
        [255, 255, 255],
        "half the page's height is not half the element's"
    );
    assert_eq!(at(100, 89), [255, 0, 0]);
    let _ = std::fs::remove_dir_all(out);
}

#[test]
#[ignore = "needs CEF"]
fn a_page_that_grows_past_its_edge_is_drawn_without_scrollbars() {
    // a scrollbar along the bottom lay over the frame marker, and the export waited for a frame that had come (#2416)
    let out = scratch("overflow");
    let frames = export_of("overflow.tsx", &out, 1);
    assert_eq!(frames.len(), 9);
    let (page, bar) = ([0, 0, 255], [255, 204, 0]);
    for (name, bytes) in &frames {
        let frame = pixels(bytes);
        near(
            at(&frame, 200, 177),
            page,
            &format!("{name}, along the bottom"),
        );
        near(
            at(&frame, 317, 120),
            page,
            &format!("{name}, along the right"),
        );
    }
    let last = pixels(&frames[8].1);
    near(at(&last, 319, 50), bar, "the wide bar at the right edge");
    near(at(&last, 50, 179), bar, "the tall bar at the bottom edge");
    let _ = std::fs::remove_dir_all(out);
}

#[test]
#[ignore = "needs CEF"]
fn a_page_that_draws_with_webgl_is_drawn_with_its_picture() {
    // WebGL is SwiftShader's on Linux, and on Windows where there is no GPU (#1547)
    let out = scratch("webgl");
    let frames = export_of("webgl.tsx", &out, 1);
    let frame = pixels(&frames[0].1);
    near(at(&frame, 160, 90), [0, 255, 0], "a WebGL page");
    let _ = std::fs::remove_dir_all(out);
}

#[test]
#[ignore = "needs CEF"]
fn an_imported_page_draws_at_a_nonzero_frame() {
    let out = scratch("imported-webgl");
    let frames = export_of("imported-webgl.tsx", &out, 1);
    let frame = pixels(&frames[1].1);
    near(at(&frame, 160, 90), [0, 255, 0], "an imported WebGL page");
    let _ = std::fs::remove_dir_all(out);
}

#[test]
#[ignore = "needs CEF"]
fn a_source_named_from_its_own_folder_finds_its_pages() {
    // `--source size.tsx` from the fixture's folder: the project's folder is the working folder
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside");
    let out = scratch("bare");
    let said = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .current_dir(&dir)
        .args(["--source", "size.tsx", "--outside", "cef", "--out"])
        .arg(&out)
        .output()
        .expect("moga-gpu runs");
    let err = String::from_utf8_lossy(&said.stderr);
    assert!(said.status.success(), "{err}");
    // the engine's own lines: Chromium's logs on Linux name a missing D-Bus socket "No such file" too
    assert!(
        !err.lines()
            .any(|l| l.starts_with("moga-gpu") && l.contains("No such file")),
        "{err}"
    );
    let _ = std::fs::remove_dir_all(out);
}

/// One framed message of `moga-gpu --pages` (server/pages.ts): [u32 LE n][n bytes JSON][u32 LE m][m bytes].
fn framed(json: &serde_json::Value, bytes: &[u8]) -> Vec<u8> {
    let j = json.to_string();
    let mut out = vec![];
    for part in [j.as_bytes(), bytes] {
        out.extend_from_slice(&(part.len() as u32).to_le_bytes());
        out.extend_from_slice(part);
    }
    out
}

/// The next answer, or None when the server closed its end (it ended).
fn read_framed(r: &mut impl std::io::Read) -> Option<(serde_json::Value, Vec<u8>)> {
    let mut part = || -> std::io::Result<Vec<u8>> {
        let mut len = [0u8; 4];
        r.read_exact(&mut len)?;
        let mut buf = vec![0u8; u32::from_le_bytes(len) as usize];
        r.read_exact(&mut buf)?;
        Ok(buf)
    };
    let json = part().ok()?;
    Some((serde_json::from_slice(&json).unwrap(), part().ok()?))
}

#[test]
#[ignore = "needs CEF"]
fn the_page_server_says_what_a_page_draws_in_a_place() {
    // docs/decisions/html-pages.md#picking-what-a-page-draws: asked at a later second, it answers from where things are then
    use std::io::Write;
    use std::process::Stdio;
    let dir = scratch("pages-parts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("site.html"),
        "<!doctype html><style>div{position:absolute;top:20px;width:60px;height:60px;background:#36c}</style>\
         <div id=still style='left:10px'></div><div id=mover>数据库</div>\
         <script>const draw=()=>{mover.style.left=performance.now()/10+'px';requestAnimationFrame(draw)};draw()</script>",
    )
    .unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--pages")
        .arg(&dir)
        .args(["--memory-budget", "4294967296", "0"])
        .env("MOGA_HOME", scratch("pages-parts-home"))
        .current_dir(&dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("moga-gpu --pages runs");
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    let ask = serde_json::json!({ "parts": [190.0, 0.0, 90.0, 120.0], "pages": [{
        "key": "site.html#pick", "src": "site.html", "t": 2.0, "frame": 60, "fps": 30.0,
        "css": [320, 180], "scale": 1.0, "width": 320, "height": 180, "params": [], "duration": 3.0, "owed": true,
    }]});
    stdin.write_all(&framed(&ask, &[])).unwrap();
    stdin.flush().unwrap();
    let said = read_framed(&mut stdout).expect("an answer").0;
    // far on, it takes minutes to get there: told that nobody waits, it answers the next ask, back where it was
    let mut far = ask.clone();
    (far["pages"][0]["t"], far["pages"][0]["frame"]) = (20_000.0.into(), 600_000.into());
    let stop = serde_json::json!({ "stop": true });
    for message in [&far, &stop, &ask] {
        stdin.write_all(&framed(message, &[])).unwrap();
        stdin.flush().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
    let left = read_framed(&mut stdout).expect("an answer").0;
    assert_eq!(left["error"], "nobody waits for it", "{left}");
    let again = read_framed(&mut stdout).expect("an answer").0;
    assert_eq!(again, said);
    drop(stdin);
    let _ = child.wait();
    let parts = said["parts"].as_array().unwrap_or_else(|| panic!("{said}"));
    assert_eq!(parts.len(), 1, "{said}");
    assert_eq!(
        (&parts[0]["name"], &parts[0]["text"]),
        (&"div#mover".into(), &"数据库".into()),
        "{said}"
    );
}

#[test]
#[ignore = "needs CEF"]
fn the_page_server_hands_back_a_page_at_its_frame() {
    // the desktop Studio's page server (docs/decisions/gpu-engine.md, "Html pages in the Studio"): asked for the
    // fixture page at frame 3, it answers that frame's pixels once the page has loaded and reached it
    use std::io::Write;
    use std::process::Stdio;
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside");
    // its stderr in a file (Chromium logs plenty: a pipe nobody reads would fill), told when the server ends early
    let log = std::env::temp_dir().join(format!("moga-pages-{}.log", std::process::id()));
    let home = scratch("pages-home");
    let mut child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--pages")
        .arg(&dir)
        .args(["--memory-budget", "4294967296", "0"])
        .env("MOGA_HOME", &home)
        .current_dir(&dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(std::fs::File::create(&log).unwrap())
        .spawn()
        .expect("moga-gpu --pages runs");
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    let ask = serde_json::json!({ "budget": 200, "pages": [{
        "key": "page.html#0", "src": "page.html", "t": 0.1, "frame": 3, "fps": 30.0,
        "css": [320, 180], "scale": 1.0, "width": 320, "height": 180, "params": [], "duration": 2.0, "owed": true,
    }]});
    let mut got = None;
    for _ in 0..150 {
        stdin.write_all(&framed(&ask, &[])).unwrap();
        stdin.flush().unwrap();
        let Some((json, bytes)) = read_framed(&mut stdout) else {
            let status = child.wait().unwrap();
            let said = std::fs::read_to_string(&log).unwrap_or_default();
            let tail: Vec<&str> = said
                .lines()
                .rev()
                .take(40)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            panic!(
                "the page server ended ({status}) before answering; its stderr:\n{}",
                tail.join("\n")
            );
        };
        assert_eq!(json["errors"], serde_json::json!([]), "{json}");
        if let Some(p) = json["pages"].as_array().and_then(|p| p.first())
            && p["frame"] == 3
        {
            got = Some((p.clone(), bytes));
            break;
        }
    }
    // A bake and a preview share a browser but write into different textures. Asking for
    // the same frame on a new target must give the picture again, even without a disk cache.
    let mut bake = ask.clone();
    bake["bake"] = serde_json::json!(true);
    stdin.write_all(&framed(&bake, &[])).unwrap();
    stdin.flush().unwrap();
    let (answer, _) = read_framed(&mut stdout).unwrap();
    assert_eq!(
        answer["baked"],
        serde_json::json!(["page.html#0"]),
        "{answer}"
    );
    let mut next = ask.clone();
    for key in ["page.html#1", "page.html#2"] {
        next["pages"][0]["key"] = serde_json::json!(key);
        let mut pixels = None;
        for _ in 0..20 {
            stdin.write_all(&framed(&next, &[])).unwrap();
            stdin.flush().unwrap();
            let (answer, bytes) = read_framed(&mut stdout).unwrap();
            assert_eq!(answer["errors"], serde_json::json!([]));
            if answer["pages"][0]["frame"] == 3 {
                pixels = Some(bytes);
                break;
            }
        }
        let bytes = pixels.expect("frame 3 on the new target");
        assert!(bytes.chunks_exact(4).any(|p| p[3] != 0), "empty {key}");
    }
    // the picture it holds is said to MOGA's other processes (written once a second), and taken back as it ends
    let memory = home.join("memory");
    let report = memory.join(format!("{}.json", child.id()));
    let holds = || {
        let said: serde_json::Value = serde_json::from_slice(&std::fs::read(&report).ok()?).ok()?;
        Some(said["mib"].as_u64()? > said["later"].as_u64()?)
    };
    let began = std::time::Instant::now();
    while holds() != Some(true) {
        assert!(
            began.elapsed().as_secs() < 30,
            "the page server never said what it holds"
        );
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    drop(stdin);
    let _ = child.wait();
    let left: Vec<_> = std::fs::read_dir(&memory).unwrap().flatten().collect();
    assert!(left.is_empty(), "left behind: {left:?}");
    let _ = std::fs::remove_dir_all(&home);
    let _ = std::fs::remove_file(&log);
    let (page, bytes) = got.expect("frame 3 of the page within 150 asks");
    assert_eq!(
        (page["width"].as_u64(), page["height"].as_u64()),
        (Some(320), Some(180))
    );
    assert_eq!(bytes.len(), 320 * 180 * 4);
    // the page drew something: not every pixel the same
    assert!(bytes.chunks(4).any(|p| p != &bytes[..4]), "a blank page");
}

/// A page server on the fixture's folder, asked one message at a time.
struct Server {
    child: std::process::Child,
    log: PathBuf,
}

impl Server {
    fn new(name: &str) -> Self {
        use std::process::Stdio;
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside");
        let log =
            std::env::temp_dir().join(format!("moga-pages-{name}-{}.log", std::process::id()));
        let child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
            .arg("--pages")
            .arg(&dir)
            .current_dir(&dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(std::fs::File::create(&log).unwrap())
            .spawn()
            .expect("moga-gpu --pages runs");
        Self { child, log }
    }

    fn ask(&mut self, budget: u64, pages: &[serde_json::Value]) -> (serde_json::Value, Vec<u8>) {
        self.send(&serde_json::json!({ "budget": budget, "pages": pages }));
        self.read()
    }

    fn send(&mut self, ask: &serde_json::Value) {
        use std::io::Write;
        let stdin = self.child.stdin.as_mut().unwrap();
        stdin.write_all(&framed(ask, &[])).unwrap();
        stdin.flush().unwrap();
    }

    fn read(&mut self) -> (serde_json::Value, Vec<u8>) {
        read_framed(self.child.stdout.as_mut().unwrap())
            .unwrap_or_else(|| panic!("{}", std::fs::read_to_string(&self.log).unwrap_or_default()))
    }

    /// The rest of the answers to an ask of several frames a page (`gone`): each picture's place in the ask, the frame
    /// it is of, its pixels, and when it came.
    fn rest(&mut self) -> Vec<(usize, i64, Vec<u8>, std::time::Instant)> {
        let mut got = vec![];
        loop {
            let (json, bytes) = self.read();
            assert_eq!(json["errors"], serde_json::json!([]), "{json}");
            if json["last"] == true {
                return got;
            }
            for p in json["pages"].as_array().unwrap() {
                let (from, len) = (p["offset"].as_u64().unwrap(), p["len"].as_u64().unwrap());
                got.push((
                    p["at"].as_u64().unwrap() as usize,
                    p["frame"].as_i64().unwrap(),
                    bytes[from as usize..(from + len) as usize].to_vec(),
                    std::time::Instant::now(),
                ));
            }
        }
    }

    /// Asked until every page gives its frame: the pixels of each, and how many browsers were opened by then.
    fn whole(&mut self, pages: &[serde_json::Value]) -> (Vec<(Vec<u8>, usize)>, u64) {
        let mut got: Vec<Option<(Vec<u8>, usize)>> = vec![None; pages.len()];
        for _ in 0..200 {
            let (json, bytes) = self.ask(100, pages);
            assert_eq!(json["errors"], serde_json::json!([]), "{json}");
            for p in json["pages"].as_array().unwrap() {
                let i = pages.iter().position(|w| w["key"] == p["key"]).unwrap();
                if p["frame"] == pages[i]["frame"] {
                    let at = p["offset"].as_u64().unwrap() as usize;
                    let len = p["len"].as_u64().unwrap() as usize;
                    let width = p["width"].as_u64().unwrap() as usize;
                    got[i] = Some((bytes[at..at + len].to_vec(), width));
                }
            }
            if got.iter().all(Option::is_some) {
                let browsers = json["browsers"].as_u64().unwrap();
                return (got.into_iter().flatten().collect(), browsers);
            }
        }
        panic!("not whole in 200 asks: {pages:?}");
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.log);
    }
}

fn placed(
    src: &str,
    n: usize,
    frame: i64,
    params: &[(&str, serde_json::Value)],
) -> serde_json::Value {
    serde_json::json!({
        "key": format!("{src}#{n}"), "src": src, "t": frame as f64 / 30.0, "frame": frame, "fps": 30.0,
        "css": [320, 180], "scale": 1.0, "width": 320, "height": 180, "duration": 9.0, "owed": true,
        "params": params,
    })
}

const CARDS: [([u8; 3], usize); 4] = [
    ([255, 0, 0], 40),
    ([0, 255, 0], 80),
    ([0, 0, 255], 120),
    ([255, 255, 0], 160),
];

/// A card of params.html: its colour in its left half (CSS) and in a bar `size` px wide in its right half (onFrame).
fn is_card(
    frame: &(Vec<u8>, usize),
    (x, y): (usize, usize),
    (colour, size): ([u8; 3], usize),
    name: &str,
) {
    near(at(frame, x + 80, y + 120), colour, name);
    near(at(frame, x + 160 + size - 4, y + 90), colour, name);
    if size < 156 {
        near(at(frame, x + 160 + size + 4, y + 90), [0; 3], name);
    }
}

/// A preview shown smaller has its pages painted smaller and laid out as they are: ten hairlines above a bar
/// push it down by their own width, a page asks its size and finds its whole one, and a page gone back in time (loaded again) too.
#[test]
#[ignore = "needs CEF"]
fn a_page_painted_smaller_is_laid_out_as_the_whole_one() {
    let mut server = Server::new("smaller");
    let mut smaller = |frame: i64, height: u32, scale: f64| {
        let mut page = placed("whole.html", 0, frame, &[]);
        let px = |v: u32| (f64::from(v) * scale) as u32;
        page["css"] = serde_json::json!([320, height]);
        page["scale"] = scale.into();
        page["width"] = px(320).into();
        page["height"] = px(height).into();
        server.whole(&[page]).0.remove(0)
    };
    // a height a quarter does not divide is painted at a half
    for (frame, height, scale) in [
        (5, 180, 1.0),
        (6, 180, 0.5),
        (7, 181, 0.5),
        (8, 180, 0.25),
        (2, 180, 0.25),
    ] {
        let got = smaller(frame, height, scale);
        let name = format!("frame {frame} at {scale}");
        let css = |x: f64, y: f64| at(&got, (x * scale) as usize, (y * scale) as usize);
        near(css(40.0, 100.0), [0, 255, 0], &name);
        // the bar of 40 px under ten lines of 1 px and a gap of 30
        near(css(200.0, 34.0), [0, 0, 0], &name);
        near(css(200.0, 44.0), [255, 0, 0], &name);
        near(css(200.0, 74.0), [255, 0, 0], &name);
        near(css(200.0, 86.0), [0, 0, 0], &name);
        // nothing of the marker under it
        let last = got.0.len() / 4 / got.1 - 1;
        near(at(&got, 2, last), [0, 0, 255], &name);
    }
}

#[test]
#[ignore = "needs CEF"]
fn cards_of_one_page_share_a_browser_and_each_show_their_own() {
    let mut server = Server::new("cards");
    for frame in 0..40 {
        let cards: Vec<_> = CARDS
            .iter()
            .enumerate()
            .map(|(n, (colour, size))| {
                // the sizes change from frame to frame, as keyed parameters do
                let size = size - (frame % 3) as usize;
                let params = [
                    ("color", serde_json::json!({ "type": "color", "value": [colour[0], colour[1], colour[2], 255] })),
                    ("size", serde_json::json!({ "type": "number", "value": size as f64 })),
                ];
                placed("params.html", n, frame, &params)
            })
            .collect();
        let (got, browsers) = server.whole(&cards);
        for (n, (colour, size)) in CARDS.iter().enumerate() {
            let size = size - (frame % 3) as usize;
            is_card(
                &got[n],
                (0, 0),
                (*colour, size),
                &format!("card {n} at frame {frame}"),
            );
        }
        assert_eq!(browsers, 1, "at frame {frame}");
    }
    // and of other times: seek.html draws a bar 150 t px wide
    for frame in 0..20 {
        let two = [(0, frame + 20), (1, frame)];
        let pages: Vec<_> = two
            .iter()
            .map(|&(n, f)| placed("seek.html", n, f, &[]))
            .collect();
        let (got, browsers) = server.whole(&pages);
        assert_ne!(got[0].0, got[1].0, "at frame {frame}");
        assert_eq!(browsers, 2, "at frame {frame}");
    }
}

#[test]
#[ignore = "needs CEF"]
fn cards_of_one_page_are_exported_each_with_their_own() {
    let out = scratch("cards");
    let frames = export_of("cards.tsx", &out, 1);
    assert_eq!(frames.len(), 15);
    for (name, png) in &frames {
        let frame = pixels(png);
        for (n, card) in CARDS.iter().enumerate() {
            is_card(
                &frame,
                (n % 2 * 320, n / 2 * 180),
                *card,
                &format!("{name} card {n}"),
            );
        }
    }
    let _ = std::fs::remove_dir_all(out);
    let (ok, said) = run("cards.tsx", &["--unexact"]);
    assert!(ok, "{said}");
    assert!(said.contains("browsers opened: 1\n"), "{said}");
}

#[test]
#[ignore = "needs CEF"]
fn a_page_slower_than_the_film_still_moves() {
    // late.html takes 50 ms a frame; asked for a new one every 33 ms, as playing asks
    let mut server = Server::new("late");
    server.whole(&[placed("late.html", 0, 0, &[])]);
    let start = std::time::Instant::now();
    let (mut shown, mut frame) = (vec![], 0);
    while frame < 90 {
        frame = (start.elapsed().as_secs_f64() * 30.0) as i64 + 1;
        let (json, bytes) = server.ask(12, &[placed("late.html", 0, frame, &[])]);
        if !bytes.is_empty() {
            let of = (bytes, 320);
            // its bar is a pixel a frame
            let bar = (0..320).filter(|&x| at(&of, x, 90)[0] > 127).count() as i64;
            assert!(bar <= frame, "{bar} past {frame}");
            if json["pages"][0]["frame"] == frame {
                assert_eq!(bar, frame, "called exact");
            }
            if shown.last() != Some(&bar) {
                shown.push(bar);
            }
        }
    }
    assert!(shown.len() > 20, "{shown:?}");
    assert!(shown.is_sorted(), "{shown:?}");
}

/// The bar of late.html is a pixel wide for each frame.
fn bar_of(bytes: Vec<u8>) -> i64 {
    let of = (bytes, 320);
    (0..320).filter(|&x| at(&of, x, 90)[0] > 127).count() as i64
}

/// Several frames of each page asked for at once: each comes in a message of its own as soon as it is drawn, with its
/// own picture, and a slow page beside them holds up none.
#[test]
#[ignore = "needs CEF"]
fn frames_asked_for_together_come_one_after_another() {
    let mut server = Server::new("ahead");
    let all = ["seek.html", "params.html", "unexact.html", "late.html"];
    let first: Vec<_> = (all.iter()).map(|src| placed(src, 0, 0, &[])).collect();
    server.whole(&first);
    // each frame drawn alone first, to compare with
    let frames = 1..7;
    let mut alone = vec![];
    for frame in frames.clone() {
        alone.push(server.whole(&[placed("seek.html", 0, frame, &[])]).0);
    }
    server.whole(&first);
    let mut pages = vec![];
    for frame in frames.clone() {
        pages.extend(all.map(|src| placed(src, 0, frame, &[])));
    }
    let gone: Vec<f64> = (0..pages.len())
        .map(|i| 1e6 + (i / all.len()) as f64)
        .collect();
    server.send(&serde_json::json!({ "budget": 20000, "pages": pages, "gone": gone }));
    let got = server.rest();
    let of = |src: &str| -> Vec<_> {
        (got.iter())
            .filter(|(i, ..)| pages[*i]["src"] == src)
            .collect()
    };
    for src in all {
        let shown: Vec<i64> = of(src).iter().map(|(_, frame, ..)| *frame).collect();
        assert_eq!(shown, frames.clone().collect::<Vec<_>>(), "{src}");
    }
    for ((_, frame, bytes, _), alone) in of("seek.html").iter().zip(&alone) {
        assert!(*bytes == alone[0].0, "seek.html at {frame} is another's");
    }
    for (_, frame, bytes, _) in of("late.html") {
        assert_eq!(bar_of(bytes.clone()), *frame);
    }
    // beside a page that never gives its frame, the others still give all of theirs
    server.whole(&[placed("never.html", 0, 0, &[])]);
    let pages: Vec<_> = (7..13)
        .flat_map(|frame| {
            ["never.html", "seek.html", "params.html"].map(|src| placed(src, 0, frame, &[]))
        })
        .collect();
    let gone: Vec<f64> = (0..pages.len()).map(|i| 1e6 + (i / 3) as f64).collect();
    server.send(&serde_json::json!({ "budget": 5000, "pages": pages, "gone": gone }));
    let got = server.rest();
    let of = |src: &str| -> Vec<i64> {
        (got.iter())
            .filter(|(i, ..)| pages[*i]["src"] == src)
            .map(|(_, frame, ..)| *frame)
            .collect()
    };
    for src in ["seek.html", "params.html"] {
        assert_eq!(of(src), (7..13).collect::<Vec<_>>(), "{src}");
    }
    assert!(
        of("never.html").iter().all(|&f| f < 0),
        "{:?}",
        of("never.html")
    );
}

/// A page slower than the film passes over the frames that would come too late: what it gives is still on screen.
#[test]
#[ignore = "needs CEF"]
fn a_slow_page_passes_over_frames_that_would_come_too_late() {
    let mut server = Server::new("behind");
    server.whole(&[placed("late.html", 0, 0, &[])]);
    let pages: Vec<_> = (1..=30)
        .map(|frame| placed("late.html", 0, frame, &[]))
        .collect();
    // on screen from the ask on, a thirtieth of a second each
    let gone: Vec<f64> = (1..=30).map(|n| n as f64 * 1000.0 / 30.0).collect();
    let asked = std::time::Instant::now();
    server.send(&serde_json::json!({ "budget": 5000, "pages": pages, "gone": gone }));
    let got = server.rest();
    let shown: Vec<i64> = got.iter().map(|(_, frame, ..)| *frame).collect();
    assert!(shown.is_sorted() && shown.len() < 25, "{shown:?}");
    assert!(shown.len() > 2, "{shown:?}");
    for (_, frame, bytes, _) in &got {
        assert_eq!(bar_of(bytes.clone()), *frame);
    }
    // it never falls behind for good: the last is given about when it is due
    let last = got.last().unwrap();
    assert!((last.3 - asked).as_secs_f64() < 3.0, "{:?}", last.3 - asked);
    // how slow it is is known by now: a frame that is gone in a moment is not begun
    let pages = [40, 41, 42].map(|frame| placed("late.html", 0, frame, &[]));
    server.send(
        &serde_json::json!({ "budget": 5000, "pages": pages, "gone": [1.0, 1e6, 1e6 + 1.0] }),
    );
    let got = server.rest();
    let shown: Vec<i64> = got.iter().map(|(_, frame, ..)| *frame).collect();
    assert_eq!(shown, [41, 42]);
}

/// An ask of many frames ends as soon as another waits, or is told to stop.
#[test]
#[ignore = "needs CEF"]
fn an_ask_of_many_frames_makes_way_for_the_next() {
    let mut server = Server::new("way");
    server.whole(&[placed("late.html", 0, 0, &[])]);
    let ahead = |from: i64| {
        let pages: Vec<_> = (from..from + 40)
            .map(|frame| placed("late.html", 0, frame, &[]))
            .collect();
        serde_json::json!({ "budget": 20000, "gone": (0..40).map(|n| 1e6 + n as f64).collect::<Vec<_>>(), "pages": pages })
    };
    // 40 frames of 50 ms each would take two seconds
    server.send(&ahead(1));
    server
        .send(&serde_json::json!({ "budget": 5000, "pages": [placed("late.html", 0, 100, &[])] }));
    assert!(server.rest().len() < 20);
    let (json, _) = server.read();
    assert_eq!(json["pages"][0]["frame"], 100, "{json}");
    server.send(&ahead(101));
    server.send(&serde_json::json!({ "stop": true }));
    assert!(server.rest().len() < 20);
    // a stop with nothing to stop has no answer
    server.send(&serde_json::json!({ "stop": true }));
    let (got, _) = server.whole(&[placed("late.html", 0, 200, &[])]);
    assert_eq!(bar_of(got[0].0.clone()), 200);
}

/// A page whose picture is there by the time it is waited for is one that is done too (#2730): opening another page takes
/// the page server longer than a quick page takes to draw.
#[test]
#[ignore = "needs CEF"]
fn a_page_done_before_it_is_waited_for_ends_the_wait() {
    let mut server = Server::new("done");
    let mut frame = 0;
    for n in 0..12 {
        frame += 1;
        server.whole(&[placed("seek.html", 0, frame, &[])]);
        frame += 1;
        let mut never = placed("never.html", 0, frame, &[]);
        // a size of its own opens a browser of its own
        never["css"] = serde_json::json!([320 + n, 180]);
        let pages = [placed("seek.html", 0, frame, &[]), never];
        let started = std::time::Instant::now();
        server
            .send(&serde_json::json!({ "budget": 5000, "pages": pages, "gone": [1500.0, 1501.0] }));
        let got = server.rest();
        let (_, shown, _, came) = got.iter().find(|(at, ..)| *at == 0).expect("no picture");
        assert_eq!(*shown, frame);
        assert!(
            (*came - started).as_millis() < 700,
            "it waited for its budget"
        );
    }
}

/// A page that has drawn nothing yet sends nothing: its picture is empty, and shown it is a flash.
#[test]
#[ignore = "needs CEF"]
fn a_page_sends_nothing_until_it_has_drawn() {
    let mut server = Server::new("empty");
    // page.html is opaque; asked for under a key, then another (a placement that comes), each new to the server
    for n in 0..3 {
        let page = [placed("page.html", n, 3, &[])];
        let mut asks = 0;
        loop {
            // no time to draw in: the page loads, and goes on, between the answers
            let (json, bytes) = server.ask(1, &page);
            assert_eq!(json["errors"], serde_json::json!([]), "{json}");
            let sent = json["pages"].as_array().unwrap();
            assert_eq!(sent.is_empty(), bytes.is_empty(), "{json}");
            assert!(
                bytes.chunks_exact(4).all(|p| p[3] == 255),
                "placement {n} was sent empty after {asks} asks"
            );
            if sent.first().is_some_and(|p| p["frame"] == 3) {
                break;
            }
            asks += 1;
            assert!(asks < 5000, "placement {n} never drew");
        }
        assert!(n > 0 || asks > 0, "a page that takes no ask to load");
    }
}

/// A page edited while the page server has it open, as in a preview: what it draws, shows and keeps next is the page
/// as it is now, and a frame kept before the edit is found again once the edit is undone.
#[test]
#[ignore = "needs CEF"]
fn a_page_edited_while_open_is_drawn_from_its_new_files() {
    use std::io::Write;
    use std::process::Stdio;
    let project = scratch("edited");
    std::fs::create_dir_all(project.join("page")).unwrap();
    let write = |colour: &str| {
        let html =
            format!("<!doctype html><style>html{{background:{colour}}}</style><body></body>");
        std::fs::write(project.join("page/index.html"), html).unwrap();
    };
    write("#ff0000");
    let mut child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--pages")
        .arg(&project)
        .arg("--page-cache")
        .arg(project.join("out/baked/pages"))
        .current_dir(&project)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("moga-gpu --pages runs");
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    // each with a key of its own, so its picture is sent whole
    let mut asked = 0;
    let mut colour_at = |frame: i64| {
        asked += 1;
        let ask = serde_json::json!({ "budget": 200, "pages": [{
            "key": format!("page/index.html#{asked}"), "src": "page/index.html", "t": frame as f64 / 30.0,
            "frame": frame, "fps": 30.0, "css": [80, 40], "scale": 1.0, "width": 80, "height": 40, "params": [],
            "duration": 2.0, "owed": true,
        }]});
        for _ in 0..150 {
            stdin.write_all(&framed(&ask, &[])).unwrap();
            stdin.flush().unwrap();
            let (json, bytes) = read_framed(&mut stdout).expect("an answer");
            assert_eq!(json["errors"], serde_json::json!([]), "{json}");
            if json["pages"][0]["frame"] == frame {
                return [bytes[0], bytes[1], bytes[2]];
            }
        }
        panic!("frame {frame} never came");
    };
    let (red, green) = ([255, 0, 0], [0, 255, 0]);
    assert_eq!(colour_at(3), red);
    write("#00ff00 ");
    // the frame shown, one after it, and one before it
    assert_eq!([3, 4, 1].map(&mut colour_at), [green; 3]);
    write("#ff0000");
    assert_eq!([3, 4].map(&mut colour_at), [red; 2]);
    write("#00ff00 ");
    assert_eq!([1, 4, 5].map(&mut colour_at), [green; 3]);
    drop(stdin);
    let _ = child.wait();
    let _ = std::fs::remove_dir_all(&project);
}

/// Pages that do what their clock does not reach, each in its own way, beside one that does not: only the last is baked
/// and on disk, and the others say why.
#[test]
#[ignore = "needs CEF"]
fn a_page_that_starts_real_time_work_or_reads_elsewhere_is_not_kept() {
    use std::io::Write;
    use std::process::Stdio;
    let project = scratch("live");
    let pages = [
        (
            "worker",
            "new Worker('data:text/javascript,')".to_owned(),
            Some("worker"),
        ),
        (
            "elsewhere",
            "new Image().src = '../shared/logo.svg'".to_owned(),
            Some("reads logo.svg"),
        ),
        ("still", "new Image().src = 'own/logo.svg'".to_owned(), None),
    ];
    for folder in ["shared", "still/own"] {
        std::fs::create_dir_all(project.join(folder)).unwrap();
        let svg = "<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/>";
        std::fs::write(project.join(folder).join("logo.svg"), svg).unwrap();
    }
    for (name, script, _) in &pages {
        std::fs::create_dir_all(project.join(name)).unwrap();
        let html = format!(
            "<!doctype html><style>html{{background:#336699}}</style><body><script>{script}</script></body>"
        );
        std::fs::write(project.join(name).join("index.html"), html).unwrap();
    }
    let kept = project.join("out/baked/pages");
    let mut child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--pages")
        .arg(&project)
        .arg("--page-cache")
        .arg(&kept)
        .current_dir(&project)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("moga-gpu --pages runs");
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    for (name, _, why) in &pages {
        let src = format!("{name}/index.html");
        // more than one frame: what is seen a moment after the first was drawn takes that one away too
        let mut last = serde_json::Value::Null;
        for frame in 0..4 {
            let ask = serde_json::json!({ "bake": true, "pages": [{
                "key": format!("{src}#0"), "src": src, "t": f64::from(frame) / 30.0, "frame": frame, "fps": 30.0,
                "css": [80, 40], "scale": 1.0, "width": 80, "height": 40, "params": [], "duration": 2.0, "owed": true,
            }]});
            stdin.write_all(&framed(&ask, &[])).unwrap();
            stdin.flush().unwrap();
            last = read_framed(&mut stdout).expect("an answer").0;
        }
        let on_disk = std::fs::read_dir(&kept).unwrap().count();
        match why {
            Some(why) => {
                let said = last["errors"][0]["live"].as_str().unwrap_or_default();
                assert!(said.contains(why), "{name}: {last}");
                assert_eq!(on_disk, 0, "{name}");
            }
            None => assert_eq!((last["baked"].as_array().unwrap().len(), on_disk), (1, 4)),
        }
    }
    drop(stdin);
    let _ = child.wait();
    let _ = std::fs::remove_dir_all(&project);
}

/// A page reads from the web only at the domains its project names (moga.json `pageDomains`): anything else is not
/// asked for, and the page fails with the domain. The page itself may be at such an address too.
#[test]
#[ignore = "needs CEF"]
fn a_page_reads_from_no_domain_its_project_does_not_name() {
    use std::io::{BufRead, Write};
    use std::sync::atomic::{AtomicUsize, Ordering};
    let asked = std::sync::Arc::new(AtomicUsize::new(0));
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn({
        let asked = asked.clone();
        move || {
            for stream in listener.incoming().flatten() {
                asked.fetch_add(1, Ordering::SeqCst);
                let mut lines = std::io::BufReader::new(stream.try_clone().unwrap()).lines();
                while lines.next().is_some_and(|l| l.is_ok_and(|l| !l.is_empty())) {}
                let _ = (&stream).write_all(
                    b"HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
                );
            }
        }
    });
    let project = scratch("domains");
    std::fs::create_dir_all(&project).unwrap();
    // one that is named, and one a list cannot name
    let config = r#"{ "pageDomains": ["named.example.com", "127.0.0.1"] }"#;
    std::fs::write(project.join("moga.json"), config).unwrap();
    let local = format!("http://127.0.0.1:{port}/data");
    let page = |name: &str, body: &str| {
        let html = format!("<!doctype html><body>{body}</body>");
        std::fs::write(project.join(name), html).unwrap();
        name.to_owned()
    };
    let own = "a page's files come from its project or from a public https address";
    let cases = [
        (
            page(
                "fetch.html",
                &format!("<script>fetch('{local}').catch(() => {{}})</script>"),
            ),
            own,
        ),
        (page("img.html", &format!("<img src='{local}'>")), own),
        (
            page(
                "module.html",
                "<script type=module src='https://other.example.org/a.js'></script>",
            ),
            "read from other.example.org.",
        ),
        (
            page(
                "late.html",
                "<script>moga.onFrame(() => { new Image().src = 'https://late.example.org/a.png' })</script>",
            ),
            "read from late.example.org.",
        ),
        (local.clone(), own),
        (
            "https://page.example.org/".to_owned(),
            "read from page.example.org.",
        ),
    ];
    for (src, why) in cases {
        let film = format!(
            "export default (<Composition id=\"f\" width={{80}} height={{40}} fps={{30}} duration={{0.1}}><Html id=\"page\" x={{40}} y={{20}} w={{80}} h={{40}} src=\"{src}\" /></Composition>);\n"
        );
        std::fs::write(project.join("film.tsx"), film).unwrap();
        let out = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
            .arg("--source")
            .arg(project.join("film.tsx"))
            .args(["--outside", "cef", "--out"])
            .arg(project.join("frames"))
            .output()
            .expect("moga-gpu runs");
        let said = String::from_utf8_lossy(&out.stderr);
        assert!(!out.status.success() && said.contains(why), "{src}: {said}");
    }
    assert_eq!(
        asked.load(Ordering::SeqCst),
        0,
        "nothing was asked for, nor connected to"
    );
    let _ = std::fs::remove_dir_all(&project);
}

/// Frames kept (`--page-cache`, engine/src/outside/cache.rs): a second export of the same film draws no page and gives
/// the same bytes; the page's files edited, it draws them all again.
#[test]
#[ignore = "needs CEF"]
fn a_page_drawn_once_is_read_back_the_same_and_drawn_again_once_edited() {
    let project = scratch("kept");
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside");
    std::fs::create_dir_all(&project).unwrap();
    for e in std::fs::read_dir(&source).unwrap() {
        let p = e.unwrap().path();
        if p.is_file() {
            std::fs::copy(&p, project.join(p.file_name().unwrap())).unwrap();
        }
    }
    let cache = project.join("out/baked/pages");
    // the frames written beside the project, not in it: a file added to the page's folder names new frames
    let outs = scratch("kept-out");
    let run = |out: &str| {
        let out = outs.join(out);
        let done = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
            .arg("--source")
            .arg(project.join("film.tsx"))
            .args(["--outside", "cef", "--to", "29", "--page-cache"])
            .arg(&cache)
            .arg("--out")
            .arg(&out)
            .output()
            .expect("moga-gpu runs");
        let said = String::from_utf8_lossy(&done.stderr).into_owned();
        assert!(done.status.success(), "moga-gpu failed: {said}");
        let mut frames: Vec<_> = std::fs::read_dir(&out)
            .unwrap()
            .map(|e| std::fs::read(e.unwrap().path()).unwrap())
            .collect();
        frames.sort();
        let counts = said
            .lines()
            .find(|l| l.contains("html frames:"))
            .unwrap_or_default()
            .to_string();
        (frames, counts)
    };
    let (first, said) = run("a");
    assert_eq!(first.len(), 30);
    assert!(
        said.contains("0 read from disk, 30 drawn, 30 kept"),
        "{said}"
    );
    let (second, said) = run("b");
    assert!(
        said.contains("30 read from disk, 0 drawn, 0 kept"),
        "{said}"
    );
    assert!(
        first == second,
        "a frame read back differs from the one drawn"
    );
    // any file of the page's folder: the frames are named anew
    std::fs::write(project.join("touched.txt"), "edited").unwrap();
    let (_, said) = run("c");
    assert!(said.contains("0 read from disk, 30 drawn"), "{said}");
    let _ = std::fs::remove_dir_all(project);
    let _ = std::fs::remove_dir_all(outs);
}

/// A page baked ahead (`"bake": true`, runtime/engine-page-bake.ts): each frame drawn as an export draws it and kept
/// by `--page-cache`, under the name an export reads it back by; nothing is sent back.
#[test]
#[ignore = "needs CEF"]
fn the_page_server_bakes_a_page_s_frames_into_its_cache() {
    use std::io::Write;
    use std::process::Stdio;
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside");
    let cache = scratch("bake");
    let log = std::env::temp_dir().join(format!("moga-pages-bake-{}.log", std::process::id()));
    let mut child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--pages")
        .arg(&dir)
        .arg("--page-cache")
        .arg(&cache)
        .current_dir(&dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(std::fs::File::create(&log).unwrap())
        .spawn()
        .expect("moga-gpu --pages runs");
    let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    let page = |frame: i64| {
        serde_json::json!({
            "key": "bake:page.html#0", "src": "page.html", "t": frame as f64 / 30.0, "frame": frame, "fps": 30.0,
            "css": [320, 180], "scale": 1.0, "width": 320, "height": 180, "params": [], "duration": 2.0, "owed": true,
        })
    };
    let ask = serde_json::json!({ "bake": true, "pages": [page(3), page(4)] });
    stdin.write_all(&framed(&ask, &[])).unwrap();
    stdin.flush().unwrap();
    let (json, bytes) = read_framed(&mut stdout).expect("the page server answers a bake");
    drop(stdin);
    let _ = child.wait();
    let _ = std::fs::remove_file(&log);
    assert_eq!(json["errors"], serde_json::json!([]), "{json}");
    assert_eq!(
        json["baked"],
        serde_json::json!(["bake:page.html#0", "bake:page.html#0"])
    );
    assert!(bytes.is_empty());
    let kept = std::fs::read_dir(&cache)
        .unwrap()
        .filter(|e| {
            e.as_ref()
                .unwrap()
                .path()
                .to_string_lossy()
                .ends_with(".rgba.z")
        })
        .count();
    assert_eq!(kept, 2, "each frame baked is kept");
    let _ = std::fs::remove_dir_all(cache);
}

/// A film of lost.html, `frames` long, whose page loses its WebGL context as `lose` says, in a folder of its own.
fn losing(project: &Path, lose: &str, frames: u32) -> PathBuf {
    std::fs::create_dir_all(project).unwrap();
    std::fs::write(
        project.join("lost.html"),
        include_str!("../fixture/outside/lost.html"),
    )
    .unwrap();
    let film = project.join(format!("{lose}-{frames}.tsx"));
    let duration = f64::from(frames) / 30.0;
    std::fs::write(
        &film,
        format!(
            r##"export default (
  <Composition id="lost" width={{320}} height={{180}} fps={{30}} duration={{{duration}}} background="#000000">
    <Html id="lost" x={{160}} y={{90}} w={{320}} h={{180}} src="lost.html" param:lose="{lose}" />
  </Composition>
);
"##
        ),
    )
    .unwrap();
    film
}

fn frames_in(out: &Path) -> Vec<Vec<u8>> {
    let mut files: Vec<_> = std::fs::read_dir(out)
        .map(|dir| dir.map(|e| e.unwrap().path()).collect())
        .unwrap_or_default();
    files.sort();
    files.iter().map(|f| std::fs::read(f).unwrap()).collect()
}

/// A WebGL context the browser takes away (#2619): the export is the same bytes as one without the loss, and a page
/// that loses it each time stops the export, with no blank frame written or kept.
#[test]
#[ignore = "needs CEF"]
fn a_page_that_loses_its_webgl_context_is_drawn_as_if_it_had_not() {
    let (project, outs) = (scratch("lost"), scratch("lost-out"));
    let run = |lose: &str| {
        let film = losing(&project, lose, 9);
        let (out, cache) = (outs.join(lose), outs.join(format!("{lose}-kept")));
        let done = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
            .arg("--source")
            .arg(film)
            .args(["--outside", "cef", "--page-cache"])
            .arg(&cache)
            .arg("--out")
            .arg(&out)
            .output()
            .expect("moga-gpu runs");
        let said = String::from_utf8_lossy(&done.stderr).into_owned();
        let kept = frames_in(&cache).len();
        (done.status.success(), said, frames_in(&out), kept)
    };
    let (ok, said, never, kept) = run("never");
    assert!(ok, "{said}");
    assert_eq!((never.len(), kept), (9, 9));
    let frame = pixels(&never[8]);
    near(at(&frame, 300, 90), [0, 255, 0], "the page's green");
    near(at(&frame, 8, 90), [255; 3], "the bar of the steps so far");
    for lose in ["once", "given"] {
        let (ok, said, frames, _) = run(lose);
        assert!(ok, "{lose}: {said}");
        assert!(frames == never, "{lose}: a frame differs");
    }
    let (ok, said, frames, kept) = run("always");
    assert!(!ok, "a page without its context exported");
    assert!(
        said.contains("lost.html") && said.contains("frame 5: the page lost its WebGL context"),
        "{said}"
    );
    assert!(frames.len() <= 5 && frames == never[..frames.len()]);
    assert!(kept <= 5, "{kept} frames kept of 5 drawn");
    let _ = std::fs::remove_dir_all(project);
    let _ = std::fs::remove_dir_all(outs);
}

/// The same in a preview, which shows no blank frame and says why a page has none.
#[test]
#[ignore = "needs CEF"]
fn a_preview_of_a_page_that_loses_its_webgl_context_shows_no_blank_frame() {
    let mut server = Server::new("lost");
    let of = |lose: &str, n: usize, frame: i64| {
        placed(
            "lost.html",
            n,
            frame,
            &[(
                "lose",
                serde_json::json!({ "type": "string", "value": lose }),
            )],
        )
    };
    let is_whole = |frame: &(Vec<u8>, usize), steps: usize, name: &str| {
        near(at(frame, 300, 90), [0, 255, 0], name);
        near(at(frame, 4 * steps - 2, 90), [255; 3], name);
        near(at(frame, 4 * steps + 2, 90), [0, 255, 0], name);
    };
    for frame in [4, 5, 6] {
        let (got, _) = server.whole(&[of("once", 0, frame)]);
        is_whole(&got[0], frame as usize, &format!("frame {frame}"));
    }
    let mut said = String::new();
    for _ in 0..200 {
        let (json, _) = server.ask(100, &[of("always", 1, 5)]);
        assert_ne!(json["pages"][0]["frame"], 5, "a blank frame: {json}");
        if json["errors"] != serde_json::json!([]) {
            said = json["errors"].to_string();
            break;
        }
    }
    assert!(said.contains("lost its WebGL context"), "{said}");
    let (got, _) = server.whole(&[of("always", 1, 6)]);
    is_whole(&got[0], 6, "the frame after");
}

/// The processes of `parent` that Chromium started as `kind`.
#[cfg(target_os = "linux")]
fn children(parent: u32, kind: &str) -> Vec<String> {
    let flag = format!("--type={kind}");
    std::fs::read_dir("/proc")
        .unwrap()
        .flatten()
        .filter_map(|e| {
            let line = std::fs::read(e.path().join("cmdline")).ok()?;
            let stat = std::fs::read_to_string(e.path().join("stat")).ok()?;
            let of = stat.rsplit_once(')')?.1.split_whitespace().nth(1)?;
            (of == parent.to_string() && line.split(|b| *b == 0).any(|a| a == flag.as_bytes()))
                .then(|| e.file_name().to_string_lossy().into_owned())
        })
        .collect()
}

/// Chromium's GPU process, or the page's own, ends in the middle of an export (#2619): the same bytes again. A page
/// whose process ends each time stops it.
#[test]
#[cfg(target_os = "linux")]
#[ignore = "needs CEF"]
fn an_export_goes_on_when_a_process_of_chromium_ends() {
    let (project, outs) = (scratch("ended"), scratch("ended-out"));
    let film = losing(&project, "never", 60);
    let run = |name: &str, end: Option<(&str, bool)>| {
        let (out, log) = (outs.join(name), project.join(format!("{name}.log")));
        let mut child = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
            .arg("--source")
            .arg(&film)
            .args(["--outside", "cef", "--out"])
            .arg(&out)
            .stderr(std::fs::File::create(&log).unwrap())
            .spawn()
            .expect("moga-gpu runs");
        let written = || std::fs::read_dir(&out).map_or(0, Iterator::count);
        let mut ended = 0;
        let status = loop {
            if let Some(status) = child.try_wait().unwrap() {
                break status;
            }
            if let Some((kind, always)) = end
                && written() >= 20
                && (always || ended == 0)
            {
                for id in children(child.id(), kind) {
                    let done = Command::new("kill").args(["-9", &id]).status().unwrap();
                    ended += usize::from(done.success());
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(1));
        };
        let said = std::fs::read_to_string(&log).unwrap();
        assert_eq!(ended > 0, end.is_some(), "{name}: {ended} ended");
        (status.success(), said, frames_in(&out))
    };
    let (ok, said, whole) = run("whole", None);
    assert!(ok, "{said}");
    assert_eq!(whole.len(), 60);
    for kind in ["gpu-process", "renderer"] {
        let (ok, said, frames) = run(kind, Some((kind, false)));
        assert!(ok, "{kind}: {said}");
        assert!(frames == whole, "{kind}: a frame differs");
    }
    let (ok, said, frames) = run("always", Some(("renderer", true)));
    assert!(!ok, "a page without a process exported");
    assert!(said.contains("the page's process ended"), "{said}");
    assert!(frames.len() < 60 && frames == whole[..frames.len()]);
    let _ = std::fs::remove_dir_all(project);
    let _ = std::fs::remove_dir_all(outs);
}

/// The process [`cef_loads_while_other_threads_allocate`] starts: libtest runs it on a thread
/// beside the main one, which only waits, so the stand-in is placed before any thread that allocates.
#[cfg(target_os = "macos")]
#[test]
#[ignore = "a process of its own, started by another test"]
fn loads_cef_among_threads() {
    let Some(prepared) = std::env::var_os("MOGA_TEST_LOAD_CEF") else {
        return;
    };
    moga_gpu::outside::cef::load_among_threads(prepared == "prepared").unwrap();
}

/// CEF's allocator replaces the system's while other threads allocate and free: without room kept for it a thread that
/// frees at that moment ends the process (engine/src/outside/early_zone.rs, #2379).
#[cfg(target_os = "macos")]
#[test]
#[ignore = "needs CEF"]
fn cef_loads_while_other_threads_allocate() {
    let crashed = |how: &str| {
        (0..40)
            .filter(|_| {
                !Command::new(std::env::current_exe().unwrap())
                    .args(["--exact", "loads_cef_among_threads", "--ignored"])
                    .args(["--test-threads", "1"])
                    .env("MOGA_TEST_LOAD_CEF", how)
                    .output()
                    .unwrap()
                    .status
                    .success()
            })
            .count()
    };
    // how often it does without says whether this can see the fault here
    eprintln!("of 40 loads, not prepared: {} crashed", crashed("not"));
    assert_eq!(crashed("prepared"), 0);
}
