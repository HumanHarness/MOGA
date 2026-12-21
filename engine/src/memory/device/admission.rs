// A grant precedes a local budget increase. Only the account thread and CLI startup touch disk.
// Immutable names also cover the interval before the first usage report and after a writer stalls.
use super::{DEFAULT_BUDGET, Holding, Ledger, MIB, alive, available, now_ms};
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

// sched: ahead via ledger
const BLOCK: u64 = 64 * MIB;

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
fn snapshot(dir: &Path, own: u32, pending: Option<&Path>) -> io::Result<Vec<Holding>> {
    let before = names(dir)?;
    if pending
        .is_some_and(|file| !before.contains(file.file_name().unwrap().to_string_lossy().as_ref()))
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
            if rest.ends_with(".claim") {
                let _ = fs::remove_file(dir.join(name));
            }
            continue;
        }
        if rest == "json" {
            let h: Holding =
                serde_json::from_slice(&fs::read(dir.join(name))?).map_err(io::Error::other)?;
            all.push(Holding { pid, ..h });
        } else if let Some(stem) = rest.strip_suffix(".claim") {
            let (mib, tag) = stem.split_once('.').ok_or(io::ErrorKind::InvalidData)?;
            let mib = mib.parse::<u64>().map_err(io::Error::other)?;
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

struct Claim {
    file: PathBuf,
    bytes: u64,
}

impl Drop for Claim {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.file);
    }
}

#[derive(Default)]
pub(super) struct Grants {
    claims: Vec<Claim>,
    total: u64,
}

impl Grants {
    pub(super) fn names(&self) -> Vec<String> {
        self.claims
            .iter()
            .map(|c| c.file.file_name().unwrap().to_string_lossy().into_owned())
            .collect()
    }

    pub(super) fn refresh(&mut self, ledger: &Ledger, dir: &Path, pool: u64, window: Option<u64>) {
        if self.resize(ledger, dir, pool, window).is_err() {
            // A disconnected account cannot authorize growth. The first frame can still proceed.
            ledger.set_budget(ledger.budget().min(pool).min(BLOCK).min(self.total));
        }
    }

    fn resize(
        &mut self,
        ledger: &Ledger,
        dir: &Path,
        pool: u64,
        window: Option<u64>,
    ) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let pid = std::process::id();
        for i in (0..self.claims.len()).rev() {
            if !self.claims[i].file.try_exists()? {
                ledger.set_budget(0);
                self.claims.remove(i);
                self.total = self.claims.iter().map(|c| c.bytes).sum();
            }
        }
        self.total = self.claims.iter().map(|c| c.bytes).sum();
        let left = |pending| {
            snapshot(dir, pid, pending).map(|all| available(pool, window, &all) / MIB * MIB)
        };
        // Keep headroom for the next poll without claiming the whole device for an idle session.
        let used = ledger.used();
        let floor = if window.is_some() {
            2 * BLOCK
        } else {
            DEFAULT_BUDGET
        };
        let extra = ledger.uncovered().div_ceil(MIB) * MIB;
        let target = used
            .saturating_add(BLOCK)
            .max(floor)
            .min(left(None)?.saturating_sub(extra));
        ledger.set_budget(target.min(self.total));
        while self.total > target {
            let last = self.claims.last().unwrap();
            let remaining = self.total - last.bytes;
            if remaining < ledger.used() {
                break;
            }
            // A large idle grant may need replacing with a smaller one. Withdraw local
            // permission first, then publish the replacement like any competing request.
            ledger.set_budget(remaining.min(target));
            if remaining < ledger.used() {
                break;
            }
            self.total = remaining;
            self.claims.pop();
        }
        if target <= self.total {
            return Ok(());
        }
        let bytes = (target - self.total).div_ceil(MIB) * MIB;
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let serial = NEXT.fetch_add(1, Ordering::Relaxed);
        // Prefixes outside the UUID layout distinguish engine and window from Node claims.
        let tag = if window.is_some() { "e" } else { "a" };
        let file = dir.join(format!(
            "{pid}.{}.{tag}-{:x}-{serial:x}.claim",
            bytes / MIB,
            now_ms()
        ));
        fs::File::create_new(&file)?;
        let pending = Claim { file, bytes };
        // The last publisher sees all earlier outstanding claims. Both may lose, never both win.
        if self.total + bytes
            <= left(Some(&pending.file))?.saturating_sub(ledger.uncovered().div_ceil(MIB) * MIB)
        {
            self.claims.push(pending);
            self.total += bytes;
            ledger.set_budget(self.total);
        }
        Ok(())
    }
}
