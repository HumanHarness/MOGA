//! The Studio's own native code, an nshm of its own (`studio/nsh.json` `"dependencies"`, linked on macOS, Windows and
//! Linux): the app icon the Dock and the taskbar show while MOGA runs, its pictures drawn by `scripts/app-icons.ts` into
//! `icons/` and built into the app; the preview drawn natively by MOGA's engine (`stage`); and the camera panel's
//! picture (`camera`); a program started to outlive the app (`outside`); and the MOGA the app carries, unpacked
//! (`unpacking`).

use nsh_core::prelude::*;

mod camera;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod open_stats;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod outside;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod pages;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod play_stats;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod sound;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod stage;
#[cfg(target_os = "windows")]
mod taskbar;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod unpacking;

/// The graphics API the Studio's pictures are drawn with. On Windows, Vulkan: exports are (wgpu's first choice), so a
/// preview is the picture its export has, by the same driver (#3186). NSH alone would open D3D12 there.
pub(crate) const PREVIEW_BACKEND: Option<nsh_gpu::wgpu::Backend> = if cfg!(target_os = "windows") {
    Some(nsh_gpu::wgpu::Backend::Vulkan)
} else {
    None
};

#[native_module("moga-native")]
fn native(registry: &mut Registry) {
    // before the app's first thread has work: a window opened under others may not wait for a core (#2770)
    #[cfg(target_os = "windows")]
    moga_gpu::media::cpu::never_throttled();
    registry.module::<AppIcon>();
    // the shared `moga serve`, started to outlive the app (#2501)
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    registry.module::<outside::Outside>();
    // the MOGA the app carries, unpacked at a version's first start (#3098)
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    registry.class::<unpacking::Unpacking>();
    // the preview drawn by MOGA's engine on the Studio's device (#1499)
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    stage::register(registry);
    // the camera panel's picture (#1503)
    nsh_gpu::GpuRegistry::gpu_renderer(registry, "moga/camera", camera::Camera::new);
}

/// The app's icon in the Dock (macOS) and on its windows and taskbar button (Windows), while it runs.
#[module]
pub struct AppIcon;

#[module]
impl AppIcon {
    /// Shows the icon named `id` (one of `scripts/app-icons.ts`'s, such as `graphite` or `forest-green-dark`), or
    /// puts back the icon the app was packaged with when `id` is null or names no icon. Whether the system took it.
    pub async fn set(id: Option<String>) -> bool {
        run_on_main_thread(move || platform::set(id.as_deref().and_then(icons::get)))
            .await
            .unwrap_or(false)
    }
}

/// The pictures, by id: `(macOS 512 px, Windows 256 px, Windows 32 px)`.
mod icons {
    macro_rules! table {
        ($($id:literal),* $(,)?) => {
            pub fn get(id: &str) -> Option<super::platform::Icon> {
                match id {
                    $($id => Some(super::platform::icon(
                        $id,
                        include_bytes!(concat!("../icons/mac/", $id, ".png")),
                        include_bytes!(concat!("../icons/win/", $id, ".png")),
                        include_bytes!(concat!("../icons/win/", $id, "-32.png")),
                    )),)*
                    _ => None,
                }
            }
        };
    }
    table!(
        "classic-blue",
        "classic-blue-vivid",
        "classic-blue-dark",
        "mist-purple",
        "mist-purple-vivid",
        "mist-purple-dark",
        "forest-green",
        "forest-green-vivid",
        "forest-green-dark",
        "warm-amber",
        "warm-amber-vivid",
        "warm-amber-dark",
        "graphite",
        "onyx",
        "porcelain",
        "chrome",
        "paper",
        "glass",
    );
}

#[cfg(target_os = "macos")]
mod platform {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    pub type Icon = &'static [u8];
    pub fn icon(
        _id: &'static str,
        mac: &'static [u8],
        _win: &'static [u8],
        _small: &'static [u8],
    ) -> Icon {
        mac
    }

