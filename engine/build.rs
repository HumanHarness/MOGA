//! Linux with the `cef` feature: libcef.so is linked, and cef-rs copies it next to the binaries (target/<profile>),
//! so they find it there, and a test (target/<profile>/deps) one folder up.
//! Every build: the version of MOGA's own style sheets (`MOGA_SHEETS`), for the names of the pages' kept frames
//! (src/outside/mod.rs `OWN_SHEETS`).
#[path = "src/outside/own_sheets.rs"]
mod own_sheets;

fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    let read = |file: &str| {
        println!("cargo::rerun-if-changed={file}");
        std::fs::read_to_string(file).unwrap_or_else(|e| panic!("{file}: {e}"))
    };
    println!("cargo::rerun-if-changed=src/outside/own_sheets.rs");
    let sheets = own_sheets::version(&read("../runtime/m3e.css"), &read("../pnpm-lock.yaml"));
    println!("cargo::rustc-env=MOGA_SHEETS={sheets}");
    let cef = std::env::var_os("CARGO_FEATURE_CEF").is_some();
    if cef && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        println!("cargo::rustc-link-arg=-Wl,-rpath,$ORIGIN:$ORIGIN/..");
    }
}
