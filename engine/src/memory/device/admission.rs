// A grant precedes a local budget increase. Only the account thread and CLI startup touch disk.
// Immutable names also cover the interval before the first usage report and after a writer stalls.
use super::broker::{AHEAD, ASKED, Broker, LATER, NOW, Role, split};
use super::{Class, DEFAULT_BUDGET, Holding, Ledger, MIB, alive, available, now_ms};
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};

// sched: ahead via ledger
const BLOCK: u64 = 64 * MIB;
/// The largest single grant. A grant goes back whole, so a window of many GiB holds many: it can then return what a job
/// needs without first emptying itself.
const GRANT: u64 = 4 * BLOCK;
/// What the Node processes keep of the budget for the window already (`ops/memory.ts` `UI_GIB`).
const UI: u64 = 1536 * MIB;
/// What a window past [`UI`] leaves unclaimed while another process waits for memory (its `.want` file): a video's
/// encoder and three drawing pages, or a few engines, and at most a quarter of the budget. Its frames are kept for
/// later, but a grant counts in full until it is unlinked, so a full cache would refuse every job. Once a job takes the
/// room, the window gives up as much of its own and the room is there again. With nobody waiting the cache has it all.
const LANDING: u64 = 2048 * MIB;
/// How long the room stays after the last process stopped waiting: a job's next step finds it, and the frames are not
/// dropped and drawn again for each.
const LINGER: Duration = Duration::from_secs(10);
/// A budget this small (a 4 GB machine's) always leaves the room: its places past the pool (`ops/memory-ledger.ts`
/// `reservePlace`) beside a full cache would plan more than the whole machine.
const SMALL: u64 = 2048 * MIB;
/// How often one refresh reads the account again because it moved while it was read.
const RESCANS: usize = 8;

/// An account that moved while it was read says nothing about whether it is there.
fn moved(e: &io::Error) -> bool {
    matches!(
        e.kind(),
        io::ErrorKind::WouldBlock | io::ErrorKind::InvalidData
    )
}

fn settled(dir: &Path, own: u32, pending: &[Claim]) -> io::Result<Vec<Holding>> {
    let mut all = snapshot(dir, own, pending);
    for _ in 1..RESCANS {
        if !all.as_ref().is_err_and(moved) {
            break;
        }
        all = snapshot(dir, own, pending);
    }
    all
}

fn names(dir: &Path) -> io::Result<BTreeSet<String>> {
    fs::read_dir(dir)?
        .map(|entry| entry.map(|e| e.file_name().to_string_lossy().into_owned()))
        .filter(|n| match n {
            Ok(n) => n.ends_with(".claim") || n.ends_with(".json"),
            Err(_) => true,
        })
        .collect()
}

// A usage report may cover only the immutable grants it actually names. In particular a pending
// request never hides an earlier overrun, even in the same PID.
fn snapshot(dir: &Path, own: u32, pending: &[Claim]) -> io::Result<Vec<Holding>> {
    let before = names(dir)?;
    if pending
        .iter()
        .any(|c| !before.contains(c.file.file_name().unwrap().to_string_lossy().as_ref()))
    {
        return Err(io::ErrorKind::WouldBlock.into());
    }
    let mut all = Vec::new();
    let mut amounts = HashMap::new();
    for name in &before {
        let Some((raw, rest)) = name.split_once('.') else {
            continue;
        };
        let Ok(pid) = raw.parse::<u32>() else {
            continue;
        };
        if pid == own {
            continue;
        }
        if !alive(pid) {
            if rest == "json" || rest.ends_with(".claim") {
                let _ = fs::remove_file(dir.join(name));
            }
            continue;
        }
        if rest == "json" {
            // Listed and gone, or being replaced as it is read: the directory itself is still there.
            let text = fs::read(dir.join(name)).map_err(|_| io::ErrorKind::WouldBlock)?;
            let h: Holding = serde_json::from_slice(&text)
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
            all.push(Holding { pid, ..h });
        } else if let Some(stem) = rest.strip_suffix(".claim") {
            let (mib, tag) = stem.split_once('.').ok_or(io::ErrorKind::InvalidData)?;
            let mib = mib.parse::<u64>().map_err(|_| io::ErrorKind::InvalidData)?;
            let role = if tag.starts_with("a-") {
                "window"
            } else if tag.starts_with("e-") {
                "engine"
            } else {
                "node"
            };
            amounts
                .entry((pid, role))
                .or_insert_with(HashMap::new)
                .insert(name.clone(), mib);
        }
    }
    if before != names(dir)? {
        return Err(io::ErrorKind::WouldBlock.into());
    }
    for ((pid, role), mut files) in amounts {
        let total = files.values().fold(0u64, |a, b| a.saturating_add(*b));
        if let Some(report) = all.iter_mut().find(|h| h.pid == pid && h.what == role) {
            let matched = report
                .covered
                .iter()
                .filter_map(|n| files.remove(n))
                .fold(0u64, u64::saturating_add);
            let firm = report.mib.saturating_sub(report.later);
            report.mib = total.saturating_add(firm.saturating_sub(matched).max(report.uncovered));
            report.later = 0;
        } else {
            all.push(Holding {
                pid,
                mib: total,
                later: 0,
                what: role.into(),
                at: now_ms(),
                covered: vec![],
                uncovered: 0,
            });
        }
    }
    Ok(all)
}