    /// `NSApp.applicationIconImage`: the Dock shows it until the app quits; nil is the bundle's icon again.
    pub fn set(icon: Option<Icon>) -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return false;
        };
        let app = NSApplication::sharedApplication(mtm);
        match icon {
            None => {
                unsafe { app.setApplicationIconImage(None) };
                true
            }
            Some(png) => {
                let data = NSData::with_bytes(png);
                let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
                    return false;
                };
                unsafe { app.setApplicationIconImage(Some(&image)) };
                true
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::sync::Mutex;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, TRUE, WPARAM};
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateIconFromResourceEx, DestroyIcon, EnumWindows, GCLP_HICON, GCLP_HICONSM,
        GetClassLongPtrW, GetClassNameW, GetWindowThreadProcessId, HICON, ICON_BIG, ICON_SMALL,
        LR_DEFAULTCOLOR, SendMessageW, SetClassLongPtrW, WM_SETICON,
    };
    use windows_sys::core::BOOL;

    pub type Icon = (&'static str, &'static [u8], &'static [u8]);
    pub fn icon(
        id: &'static str,
        _mac: &'static [u8],
        win: &'static [u8],
        small: &'static [u8],
    ) -> Icon {
        (id, win, small)
    }

    /// The icons the windows had at first (the packaged one), and the ones made from our pictures, freed when replaced.
    struct State {
        original: Option<(isize, isize)>,
        made: Option<(HICON, HICON)>,
    }
    unsafe impl Send for State {}
    static STATE: Mutex<State> = Mutex::new(State {
        original: None,
        made: None,
    });

    pub(super) fn this_process_windows() -> Vec<HWND> {
        unsafe extern "system" fn each(hwnd: HWND, out: LPARAM) -> BOOL {
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            let mut name = [0u16; 32];
            let len = unsafe { GetClassNameW(hwnd, name.as_mut_ptr(), name.len() as i32) };
            if pid == unsafe { GetCurrentProcessId() }
                && name[..len as usize]
                    .iter()
                    .copied()
                    .eq("NshWindow".encode_utf16())
            {
                unsafe { (*(out as *mut Vec<HWND>)).push(hwnd) };
            }
            TRUE
        }
        let mut found: Vec<HWND> = Vec::new();
        unsafe { EnumWindows(Some(each), &mut found as *mut Vec<HWND> as LPARAM) };
        found
    }

    /// An icon from PNG bytes (Windows takes PNG-compressed icon images as they are).
    fn from_png(png: &[u8], size: i32) -> HICON {
        unsafe {
            CreateIconFromResourceEx(
                png.as_ptr(),
                png.len() as u32,
                TRUE,
                0x0003_0000,
                size,
                size,
                LR_DEFAULTCOLOR,
            )
        }
    }

    /// The window class's icon (windows opened later take it) and each open window's: its title bar, the taskbar
    /// button and Alt+Tab. A pinned shortcut keeps the icon the app was installed with.
    pub fn set(icon: Option<Icon>) -> bool {
        let windows = this_process_windows();
        let Some(&first) = windows.first() else {
            return false;
        };
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        let original = *state.original.get_or_insert_with(|| unsafe {
            (
                GetClassLongPtrW(first, GCLP_HICON) as isize,
                GetClassLongPtrW(first, GCLP_HICONSM) as isize,
            )
        });
        let (big, small) = match icon {
            None => (original.0 as HICON, original.1 as HICON),
            Some((_, png, png_small)) => {
                let big = from_png(png, 256);
                let small = from_png(png_small, 32);
                if big.is_null() || small.is_null() {
                    unsafe {
                        if !big.is_null() {
                            DestroyIcon(big);
                        }
                        if !small.is_null() {
                            DestroyIcon(small);
                        }
                    }
                    return false;
                }
                (big, small)
            }
        };
        unsafe {
            SetClassLongPtrW(first, GCLP_HICON, big as isize as _);
            SetClassLongPtrW(first, GCLP_HICONSM, small as isize as _);
            for &w in &windows {
                SendMessageW(w, WM_SETICON, ICON_BIG as WPARAM, big as LPARAM);
                SendMessageW(w, WM_SETICON, ICON_SMALL as WPARAM, small as LPARAM);
            }
        }
        let previous = std::mem::replace(&mut state.made, icon.map(|_| (big, small)));
        if let Some((b, s)) = previous {
            unsafe {
                DestroyIcon(b);
                DestroyIcon(s);
            }
        }
        drop(state);
        super::taskbar::update(&windows, icon.map(|(id, png, _)| (id, png)));
        true
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    pub type Icon = ();
    pub fn icon(
        _id: &'static str,
        _mac: &'static [u8],
        _win: &'static [u8],
        _small: &'static [u8],
    ) {
    }
    pub fn set(_icon: Option<Icon>) -> bool {
        false
    }
}
