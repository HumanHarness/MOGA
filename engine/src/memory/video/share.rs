//! One GPU's memory divided among the MOGA processes that draw on it: the Studio with all its windows, an export, a
//! player (docs/decisions/frame-supply.md#video-share, #3246). `formal/frame-supply/VideoShare.tla` is the model.
//!
//! The system tells each process what it should keep under, by itself. That says nothing of what MOGA as a whole may
//! take, which a person sets, nor of who gives way to whom. So each process says two sums in a file of its own,
//! `<MOGA home>/memory/gpu/<pid>.json`: what it needs (its screen, its decoders, the targets it draws in: all the
//! system says it uses, but the textures it keeps) and what it may keep for later. Everyone reads the others' and
//! works out its own part, so there is nobody to ask and nobody to wait for when a process dies.
//!
//! - **What is needed comes first.** What is left of the limit is divided evenly among the processes for what they
//!   keep for later, and one that holds more than its part lets go of it.
//! - **A process says it before it does it**, and looks at the others after it said so: two that reach for the same
//!   room both see the other. That holds for more textures ([`Party::divide`]) and for a decoder ([`ask`]).
//! - **A decoder waits for what others keep for later, never for what they need.** Where even all of the former is too
//!   little it is told so at once, and its clip decodes in software.
//!
//! What a process uses is what the system says, with the children that say nothing themselves (an export's ffmpeg). What
//! other programs hold of the GPU comes off what is divided, where the system says it.
//!
//! A GPU that shares the computer's memory has no limit here: its textures are in the one memory account already.

// only Media Foundation's and NVDEC's decoders ask; AVFoundation's work in the computer's memory
#![cfg_attr(not(any(windows, feature = "libav")), allow(dead_code))]

use super::{Figure, HEADROOM};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::{Duration, Instant};

// sched: exempt a unit, not a budget
const MIB: u64 = 1 << 20;
/// How much more than it holds a process says it may keep, at the least; as much again as it holds where that is more.
/// All it could ever keep, said at once, would make each decoder elsewhere wait for room nobody uses.
// sched: later via ledger
const STEP: u64 = 256 * MIB;
/// How long a decoder waits for textures others keep to go: they look again within a second, and the GPU is done with
/// what they let go a few frames later.
const PATIENCE: Duration = Duration::from_millis(1500);
/// How often it looks meanwhile.
const AGAIN: Duration = Duration::from_millis(25);

/// What a process says of itself.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
struct Entry {
    /// the GPU it draws on, and all the memory that has
    card: String,
    #[serde(default)]
    total: u64,
    /// bytes it uses in all, and those of them in textures it keeps: for Settings (`ops/video-memory.ts`)
    #[serde(default)]
    used: u64,
    #[serde(default)]
    kept: u64,
    /// bytes it needs, with what its decoders ask for
    need: u64,
    /// bytes of textures it let go lately, which the GPU may be at yet: in `later`, not in `need`
    going: u64,
    /// bytes of textures it may keep for later
    later: u64,
    /// bytes of `need` that decoders asked for and have no answer about yet
    asks: u64,
    /// shows a window: of two decoders that do not fit together, the other process's is told no
    shows: bool,
    /// when it was written, in milliseconds since the Unix epoch
    at: u64,
}

/// What the others say, together.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Others {
    need: u64,
    going: u64,
    later: u64,
    kept: u64,
    /// how many they are
    count: u64,
    /// one asks that is told no before this process is
    weaker: bool,
    asks: u64,
}

/// What a decoder asked for.
struct Hold {
    id: u64,
    bytes: u64,
    made: Made,
    answered: bool,
}

/// A decoder makes its surfaces with its first picture: until then nobody's figure has them.
#[derive(Clone, Copy, PartialEq)]
enum Made {
    No,
    /// since the last look
    Now,
    Yes,
}

#[derive(Default)]
struct State {
    place: Option<Place>,
    /// the most all of MOGA may take of this GPU
    limit: Option<u64>,
    /// what the system says this process uses, but for the textures it keeps, at the last look
    rest: u64,
    going: u64,
    kept: u64,
    total: u64,
    empty: u64,
    foreign: u64,
    /// the system's figure of this process has the decoders' surfaces once they are made (not NVDEC's beside Vulkan's)
    decoders: bool,
    said: Option<Entry>,
    /// others were there at the last look
    company: bool,
    holds: Vec<Hold>,
    next: u64,
}

/// Where the processes of one GPU find each other.
#[derive(Clone)]
struct Place {
    dir: PathBuf,
    card: String,
    pid: u32,
    shows: bool,
    alive: Arc<dyn Fn(u32) -> bool + Send + Sync>,
}

/// What [`Party::divide`] leaves this process's textures.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Part {
    /// by all that may still be in use of what was let go, and by none of it
    pub least: u64,
    pub most: u64,
    /// said, so it is the most in any case
    pub said: u64,
    /// what nobody holds or said it may
    pub free: u64,
    /// what decoders asked for, here and elsewhere, that is in no figure yet
    pub asked: u64,
}

/// Whose the figure is that a decoder's own driver gives of the GPU's memory.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum On {
    /// this process's
    #[cfg_attr(not(windows), allow(dead_code))]
    Process,
    /// the whole GPU's, with what every other process has
    #[cfg_attr(windows, allow(dead_code))]
    Card,
}