/// Whether another live process waits for memory (`wantMemory` in `ops/memory-ledger.ts`).
fn wanted(dir: &Path, own: u32) -> bool {
    let Ok(names) = fs::read_dir(dir) else {
        return false;
    };
    names.flatten().any(|e| {
        let name = e.file_name();
        let Some(name) = name.to_str().and_then(|n| n.strip_suffix(".want")) else {
            return false;
        };
        // a thread of it that waits by itself says so after the number
        match name.split('.').next().unwrap_or(name).parse::<u32>() {
            Ok(pid) if pid == own => false,
            Ok(pid) if alive(pid) => true,
            Ok(_) => {
                let _ = fs::remove_file(e.path());
                false
            }
            Err(_) => false,
        }
    })
}

/// What the last of the grants is to shrink to for `total` to come down to `target`, if what is `used` allows it. More
/// may have been given back since the grants were looked at: when the ones before it are past `target` by themselves,
/// it goes whole, at the next refresh.
fn part_of_last(total: u64, last: u64, target: u64, used: u64) -> Option<u64> {
    if total <= target || used > target {
        return None;
    }
    target.checked_sub(total - last).filter(|part| *part > 0)
}

struct Claim {
    file: PathBuf,
    bytes: u64,
    left: Left,
}

impl Claim {
    fn publish(dir: &Path, engine: bool, left: &Left, bytes: u64) -> io::Result<Self> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        // Prefixes outside the UUID layout distinguish engine and window from Node claims.
        let tag = if engine { "e" } else { "a" };
        let serial = NEXT.fetch_add(1, Ordering::Relaxed);
        let file = dir.join(format!(
            "{}.{}.{tag}-{:x}-{serial:x}.claim",
            std::process::id(),
            bytes / MIB,
            now_ms()
        ));
        super::folder::within(dir, || fs::File::create_new(&file)).map(|_| Claim {
            file,
            bytes,
            left: left.clone(),
        })
    }

    /// `bytes` in claims of at most [`GRANT`].
    fn publish_all(dir: &Path, engine: bool, left: &Left, bytes: u64) -> io::Result<Vec<Self>> {
        let mut all = Vec::new();
        let mut rest = bytes;
        while rest > 0 {
            let claim = Self::publish(dir, engine, left, rest.min(GRANT))?;
            rest -= claim.bytes;
            all.push(claim);
        }
        Ok(all)
    }
}

impl Drop for Claim {
    fn drop(&mut self) {
        if !gone(&self.file) {
            lock(&self.left).push(self.file.clone());
        }
    }
}

fn gone(file: &Path) -> bool {
    fs::remove_file(file).is_ok() || !file.exists()
}

/// Claims let go whose files another program held open for a moment (a virus scanner on Windows): the other processes
/// count them until they go, so each refresh tries again.
type Left = Arc<Mutex<Vec<PathBuf>>>;

fn lock(left: &Left) -> MutexGuard<'_, Vec<PathBuf>> {
    left.lock().unwrap_or_else(|e| e.into_inner())
}

/// Textures let go that the GPU may not have finished with: they are still there, so what was granted for them is too.
struct Landing {
    bytes: u64,
    /// for the views to hold until their GPU is done ([`super::Shed`]), until it is taken
    until: Option<Arc<()>>,
    done: Weak<()>,
}

#[derive(Default)]
pub(super) struct Grants {
    claims: Vec<Claim>,
    left: Left,
    total: u64,
    /// when another process was last seen waiting
    asked: Option<Instant>,
    /// what was held at the refresh before this one
    before: u64,
    /// the textures that were gone by then ([`Ledger::textures_gone`])
    gone: u64,
    /// those let go lately, for as long as the GPU may still use them
    landing: Vec<Landing>,
    owes: bool,
    short: bool,
    /// the least it asks for, where that is not its role's
    floor: Option<u64>,
    /// asked for more, and told what is held, while there is one; else the files decide
    pub(super) broker: Option<Broker>,
    /// bytes it lent and that are in no claim yet
    lent: u64,
}

