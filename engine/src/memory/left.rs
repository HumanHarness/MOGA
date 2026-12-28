//! What the system can still give before it ends a process for want of memory (#3091).
//!
//! The ledger bounds what is kept ahead or for later, but not what one frame needs at once, and other programs take
//! from the same memory. An export asks here before it opens another file ([`crate::media::Media`]).

/// Bytes the system can still give this process, swap included; None where it does not say. macOS and the web are not
/// asked: macOS compresses and swaps to the disk until that is full.
pub fn left() -> Option<u64> {
    #[cfg(target_os = "linux")]
    return linux::left();
    #[cfg(windows)]
    return windows();
    #[cfg(not(any(target_os = "linux", windows)))]
    None
}

/// Windows refuses an allocation past its commit limit (memory and page file together), however much memory is free.
#[cfg(windows)]
fn windows() -> Option<u64> {
    use ::windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut status = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: the structure is the one asked for, and its length says so
    unsafe { GlobalMemoryStatusEx(&mut status) }.ok()?;
    Some(status.ullAvailPageFile)
}

/// Linux ends a process when the computer, or the control group it runs in (a container, a systemd unit), has no
/// memory and no swap left.
#[cfg(target_os = "linux")]
mod linux {
    use std::path::{Path, PathBuf};

    pub fn left() -> Option<u64> {
        let computer = computer(&std::fs::read_to_string("/proc/meminfo").ok()?)?;
        let groups = std::fs::read_to_string("/proc/self/cgroup").unwrap_or_default();
        let group = folders(&groups, Path::new("/sys/fs/cgroup"))
            .iter()
            .filter_map(|folder| group(|name| std::fs::read_to_string(folder.join(name)).ok()))
            .min();
        Some(group.map_or(computer, |g| g.min(computer)))
    }

    /// `/proc/meminfo`'s free memory, what the system would drop for it, and free swap.
    pub fn computer(meminfo: &str) -> Option<u64> {
        let kib = |name: &str| -> Option<u64> {
            let line = meminfo.lines().find_map(|l| l.strip_prefix(name))?;
            line.split_whitespace().next()?.parse().ok()
        };
        Some((kib("MemAvailable:")? + kib("SwapFree:").unwrap_or(0)) << 10)
    }

    /// The folders of the control groups that bound this process's memory, from its own up to the root: a group's
    /// limit holds for those within it. `groups` is `/proc/self/cgroup`: the second version's line has no controller,
    /// the first version's names it.
    pub fn folders(groups: &str, root: &Path) -> Vec<PathBuf> {
        let mut found = Vec::new();
        for line in groups.lines() {
            let mut parts = line.splitn(3, ':').skip(1);
            let (Some(controllers), Some(path)) = (parts.next(), parts.next()) else {
                continue;
            };
            let root = match controllers {
                "" => root.to_path_buf(),
                c if c.split(',').any(|c| c == "memory") => root.join("memory"),
                _ => continue,
            };
            let own = Path::new(path.trim_start_matches('/'));
            found.extend(own.ancestors().map(|a| root.join(a)));
        }
        found
    }

    /// What a group may still take; None where it has no limit. `read` gives one of its files.
    pub fn group(read: impl Fn(&str) -> Option<String>) -> Option<u64> {
        let bytes = |name: &str| read(name)?.trim().parse::<u64>().ok();
        // files read from the disk count as the group's, and are dropped for anything else
        let files = |name: &str| {
            let stat = read("memory.stat").unwrap_or_default();
            let mut lines = stat.lines().filter_map(|l| l.split_once(' '));
            lines
                .find(|(key, _)| *key == name)
                .and_then(|(_, v)| v.trim().parse::<u64>().ok())
                .unwrap_or(0)
        };
        // "max" where there is no limit
        if let (Some(limit), Some(used)) = (bytes("memory.max"), bytes("memory.current")) {
            let used = used.saturating_sub(files("inactive_file"));
            let swap = bytes("memory.swap.current").unwrap_or(0);
            // a group with no swap limit of its own has the computer's
            let swap = match read("memory.swap.max") {
                Some(most) => match most.trim().parse::<u64>() {
                    Ok(most) => most.saturating_sub(swap),
                    Err(_) => return None,
                },
                None => 0,
            };
            return Some(limit.saturating_sub(used).saturating_add(swap));
        }
        let limit = bytes("memory.limit_in_bytes")?;
        let used = bytes("memory.usage_in_bytes")?;
        let used = used.saturating_sub(files("total_inactive_file"));
        Some(limit.saturating_sub(used))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        const GIB: u64 = 1 << 30;

        #[test]
        fn a_group_is_left_its_limit_less_what_it_holds_besides_files_it_can_drop() {
            let two = |swap: Option<&'static str>| {
                group(move |name| {
                    Some(match name {
                        "memory.max" => (4 * GIB).to_string() + "\n",
                        "memory.current" => (3 * GIB).to_string() + "\n",
                        "memory.stat" => format!("anon 5\ninactive_file {GIB}\n"),
                        "memory.swap.current" => "0\n".into(),
                        "memory.swap.max" => swap?.into(),
                        _ => return None,
                    })
                })
            };
            assert_eq!(two(Some("0\n")), Some(2 * GIB));
            assert_eq!(two(None), Some(2 * GIB));
            assert_eq!(two(Some("1073741824\n")), Some(3 * GIB));
            assert_eq!(two(Some("max\n")), None);
            let one = group(|name| {
                Some(match name {
                    "memory.limit_in_bytes" => (4 * GIB).to_string(),
                    "memory.usage_in_bytes" => (3 * GIB).to_string(),
                    "memory.stat" => format!("inactive_file 0\ntotal_inactive_file {GIB}\n"),
                    _ => return None,
                })
            });
            assert_eq!(one, Some(2 * GIB));
            assert_eq!(group(|n| (n == "memory.max").then(|| "max\n".into())), None);
        }

        #[test]
        fn the_groups_around_this_process_are_found_in_either_version() {
            let root = Path::new("/r");
            assert_eq!(
                folders("0::/a/b\n", root),
                ["/r/a/b", "/r/a", "/r/"].map(PathBuf::from)
            );
            assert_eq!(
                folders("5:cpu,memory:/a\n3:pids:/x\n", root),
                ["/r/memory/a", "/r/memory/"].map(PathBuf::from)
            );
        }

        #[test]
        fn this_computer_says_what_it_has_left() {
            assert_eq!(
                computer("MemTotal: 9 kB\nMemAvailable:  4 kB\nSwapFree: 2 kB\n"),
                Some(6 << 10)
            );
            assert!(super::left().is_some_and(|left| left > 0));
        }
    }
}
