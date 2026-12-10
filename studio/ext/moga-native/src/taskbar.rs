//! Explorer can show the executable's icon for a group even after WM_SETICON changed
//! the window's icon. Give the group its own icon resource and refresh its visible buttons.
use std::{env, fs, io, path::PathBuf};
use windows::Win32::{
    Foundation::{HWND, PROPERTYKEY},
    Storage::EnhancedStorage::{
        PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand,
        PKEY_AppUserModel_RelaunchDisplayNameResource, PKEY_AppUserModel_RelaunchIconResource,
    },
    System::Com::{
        CLSCTX_INPROC_SERVER, CoCreateInstance, CoTaskMemFree, StructuredStorage::PROPVARIANT,
    },
    UI::{
        Shell::{
            GetCurrentProcessExplicitAppUserModelID, ITaskbarList,
            PropertiesSystem::{
                IPropertyStore, PSCoerceToCanonicalValue, SHGetPropertyStoreForWindow,
            },
            TaskbarList,
        },
        WindowsAndMessaging::{GW_OWNER, GetWindow, IsWindowVisible},
    },
};
use windows::core::Result;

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

pub fn update(windows: &[windows_sys::Win32::Foundation::HWND], icon: Option<(&str, &[u8])>) {
    let Ok(exe) = env::current_exe() else { return };
    let resource = match icon {
        Some((id, png)) => match icon_file(id, png) {
            Ok(path) => path,
            Err(_) => return,
        },
        None => exe.clone(),
    };
    let resource = format!("{},0", resource.display());
    let command = format!("\"{}\"", exe.display());
    unsafe {
        let Ok(id) = GetCurrentProcessExplicitAppUserModelID() else {
            return;
        };
        let name = id.to_string();
        CoTaskMemFree(Some(id.0.cast()));
        let Ok(name) = name else { return };
        let Ok(taskbar): Result<ITaskbarList> =
            CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)
        else {
            return;
        };
        if taskbar.HrInit().is_err() {
            return;
        }
        // Owned panels share their project window's button.
        let projects: Vec<_> = windows
            .iter()
            .copied()
            .map(HWND)
            .filter(|&hwnd| GetWindow(hwnd, GW_OWNER).is_err())
            .collect();
        // Explorer keeps the group's old artwork while any button is still in it.
        let detached: Vec<_> = projects
            .iter()
            .copied()
            .filter(|&hwnd| IsWindowVisible(hwnd).as_bool() && taskbar.DeleteTab(hwnd).is_ok())
            .collect();
        for hwnd in projects {
            let _ = group_icon(hwnd, &name, &command, &resource);
        }
        // Restore every detached button even if a property write failed.
        for hwnd in detached {
            let _ = taskbar.AddTab(hwnd);
        }
    }
}
