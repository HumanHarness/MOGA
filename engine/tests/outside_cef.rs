//! The CEF outside renderer gives the same frames every run: the fixture page (engine/fixture/outside), 0–2 s at
//! 30 fps, exported twice, is the same bytes frame for frame, and frames reached by skipping ahead (`--step 7`) are
//! the ones a full run draws.
//!
//! Needs CEF (CEF_PATH) and a Mac, so it is ignored by default (CI has neither):
//!
//!     CEF_PATH=… cargo test --release --features cef --test outside_cef -- --ignored --nocapture
#![cfg(all(feature = "cef", target_os = "macos"))]

use std::path::{Path, PathBuf};
use std::process::Command;

fn export(out: &Path, step: u32) -> Vec<(String, Vec<u8>)> {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/outside/film.tsx");
    let status = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--source")
        .arg(&fixture)
        .args(["--outside", "cef", "--step", &step.to_string(), "--out"])
        .arg(out)
        .status()
        .expect("moga-gpu runs");
    assert!(status.success(), "moga-gpu --outside cef failed");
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
#[ignore = "needs CEF and a Mac"]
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
