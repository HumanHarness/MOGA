//! Which process started this one. The broker's hello says it: the shared serve waits for processes that borrow from it,
//! but not for those it started itself (`ops/broker/book.ts` `others`).

#[cfg(unix)]
pub(super) fn of_this() -> Option<u32> {
    Some(std::os::unix::process::parent_id())
}

#[cfg(windows)]
pub(super) fn of_this() -> Option<u32> {
    of(std::process::id())
}

#[cfg(not(any(unix, windows)))]
pub(super) fn of_this() -> Option<u32> {
    None
}

/// Windows tells it only in its list of all processes.
#[cfg(windows)]
fn of(pid: u32) -> Option<u32> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::core::Owned;
    // SAFETY: the handle is new and nobody else's; `Owned` closes it once.
    let all: Owned<HANDLE> =
        unsafe { Owned::new(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?) };
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    // SAFETY: the snapshot is open, and `entry` is a live local that says its own size.
    unsafe { Process32FirstW(*all, &mut entry) }.ok()?;
    while entry.th32ProcessID != pid {
        // SAFETY: as above.
        unsafe { Process32NextW(*all, &mut entry) }.ok()?;
    }
    Some(entry.th32ParentProcessID)
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn a_process_started_here_has_this_one_as_its_parent() {
        let mut child = std::process::Command::new("cmd")
            .args(["/c", "pause"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let parent = super::of(child.id());
        let _ = child.kill();
        let _ = child.wait();
        assert_eq!(parent, Some(std::process::id()));
        assert!(super::of_this().is_some_and(|p| p != std::process::id()));
    }
}