/// What a decoder that asked is told.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Answer {
    Held,
    /// it fits once textures kept for later have gone
    Wait,
    /// it does not fit
    No,
}

#[derive(Default)]
pub(super) struct Party {
    state: Mutex<State>,
}

/// A decoder's memory, until this goes.
pub(crate) struct Held {
    party: Arc<Party>,
    id: u64,
}

impl Held {
    /// The decoder has made its surfaces, so the system's figure has them from now on.
    pub fn made(&self) {
        let mut s = self.party.lock();
        let hold = s.holds.iter_mut().find(|h| h.id == self.id);
        if let Some(hold) = hold.filter(|h| h.made == Made::No) {
            hold.made = Made::Now;
        }
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        self.party.give_back(self.id);
    }
}

/// The limit a person set for all of MOGA on a GPU (`ops/video-memory.ts`), in the MOGA home's settings.
fn set_by_a_person(memory: &Path) -> Option<u64> {
    let text = std::fs::read(memory.parent()?.join("settings.json")).ok()?;
    let settings: serde_json::Value = serde_json::from_slice(&text).ok()?;
    let gib = settings.get("videoMemory")?.as_f64()?;
    (gib > 0.0).then_some((gib * (1u64 << 30) as f64) as u64)
}

impl State {
    /// What decoders hold or asked for that the system's figure does not have.
    fn held(&self) -> u64 {
        let holds = self.holds.iter();
        let holds = holds.filter(|h| !self.decoders || h.made != Made::Yes);
        holds.map(|h| h.bytes).sum()
    }

    fn asking(&self) -> u64 {
        let asking = self.holds.iter().filter(|h| !h.answered);
        asking.map(|h| h.bytes).sum()
    }

    /// What was asked for and is not taken yet.
    fn coming(&self) -> u64 {
        let coming = self.holds.iter().filter(|h| h.made == Made::No);
        coming.map(|h| h.bytes).sum()
    }

    /// The one that asked has its answer: nobody gives way for it any more.
    fn answered(&mut self, id: u64) {
        for h in self.holds.iter_mut().filter(|h| h.id == id) {
            h.answered = true;
        }
        let later = self.said.as_ref().map_or(0, |e| e.later);
        self.say(later);
    }

    fn need(&self) -> u64 {
        self.rest
            .saturating_add(self.empty)
            .saturating_add(self.held())
    }

    /// The limit, less what stays free for what a process needs between two looks; of the GPU, what other programs
    /// leave.
    fn fill(&self) -> u64 {
        self.limit.map_or(u64::MAX, |l| {
            let all = self.total - self.total / HEADROOM;
            (l - l / HEADROOM).min(all.saturating_sub(self.foreign))
        })
    }

    /// Says what this process needs and may keep for `later`.
    fn say(&mut self, later: u64) {
        let Some(place) = &self.place else {
            return;
        };
        let at = super::super::device::now_ms();
        // a decoder whose surfaces are made and in no figure of this process
        let held = self
            .holds
            .iter()
            .filter(|h| !self.decoders && h.made != Made::No);
        let held: u64 = held.map(|h| h.bytes).sum();
        let entry = Entry {
            card: place.card.clone(),
            total: self.total,
            used: self
                .rest
                .saturating_add(self.empty)
                .saturating_add(held)
                .saturating_add(self.kept),
            kept: self.kept,
            need: self.need(),
            going: self.going,
            later,
            asks: self.asking(),
            shows: place.shows,
            at,
        };
        let rewrite = super::super::device::REWRITE.as_millis() as u64;
        let same = self.said.as_ref().is_some_and(|old| {
            at.saturating_sub(old.at) < rewrite
                && *old
                    == Entry {
                        at: old.at,
                        ..entry.clone()
                    }
        });
        if !same && super::super::device::write_json(&place.dir, &place.file(), &entry).is_ok() {
            self.said = Some(entry);
        }
    }

    fn others(&self) -> Others {
        self.place.as_ref().map_or(Others::default(), Place::others)
    }
}

impl Place {
    fn file(&self) -> PathBuf {
        self.dir.join(format!("{}.json", self.pid))
    }

    fn others(&self) -> Others {
        let mut sum = Others::default();
        let Ok(names) = std::fs::read_dir(&self.dir) else {
            return sum;
        };
        let stale = super::super::device::STALE.as_millis() as u64;
        for file in names.flatten() {
            let name = file.file_name();
            let pid = name.to_str().and_then(|n| n.strip_suffix(".json"));
            let Some(pid) = pid.and_then(|n| n.parse::<u32>().ok()) else {
                continue;
            };
            if pid == self.pid {
                continue;
            }
            if !(self.alive)(pid) {
                let _ = std::fs::remove_file(file.path());
                continue;
            }
            // gone since it was listed: its process ended
            let Some(e) = std::fs::read(file.path())
                .ok()
                .and_then(|t| serde_json::from_slice::<Entry>(&t).ok())
            else {
                continue;
            };
            if e.card != self.card || super::super::device::now_ms().saturating_sub(e.at) >= stale {
                continue;
            }
            sum.need = sum.need.saturating_add(e.need);
            sum.going = sum.going.saturating_add(e.going);
            sum.later = sum.later.saturating_add(e.later);
            sum.kept = sum.kept.saturating_add(e.kept);
            sum.count += 1;
            sum.asks = sum.asks.saturating_add(e.asks);
            sum.weaker |= e.asks > 0 && (!e.shows, pid) > (!self.shows, self.pid);
        }
        #[cfg(test)]
        tests::meanwhile();
        sum
    }
}

