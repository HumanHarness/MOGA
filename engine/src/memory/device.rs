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
//! - Display ignores reports older than [`STALE`]. Admission keeps counting live owners until release or exit.
//! - The window is `what: "window"`: the Node processes keep [UI_GIB] of the budget for it already, and count only
//!   what it holds past that.
//!
//! [UI_GIB]: ../../../../ops/memory.ts

mod admission;
mod broker;
mod folder;
mod parent;
use super::{Class, DEFAULT_BUDGET, Ledger};
use admission::Grants;
use broker::Broker;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

// sched: exempt a unit, not a budget
const MIB: u64 = 1 << 20;
/// How often the others' holdings are read and this one's said: a lease waits on it, a frame cache fills for seconds.
const EVERY: Duration = Duration::from_secs(1);
/// A holding not written for this long drops out of the display (`ops/memory-ledger.ts` `STALE_MS`).
pub const STALE: Duration = Duration::from_secs(6 * 60 * 60);
/// A live process rewrites its holding this often, changed or not, so it never goes stale.
pub(super) const REWRITE: Duration = Duration::from_secs(60 * 60);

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
    #[serde(default)]
    pub covered: Vec<String>,
    #[serde(default)]
    pub uncovered: u64,
    pub pid: u32,
    pub mib: u64,
    /// MiB of `mib` held for later, given back when asked
    #[serde(default)]
    pub later: u64,
    pub what: String,
    /// when it was written, in milliseconds since the Unix epoch
    pub at: u64,
}

pub(super) fn now_ms() -> u64 {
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
pub(crate) fn alive(pid: u32) -> bool {
    #[cfg(unix)]
    {
        // SAFETY: signal 0 only checks that the process exists and may be signalled; nothing is sent.
        let r = unsafe { libc::kill(pid as libc::pid_t, 0) };
        r == 0 || std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
        use windows::Win32::System::Threading::{
            GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        };
        // SAFETY: the handle OpenProcess returns is checked, read once and closed here; `code` is a live local.
        unsafe {
            let process = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                Ok(process) => process,
                // A missing PID is invalid. Keep counting a process we cannot query for lack of rights.
                Err(e) => {
                    return e.code()
                        != windows::Win32::Foundation::ERROR_INVALID_PARAMETER.to_hresult();
                }
            };
            let mut code = 0u32;
            let ok = GetExitCodeProcess(process, &mut code).is_ok();
            let _ = CloseHandle(process);
            !ok || code == STILL_ACTIVE.0 as u32
        }
    }
}

/// How often a window looks whether another process waits for memory: a synchronous call there waits two seconds.
const LOOK: Duration = Duration::from_millis(250);
/// How soon it reads again while it owes a grant, once what it covered is given back.
const SOON: Duration = Duration::from_millis(100);

/// What a view does when its process holds more than the others, or the GPU, leave it: it lets go of what it keeps for later, and
/// polls its device, which frees what the GPU is done with. What it is given it holds until its GPU has finished all that
/// was submitted by then: the grant of what was let go before stays for as long.
pub type Shed = dyn Fn(Option<Arc<()>>) + Send + Sync;
static SHED: Mutex<Vec<Weak<Shed>>> = Mutex::new(Vec::new());

/// Has `shed` called, from the account's thread, while this process owes some of its grant: a preview at rest or in a
/// hidden window draws nothing, so its cache would never look, and a job elsewhere would wait on frames nobody is
/// watching. It must not wait for a draw. It is called for as long as the caller keeps it, and no more once it panicked.
pub fn on_over(shed: &Arc<Shed>) {
    let mut all = SHED.lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|s| s.strong_count() > 0);
    all.push(Arc::downgrade(shed));
}

fn shed(landing: Option<Arc<()>>) {
    let all: Vec<_> = {
        let all = SHED.lock().unwrap_or_else(|e| e.into_inner());
        all.iter().filter_map(Weak::upgrade).collect()
    };
    for shed in all {
        // Its device may be lost, and a poll of that panics. The account goes on without it: a view on a new device
        // says so again.
        if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| shed(landing.clone()))).is_err()
        {
            let mut all = SHED.lock().unwrap_or_else(|e| e.into_inner());
            all.retain(|s| s.as_ptr() as *const () != Arc::as_ptr(&shed) as *const ());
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
    /// wakes the thread when a decoder waits for textures kept here
    _asked: Arc<dyn Fn() + Send + Sync>,
}

struct Shared {
    budget: AtomicU64,
    state: Mutex<State>,
    wake: Condvar,
}

#[derive(Default)]
struct State {
    stop: bool,
    /// the broker has said something
    word: bool,
}

