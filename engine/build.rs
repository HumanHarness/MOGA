//! Linux with the `cef` feature: libcef.so is linked, and cef-rs copies it next to the binaries (target/<profile>),
//! so they find it there, and a test (target/<profile>/deps) one folder up.
fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    let cef = std::env::var_os("CARGO_FEATURE_CEF").is_some();
    if cef && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        println!("cargo::rustc-link-arg=-Wl,-rpath,$ORIGIN:$ORIGIN/..");
    }
}
