//! Which GPUs a Linux machine has for video, for decode (`media::libav`) and encode (`encode::ffmpeg`): NVIDIA's,
//! through CUDA (NVDEC, NVENC), and Intel's or AMD's, through VA-API.

use std::path::{Path, PathBuf};

/// Whether NVIDIA's driver is loaded.
pub fn nvidia() -> bool {
    Path::new("/dev/nvidiactl").exists()
}

/// The render node VA-API works on, or none. NVIDIA's VA-API driver (nvidia-vaapi-driver, a layer over NVDEC) is never
/// used: on a Dell G15 it showed the frame before or after the one asked for after seeks, and with three clips from
/// separate processes it hung; its GPU goes through CUDA instead. libva loads the driver `LIBVA_DRIVER_NAME` names
/// whatever node it is given, so none is used when that is NVIDIA's.
///
/// Only where `MOGA_HWDEC=vaapi` asks for it: it has not been run on an Intel or AMD GPU yet (#1211), and a frame it
/// decodes wrong comes with no error to fall back to software on.
pub fn vaapi() -> Option<PathBuf> {
    let asked = std::env::var("MOGA_HWDEC").is_ok_and(|v| v.eq_ignore_ascii_case("vaapi"));
    if !asked || std::env::var("LIBVA_DRIVER_NAME").is_ok_and(|d| d == "nvidia") {
        return None;
    }
    vaapi_node(Path::new("/sys/class/drm"))
}

/// The first render node whose kernel driver is Intel's or AMD's (`drm` is /sys/class/drm). Render node numbers change
/// between boots, so they are looked up, not assumed.
fn vaapi_node(drm: &Path) -> Option<PathBuf> {
    let mut nodes: Vec<_> = std::fs::read_dir(drm)
        .ok()?
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("renderD"))
        .collect();
    nodes.sort();
    nodes.into_iter().find_map(|n| {
        let driver = std::fs::read_link(drm.join(&n).join("device/driver")).ok()?;
        let driver = driver.file_name()?.to_str()?;
        matches!(driver, "i915" | "xe" | "amdgpu" | "radeon")
            .then(|| Path::new("/dev/dri").join(&n))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn va_api_works_on_an_intel_or_amd_gpu_and_never_through_nvidia() {
        let drm = std::env::temp_dir().join(format!("moga-drm-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&drm);
        let gpu = |node: &str, driver: &str| {
            let d = drm.join(node).join("device");
            std::fs::create_dir_all(&d).unwrap();
            std::os::unix::fs::symlink(
                format!("../../../bus/pci/drivers/{driver}"),
                d.join("driver"),
            )
            .unwrap();
        };
        // a laptop's NVIDIA GPU listed first, its Intel one second
        gpu("renderD128", "nvidia");
        std::fs::create_dir_all(drm.join("card0")).unwrap();
        assert_eq!(vaapi_node(&drm), None);
        gpu("renderD129", "i915");
        assert_eq!(vaapi_node(&drm), Some(PathBuf::from("/dev/dri/renderD129")));
        std::fs::remove_dir_all(&drm).unwrap();
        // no GPU at all
        assert_eq!(vaapi_node(&drm), None);
    }
}