impl Grants {
    pub(super) fn with_floor(bytes: u64) -> Self {
        Self {
            floor: Some(bytes),
            ..Self::default()
        }
    }

    /// The first of the grant, which goes on whatever others want, and its class: the frame a window shows, a job's
    /// engine.
    fn floor(&self, engine: bool) -> (u64, usize) {
        let (least, firm) = if engine {
            (2 * BLOCK, ASKED)
        } else {
            (DEFAULT_BUDGET, NOW)
        };
        (self.floor.unwrap_or(least), firm)
    }

    #[cfg(test)]
    pub(super) fn total(&self) -> u64 {
        self.total
    }

    #[cfg(test)]
    pub(super) fn nobody_asked(&mut self) {
        self.asked = None;
    }

    pub(super) fn names(&self) -> Vec<String> {
        self.claims
            .iter()
            .map(|c| c.file.file_name().unwrap().to_string_lossy().into_owned())
            .collect()
    }

    /// More is granted than this process is to keep: it goes once what it covered is given back.
    pub(super) fn owes(&self) -> bool {
        self.owes
    }

    /// Whether bytes let go are not known to be gone.
    pub(super) fn lands(&self) -> bool {
        !self.landing.is_empty()
    }

    /// For the views to hold until their GPU has finished with what was let go before this refresh.
    pub(super) fn landing(&mut self) -> Option<Arc<()>> {
        self.landing.last_mut().and_then(|l| l.until.take())
    }

    /// An engine without even its least grant: it waits for the window to make room.
    pub(super) fn short(&self) -> bool {
        self.short
    }

    pub(super) fn refresh(&mut self, ledger: &Ledger, dir: &Path, pool: u64, window: Option<u64>) {
        lock(&self.left).retain(|file| !gone(file));
        let engine = window.is_some();
        let (floor, firm) = self.floor(engine);
        if let Some(broker) = &mut self.broker {
            let role = Role {
                what: if engine { "engine" } else { "window" },
                least: floor / MIB,
                most: pool / MIB,
            };
            self.lent += broker.hear(&role, split(ledger, self.total, floor, firm)) * MIB;
            self.asked = self.asked.max(broker.asked());
        }
        if window.is_none() && wanted(dir, std::process::id()) {
            self.asked = Some(Instant::now());
        }
        // landed: every view that took it has let go of it, or none did
        self.landing
            .retain_mut(|l| l.until.take().is_none() && l.done.strong_count() > 0);
        let gone = ledger.textures_gone();
        if gone > self.gone {
            let until = Arc::new(());
            self.landing.push(Landing {
                bytes: gone - self.gone,
                done: Arc::downgrade(&until),
                until: Some(until),
            });
        }
        self.gone = gone;
        match self.resize(ledger, dir, pool, window) {
            Ok(()) => {}
            // Never quiet long enough to read. What is granted stays granted, and nothing is added.
            Err(e) if moved(&e) => ledger.set_budget(ledger.budget().min(pool).min(self.total)),
            // A disconnected account cannot authorize growth. The first frame can still proceed.
            Err(_) => ledger.set_budget(ledger.budget().min(pool).min(BLOCK).min(self.total)),
        }
        self.before = ledger.used();
        // the broker knows what waits for it
        self.short =
            engine && ledger.budget() < floor && !self.broker.as_ref().is_some_and(Broker::on);
        if let Some(broker) = &mut self.broker {
            broker.holds(split(ledger, self.total, floor, firm));
        }
    }

