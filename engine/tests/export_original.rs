use std::{fs, process::Command};

#[test]
fn missing_original_at_a_later_cut_leaves_the_output_alone() {
    let dir = std::env::temp_dir().join(format!("moga-missing-original-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let frames = dir.join("frames.jsonl");
    let output = dir.join("film.mp4");
    fs::write(
        &frames,
        concat!(
            r#"{"n":0,"width":64,"height":64,"items":[]}"#,
            "\n",
            r#"{"n":1,"width":64,"height":64,"items":[{"kind":"video","src":"gone.mp4","place":{"x":32,"y":32},"w":64,"h":64,"still":0,"fps":30}]}"#
        ),
    )
    .unwrap();
    fs::write(&output, b"previous export").unwrap();
    let result = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--frames")
        .arg(&frames)
        .arg("--media")
        .arg(&dir)
        .arg("--encode")
        .arg(&output)
        .output()
        .unwrap();
    let bytes = fs::read(&output).unwrap();
    fs::remove_file(&output).unwrap();
    fs::remove_file(&frames).unwrap();
    fs::remove_dir(&dir).unwrap();
    let error = String::from_utf8_lossy(&result.stderr);
    assert!(!result.status.success(), "{error}");
    assert!(
        error.contains("gone.mp4") && error.contains("frame 1"),
        "{error}"
    );
    assert_eq!(bytes, b"previous export");
}

/// A video that is there and no decoder reads fails what is written to a file, named with its frame: it was left out of
/// the film, and the export said it was done (#2137).
#[test]
fn a_video_no_decoder_reads_fails_the_export_and_names_it() {
    let dir = std::env::temp_dir().join(format!("moga-undecodable-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let frames = dir.join("frames.jsonl");
    fs::write(dir.join("broken.mp4"), b"not a video").unwrap();
    fs::write(
        &frames,
        concat!(
            r#"{"n":0,"width":64,"height":64,"items":[]}"#,
            "\n",
            r#"{"n":1,"width":64,"height":64,"items":[{"kind":"video","src":"broken.mp4","place":{"x":32,"y":32},"w":64,"h":64,"still":0,"fps":30}]}"#
        ),
    )
    .unwrap();
    let run = |to: &str, name: &str| {
        let r = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
            .arg("--frames")
            .arg(&frames)
            .arg("--media")
            .arg(&dir)
            .arg(to)
            .arg(dir.join(name))
            .output()
            .unwrap();
        (
            r.status.success(),
            String::from_utf8_lossy(&r.stderr).into_owned(),
        )
    };
    let runs = [run("--encode", "film.mp4"), run("--out", "stills")];
    fs::remove_dir_all(&dir).unwrap();
    for (ok, error) in runs {
        assert!(!ok, "{error}");
        let last = error.trim().lines().last().unwrap_or_default();
        assert!(
            last.contains("frame 1") && last.contains("broken.mp4"),
            "{error}"
        );
    }
}