impl Shared {
    fn say(&self, what: impl FnOnce(&mut State)) {
        what(&mut self.state.lock().unwrap_or_else(|e| e.into_inner()));
        self.wake.notify_all();
    }
}

impl Device {
    /// Starts saying `ledger`'s holding as `what` in `home`'s `memory/`, sized to `budget` bytes of the account.
    pub fn start(ledger: Arc<Ledger>, home: &Path, budget: u64, what: &str) -> Self {
        Self::start_account(ledger, home, budget, what, None)
    }

    /// The parent has already set aside the window share. Only the child reports its charges.
    pub fn engine(pool: u64, window: u64) -> Option<Self> {
        let ledger = Ledger::shared();
        ledger.set_budget(0);
        let home = moga_home()?;
        Some(Self::start_account(
            ledger,
            &home,
            pool,
            "engine",
            Some(window),
        ))
    }

    /// A process nobody gave a share (`moga-play` started by hand): it takes [`DEFAULT_BUDGET`] whatever the others
    /// hold, as it always did, and says so, so the others size themselves to what is left.
    pub fn alone() -> Option<Self> {
        let home = moga_home()?;
        Some(Self::alone_in(Ledger::shared(), &home))
    }

    pub(super) fn alone_in(ledger: Arc<Ledger>, home: &Path) -> Self {
        // no pool to run out of: what it takes is bounded by the read-ahead ceiling every engine has
        let grants = Grants::with_floor(DEFAULT_BUDGET);
        Self::start_with(ledger, home, u64::MAX, "engine", Some(0), grants)
    }

    fn start_account(
        ledger: Arc<Ledger>,
        home: &Path,
        budget: u64,
        what: &str,
        window: Option<u64>,
    ) -> Self {
        Self::start_with(ledger, home, budget, what, window, Grants::default())
    }

    fn start_with(
        ledger: Arc<Ledger>,
        home: &Path,
        budget: u64,
        what: &str,
        window: Option<u64>,
        mut grants: Grants,
    ) -> Self {
        let shared = Arc::new(Shared {
            budget: AtomicU64::new(budget),
            state: Mutex::default(),
            wake: Condvar::new(),
        });
        let dir = home.join("memory");
        folder::settle(&dir);
        ledger.set_budget(0);
        if window.is_some() {
            grants.refresh(&ledger, &dir, budget, window);
        }
        grants.broker = Some(Broker::new(home, {
            let shared = shared.clone();
            Arc::new(move || shared.say(|s| s.word = true))
        }));
        let asked: Arc<dyn Fn() + Send + Sync> = {
            let shared = shared.clone();
            Arc::new(move || shared.say(|s| s.word = true))
        };
        super::video::share::on_ask(&asked);
        super::video::set_account(Some((ledger.clone(), dir.clone(), window.is_none())));
        let what = what.to_owned();
        let thread = {
            let shared = shared.clone();
            let ledger = ledger.clone();
            // sched: upkeep via ledger
            std::thread::Builder::new()
                .name("moga-memory-device".into())
                .spawn(move || run(&ledger, &dir, &what, &shared, window, grants))
                .ok()
        };
        if thread.is_none() {
            ledger.set_budget(0);
        }
        Self {
            shared,
            thread,
            _asked: asked,
        }
    }

    /// Sizes the account's budget (bytes), as a person changes it in Settings.
    pub fn set_budget(&self, bytes: u64) {
        self.shared.budget.store(bytes, Ordering::Relaxed);
        self.shared.wake.notify_all();
    }
}

