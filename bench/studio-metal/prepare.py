"""Stage the experimental NSH host and Studio in disposable source directories."""

import argparse
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent


def edit(file, before, after):
    data = file.read_text()
    if data.count(before) != 1:
        raise ValueError(f"expected exactly one {before[:70]!r} in {file}")
    file.write_text(data.replace(before, after))


def prepare_nsh(nsh):
    main = nsh / "crates/nsh-macos-host/src/main.rs"
    edit(
        main,
        "        nsh_platform_macos::set_ui_sets",
        """
        sets[0].gpu_renderer_source("moga/metal-fixture", nsh_core::gpu::GpuSource::new("moga/metal-fixture"));
        nsh_platform_macos::set_ui_sets""",
    )
    gpu = nsh / "crates/nsh-platform-macos/src/gpu_view.rs"
    marker = "pub(crate) fn set(surface: &Rc<Surface>, view: &NshView, source: Option<GpuSource>) {"
    edit(
        gpu,
        marker,
        """
unsafe extern "C" {
    fn moga_trial_mount(view: *const std::ffi::c_void, key: u64, id: u32);
}

// Deliver the fixture renderer's clock through the same NativeEvent path as other GPU views.
#[unsafe(no_mangle)]
extern "C" fn moga_trial_clock(key: u64, id: u32, t: f64) {
    if let Some(surface) = Surface::with_key(key) {
        surface.event(id, EventKind::NativeEvent,
            EventPayload::Native { name: "clock".into(), data: JsonValue::from(t) });
    }
}

"""
        + marker
        + """
    if source.as_ref().and_then(|s| s.downcast_ref::<&'static str>()) == Some(&"moga/metal-fixture") {
        // NSH owns this NSView. The fixture installs its Metal view on the main thread.
        unsafe { moga_trial_mount((view.ns() as *const objc2_app_kit::NSView).cast(), surface.key(), view.id()); }
        return;
    }""",
    )
    build = nsh / "crates/nsh-macos-host/build.rs"
    if build.exists():
        raise ValueError(f"expected a fresh NSH 0.9.0 tree: {build}")
    build.write_text("""fn main() {
        let path = std::env::var("MOGA_TRIAL_LIB").expect("compiled fixture adapter directory");
        println!("cargo:rerun-if-env-changed=MOGA_TRIAL_LIB");
        for name in ["adapter", "plans"] {
            println!("cargo:rerun-if-changed={path}/lib{name}.a");
            println!("cargo:rustc-link-lib=static={name}");
        }
        println!("cargo:rustc-link-search=native={path}");
        for name in ["MetalKit", "MetalPerformanceShaders", "AVFoundation", "VideoToolbox", "CoreMedia", "CoreVideo", "CoreImage", "WebKit"] {
            println!("cargo:rustc-link-lib=framework={name}");
        }
        println!("cargo:rustc-link-lib=c++");
    }
""")


def prepare_studio(studio):
    features = studio / "studio/features"
    # The custom host supplies the GPU view. Omit the optional Dock icon module so
    # nsh test uses NSH_RUNTIME instead of generating a different development host.
    manifest = studio / "studio/nsh.json"
    config = json.loads(manifest.read_text())
    config["dependencies"].pop("moga-native")
    manifest.write_text(json.dumps(config))
    (studio / "studio/nsh.lock").unlink(missing_ok=True)
    edit(features / "app-icon.tsx", "import('moga-native').catch(() => null)", "Promise.resolve(null)")

    shutil.copyfile(HERE / "Stage.tsx.in", features / "trial-stage.tsx")
    edit(
        features / "stage-frame.tsx",
        "import { StageView } from './stage-view';",
        "import { TrialStage } from './trial-stage';",
    )
    edit(features / "stage-frame.tsx", "<StageView />", "<TrialStage />")
    edit(
        studio / "runtime/footage.ts",
        "new URLSearchParams(location.search).get('proxy') === 'off' ? '' : '&proxy'",
        "''",
    )
    # Observe replies at their origin without replacing Studio's WK message bridge.
    stage = studio / "runtime/stage.html"
    hook = (HERE / "observe.js").read_text()
    edit(stage, "<head>", "<head>\n<script>\n" + hook + "\n</script>")
    edit(
        studio / "runtime/host.ts",
        "const reply = (m: unknown) => {",
        "const reply = (m: unknown) => {\n  (window as any).fixtureReply(m);",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["studio", "nsh"])
    parser.add_argument("copy", type=Path, help="disposable source copy")
    args = parser.parse_args()
    (prepare_nsh if args.kind == "nsh" else prepare_studio)(args.copy)