impl Party {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// This process's part for the textures it keeps, and says it. `rest`: what else it uses, by all that may be in
    /// use yet of what it let go, and by none of it; `kept`: what it keeps, with what it let go lately.
    pub(super) fn divide(&self, figure: &Figure, rest: (u64, u64), kept: u64) -> Part {
        let total = figure.total;
        let mut s = self.lock();
        s.limit = s.place.as_ref().map(|p| {
            let set = p.dir.parent().and_then(set_by_a_person);
            set.unwrap_or(total).min(total)
        });
        (s.rest, s.going) = (rest.1, rest.0 - rest.1);
        (s.total, s.kept) = (total, kept);
        (s.empty, s.foreign, s.decoders) = (figure.empty, figure.foreign, figure.decoders);
        let coming = s.holds.iter().filter(|h| h.made != Made::Yes);
        let coming: u64 = coming.map(|h| h.bytes).sum();
        for h in &mut s.holds {
            if h.made == Made::Now {
                h.made = Made::Yes;
            }
        }
        let held = s.held();
        let left = |s: &State, o: &Others, rest: u64| {
            s.fill().saturating_sub(o.need).saturating_sub(rest + held)
        };
        let part = |s: &State, o: &Others, rest: u64| {
            if s.asking() == 0 && o.asks == 0 {
                return left(s, o, rest) / (o.count + 1);
            }
            // a decoder's surfaces have no place in the blocks this process's allocator holds empty; and needs move a
            // little between everyone's looks: cut to the byte, the parts would leave a decoder short of a few for ever
            let part = left(s, o, rest).saturating_sub(s.empty) / (o.count + 1);
            part - part / HEADROOM
        };
        let o = s.others();
        let may = part(&s, &o, rest.1);
        let more = kept.saturating_add(kept.max(STEP));
        s.say(may.min(more).max(kept));
        // whoever said something before this was written is read now; whoever says it later reads this
        let o = s.others();
        s.company = o.count > 0;
        Part {
            least: part(&s, &o, rest.0.saturating_add(o.going)),
            most: part(&s, &o, rest.1),
            said: s.said.as_ref().map_or(u64::MAX, |e| e.later),
            free: left(&s, &o, rest.1).saturating_sub(o.later),
            asked: coming.saturating_add(o.asks),
        }
    }

    /// Whether a decoder waits, here or in another process, for textures kept for later to go.
    fn wanted(&self) -> bool {
        let s = self.lock();
        s.asking() > 0 || s.others().asks > 0
    }

    /// Says that a decoder needs `bytes`, before it is answered.
    fn say_ask(&self, bytes: u64) -> u64 {
        let mut s = self.lock();
        s.next += 1;
        let id = s.next;
        s.holds.push(Hold {
            id,
            bytes,
            made: Made::No,
            answered: false,
        });
        let later = s.said.as_ref().map_or(0, |e| e.later);
        s.say(later);
        id
    }

    /// What the decoder is told by what the others say now. `system`: what the GPU has in use and the most of it, as
    /// this process is to go by; `kept`: the textures it keeps, which go if that is what it takes.
    fn answer(&self, id: u64, on: On, system: Option<(u64, u64)>, kept: u64) -> Answer {
        let mut s = self.lock();
        let o = s.others();
        let need = s.need().saturating_add(o.need);
        let later = s.said.as_ref().map_or(0, |e| e.later);
        // what would go: a figure for the whole GPU has what the others keep as well. Not what they may keep: waiting for
        // what nobody holds is for nothing
        let kept = match on {
            On::Process => kept,
            On::Card => kept.saturating_add(o.kept),
        };
        let coming = s.coming();
        let fits = |kept: u64| {
            system
                .is_none_or(|(used, most)| used.saturating_sub(kept).saturating_add(coming) <= most)
        };
        let answer = if need > s.fill() && !o.weaker || !fits(kept) {
            Answer::No
        } else if need.saturating_add(later).saturating_add(o.later) <= s.fill() && fits(0) {
            Answer::Held
        } else {
            Answer::Wait
        };
        if answer == Answer::Held {
            s.answered(id);
        }
        answer
    }

    /// Whether what was asked for is there, as `system` has it: [`Party::answer`]'s, where nobody is told no. What is
    /// needed stays said either way.
    fn there(&self, system: Option<(u64, u64)>) -> bool {
        let s = self.lock();
        system.is_none_or(|(used, most)| used.saturating_add(s.coming()) <= most)
    }

    /// Whether `pid` has an entry of its own.
    #[cfg_attr(not(all(target_os = "linux", feature = "libav")), allow(dead_code))]
    pub(super) fn says(&self, pid: u32) -> bool {
        let s = self.lock();
        (s.place.as_ref()).is_some_and(|p| p.dir.join(format!("{pid}.json")).exists())
    }

    fn give_back(&self, id: u64) {
        let mut s = self.lock();
        s.holds.retain(|h| h.id != id);
        let later = s.said.as_ref().map_or(0, |e| e.later);
        s.say(later);
    }