impl Drop for Device {
    fn drop(&mut self) {
        self.shared.say(|s| s.stop = true);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn available(pool: u64, window: Option<u64>, holdings: &[Holding]) -> u64 {
    let Some(reserve) = window else {
        return holdings
            .iter()
            .fold(pool, |n, h| n.saturating_sub(h.mib.saturating_mul(MIB)));
    };
    // Match countedMiB in ops/memory-ledger.ts, including a single reserve across all windows.
    let mut windows = 0u64;
    let mut rest = pool;
    for h in holdings {
        let firm = h.mib.saturating_sub(h.later).saturating_mul(MIB);
        if h.what == "window" {
            windows = windows.saturating_add(firm);
        } else {
            rest = rest.saturating_sub(firm);
        }
    }
    rest.saturating_sub(windows.saturating_sub(reserve))
        .min(DEFAULT_BUDGET)
}

fn run(
    ledger: &Ledger,
    dir: &Path,
    what: &str,
    shared: &Shared,
    window: Option<u64>,
    mut grants: Grants,
) {
    let pid = std::process::id();
    let file = dir.join(format!("{pid}.json"));
    let want = dir.join(format!("{pid}.want"));
    let mut wants = false;
    let mut said: Option<Holding> = None;
    let mut looked: Option<Instant> = None;
    loop {
        let now = now_ms();
        grants.refresh(ledger, dir, shared.budget.load(Ordering::Relaxed), window);
        // a decoder that waits for textures, here or in another process, is not kept waiting for the next second
        if looked.is_none_or(|at| at.elapsed() >= EVERY) || super::video::share::wanted() {
            looked = Some(Instant::now());
            super::video::look();
        }
        // where there is no view to hold it, it is dropped at once and the grant goes at the next refresh
        let landing = grants.landing();
        if window.is_none()
            && (grants.owes() || grants.lands() || ledger.over() || ledger.textures_over())
        {
            shed(landing);
        }
        if grants.short() != wants {
            // written first, so the window sees it while this waits
            wants = if wants {
                std::fs::remove_file(&want).is_err() && want.exists()
            } else {
                std::fs::write(&want, []).is_ok()
            };
        }
        let mib = ledger.used().div_ceil(MIB);
        let later = (ledger.held(Class::Later) + ledger.held(Class::Upkeep)) / MIB;
        let holding = Holding {
            pid,
            mib,
            later,
            what: what.to_owned(),
            covered: grants.names(),
            uncovered: ledger.uncovered().div_ceil(MIB),
            at: now,
        };
        let due = said.as_ref().is_none_or(|old| {
            old.mib != mib
                || old.later != later
                || old.covered != holding.covered
                || old.uncovered != holding.uncovered
                || now.saturating_sub(old.at) >= REWRITE.as_millis() as u64
        });
        if due && write_json(dir, &file, &holding).is_ok() {
            said = Some(holding);
        }
        let every = if grants.owes() || super::video::share::wanted() {
            // textures are given back in three looks: asked, let go, and out of use
            SOON
        } else if wants
            || super::video::share::company()
            || (window.is_none() && ledger.budget() > DEFAULT_BUDGET)
        {
            LOOK
        } else {
            EVERY
        };
        let state = shared.state.lock().unwrap_or_else(|e| e.into_inner());
        let (mut state, _) = shared
            .wake
            .wait_timeout_while(state, every, |s| !s.stop && !s.word)
            .unwrap_or_else(|e| e.into_inner());
        if state.stop {
            break;
        }
        state.word = false;
    }
    ledger.set_budget(0);
    super::video::set_account(None);
    super::video::share::leave();
    let _ = std::fs::remove_file(&file);
    if wants {
        let _ = std::fs::remove_file(&want);
    }
    drop(grants);
    folder::leave(dir);
}

/// Writes `holding` whole: to a file of its own beside it, then renamed over it, so a reader never sees half.
pub(super) fn write_json(
    dir: &Path,
    file: &Path,
    holding: &impl serde::Serialize,
) -> std::io::Result<()> {
    let part = file.with_extension("json.part");
    let text = serde_json::to_vec(holding).map_err(std::io::Error::other)?;
    folder::within(dir, || std::fs::write(&part, &text))?;
    std::fs::rename(&part, file)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "moga-device-{}-{:?}-{}",
            std::process::id(),
            std::thread::current().id(),
            now_ms()
        ));
        std::fs::create_dir_all(dir.join("memory")).unwrap();
        dir
    }

    #[test]
    fn an_unreachable_account_cannot_expand_a_grant_or_reuse_an_unlinked_claim() {
        let home = temp();
        let dir = home.join("memory");
        let ledger = Ledger::new(0);
        let mut grants = Grants::default();
        grants.refresh(&ledger, &dir, 512 * MIB, Some(0));
        assert_eq!(ledger.budget(), 128 * MIB);
        let old = dir.join(&grants.names()[0]);
        grants.refresh(&ledger, &dir, 96 * MIB, Some(0));
        assert_eq!(ledger.budget(), 96 * MIB);
        assert!(!old.exists());
        assert_eq!(grants.names().len(), 1);
        let old = dir.join(&grants.names()[0]);
        assert!(old.exists());
        let blocked = home.join("blocked");
        std::fs::write(&blocked, []).unwrap();
        grants.refresh(&ledger, &blocked, 512 * MIB, Some(0));
        assert_eq!(ledger.budget(), 64 * MIB);
        std::fs::remove_file(&old).unwrap();
        grants.refresh(&ledger, &dir, 0, Some(0));
        assert!(grants.names().is_empty());
        assert_eq!(ledger.budget(), 0);
        grants.refresh(&ledger, &dir, 64 * MIB, Some(0));
        assert_eq!(ledger.budget(), 64 * MIB);
        assert!(!old.exists());
        drop(grants);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(home).unwrap();
    }

    /// Fills the ledger as the preview's frame cache does: up to [`crate::frame_cache::HEADROOM`] short of the budget.
    fn fill(ledger: &Arc<Ledger>, held: &mut Vec<crate::memory::Charge>) {
        let limit = |l: &Ledger| l.budget() - l.budget() / crate::frame_cache::HEADROOM;
        while ledger.used() > limit(ledger) && held.pop().is_some() {}
        while ledger.used() + 32 * MIB <= limit(ledger) {
            held.push(ledger.charge_texture(Class::Later, 32 * MIB));
        }
    }

    /// Another live process: this test's parent, or where that cannot be named a child that ends with the guard.
    struct Other(u32, Option<std::process::Child>);
    impl Other {
        fn new() -> Self {
            #[cfg(unix)]
            return Self(std::os::unix::process::parent_id(), None);
            #[cfg(not(unix))]
            {
                let child = std::process::Command::new("cmd")
                    .args(["/c", "pause"])
                    .stdin(std::process::Stdio::piped())
                    .stdout(std::process::Stdio::null())
                    .spawn()
                    .unwrap();
                Self(child.id(), Some(child))
            }
        }
    }
    impl Drop for Other {
        fn drop(&mut self) {
            if let Some(child) = &mut self.1 {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    #[test]
    fn a_filling_frame_cache_takes_the_whole_window_and_leaves_room_while_a_job_waits() {
        const GIB: u64 = 1024 * MIB;
        let home = temp();
        let dir = home.join("memory");
        let pool = 16 * GIB;
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = Grants::default();
        let mut frames = Vec::new();
        let mut tick = |ledger: &Arc<Ledger>, frames: &mut Vec<_>| {
            grants.refresh(ledger, &dir, pool, None);
            fill(ledger, frames);
            grants.total()
        };
        // an idle window claims no more than its first GiB
        grants_idle(&home, pool);
        // 4K at 24 frames a second makes about 0.8 GiB a second: a minute of fixed steps would lose most of a film
        for _ in 0..8 {
            tick(&ledger, &mut frames);
        }
        let full = ledger.used();
        assert!(
            full > pool - pool / 8 - 64 * MIB,
            "the cache stopped at {} MiB",
            full / MIB
        );
        // another process waits for memory
        let other = Other::new();
        let want = dir.join(format!("{}.want", other.0));
        std::fs::write(&want, []).unwrap();
        for _ in 0..3 {
            tick(&ledger, &mut frames);
        }
        assert!(
            tick(&ledger, &mut frames) <= pool - 2 * GIB,
            "a job finds room"
        );
        // it takes 6 GiB: the cache sheds as much, and the room is there again for its next step
        let claim = dir.join(format!("{}.6144.abc.claim", other.0));
        std::fs::write(&claim, []).unwrap();
        std::fs::remove_file(&want).unwrap();
        let held = ledger.used();
        for _ in 0..2 {
            // the frames go in the first, and the GPU may still be reading them at the second
            assert!(
                tick(&ledger, &mut frames) >= held,
                "a grant went with its frames"
            );
        }
        for _ in 0..4 {
            tick(&ledger, &mut frames);
        }
        assert!(tick(&ledger, &mut frames) <= pool - 8 * GIB);
        // and it fills again once that process is done
        std::fs::remove_file(&claim).unwrap();
        for _ in 0..8 {
            tick(&ledger, &mut frames);
        }
        assert!(ledger.used() < full, "the room stays a little while");
        drop(tick);
        grants.nobody_asked();
        let mut tick = |ledger: &Arc<Ledger>, frames: &mut Vec<_>| {
            grants.refresh(ledger, &dir, pool, None);
            fill(ledger, frames);
            grants.total()
        };
        for _ in 0..8 {
            tick(&ledger, &mut frames);
        }
        assert_eq!(ledger.used(), full);
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    /// How much of a film's second pass comes from the cache, by machine and length: the account's own admission read
    /// once a second against a budget held whole from the start. 4K, 8 bits a channel, 24 frames a second.
    /// `cargo test --release --lib second_pass -- --ignored --nocapture`
    #[test]
    #[ignore = "a table for a person to read"]
    fn second_pass_hits_by_machine() {
        const FRAME: u64 = 3840 * 2160 * 4;
        println!(
            "machine GB, film s: whole budget, this admission (pass 2, then pass 3), limit GiB"
        );
        for machine in [4u64, 8, 16, 32, 64] {
            for seconds in [5usize, 10, 20, 30, 60] {
                let pool = machine * 512 * MIB;
                let whole = pool - pool / crate::frame_cache::HEADROOM;
                let total = seconds * 24;
                let before = ((whole / FRAME) as usize).min(total);
                let home = temp();
                let dir = home.join("memory");
                let ledger = Arc::new(Ledger::new(0));
                let mut grants = Grants::default();
                grants.refresh(&ledger, &dir, pool, None);
                let mut kept: Vec<Option<crate::memory::Charge>> = Vec::new();
                kept.resize_with(total, || None);
                let mut hits = [0usize; 3];
                for pass in &mut hits {
                    for (n, frame) in kept.iter_mut().enumerate() {
                        if n % 24 == 0 {
                            grants.refresh(&ledger, &dir, pool, None);
                        }
                        let limit =
                            ledger.budget() - ledger.budget() / crate::frame_cache::HEADROOM;
                        if frame.is_some() {
                            *pass += 1;
                        } else if ledger.used() + FRAME <= limit {
                            *frame = Some(ledger.charge(Class::Later, FRAME));
                        }
                    }
                }
                let of = |n: usize| 100 * n / total;
                let limit = ledger.budget() - ledger.budget() / crate::frame_cache::HEADROOM;
                println!(
                    "{machine:>3} {seconds:>3}: {:>3}%  {:>3}% {:>3}%  {:.2}",
                    of(before),
                    of(hits[1]),
                    of(hits[2]),
                    limit as f64 / (1024 * MIB) as f64
                );
                drop(kept);
                drop(grants);
                std::fs::remove_dir_all(home).unwrap();
            }
        }
    }

    fn grants_idle(home: &Path, pool: u64) {
        let dir = home.join("idle");
        let ledger = Ledger::new(0);
        let mut grants = Grants::default();
        for _ in 0..4 {
            grants.refresh(&ledger, &dir, pool, None);
        }
        assert_eq!(grants.total(), DEFAULT_BUDGET);
    }

    #[test]
    fn a_callback_that_panics_is_called_once_and_the_account_goes_on() {
        let home = temp();
        let dir = home.join("memory");
        let other = Other::new();
        let ledger = Arc::new(Ledger::new(0));
        let pool = 4096 * MIB;
        let device = Device::start(ledger.clone(), &home, pool, "window");
        let mut frames = Vec::new();
        let calls = Arc::new(AtomicU64::new(0));
        let good = Arc::new(AtomicU64::new(0));
        let lost: Arc<Shed> = {
            let calls = calls.clone();
            Arc::new(move |_| {
                calls.fetch_add(1, Ordering::Relaxed);
                panic!("the device is lost");
            })
        };
        let other_view: Arc<Shed> = {
            let good = good.clone();
            Arc::new(move |_| {
                good.fetch_add(1, Ordering::Relaxed);
            })
        };
        on_over(&lost);
        on_over(&other_view);
        let deadline = std::time::Instant::now() + Duration::from_secs(20);
        let wait = |what: &str, done: &mut dyn FnMut() -> bool| {
            while !done() {
                assert!(std::time::Instant::now() < deadline, "{what}");
                std::thread::sleep(Duration::from_millis(10));
            }
        };
        wait("it never grew", &mut || {
            fill(&ledger, &mut frames);
            ledger.budget() == pool
        });
        std::fs::write(dir.join(format!("{}.want", other.0)), []).unwrap();
        wait("the account stopped with the callback", &mut || {
            good.load(Ordering::Relaxed) >= 3
        });
        assert_eq!(calls.load(Ordering::Relaxed), 1);
        frames.clear();
        wait("nothing was given back", &mut || {
            ledger.budget() <= pool - 1024 * MIB
        });
        drop(device);
        std::fs::remove_dir_all(home).unwrap();
    }

    /// However many refreshes pass: a slow GPU may still read what was let go.
    #[test]
    fn a_grant_stays_until_the_gpu_has_finished_with_what_it_covered() {
        let home = temp();
        let dir = home.join("memory");
        let other = Other::new();
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = Grants::default();
        let mut frames = Vec::new();
        let pool = 4096 * MIB;
        for _ in 0..12 {
            grants.refresh(&ledger, &dir, pool, None);
            fill(&ledger, &mut frames);
        }
        assert_eq!(grants.total(), pool);
        std::fs::write(dir.join(format!("{}.want", other.0)), []).unwrap();
        grants.refresh(&ledger, &dir, pool, None);
        let held = ledger.used();
        frames.clear();
        grants.refresh(&ledger, &dir, pool, None);
        let gpu = grants.landing().expect("nothing for the view to hold");
        for _ in 0..5 {
            grants.refresh(&ledger, &dir, pool, None);
            assert!(grants.total() >= held);
        }
        drop(gpu);
        grants.refresh(&ledger, &dir, pool, None);
        assert!(grants.total() < held);
        assert!(!grants.lands());
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    /// What plays is not let go, so the grant that covers its last bytes cannot go whole.
    #[test]
    fn a_grant_half_in_use_goes_back_in_part() {
        let home = temp();
        let dir = home.join("memory");
        let other = Other::new();
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = Grants::default();
        let mut playing = Vec::new();
        for _ in 0..12 {
            grants.refresh(&ledger, &dir, 4096 * MIB, None);
            while ledger.used() < 2900 * MIB && ledger.used() + 100 * MIB <= ledger.budget() {
                playing.push(ledger.charge(Class::Ahead, 100 * MIB));
            }
        }
        assert_eq!((ledger.used(), grants.total()), (2900 * MIB, 4096 * MIB));
        std::fs::write(dir.join(format!("{}.100.a.claim", other.0)), []).unwrap();
        std::fs::write(dir.join(format!("{}.want", other.0)), []).unwrap();
        for _ in 0..3 {
            grants.refresh(&ledger, &dir, 4096 * MIB, None);
        }
        assert_eq!(grants.total(), (4096 - 100 - 1024) * MIB);
        assert!(!grants.owes());
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn a_small_machine_always_leaves_room() {
        let home = temp();
        let dir = home.join("memory");
        let pool = 2048 * MIB;
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = Grants::default();
        let mut frames = Vec::new();
        for _ in 0..8 {
            grants.refresh(&ledger, &dir, pool, None);
            fill(&ledger, &mut frames);
        }
        assert_eq!(grants.total(), pool - 512 * MIB);
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn requests_jobs_and_budgets_in_any_order_never_share_a_byte_and_never_starve() {
        const GIB: u64 = 1024 * MIB;
        let home = temp();
        let dir = home.join("memory");
        let other = Other::new();
        let mut seed = 2358u32;
        let mut pick = move |n: u32| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            (seed >> 8) % n
        };
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = Grants::default();
        let mut frames = Vec::new();
        let mut pool = 8 * GIB;
        let want = dir.join(format!("{}.want", other.0));
        let mut jobs: Vec<(PathBuf, u64)> = Vec::new();
        // one request at a time, by how many refreshes it has waited
        let mut waiting: Option<(u64, u32)> = None;
        let (mut served, mut longest) = (0, 0);
        // what was let go and the GPU still uses, with the word it is done
        let mut gpu: Vec<(u64, Option<Arc<()>>)> = Vec::new();
        for step in 0..4000 {
            // it finishes in its own time, all that was submitted
            if pick(4) == 0 {
                gpu.clear();
            }
            match pick(12) {
                0..3 if waiting.is_none() && jobs.len() < 3 => {
                    waiting = Some((256 * (1 + u64::from(pick(4))) * MIB, 0));
                    std::fs::write(&want, []).unwrap();
                }
                // withdrawn, or its process died
                3 if waiting.is_some() && pick(3) == 0 => {
                    waiting = None;
                    std::fs::remove_file(&want).unwrap();
                }
                4 | 5 if !jobs.is_empty() => {
                    let (file, _) = jobs.swap_remove(pick(jobs.len() as u32) as usize);
                    std::fs::remove_file(file).unwrap();
                }
                6 if pick(8) == 0 => pool = (5 + u64::from(pick(6))) * GIB,
                7 if pick(8) == 0 => grants.nobody_asked(),
                _ => {}
            }
            let granted = grants.total();
            grants.refresh(&ledger, &dir, pool, None);
            if let Some(word) = grants.landing() {
                gpu.push((0, Some(word)));
            }
            let still: u64 = gpu.iter().map(|g| g.0).sum();
            if grants.total() < granted {
                assert!(ledger.used() + still <= grants.total(), "step {step}");
            }
            let had = ledger.textures_gone();
            fill(&ledger, &mut frames);
            if ledger.textures_gone() > had {
                gpu.push((ledger.textures_gone() - had, None));
            }
            assert!(ledger.used() <= grants.total(), "step {step}");
            let held = |jobs: &[(PathBuf, u64)]| jobs.iter().map(|j| j.1).sum::<u64>();
            if let Some((bytes, waited)) = &mut waiting {
                // as claimMiB: published, then checked against every grant there is
                if grants.total() + held(&jobs) + *bytes <= pool {
                    let file = dir.join(format!("{}.{}.{step:x}.claim", other.0, *bytes / MIB));
                    std::fs::write(&file, []).unwrap();
                    std::fs::remove_file(&want).unwrap();
                    jobs.push((file, *bytes));
                    served += 1;
                    longest = longest.max(*waited);
                    waiting = None;
                } else {
                    // jobs that hold the pool themselves are waited for; the frames are not
                    *waited = if !gpu.is_empty() {
                        *waited
                    } else if held(&jobs) + *bytes + 2 * GIB <= pool {
                        *waited + 1
                    } else {
                        0
                    };
                    assert!(*waited <= 5, "step {step}: a job starved beside frames");
                }
            }
        }
        assert!(served > 300, "{served}");
        for (file, _) in jobs {
            std::fs::remove_file(file).unwrap();
        }
        let _ = std::fs::remove_file(&want);
        gpu.clear();
        grants.nobody_asked();
        for _ in 0..10 {
            grants.refresh(&ledger, &dir, pool, None);
            fill(&ledger, &mut frames);
        }
        assert_eq!(grants.total(), pool, "the cache has it all again");
        println!("{served} jobs, at most {longest} refreshes");
        frames.clear();
        drop(grants);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn an_engine_without_its_least_grant_asks_until_it_has_it() {
        let home = temp();
        let dir = home.join("memory");
        let other = Other::new();
        let claim = dir.join(format!("{}.512.a-1.claim", other.0));
        std::fs::write(&claim, []).unwrap();
        let ledger = Arc::new(Ledger::new(0));
        let want = dir.join(format!("{}.want", std::process::id()));
        let soon = |what: &str, done: &dyn Fn() -> bool| {
            let deadline = std::time::Instant::now() + Duration::from_secs(5);
            while !done() {
                assert!(std::time::Instant::now() < deadline, "{what}");
                std::thread::sleep(Duration::from_millis(10));
            }
        };
        let device = Device::start_account(ledger.clone(), &home, 512 * MIB, "engine", Some(0));
        soon("it never asked", &|| want.exists());
        assert_eq!(ledger.budget(), 0);
        std::fs::remove_file(&claim).unwrap();
        soon("it never got it", &|| ledger.budget() >= 128 * MIB);
        soon("it asks on", &|| !want.exists());
        std::fs::write(&claim, []).unwrap();
        device.set_budget(0);
        soon("it does not ask again", &|| want.exists());
        drop(device);
        assert!(!want.exists(), "a request outlived its process");
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn an_account_that_moves_while_it_is_read_keeps_the_grant() {
        let home = temp();
        let dir = home.join("memory");
        let ledger = Arc::new(Ledger::new(0));
        let mut grants = Grants::default();
        grants.refresh(&ledger, &dir, 8 * DEFAULT_BUDGET, None);
        let had = ledger.budget();
        assert_eq!(had, DEFAULT_BUDGET);
        // a report listed and gone before it is read
        let live = Other::new();
        let other = live.0;
        let report = dir.join(format!("{other}.json"));
        // a directory reads as an error on every platform, as a file gone or open elsewhere does
        std::fs::create_dir(&report).unwrap();
        grants.refresh(&ledger, &dir, 8 * DEFAULT_BUDGET, None);
        assert_eq!(ledger.budget(), had);
        // it still cannot grow on what it cannot read
        let _frames = ledger.charge(Class::Asked, 960 * MIB);
        grants.refresh(&ledger, &dir, 8 * DEFAULT_BUDGET, None);
        assert_eq!(ledger.budget(), had);
        // a smaller account still holds
        grants.refresh(&ledger, &dir, 128 * MIB, None);
        assert_eq!(ledger.budget(), 128 * MIB);
        std::fs::remove_dir(&report).unwrap();
        drop(_frames);
        // other processes borrowing and giving back all the while never read as a lost account
        let stop = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|s| {
            s.spawn(|| {
                for n in 0u64.. {
                    if stop.load(Ordering::Relaxed) {
                        break;
                    }
                    let claim = dir.join(format!("{other}.64.abc{n:x}.claim"));
                    std::fs::write(&claim, []).unwrap();
                    std::fs::remove_file(&claim).unwrap();
                }
            });
            let mut least = u64::MAX;
            for _ in 0..500 {
                grants.refresh(&ledger, &dir, 8 * DEFAULT_BUDGET, None);
                least = least.min(ledger.budget());
            }
            stop.store(true, Ordering::Relaxed);
            assert!(least >= 128 * MIB, "fell to {} MiB", least / MIB);
        });
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn node_and_engine_share_the_same_examples() {
        #[derive(serde::Deserialize)]
        struct Case {
            pool: u64,
            left: u64,
            all: Vec<Holding>,
        }
        let cases: Vec<Case> = serde_json::from_str(include_str!("holdings.json")).unwrap();
        for c in cases {
            assert_eq!(
                available(c.pool * MIB, Some(1536 * MIB), &c.all),
                c.left * MIB
            );
        }
    }

    #[test]
    fn engine_counts_only_firm_charges_and_one_window_reserve() {
        let holding = |what: &str, mib, later| Holding {
            covered: vec![],
            uncovered: 0,
            pid: 1,
            mib,
            later,
            what: what.into(),
            at: now_ms(),
        };
        let all = [
            holding("window", 1200, 100),
            holding("window", 500, 0),
            holding("node", 100, 0),
            holding("engine", 200, 50),
        ];
        assert_eq!(available(800 * MIB, Some(1500 * MIB), &all), 450 * MIB);
        assert_eq!(available(100 * MIB, Some(1500 * MIB), &all), 0);
        assert_eq!(available(2 * DEFAULT_BUDGET, Some(0), &[]), DEFAULT_BUDGET);
    }

    #[test]
    fn a_process_nobody_gave_a_share_takes_the_default_and_the_others_see_it() {
        let home = temp();
        let dir = home.join("memory");
        let other = Other::new();
        let full = dir.join(format!("{}.60000.a.claim", other.0));
        std::fs::write(&full, []).unwrap();
        let ledger = Arc::new(Ledger::new(0));
        let device = Device::alone_in(ledger.clone(), &home);
        // at once, not after a few polls: a bench's first frames read ahead as far as they did
        assert_eq!(ledger.budget(), DEFAULT_BUDGET);
        let claimed = || -> u64 {
            let own = format!("{}.", std::process::id());
            std::fs::read_dir(&dir)
                .unwrap()
                .filter_map(|e| {
                    let name = e.unwrap().file_name().into_string().unwrap();
                    let mib = name.strip_prefix(&own)?.strip_suffix(".claim")?;
                    mib.split('.').next()?.parse::<u64>().ok()
                })
                .sum()
        };
        assert_eq!(claimed() * MIB, DEFAULT_BUDGET);
        drop(device);
        assert_eq!(claimed(), 0);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn a_claim_that_could_not_be_deleted_goes_at_a_later_refresh() {
        let home = temp();
        let dir = home.join("memory");
        let ledger = Ledger::new(0);
        let mut grants = Grants::default();
        grants.refresh(&ledger, &dir, 512 * MIB, Some(0));
        let held = dir.join(&grants.names()[0]);
        // something else is there under its name, which deleting a file does not take away
        std::fs::remove_file(&held).unwrap();
        std::fs::create_dir(&held).unwrap();
        grants.refresh(&ledger, &dir, 0, Some(0));
        assert!(grants.names().is_empty() && held.exists());
        std::fs::remove_dir(&held).unwrap();
        std::fs::write(&held, []).unwrap();
        grants.refresh(&ledger, &dir, 0, Some(0));
        assert!(!held.exists());
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn a_dead_process_leaves_nothing_behind_once_another_reads() {
        let home = temp();
        let dir = home.join("memory");
        let gone = 999_999_999u32;
        let left = [format!("{gone}.json"), format!("{gone}.64.e-1.claim")];
        for name in &left {
            std::fs::write(dir.join(name), b"{}").unwrap();
        }
        let mut grants = Grants::default();
        grants.refresh(&Ledger::new(0), &dir, 512 * MIB, Some(0));
        for name in &left {
            assert!(!dir.join(name).exists(), "{name}");
        }
        drop(grants);
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn engine_reports_its_own_charges_until_shutdown_or_expiry() {
        let home = temp();
        let dir = home.join("memory");
        let ledger = Arc::new(Ledger::new(0));
        let _frames = ledger.charge(Class::Asked, 32 * MIB);
        let device = Device::start_account(ledger.clone(), &home, 128 * MIB, "engine", Some(0));
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let said = loop {
            if let Some(h) = others(&dir, 0, now_ms()).pop() {
                break h;
            }
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(20));
        };
        assert_eq!(said.uncovered, 32);
        assert_eq!(ledger.budget(), (128 - 32) * MIB);
        assert_eq!((said.what.as_str(), said.mib), ("engine", 32));
        assert!(others(&dir, 0, said.at + STALE.as_millis() as u64).is_empty());
        device.set_budget(0);
        while ledger.budget() != 0 {
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(ledger.over());
        drop(_frames);
        assert_eq!(ledger.used(), 0);
        assert!(!ledger.over());
        drop(device);
        assert!(!dir.join(format!("{}.json", said.pid)).exists());
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    #[cfg(unix)]
    fn a_ledger_is_sized_to_what_the_others_leave_and_says_what_it_holds() {
        let home = temp();
        let dir = home.join("memory");
        // another live process (this test's parent stands in: alive, not this pid) holds 300 MiB, 100 of it later
        let other = std::os::unix::process::parent_id();
        let them = Holding {
            covered: vec![],
            uncovered: 0,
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
        assert_eq!(ledger.budget(), (1024 - 300 - 50) * MIB);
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