    fn resize(
        &mut self,
        ledger: &Ledger,
        dir: &Path,
        pool: u64,
        window: Option<u64>,
    ) -> io::Result<()> {
        super::folder::make(dir)?;
        let pid = std::process::id();
        for i in (0..self.claims.len()).rev() {
            if !self.claims[i].file.try_exists()? {
                ledger.set_budget(0);
                self.claims.remove(i);
                self.total = self.claims.iter().map(|c| c.bytes).sum();
            }
        }
        let engine = window.is_some();
        // taken off first: what cannot be written goes back
        let lent = std::mem::take(&mut self.lent);
        self.claims
            .extend(Claim::publish_all(dir, engine, &self.left, lent)?);
        self.total = self.claims.iter().map(|c| c.bytes).sum();
        let landing = if pool <= SMALL || self.asked.is_some_and(|at| at.elapsed() < LINGER) {
            LANDING.min(pool / 4)
        } else {
            0
        };
        let left = |pending: &[Claim]| {
            settled(dir, pid, pending).map(|all| {
                let left = available(pool, window, &all) / MIB * MIB;
                match window {
                    Some(_) => left,
                    None => left.min(UI.max(left.saturating_sub(landing))),
                }
            })
        };
        // Keep headroom for the next poll without claiming the whole device for an idle session.
        let used = ledger.used();
        let (floor, firm) = self.floor(engine);
        let extra = ledger.uncovered().div_ceil(MIB) * MIB;
        // Twice what is held, not a fixed step past it. The frame cache stops an eighth short of the budget, so a step
        // smaller than that eighth never came, and a steady 64 MiB a second loses most of a 4K film on its first pass.
        let mut target = used
            .saturating_add(used.max(BLOCK))
            .div_ceil(MIB)
            .saturating_mul(MIB)
            .max(floor)
            .min(left(&[])?.saturating_sub(extra));
        let broker = self.broker.as_mut().filter(|b| b.on());
        let owed = broker.map_or(0, |b| b.owed()) * MIB;
        if owed > 0 {
            target = target.min(self.total.saturating_sub(owed).max(floor));
        }
        ledger.set_budget(target.min(self.total));
        // A texture let go still takes its memory until the GPU has finished with it, those let go while this looks
        // too. Anything else that went (a decoder's picture) stays covered until the next refresh.
        let landing: u64 = self.landing.iter().map(|l| l.bytes).sum();
        let used = |ledger: &Ledger| {
            let held = ledger.used();
            (held + landing + ledger.textures_gone() - self.gone).max(self.before)
        };
        while self.total > target {
            let last = self.claims.last().unwrap();
            let remaining = self.total - last.bytes;
            if remaining < used(ledger) {
                break;
            }
            // A large idle grant may need replacing with a smaller one. Withdraw local
            // permission first, then publish the replacement like any competing request.
            ledger.set_budget(remaining.min(target));
            if remaining < used(ledger) {
                break;
            }
            self.total = remaining;
            self.claims.pop();
        }
        // The last grant covers bytes still held, and more than it may: a smaller one stands in for it. That one is
        // there first, so the others count both for a moment and never neither.
        let last = self.claims.last().map_or(0, |c| c.bytes);
        if let Some(part) = part_of_last(self.total, last, target, used(ledger)) {
            let smaller = Claim::publish(dir, engine, &self.left, part)?;
            *self.claims.last_mut().unwrap() = smaller;
            self.total = target;
            ledger.set_budget(target);
        }
        self.owes = self.total > target;
        let broker = self.broker.as_mut().filter(|b| b.on());
        if target <= self.total {
            if let Some(broker) = broker {
                broker.drop_ask();
            }
            return Ok(());
        }
        let bytes = (target - self.total).div_ceil(MIB) * MIB;
        if let Some(broker) = broker {
            let pressing: u64 = [Class::Now, Class::Ahead, Class::Asked]
                .map(|c| ledger.held(c))
                .iter()
                .sum();
            let class = if self.total < floor {
                firm
            } else if pressing + BLOCK > self.total {
                firm.max(AHEAD)
            } else {
                LATER
            };
            // what was just asked back is not asked for again at once
            if class < LATER || self.asked.is_none_or(|at| at.elapsed() >= LINGER) {
                broker.ask(class, bytes / MIB, BLOCK / MIB);
            }
            return Ok(());
        }
        if self.broker.as_ref().is_some_and(Broker::greeting) {
            return Ok(());
        }
        let mut pending = Claim::publish_all(dir, engine, &self.left, bytes)?;
        // The last publisher sees all earlier outstanding claims. Both may lose, never both win.
        if self.total + bytes
            <= left(&pending)?.saturating_sub(ledger.uncovered().div_ceil(MIB) * MIB)
        {
            self.claims.append(&mut pending);
            self.total += bytes;
            ledger.set_budget(self.total);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_grant_shrinks_only_to_what_it_covers() {
        let mib = |n: u64| n * MIB;
        // 4096 granted, the last of 256, down to 3900
        assert_eq!(
            part_of_last(mib(4096), mib(256), mib(3900), mib(3850)),
            Some(mib(60))
        );
        // still used past it, or nothing to give back
        assert_eq!(
            part_of_last(mib(4096), mib(256), mib(3900), mib(3901)),
            None
        );
        assert_eq!(part_of_last(mib(3900), mib(256), mib(3900), 0), None);
        // the frames went between the look at the grants and this: the others alone are past the target
        assert_eq!(part_of_last(mib(4096), mib(256), mib(2972), 0), None);
        assert_eq!(part_of_last(mib(4096), mib(256), mib(3840), 0), None);
    }
}