    fn join(&self, place: Place) {
        let mut s = self.lock();
        let same = s.place.as_ref().is_some_and(|p| {
            (&p.dir, &p.card, p.pid, p.shows) == (&place.dir, &place.card, place.pid, place.shows)
        });
        if !same {
            s.leave();
            s.place = Some(place);
        }
    }
}

impl State {
    fn leave(&mut self) {
        if let Some(place) = self.place.take() {
            let _ = std::fs::remove_file(place.file());
        }
        (self.said, self.limit, self.company) = (None, None, false);
    }
}

/// The process's: it draws and decodes on one GPU.
pub(super) fn party() -> Arc<Party> {
    static PARTY: std::sync::OnceLock<Arc<Party>> = std::sync::OnceLock::new();
    PARTY.get_or_init(Arc::default).clone()
}

/// This process draws on `card`, and finds the others that do in `memory` (the account's folder).
pub(super) fn join(memory: &Path, card: &str, shows: bool) {
    party().join(Place {
        dir: memory.join("gpu"),
        card: card.to_owned(),
        pid: std::process::id(),
        shows,
        alive: Arc::new(super::super::device::alive),
    });
}

/// This process draws no more, or on a GPU without a memory of its own.
pub(in crate::memory) fn leave() {
    party().lock().leave();
}

pub(in crate::memory) fn wanted() -> bool {
    party().wanted()
}

/// Another process draws on this GPU: its decoder's ask is looked for more often than the system's figure moves.
pub(in crate::memory) fn company() -> bool {
    party().lock().company
}

type Wake = dyn Fn() + Send + Sync;
static WAKE: Mutex<Option<Weak<Wake>>> = Mutex::new(None);

/// Has `wake` called when a decoder waits for textures this process keeps: the account's thread looks at once.
pub(in crate::memory) fn on_ask(wake: &Arc<Wake>) {
    *WAKE.lock().unwrap_or_else(PoisonError::into_inner) = Some(Arc::downgrade(wake));
}

/// Room for a decoder's `bytes` on the GPU, or None where it is to decode in software. Waits, [`PATIENCE`] at the most,
/// while only textures kept for later are in its way. `system`: what is in use and the most of it, as the decoder's own
/// driver says, and `on` whose that is.
pub(crate) fn ask(bytes: u64, on: On, system: impl Fn() -> Option<(u64, u64)>) -> Option<Held> {
    let party = party();
    let held = Held {
        id: party.say_ask(bytes),
        party,
    };
    let ledger = crate::memory::Ledger::shared();
    let held_now = wait(|| (held.party).answer(held.id, on, system(), ledger.textures()));
    held_now.then_some(held)
}

/// Room for `bytes` of the GPU that an export cannot do without: its encoder's. It is never told no, so that decoders
/// asking later count with it; it waits, as long as a decoder does, for textures kept for later to go.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn need(bytes: u64, system: impl Fn() -> Option<(u64, u64)>) -> Held {
    let party = party();
    let held = Held {
        id: party.say_ask(bytes),
        party,
    };
    wait(|| match held.party.there(system()) {
        true => Answer::Held,
        false => Answer::Wait,
    });
    held.party.lock().answered(held.id);
    held
}

/// Asks `answer` until it is no longer to wait, [`PATIENCE`] at the most: whether it was told it is held.
fn wait(answer: impl Fn() -> Answer) -> bool {
    let since = Instant::now();
    let mut woken = false;
    loop {
        match answer() {
            Answer::Held => return true,
            Answer::No => return false,
            Answer::Wait if since.elapsed() >= PATIENCE => return false,
            Answer::Wait => {}
        }
        if !woken {
            woken = true;
            let wake = WAKE.lock().unwrap_or_else(PoisonError::into_inner).clone();
            if let Some(wake) = wake.and_then(|w| w.upgrade()) {
                wake();
            }
        }
        std::thread::sleep(AGAIN);
    }
}

#[cfg(test)]
mod tests {
    use super::super::super::{Charge, Class, Ledger};
    use super::super::{Card, Figure, fit};
    use super::*;
    use std::collections::HashSet;
    use std::sync::atomic::{AtomicU32, Ordering};

    const GIB: u64 = 1 << 30;
    /// A kept frame's size here.
    const FRAME: u64 = 32 * MIB;

    fn temp() -> PathBuf {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let home = std::env::temp_dir().join(format!("moga-share-{}-{n}", std::process::id()));
        std::fs::create_dir_all(home.join("memory")).unwrap();
        home
    }

    fn set_limit(home: &Path, gib: f64) {
        let text = serde_json::json!({ "theme": "dark", "videoMemory": gib }).to_string();
        std::fs::write(home.join("settings.json"), text).unwrap();
    }

    type Meanwhile = Box<dyn FnMut()>;
    thread_local! {
        static MEANWHILE: std::cell::RefCell<Option<Meanwhile>> = const { std::cell::RefCell::new(None) };
    }

    /// What the other processes do between one's reading and its deciding by what it read.
    pub(super) fn meanwhile() {
        if let Some(mut f) = MEANWHILE.take() {
            f();
            MEANWHILE.set(Some(f));
        }
    }

    type Dead = Arc<Mutex<HashSet<u32>>>;

    /// A decoder: what it takes, and whether it has its answer and its surfaces.
    struct Decoder {
        held: Held,
        bytes: u64,
        has: bool,
        made: bool,
    }

