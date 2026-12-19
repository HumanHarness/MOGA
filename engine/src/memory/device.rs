//! What this process holds of the device's one memory account, said to MOGA's other processes, and its ledger's
//! budget sized to what they leave (#2102, `docs/decisions/resources.md#device`).
//!
//! Every MOGA process on a device says what it holds in one file of its own, `<MOGA home>/memory/<pid>.json`
//! (`ops/memory-ledger.ts`, which the Node processes write and read): `{ "pid", "mib", "later", "what", "at" }`.
//! A process sharing the account sizes what it draws from to the budget less what the others say they hold. The
//! Studio's native process holds the preview's frames (and the extensions' views beside it) in its [`Ledger`], so
//! [`Device`] writes that ledger's holding there and sets its budget to the account less the others'.
//!
//! - `later` is what the process holds at [`Class::Later`] and [`Class::Upkeep`]: what it gives back when asked.
//!   Another process counts only the rest when it sizes its own share, so a job a person started (`asked`) never
//!   waits on a frame cache filling for later; when that job then holds the memory, this ledger's budget shrinks
//!   and its later holders shed ([`Ledger::over`]).
//! - A file whose process is gone counts for nothing (the Node readers remove it); nor does one not written for
//!   [`STALE`], so a live process rewrites its own at least every [`REWRITE`] even when nothing changed.
//! - The window is `what: "window"`: the Node processes keep [UI_GIB] of the budget for it already, and count only
//!   what it holds past that.
//!
//! [UI_GIB]: ../../../../ops/memory.ts

use super::{Class, Ledger};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

// sched: exempt a unit, not a budget
const MIB: u64 = 1 << 20;
/// How often the others' holdings are read and this one's said: a lease waits on it, a frame cache fills for seconds.
const EVERY: Duration = Duration::from_secs(1);
/// A holding not written for this long counts for nothing (`ops/memory-ledger.ts` `STALE_MS`).
pub const STALE: Duration = Duration::from_secs(6 * 60 * 60);
/// A live process rewrites its holding this often, changed or not, so it never goes stale.
const REWRITE: Duration = Duration::from_secs(60 * 60);

/// The MOGA home, as the Node processes find it (`ops/projects.ts` `home`): `MOGA_HOME`, else `~/.moga`.
pub fn moga_home() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("MOGA_HOME").filter(|h| !h.is_empty()) {
        return Some(home.into());
    }
    #[cfg(windows)]
    let user = std::env::var_os("USERPROFILE");
    #[cfg(not(windows))]
    let user = std::env::var_os("HOME");
    user.map(|u| PathBuf::from(u).join(".moga"))
}

/// One process's holding as its file says it.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Holding {
    pub pid: u32,
    pub mib: u64,
    /// MiB of `mib` held for later, given back when asked
    #[serde(default)]
    pub later: u64,
    pub what: String,
    /// when it was written, in milliseconds since the Unix epoch
    pub at: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// What the other live processes on this device hold, each as it last wrote it.
pub fn others(dir: &Path, own: u32, now_ms: u64) -> Vec<Holding> {
    let Ok(names) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    names
        .flatten()
        .filter_map(|e| {
            let name = e.file_name();
            let pid: u32 = name.to_str()?.strip_suffix(".json")?.parse().ok()?;
            if pid == own || !alive(pid) {
                return None;
            }
            // a file being written by its process is counted next time
            let h: Holding = serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()?;
            let fresh = now_ms.saturating_sub(h.at) < STALE.as_millis() as u64;
            (h.mib > 0 && fresh).then_some(Holding { pid, ..h })
        })
        .collect()
}

/// Whether process `pid` runs.
fn alive(pid: u32) -> bool {
    #[cfg(unix)]
    {
        // SAFETY: signal 0 only checks that the process exists and may be signalled; nothing is sent.
        let r = unsafe { libc::kill(pid as libc::pid_t, 0) };
        r == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
        use windows::Win32::System::Threading::{
            GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        };
        // SAFETY: the handle OpenProcess returns is checked, read once and closed here; `code` is a live local.
        unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                // gone, or another user's we may not open: counted only while its file is fresh
                return true;
            };
            let mut code = 0u32;
            let ok = GetExitCodeProcess(process, &mut code).is_ok();
            let _ = CloseHandle(process);
            !ok || code == STILL_ACTIVE.0 as u32
        }
    }
}

/// Joins this process's shared ledger ([`Ledger::shared`]) to the device's account of `budget` bytes, as the window
/// `what`: the first call starts saying its holding under the MOGA home, later ones resize the account. It lasts
/// as long as the process; a process that ends without a word leaves its file to the next reader, which drops it.
pub fn account(budget: u64, what: &str) {
    static DEVICE: Mutex<Option<Device>> = Mutex::new(None);
    let mut device = DEVICE.lock().unwrap_or_else(|e| e.into_inner());
    match &*device {
        Some(d) => d.set_budget(budget),
        None => {
            if let Some(home) = moga_home() {
                *device = Some(Device::start(Ledger::shared(), &home, budget, what));
            }
        }
    }
}

