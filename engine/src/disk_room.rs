//! The room a volume keeps free whatever MOGA's caches hold (`docs/decisions/frame-supply.md#disk-total`, rule 2), as
//! `freeFloor` and `leavesRoom` in `ops/disk-budget.ts` have it. A frame kept only to save drawing it again is not
//! written past it: the sweep of every project's caches (`ops/cache-sweep.ts`) makes the room again.

use std::path::Path;

// sched: later via disk (the room every volume keeps free, `leavesRoom` in ops/disk-budget.ts)
const GIB: u64 = 1 << 30;

/// What stays free on a volume of `size` bytes: 5 % of it, 2-10 GiB (`MOGA_DISK_FREE_MB` sets it).
fn floor(size: u64) -> u64 {
    let set = std::env::var("MOGA_DISK_FREE_MB")
        .ok()
        .and_then(|mb| mb.parse::<u64>().ok())
        .filter(|mb| *mb > 0);
    // a test keeps its frames on a nearly full disk too, as `scripts/tests.ts` has it for the others
    let unset = if cfg!(test) {
        1 << 20
    } else {
        (size / 20).clamp(2 * GIB, 10 * GIB)
    };
    set.map_or(unset, |mb| mb << 20)
}

/// Whether `bytes` more may be kept in `dir`. Where the volume says nothing they may.
pub(crate) fn leaves_room(dir: &Path, bytes: u64) -> bool {
    volume(dir).is_none_or(|(size, free)| free.saturating_sub(bytes) >= floor(size))
}

/// The size of the volume `dir` is on, and what this process may still write there.
#[cfg(unix)]
#[allow(clippy::unnecessary_cast)] // the fields' types differ between systems
fn volume(dir: &Path) -> Option<(u64, u64)> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut s = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: `path` ends in a zero and `s` is written whole when the call answers 0.
    let s = unsafe {
        if libc::statvfs(path.as_ptr(), s.as_mut_ptr()) != 0 {
            return None;
        }
        s.assume_init()
    };
    let unit = s.f_frsize as u64;
    let size = s.f_blocks as u64 * unit;
    (size > 0).then_some((size, s.f_bavail as u64 * unit))
}

#[cfg(windows)]
fn volume(dir: &Path) -> Option<(u64, u64)> {
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    use windows::core::HSTRING;
    let (mut free, mut size) = (0u64, 0u64);
    // SAFETY: the path outlives the call and both figures are live locals.
    unsafe {
        GetDiskFreeSpaceExW(
            &HSTRING::from(dir.as_os_str()),
            Some(&mut free),
            Some(&mut size),
            None,
        )
    }
    .ok()?;
    (size > 0).then_some((size, free))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_is_kept_only_while_the_volume_keeps_its_floor() {
        let dir = std::env::temp_dir();
        let (size, free) = volume(&dir).expect("a volume's figures");
        assert!(size >= free);
        assert!(!leaves_room(&dir, size), "a volume's worth never fits");
        assert!(leaves_room(Path::new("/no/such/folder"), size));
    }
}
