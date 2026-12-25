// Which version of MOGA's own style sheets this is: read by build.rs, and by the tests of the names it goes into.

/// The tokens' sheet (runtime/m3e.css) and the packages the faces come in (pnpm-lock.yaml), as one hash. A page reads
/// these from MOGA, not from its folder (mod.rs `OwnSheets`), so a kept frame's name holds this beside the folder's.
pub fn version(tokens: &str, lock: &str) -> String {
    let faces: std::collections::BTreeSet<&str> = lock
        .lines()
        .filter_map(|l| l.trim().strip_prefix("'@fontsource/"))
        .filter(|l| l.contains('@'))
        .filter_map(|l| l.split('\'').next())
        .collect();
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    // line ends as a checkout on Windows has them are the same sheet
    h.update(tokens.replace("\r\n", "\n").as_bytes());
    for face in faces {
        h.update(&[0]);
        h.update(face.as_bytes());
    }
    format!("{:032x}", h.digest128())
}