    /// One process, and what it really has on the GPU.
    struct Process {
        pid: u32,
        ledger: Arc<Ledger>,
        party: Arc<Party>,
        kept: Vec<Charge>,
        /// let go, and the GPU still at it
        leaving: u64,
        /// its screen and the targets it draws in
        rest: u64,
        decoders: Vec<Decoder>,
        place: Place,
        total: u64,
        /// blocks its allocator holds empty
        empty: u64,
        /// its figure leaves out what the decoders hold
        apart: bool,
    }

    /// What the whole GPU has in use, and the most of it.
    #[derive(Clone, Copy)]
    struct Whole {
        used: u64,
        most: u64,
    }

    impl Process {
        fn new(home: &Path, pid: u32, total: u64, foreign: u64, dead: &Dead) -> Self {
            let dead = dead.clone();
            let mut new = Self {
                pid,
                ledger: Arc::new(Ledger::new(1 << 40)),
                party: Arc::default(),
                kept: Vec::new(),
                leaving: 0,
                rest: 0,
                decoders: Vec::new(),
                place: Place {
                    dir: home.join("memory/gpu"),
                    card: "a card".into(),
                    pid,
                    shows: pid == 1,
                    alive: Arc::new(move |pid| !dead.lock().unwrap().contains(&pid)),
                },
                total,
                empty: 0,
                apart: pid % 3 == 0,
            };
            // as soon as it has a device
            new.look(foreign);
            new
        }

        fn in_decoders(&self) -> u64 {
            let made = self.decoders.iter().filter(|d| d.made);
            made.map(|d| d.bytes).sum()
        }

        fn used(&self) -> u64 {
            self.rest + self.in_decoders() + self.ledger.textures() + self.leaving + self.empty
        }

        /// What it may not be asked to give back.
        fn needs(&self) -> u64 {
            self.used() - self.ledger.textures() - self.leaving
                + self
                    .decoders
                    .iter()
                    .filter(|d| d.has && !d.made)
                    .map(|d| d.bytes)
                    .sum::<u64>()
        }

        fn look(&mut self, foreign: u64) {
            self.party.join(self.place.clone());
            let apart = if self.apart { self.in_decoders() } else { 0 };
            let figure = Figure {
                used: self.used() - self.empty - apart,
                budget: self.total,
                total: self.total,
                card: Some(Card([1; 16])),
                empty: self.empty,
                foreign,
                decoders: !self.apart,
            };
            fit(&self.ledger, Some(figure), &self.party);
        }

        /// Gives way and fills, as the caches do with each frame drawn.
        fn draw(&mut self) {
            while self.ledger.used() > self.ledger.fills_to() {
                self.leaving += self.kept.pop().unwrap().bytes();
            }
            while self.ledger.used() + self.leaving + FRAME <= self.ledger.fills_to() {
                self.kept
                    .push(self.ledger.charge_texture(Class::Later, FRAME));
            }
        }

        fn ask(&mut self, bytes: u64) {
            let id = self.party.say_ask(bytes);
            self.decoders.push(Decoder {
                held: Held {
                    party: self.party.clone(),
                    id,
                },
                bytes,
                has: false,
                made: false,
            });
        }

        /// The decoders that wait look again, by the whole GPU's figure or this process's; answers how many were told no.
        fn answers(&mut self, whole: Option<Whole>) -> usize {
            let before = self.decoders.len();
            let party = self.party.clone();
            let (on, system) = match whole {
                Some(w) => (On::Card, (w.used, w.most)),
                None => (On::Process, (self.used(), self.total)),
            };
            let kept = self.ledger.textures();
            self.decoders.retain_mut(|d| {
                let answer = if d.has {
                    Answer::Held
                } else {
                    party.answer(d.held.id, on, Some(system), kept)
                };
                d.has = answer == Answer::Held;
                answer != Answer::No
            });
            before - self.decoders.len()
        }
    }

