//! Explorer can show the executable's icon for a group even after WM_SETICON changed
//! the window's icon. Give the group its own icon resource and refresh its visible buttons.
use std::{
    cell::Cell,
    env, fs, io,
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
};
use windows::Win32::{
    Foundation::{HWND, PROPERTYKEY},
    Storage::EnhancedStorage::{
        PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand,
        PKEY_AppUserModel_RelaunchDisplayNameResource, PKEY_AppUserModel_RelaunchIconResource,
    },
    System::Com::{
        CLSCTX_INPROC_SERVER, CoCreateInstance, CoTaskMemFree, IPersistFile, STGM_READWRITE,
        StructuredStorage::PROPVARIANT,
    },
    UI::{
        Shell::{
            FOLDERID_Programs, GetCurrentProcessExplicitAppUserModelID, IShellLinkW, ITaskbarList,
            KF_FLAG_DEFAULT,
            PropertiesSystem::{
                IPropertyStore, PSCoerceToCanonicalValue, SHGetPropertyStoreForWindow,
            },
            SHCNE_UPDATEITEM, SHCNF_FLUSHNOWAIT, SHCNF_PATHW, SHChangeNotify, SHGetKnownFolderPath,
            SLGP_RAWPATH, ShellLink, TaskbarList,
        },
        WindowsAndMessaging::{GW_OWNER, GetWindow, IsWindowVisible, KillTimer, SetTimer},
    },
};
use windows::core::{BSTR, HSTRING, Interface, PCWSTR, Result};

/// A single-image ICO: one directory entry followed by its 256 px PNG.
fn icon_file(id: &str, png: &[u8]) -> io::Result<PathBuf> {
    let dir = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
        .join("app.moga.studio")
        .join("icons");
    fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{id}.ico"));
    let mut ico = vec![0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0];
    ico.extend_from_slice(&(png.len() as u32).to_le_bytes());
    ico.extend_from_slice(&22u32.to_le_bytes());
    ico.extend_from_slice(png);
    if fs::read(&path).ok().as_deref() != Some(&ico) {
        let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&tmp, ico)?;
        fs::rename(&tmp, &path)?;
    }
    Ok(path)
}

fn property(store: &IPropertyStore, key: &PROPERTYKEY, value: &str) -> Result<()> {
    let mut prop = PROPVARIANT::from(value);
    unsafe {
        PSCoerceToCanonicalValue(key, &mut prop)?;
        store.SetValue(key, &prop)
    }
}

fn group_icon(hwnd: HWND, id: &str, command: &str, resource: &str) -> Result<()> {
    unsafe {
        let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd)?;
        property(&store, &PKEY_AppUserModel_RelaunchIconResource, resource)?;
        property(&store, &PKEY_AppUserModel_RelaunchCommand, command)?;
        property(
            &store,
            &PKEY_AppUserModel_RelaunchDisplayNameResource,
            "MOGA",
        )?;
        // Explorer reads the relaunch properties when the window joins its group.
        property(&store, &PKEY_AppUserModel_ID, id)?;
        store.Commit()
    }
}