/// Says what `ledger` holds in this process's file under the MOGA home, and keeps its budget at the account's
/// `budget` less what the device's other MOGA processes hold, for as long as it lives. Its file goes with it.
pub struct Device {
    shared: Arc<Shared>,
    thread: Option<std::thread::JoinHandle<()>>,
}

struct Shared {
    budget: AtomicU64,
    stop: Mutex<bool>,
    wake: Condvar,
}

impl Device {
    /// Starts saying `ledger`'s holding as `what` in `home`'s `memory/`, sized to `budget` bytes of the account.
    pub fn start(ledger: Arc<Ledger>, home: &Path, budget: u64, what: &str) -> Self {
        let shared = Arc::new(Shared {
            budget: AtomicU64::new(budget),
            stop: Mutex::new(false),
            wake: Condvar::new(),
        });
        let dir = home.join("memory");
        let what = what.to_owned();
        let thread = {
            let shared = shared.clone();
            // sched: upkeep via ledger
            std::thread::Builder::new()
                .name("moga-memory-device".into())
                .spawn(move || run(&ledger, &dir, &what, &shared))
                .ok()
        };
        Self { shared, thread }
    }

    /// Sizes the account's budget (bytes), as a person changes it in Settings.
    pub fn set_budget(&self, bytes: u64) {
        self.shared.budget.store(bytes, Ordering::Relaxed);
        self.shared.wake.notify_all();
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        *self.shared.stop.lock().unwrap_or_else(|e| e.into_inner()) = true;
        self.shared.wake.notify_all();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn run(ledger: &Ledger, dir: &Path, what: &str, shared: &Shared) {
    let pid = std::process::id();
    let file = dir.join(format!("{pid}.json"));
    let mut said: Option<(u64, u64, u64)> = None;
    loop {
        let now = now_ms();
        let others: u64 = others(dir, pid, now).iter().map(|h| h.mib).sum();
        ledger.set_budget(
            shared
                .budget
                .load(Ordering::Relaxed)
                .saturating_sub(others * MIB),
        );
        let mib = ledger.used().div_ceil(MIB);
        let later = (ledger.held(Class::Later) + ledger.held(Class::Upkeep)) / MIB;
        let due = said.is_none_or(|(m, l, at)| {
            m != mib || l != later || now.saturating_sub(at) >= REWRITE.as_millis() as u64
        });
        if due {
            let holding = Holding {
                pid,
                mib,
                later,
                what: what.to_owned(),
                at: now,
            };
            if write(dir, &file, &holding).is_ok() {
                said = Some((mib, later, now));
            }
        }
        let stop = shared.stop.lock().unwrap_or_else(|e| e.into_inner());
        let (stop, _) = shared
            .wake
            .wait_timeout_while(stop, EVERY, |s| !*s)
            .unwrap_or_else(|e| e.into_inner());
        if *stop {
            break;
        }
    }
    let _ = std::fs::remove_file(&file);
}

/// Writes `holding` whole: to a file of its own beside it, then renamed over it, so a reader never sees half.
fn write(dir: &Path, file: &Path, holding: &Holding) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let part = file.with_extension("json.part");
    std::fs::write(
        &part,
        serde_json::to_vec(holding).map_err(std::io::Error::other)?,
    )?;
    std::fs::rename(&part, file)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("moga-device-{}-{}", std::process::id(), now_ms()));
        std::fs::create_dir_all(dir.join("memory")).unwrap();
        dir
    }

    #[test]
    #[cfg(unix)]
    fn a_ledger_is_sized_to_what_the_others_leave_and_says_what_it_holds() {
        let home = temp();
        let dir = home.join("memory");
        // another live process (this test's parent stands in: alive, not this pid) holds 300 MiB, 100 of it later
        let other = std::os::unix::process::parent_id();
        let them = Holding {
            pid: other,
            mib: 300,
            later: 100,
            what: "node".into(),
            at: now_ms(),
        };
        std::fs::write(
            dir.join(format!("{other}.json")),
            serde_json::to_vec(&them).unwrap(),
        )
        .unwrap();
        // a dead one's and a stale one's count for nothing
        let gone = Holding {
            pid: 999_999_999,
            ..them.clone()
        };
        std::fs::write(
            dir.join("999999999.json"),
            serde_json::to_vec(&gone).unwrap(),
        )
        .unwrap();

        let ledger = Arc::new(Ledger::new(0));
        let _frames = ledger.charge(Class::Ahead, 40 * MIB);
        let _cache = ledger.charge(Class::Later, 10 * MIB);
        let device = Device::start(ledger.clone(), &home, 1024 * MIB, "window");
        let own = dir.join(format!("{}.json", std::process::id()));
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !own.exists() && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(ledger.budget(), (1024 - 300) * MIB);
        let said: Holding = serde_json::from_slice(&std::fs::read(&own).unwrap()).unwrap();
        assert_eq!(
            (said.mib, said.later, said.what.as_str()),
            (50, 10, "window")
        );

        drop(device);
        assert!(!own.exists(), "the holding goes with the process's ledger");
        let _ = std::fs::remove_dir_all(&home);
    }
}