    struct Random(u64);
    impl Random {
        fn new(seed: u64) -> Self {
            Self(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15))
        }
        fn below(&mut self, n: u64) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0 % n
        }
    }

    /// What the walk below has: the processes, and what it counts.
    struct World {
        all: Vec<Option<std::cell::RefCell<Process>>>,
        random: std::cell::RefCell<Random>,
        most: std::cell::Cell<u64>,
        grows: bool,
        /// what other programs have of the GPU
        foreign: std::cell::Cell<u64>,
        total: u64,
        /// what each was last seen to have
        had: Vec<std::cell::Cell<u64>>,
        refused: std::cell::Cell<usize>,
        waited: std::cell::Cell<usize>,
    }

    impl World {
        fn below(&self, n: u64) -> u64 {
            self.random.borrow_mut().below(n)
        }

        fn live(&self) -> impl Iterator<Item = &std::cell::RefCell<Process>> {
            self.all.iter().flatten()
        }

        /// A step of one process that is not in the middle of one.
        fn step(&self) {
            let i = self.below(self.all.len() as u64) as usize;
            let whole = Some(self.whole());
            let Some(Ok(mut p)) = self.all[i].as_ref().map(|p| p.try_borrow_mut()) else {
                return;
            };
            match self.below(14) {
                0..=3 => p.look(self.foreign.get()),
                4..=6 => p.draw(),
                7 => p.leaving = 0,
                8..=10 => {
                    if self.below(3) == 0 {
                        p.ask((1 + self.below(20)) * 64 * MIB);
                    }
                    self.refused.set(self.refused.get() + p.answers(whole));
                    let waits = p.decoders.iter().filter(|d| !d.has).count();
                    self.waited.set(self.waited.get() + waits);
                }
                11 => {
                    for d in p.decoders.iter_mut().filter(|d| d.has) {
                        d.held.made();
                        d.made = true;
                    }
                }
                12 if !p.decoders.is_empty() => {
                    let i = self.below(p.decoders.len() as u64) as usize;
                    p.decoders.swap_remove(i);
                }
                // between two looks a need grows within what stays free for it
                13 if self.grows => {
                    let some = || self.below(3) * self.most.get() / HEADROOM / 16;
                    (p.rest, p.empty) = (some(), some());
                }
                _ => {}
            }
        }

        /// The most MOGA's processes may have.
        fn fill(&self) -> u64 {
            let (most, total) = (self.most.get(), self.total);
            (most - most / HEADROOM)
                .min((total - total / HEADROOM).saturating_sub(self.foreign.get()))
        }

        /// The whole GPU, as a decoder's driver gives it.
        fn whole(&self) -> Whole {
            for (p, had) in self.all.iter().zip(&self.had) {
                // one in the middle of a step has what it had before it
                if let Some(Ok(p)) = p.as_ref().map(|p| p.try_borrow()) {
                    had.set(p.used());
                }
            }
            let live = self.all.iter().zip(&self.had).filter(|(p, _)| p.is_some());
            Whole {
                used: self.foreign.get() + live.map(|(_, had)| had.get()).sum::<u64>(),
                most: self.total - self.total / HEADROOM,
            }
        }

        fn used(&self) -> u64 {
            // with what was promised to decoders
            self.live()
                .map(|p| p.borrow())
                .map(|p| p.needs() + p.ledger.textures() + p.leaving)
                .sum()
        }
    }

    /// The walk of `formal/frame-supply/VideoShare.tla`: the Studio and up to three more processes keep frames, open
    /// and close clips, grow a little, and die, in any order and in the middle of each other's looks, while the limit
    /// moves. Together they stay within it, and when nothing moves any more every clip has its answer and the frames
    /// kept are divided evenly.
    #[test]
    fn video_share_monkey_keeps_the_limit_and_settles_evenly() {
        let (mut refused, mut waited, mut died) = (0, 0, 0);
        for seed in 1..=150u64 {
            let mut random = Random::new(seed);
            let (home, dead) = (temp(), Dead::default());
            let total = (4 + random.below(20)) * GIB;
            let limit = |random: &mut Random| (2 + random.below(5)) as f64;
            let most = |set: f64| {
                let set = (set * GIB as f64) as u64;
                if set == 0 { total } else { set.min(total) }
            };
            let set = if seed % 3 == 0 {
                0.0
            } else {
                limit(&mut random)
            };
            set_limit(&home, set);
            let count = 2 + random.below(3) as u32;
            let foreign = random.below(4) * total / HEADROOM;
            let mut world = std::rc::Rc::new(World {
                all: (1..=count)
                    .map(|pid| Some(Process::new(&home, pid, total, foreign, &dead).into()))
                    .collect(),
                random: random.into(),
                most: most(set).into(),
                grows: seed % 2 == 0,
                foreign: foreign.into(),
                total,
                had: vec![0.into(); count as usize],
                refused: 0.into(),
                waited: 0.into(),
            });
            let mut started = count;
            // a lower limit is met once everyone has looked
            let mut moved = false;
            for step in 0..120 {
                let others = world.clone();
                MEANWHILE.set(Some(Box::new(move || {
                    for _ in 0..others.below(7) {
                        others.step();
                    }
                })));
                world.step();
                MEANWHILE.set(None);
                let used = world.used();
                // what stays free is for needs that grow
                let bound = if world.grows {
                    world.most.get().min(total - world.foreign.get())
                } else {
                    world.fill()
                };
                assert!(moved || used <= bound, "{seed}/{step}: {used} of {bound}");
                match world.below(200) {
                    0 | 1 if seed % 5 == 0 => {
                        let set = limit(&mut world.random.borrow_mut());
                        set_limit(&home, set);
                        world.most.set(most(set));
                        moved = true;
                    }
                    // another program takes some of the GPU, or gives it back
                    8..=10 if seed % 5 == 0 => {
                        world.foreign.set(world.below(6) * total / HEADROOM);
                        moved = true;
                    }
                    11 | 12 => world.foreign.set(world.foreign.get() / 2),
                    2..=7 => {
                        let world = std::rc::Rc::get_mut(&mut world).unwrap();
                        let i = world.below(world.all.len() as u64) as usize;
                        let others = world.live().count() > usize::from(world.all[i].is_some());
                        if world.all[i].is_none() {
                            started += 1;
                            let foreign = world.foreign.get();
                            let new = Process::new(&home, started, total, foreign, &dead);
                            world.all[i] = Some(new.into());
                            continue;
                        }
                        if !others {
                            continue;
                        }
                        // without a word to the others
                        if let Some(gone) = world.all[i].take().map(|p| p.into_inner()) {
                            dead.lock().unwrap().insert(gone.pid);
                            let entry = std::fs::read(gone.place.file()).unwrap();
                            drop(gone.decoders);
                            std::fs::write(gone.place.file(), entry).unwrap();
                            died += 1;
                        }
                    }
                    _ => {}
                }
            }
            for _ in 0..60 {
                for p in world.live() {
                    let (whole, p) = (world.whole(), &mut *p.borrow_mut());
                    p.leaving = 0;
                    p.look(world.foreign.get());
                    p.draw();
                    p.answers(Some(whole));
                }
            }
            let all: Vec<_> = world.live().map(|p| p.borrow()).collect();
            let waiting = all
                .iter()
                .flat_map(|p| &p.decoders)
                .filter(|d| !d.has)
                .count();
            assert_eq!(waiting, 0, "{seed}: a clip has no answer");
            let fill = world.fill();
            let needs: u64 = all.iter().map(|p| p.needs()).sum();
            let empty: u64 = all.iter().map(|p| p.empty).sum();
            for p in &all {
                // what its own allocator holds empty is its to fill, so each may have said a little of the same room
                let part = fill.saturating_sub(needs - p.empty) / all.len() as u64;
                let kept = p.ledger.textures();
                assert!(
                    kept <= part && kept + empty + 2 * FRAME > part,
                    "{seed}: {} keeps {kept} of {part}",
                    p.pid
                );
            }
            (refused, waited) = (refused + world.refused.get(), waited + world.waited.get());
            drop(all);
            drop(world);
            std::fs::remove_dir_all(home).unwrap();
        }
        assert!(
            refused > 50 && waited > 50 && died > 20,
            "{refused} {waited} {died}"
        );
    }

    /// The GPU is full of what other programs have, which nobody says here. What another MOGA process may keep and does
    /// not would not make room, what it keeps would.
    #[test]
    fn a_decoder_waits_only_for_what_is_there_to_go() {
        let (home, dead) = (temp(), Dead::default());
        let mut keeps = Process::new(&home, 1, 8 * GIB, 0, &dead);
        let asks = Process::new(&home, 2, 8 * GIB, 0, &dead);
        let full = || Some((7 * GIB, 7 * GIB));
        let id = asks.party.say_ask(FRAME);
        let answer = || asks.party.answer(id, On::Card, full(), 0);
        assert_eq!(answer(), Answer::No);
        keeps.draw();
        keeps.look(0);
        assert!(keeps.ledger.textures() >= FRAME);
        assert_eq!(answer(), Answer::Wait);
        asks.party.give_back(id);
        std::fs::remove_dir_all(home).unwrap();
    }

    /// An export's encoder needs more than the limit has left: it goes on, and a clip opened in the Studio is what gives
    /// way, until the export has ended.
    #[test]
    fn what_an_export_needs_is_there_before_a_decoders() {
        let (home, dead) = (temp(), Dead::default());
        set_limit(&home, 2.0);
        let mut export = Process::new(&home, 1, 8 * GIB, 0, &dead);
        let mut studio = Process::new(&home, 2, 8 * GIB, 0, &dead);
        for p in [&mut export, &mut studio] {
            p.look(0);
        }
        let free = || Some((0, 8 * GIB));
        let encoder = export.party.say_ask(2 * GIB);
        assert!(export.party.there(free()));
        export.party.lock().answered(encoder);
        assert!(!studio.party.wanted());
        let clip = |from: &Process| {
            let id = from.party.say_ask(FRAME);
            let answer = from.party.answer(id, On::Card, free(), 0);
            from.party.give_back(id);
            answer
        };
        assert_eq!(clip(&studio), Answer::No);
        assert_eq!(clip(&export), Answer::No);
        export.party.give_back(encoder);
        assert_eq!(clip(&studio), Answer::Held);
        std::fs::remove_dir_all(home).unwrap();
    }

    const ALONE: &str = "MOGA_TEST_SHARE_ALONE";

    /// A cache has filled the GPU and a clip is opened: the account's own thread has the cache give way, and the clip
    /// has its room before it stops waiting. In a process of its own, as there is one account for each.
    #[test]
    fn a_clip_opened_on_a_full_gpu_does_not_wait_in_vain() {
        let Some(home) = std::env::var_os(ALONE) else {
            let home = temp();
            set_limit(&home, 2.0);
            let name = std::thread::current().name().unwrap().to_owned();
            let done = std::process::Command::new(std::env::current_exe().unwrap())
                .args([&name, "--exact", "--nocapture"])
                .env(ALONE, &home)
                .output()
                .unwrap();
            let said = String::from_utf8_lossy(&done.stderr);
            assert!(done.status.success(), "{said}");
            std::fs::remove_dir_all(home).unwrap();
            return;
        };
        let ledger = Ledger::shared();
        // a player's: where nobody waits it looks once a second
        let _device =
            super::super::super::device::Device::alone_in(ledger.clone(), Path::new(&home));
        let figure: Arc<super::super::Ask> = Arc::new({
            let ledger = ledger.clone();
            move || {
                Some(Figure {
                    used: ledger.textures(),
                    budget: 8 * GIB,
                    total: 8 * GIB,
                    card: Some(Card([1; 16])),
                    empty: 0,
                    foreign: 0,
                    decoders: true,
                })
            }
        });
        super::super::on_look(&figure);
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let draws = {
            let (ledger, stop) = (ledger.clone(), stop.clone());
            std::thread::spawn(move || {
                let mut kept = vec![];
                while !stop.load(Ordering::Relaxed) {
                    while ledger.textures_over() {
                        kept.pop();
                    }
                    if ledger.textures() + FRAME <= ledger.textures.most() {
                        kept.push(ledger.charge_texture(Class::Later, FRAME));
                    }
                    std::thread::sleep(Duration::from_millis(5));
                }
            })
        };
        let full = Instant::now() + Duration::from_secs(20);
        while ledger.textures() < GIB + GIB / 2 && Instant::now() < full {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(ledger.textures() >= GIB + GIB / 2, "{}", ledger.textures());
        let used = || Some((ledger.textures(), 8 * GIB));
        let asked = Instant::now();
        let held = ask(GIB, On::Process, used);
        let waited = asked.elapsed();
        stop.store(true, Ordering::Relaxed);
        draws.join().unwrap();
        assert!(held.is_some());
        // not at the last moment: the film stands still for as long
        assert!(waited < PATIENCE / 2, "{waited:?}");
    }

    /// A GPU for real processes: what each has is in one file, changed under its lock, and it has no more than `most`.
    struct Gpu {
        file: PathBuf,
        most: u64,
    }

    impl Gpu {
        fn set(&self, used: u64) {
            use std::io::{Read, Seek, Write};
            let mut file = std::fs::File::options();
            let mut file = (file.create(true).truncate(false).read(true).write(true))
                .open(&self.file)
                .unwrap();
            file.lock().unwrap();
            let mut text = String::new();
            file.read_to_string(&mut text).unwrap();
            let mut all: std::collections::BTreeMap<u32, u64> =
                serde_json::from_str(&text).unwrap_or_default();
            // the system takes back what a process that is gone had
            all.retain(|pid, _| super::super::super::device::alive(*pid));
            all.insert(std::process::id(), used);
            let sum: u64 = all.values().sum();
            assert!(sum <= self.most, "{all:?} of {}", self.most);
            file.rewind().unwrap();
            file.set_len(0).unwrap();
            serde_json::to_writer(&file, &all).unwrap();
            file.flush().unwrap();
        }
    }

    const CHILD: &str = "MOGA_TEST_SHARE_CHILD";

    /// One of the processes of the test below.
    fn one_of_several(home: &Path) {
        let pid = std::process::id();
        let mut random = Random::new(u64::from(pid));
        let gpu = Gpu {
            file: home.join("gpu.json"),
            most: 4 * GIB,
        };
        let mut p = Process::new(home, pid, 24 * GIB, 0, &Dead::default());
        p.place.alive = Arc::new(super::super::super::device::alive);
        p.look(0);
        let (mut had, mut refused) = (0, 0);
        let end = Instant::now() + Duration::from_millis(2500);
        // a slow machine gets to as many clips, only later
        while Instant::now() < end || had < 12 && Instant::now() < end + Duration::from_secs(20) {
            p.leaving = 0;
            gpu.set(p.used());
            p.look(0);
            p.draw();
            gpu.set(p.used());
            if p.decoders.len() < 3 && random.below(3) == 0 {
                p.ask((1 + random.below(12)) * 64 * MIB);
            }
            refused += p.answers(None);
            for d in p.decoders.iter_mut().filter(|d| d.has && !d.made) {
                d.made = true;
                had += 1;
            }
            gpu.set(p.used());
            p.decoders
                .iter()
                .filter(|d| d.made)
                .for_each(|d| d.held.made());
            if random.below(4) == 0 && !p.decoders.is_empty() {
                // its memory goes before its word does
                let mut gone = p.decoders.swap_remove(0);
                gone.made = false;
                gpu.set(p.used());
            }
            std::thread::sleep(Duration::from_millis(random.below(4)));
        }
        println!("had {had} refused {refused}");
    }

    /// Several real processes at once, one of them killed in the middle and another started: what they have together on
    /// one GPU never passes the limit, each clip that asks is answered, and what the killed one had is lent again.
    #[test]
    fn real_processes_never_pass_the_limit_together_and_outlive_one_killed() {
        if let Some(home) = std::env::var_os(CHILD) {
            return one_of_several(Path::new(&home));
        }
        let home = temp();
        set_limit(&home, 4.0);
        let start = || {
            let name = std::thread::current().name().unwrap().to_owned();
            std::process::Command::new(std::env::current_exe().unwrap())
                .args([&name, "--exact", "--nocapture"])
                .env(CHILD, &home)
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .unwrap()
        };
        let mut killed = start();
        let mut all: Vec<_> = (0..3).map(|_| start()).collect();
        std::thread::sleep(Duration::from_millis(900));
        killed.kill().unwrap();
        killed.wait().unwrap();
        all.push(start());
        let mut had = 0;
        for child in all {
            let done = child.wait_with_output().unwrap();
            let (out, err) = (
                String::from_utf8_lossy(&done.stdout),
                String::from_utf8_lossy(&done.stderr),
            );
            assert!(done.status.success(), "{out}{err}");
            let count = out.split("had ").nth(1).and_then(|t| t.split(' ').next());
            had += count.unwrap().parse::<u32>().unwrap();
        }
        assert!(had > 40, "{had} clips had their room");
        // whoever looks next drops what the killed one said
        let next = Place {
            dir: home.join("memory/gpu"),
            card: "a card".into(),
            pid: std::process::id(),
            shows: true,
            alive: Arc::new(super::super::super::device::alive),
        };
        assert_eq!(next.others(), Others::default());
        std::fs::remove_dir_all(home).unwrap();
    }
}
