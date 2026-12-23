//! The caches CEF's processes leave in the temporary folder, removed by the next one to start.

use std::path::Path;

use crate::memory::device::alive;

/// CEF's own cache for this process, in the temporary folder: removed when CEF shuts down, or by the next process that
/// starts CEF ([`sweep`]).
pub const CACHE: &str = "moga-cef-";

/// Removes the caches of processes that have ended. On Windows none can remove its own: CEF keeps files in it open for
/// as long as the process lives, so each start left some 5 MB behind for good (#2485). A process killed leaves its
/// cache anywhere. An id another process has since only keeps the folder longer.
pub fn sweep(temp: &Path) {
    for entry in std::fs::read_dir(temp).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let of = name
            .to_str()
            .and_then(|n| n.strip_prefix(CACHE)?.parse::<u32>().ok());
        if of.is_some_and(|pid| !alive(pid)) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_start_removes_the_caches_of_ended_processes_only() {
        let temp = std::env::temp_dir().join(format!("moga-sweep-{}", std::process::id()));
        // an id that was a process's, and no longer is
        let mut ended = std::process::Command::new(std::env::current_exe().unwrap())
            .arg("--list")
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        ended.wait().unwrap();
        let (gone, live) = (ended.id(), std::process::id());
        drop(ended);
        let kept = [format!("moga-cef-{live}"), "moga-cef-notes".into()];
        for name in kept.iter().chain([&format!("moga-cef-{gone}")]) {
            std::fs::create_dir_all(temp.join(name).join("Default")).unwrap();
        }
        sweep(&temp);
        assert!(kept.iter().all(|n| temp.join(n).join("Default").is_dir()));
        assert!(!temp.join(format!("moga-cef-{gone}")).exists());
        std::fs::remove_dir_all(temp).unwrap();
    }
}
