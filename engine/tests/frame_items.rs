use std::{fs, process::Command};

#[test]
fn items_uses_the_same_ntsc_boundaries_as_rendering() {
    let path = std::env::temp_dir().join(format!("moga-items-{}.tsx", std::process::id()));
    fs::write(
        &path,
        r##"export default <Composition id="c" width={80} height={80} fps={23.976} duration="20f">
            <Rect id="r" start="9f" duration="8f" w={20} h={20} fill="#fff" />
        </Composition>;"##,
    )
    .unwrap();
    let run = Command::new(env!("CARGO_BIN_EXE_moga-gpu"))
        .arg("--source")
        .arg(&path)
        .args(["--items", "--from", "8", "--to", "17"])
        .output()
        .unwrap();
    fs::remove_file(path).unwrap();
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let items = String::from_utf8(run.stdout).unwrap();
    let visible: Vec<_> = items
        .lines()
        .filter_map(|line| {
            let (frame, list) = line.split_once(' ').unwrap();
            (list != "[]").then(|| frame.parse::<u64>().unwrap())
        })
        .collect();
    assert_eq!(visible, (9..17).collect::<Vec<_>>());
}