/// Inno creates exactly Programs/<executable stem>.lnk for the per-user installation.
/// Load that existing link only. Preserve custom artwork and verify its target and identity.
fn update_start_link(exe: &Path, id: &str, icon: &Path) -> Result<bool> {
    unsafe {
        let programs = SHGetKnownFolderPath(&FOLDERID_Programs, KF_FLAG_DEFAULT, None)?;
        let dir = std::ffi::OsString::from_wide(programs.as_wide());
        CoTaskMemFree(Some(programs.0.cast()));
        let Some(file) = exe
            .with_extension("lnk")
            .file_name()
            .map(|s| PathBuf::from(dir).join(s))
        else {
            return Ok(false);
        };
        if !fs::symlink_metadata(&file).is_ok_and(|m| m.is_file()) {
            return Ok(false);
        }
        let file = HSTRING::from(file.as_os_str());
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        let persist: IPersistFile = link.cast()?;
        persist.Load(&file, STGM_READWRITE)?;
        let store: IPropertyStore = link.cast()?;
        if BSTR::try_from(&store.GetValue(&PKEY_AppUserModel_ID)?)?.to_string() != id {
            return Ok(false);
        }
        let mut buf = vec![0; 32768];
        link.GetPath(&mut buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)?;
        let path = |buf: &[u16]| {
            PathBuf::from(std::ffi::OsString::from_wide(
                &buf[..buf.iter().position(|&c| c == 0).unwrap_or(buf.len())],
            ))
        };
        let Some(target) = path(&buf).canonicalize().ok() else {
            return Ok(false);
        };
        if exe.canonicalize().ok().as_ref() != Some(&target) {
            return Ok(false);
        }
        let mut index = 0;
        link.GetIconLocation(&mut buf, &mut index)?;
        let old = path(&buf);
        let managed = PathBuf::from(env::var_os("LOCALAPPDATA").unwrap_or_default())
            .join("app.moga.studio")
            .join("icons");
        if index != 0
            || (!old.as_os_str().is_empty() && old != exe && old.parent() != Some(&managed))
            || old == icon
        {
            return Ok(false);
        }
        link.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?;
        persist.Save(PCWSTR::null(), true)?;
        SHChangeNotify(
            SHCNE_UPDATEITEM,
            SHCNF_PATHW | SHCNF_FLUSHNOWAIT,
            Some(file.as_ptr().cast()),
            None,
        );
        Ok(true)
    }
}

fn refresh(windows: &[windows_sys::Win32::Foundation::HWND], apply: impl Fn(HWND)) {
    unsafe {
        let Ok(taskbar): Result<ITaskbarList> =
            CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)
        else {
            return;
        };
        if taskbar.HrInit().is_err() {
            return;
        }
        let projects: Vec<_> = windows
            .iter()
            .copied()
            .map(HWND)
            .filter(|&hwnd| GetWindow(hwnd, GW_OWNER).is_err())
            .collect();
        let detached: Vec<_> = projects
            .iter()
            .copied()
            .filter(|&hwnd| IsWindowVisible(hwnd).as_bool() && taskbar.DeleteTab(hwnd).is_ok())
            .collect();
        for hwnd in projects {
            apply(hwnd);
        }
        for hwnd in detached {
            let _ = taskbar.AddTab(hwnd);
        }
    }
}

// Explorer indexes Start menu shortcut changes asynchronously. Reset the UI-thread timer on
// each change; keep every button visible while waiting, and enumerate live windows when it fires.
thread_local! { static REFRESH_TIMER: Cell<usize> = const { Cell::new(0) }; }

unsafe extern "system" fn refresh_indexed_link(_: HWND, _: u32, id: usize, _: u32) {
    if REFRESH_TIMER.get() != id {
        return;
    }
    unsafe {
        let _ = KillTimer(None, id);
    }
    REFRESH_TIMER.set(0);
    refresh(&super::platform::this_process_windows(), |_| {});
}

pub fn update(windows: &[windows_sys::Win32::Foundation::HWND], icon: Option<(&str, &[u8])>) {
    let Ok(exe) = env::current_exe() else { return };
    let resource = match icon {
        Some((id, png)) => match icon_file(id, png) {
            Ok(path) => path,
            Err(_) => return,
        },
        None => exe.clone(),
    };
    unsafe {
        let Ok(id) = GetCurrentProcessExplicitAppUserModelID() else {
            return;
        };
        let name = id.to_string();
        CoTaskMemFree(Some(id.0.cast()));
        let Ok(name) = name else { return };
        if update_start_link(&exe, &name, &resource).unwrap_or(false) {
            let timer = SetTimer(None, REFRESH_TIMER.get(), 8000, Some(refresh_indexed_link));
            if timer != 0 {
                REFRESH_TIMER.set(timer);
            }
        }
        let command = format!("\"{}\"", exe.display());
        let resource = format!("{},0", resource.display());
        refresh(windows, |hwnd| {
            let _ = group_icon(hwnd, &name, &command, &resource);
        });
    }
}
