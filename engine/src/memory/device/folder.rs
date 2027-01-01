//! Where the processes of this computer say what they hold: `<MOGA home>/memory` (`ops/memory-folder.ts` is the same for
//! Node). On Linux that is a link to a folder in the computer's memory, `/dev/shm/moga-<user>-<the home's device and
//! inode>` (#3272). ext4 writes a file that replaces another to the disk at once, as if it had to outlive a power cut, so
//! saying what is held waited, up to a second, for all the preview cache was writing. What is said here means nothing
//! once its process has ended, and a restart of the computer empties it.
//!
//! The link is what says where the folder is, so a process finds the others whatever it was started with. A folder an
//! earlier version made stays while a live process has a file in it.

use std::path::Path;

/// Writes in `dir`, the account's folder or one in it, with `write`. An empty folder goes with whoever leaves it or moves
/// it into memory, so one that went between the making and the writing is made again.
pub(super) fn within<T>(
    dir: &Path,
    mut write: impl FnMut() -> std::io::Result<T>,
) -> std::io::Result<T> {
    for _ in 0..TIMES {
        make(dir)?;
        match write() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            done => return done,
        }
    }
    make(dir)?;
    write()
}

/// More than ever start or leave between two steps of one write.
const TIMES: usize = 8;

/// Makes `dir` where it is not there.
pub(super) fn make(dir: &Path) -> std::io::Result<()> {
    if dir.is_dir() {
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    if dir.file_name().is_some_and(|n| n == "memory") && linked(dir, Path::new(SHM)).is_some() {
        return Ok(());
    }
    if let Some(parent) = dir.parent() {
        make(parent)?;
    }
    match std::fs::create_dir(dir) {
        Err(_) if dir.is_dir() => Ok(()),
        made => made,
    }
}

/// As [`make`], for a process that starts: a folder on the disk becomes one in memory where nobody is in it.
pub(super) fn settle(memory: &Path) {
    #[cfg(target_os = "linux")]
    if std::fs::symlink_metadata(memory).is_ok_and(|m| m.is_dir()) {
        empty(memory);
    }
    let _ = make(memory);
}

/// The last to leave takes the folder in memory with it.
pub(super) fn leave(memory: &Path) {
    #[cfg(target_os = "linux")]
    if let Ok(at) = std::fs::read_link(memory) {
        let _ = std::fs::remove_dir(at.join("gpu"));
        let _ = std::fs::remove_dir(at);
    }
    #[cfg(not(target_os = "linux"))]
    let _ = memory;
}

#[cfg(target_os = "linux")]
const SHM: &str = "/dev/shm";

/// Makes `memory` a link to a folder of its own in `shm`, or makes the folder it is a link to. None where it cannot be:
/// it is then a folder like any other.
#[cfg(target_os = "linux")]
fn linked(memory: &Path, shm: &Path) -> Option<()> {
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, symlink};
    let home = memory.parent()?;
    std::fs::create_dir_all(home).ok()?;
    let home = home.metadata().ok()?;
    // anyone may write in `shm`: only a folder of the home's own user is taken
    let made = |at: &Path| {
        let new = std::fs::DirBuilder::new().mode(0o700).create(at).is_ok();
        let ours = (at.symlink_metadata()).is_ok_and(|m| m.is_dir() && m.uid() == home.uid());
        if new && !ours {
            let _ = std::fs::remove_dir(at);
        }
        ours
    };
    if let Ok(at) = std::fs::read_link(memory) {
        if made(&at) {
            return Some(());
        }
        std::fs::remove_file(memory).ok()?;
    }
    let (user, device, inode) = (home.uid(), home.dev(), home.ino());
    let at = shm.join(format!("moga-{user}-{device}-{inode}"));
    if !made(&at) {
        return None;
    }
    // one that started at the same moment made the same link, or an earlier version its folder
    (symlink(&at, memory).is_ok() || memory.is_dir()).then_some(())
}

/// Takes the files of processes that have ended out of a folder on the disk, and the folder where nothing is left.
#[cfg(target_os = "linux")]
fn empty(dir: &Path) {
    for file in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = file.file_name();
        let pid = name
            .to_str()
            .and_then(|n| n.split('.').next()?.parse().ok());
        if name == "gpu" {
            empty(&file.path());
        } else if pid.is_some_and(|pid| !super::alive(pid)) {
            let _ = std::fs::remove_file(file.path());
        }
    }
    let _ = std::fs::remove_dir(dir);
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::sync::Barrier;

    /// Processes that start together, whatever they find: nothing, what a dead one left on the disk, a link whose folder
    /// went with a restart. Each sees what every other says.
    #[test]
    fn all_that_start_together_find_one_folder() {
        let home = std::env::temp_dir().join(format!("moga-folder-{}", std::process::id()));
        let memory = home.join("memory");
        let mut ended = std::process::Command::new("true").spawn().unwrap();
        ended.wait().unwrap();
        for round in 0..300 {
            match round % 3 {
                0 => drop(std::fs::remove_dir_all(&home)),
                1 => {
                    let _ = std::fs::remove_dir_all(&home);
                    std::fs::create_dir_all(memory.join("gpu")).unwrap();
                    for of in ["", "gpu/"] {
                        let file = memory.join(format!("{of}{}.json", ended.id()));
                        std::fs::write(file, "{}").unwrap();
                    }
                }
                _ => std::fs::remove_dir_all(std::fs::read_link(&memory).unwrap()).unwrap(),
            }
            let start = Barrier::new(4);
            let me = std::process::id();
            // sched: exempt stand in for processes
            std::thread::scope(|s| {
                for n in 0..4 {
                    let (memory, start) = (&memory, &start);
                    // sched: exempt stand in for processes
                    s.spawn(move || {
                        start.wait();
                        settle(memory);
                        let gpu = memory.join("gpu");
                        for dir in [memory, &gpu] {
                            let file = dir.join(format!("{me}.{n}.json"));
                            within(dir, || std::fs::write(&file, "")).unwrap();
                        }
                    });
                }
            });
            for dir in [memory.clone(), memory.join("gpu")] {
                let said = std::fs::read_dir(&dir).unwrap().flatten();
                let said = said.filter(|f| f.file_name().to_string_lossy().ends_with("json"));
                assert_eq!(said.count(), 4, "round {round}: {}", dir.display());
            }
            if let Ok(at) = std::fs::read_link(&memory) {
                assert!(at.starts_with(SHM));
                for n in 0..4 {
                    for of in ["", "gpu/"] {
                        std::fs::remove_file(memory.join(format!("{of}{me}.{n}.json"))).unwrap();
                    }
                }
                leave(&memory);
                assert!(!at.exists());
                std::fs::create_dir(&at).unwrap();
            } else {
                panic!("round {round}: on the disk");
            }
        }
        leave(&memory);
        std::fs::remove_dir_all(home).unwrap();
    }

    /// An earlier version runs: its folder stays, and who starts now is in it.
    #[test]
    fn a_folder_someone_is_in_stays_where_it_is() {
        let home = std::env::temp_dir().join(format!("moga-folder-old-{}", std::process::id()));
        let memory = home.join("memory");
        std::fs::create_dir_all(&memory).unwrap();
        std::fs::write(memory.join(format!("{}.json", std::process::id())), "{}").unwrap();
        settle(&memory);
        assert!(memory.symlink_metadata().unwrap().is_dir());
        std::fs::remove_dir_all(home).unwrap();
    }
}
