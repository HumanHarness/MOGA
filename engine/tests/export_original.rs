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
