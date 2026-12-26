//! The process's places on the hardware video decoder, sized from how busy the decoder is rather than a fixed count
//! (#1656).
//!
//! A fixed count fits no machine and no footage: six 4K clips already saturate an RTX 3090's NVDEC (about 140 frames a
//! second, #1565), while eight 720p proxies keep it about 20% busy, and a clip turned away decodes in software, about
//! 10 cores for one 4K clip. So the places follow two measurements of the machine itself:
//!
//! - **Video memory** bounds them: a clip takes a place only while the adapter's budget has room for the frames it
//!   keeps ([`fits`]): DXGI's figure on Windows, NVML's for NVDEC on Linux.
//! - **The decoder's busy share** caps them: the backend samples the decode engine's utilization once a second
//!   ([`Places::busy`], all processes on that engine: the GPU engine counters on Windows, NVML's decoder utilization
//!   for libav's NVDEC on Linux). With room for a whole clip more ([`ROOM`]) in [`ROOM_FOR`] samples in a row since one
//!   was turned away for want of a place, the cap rises; while it is saturated ([`FULL`], [`FULL_FOR`] samples in a row) it falls by one,
//!   never below [`START`]. Past saturation another place only spreads the same frames thinner (six 4K clips on 12
//!   places: 33% of frames on time fell to 11%, #1565), and below it a clip turned away pays a software decode for
//!   nothing.
//!
//! The busy share says how much of the decoder is used, whatever the footage asks for; throughput does not: 720p clips
//! ask for fewer frames than the decoder gives, so their frames a second stop rising long before it is full. Timing
//! each decode measures the source reader's queue, not the decoder: a frame decoded ahead comes out in 0.05 ms. Both
//! were tried and capped the places at 1–3 on BEAR-PC (#1656).
//!
//! A place is taken before its clip's reader is opened, so clips opening at once never make more decoders than the
//! places allow.

use std::sync::Mutex;

/// Hardware places before anything is sampled, and the fewest a saturated decoder falls to: the fixed count this
/// replaces (six clips was what BEAR-PC's 4K films had), so a film plays no worse than before.
pub const START: usize = 6;
/// Busy share under which the decoder has room for one more clip.
pub const ROOM: f64 = 0.85;
/// Busy share from which the decoder is saturated.
pub const FULL: f64 = 0.97;
/// Saturated samples in a row before the cap falls by one: a cut's seek leaves the engine idle for a moment, so one
/// sample is not enough to tell.
pub const FULL_FOR: u32 = 2;

/// Samples in a row with room for a clip more before the cap rises. In the second that clips open, or come in at a cut,
/// those holding a place are not all decoding yet: six 4K clips showed an RTX 3090's engine 20 to 60 % busy then, and 92
/// to 99 % a second later. All but one of the 107 rises logged on it came from such a second (#2986).
pub const ROOM_FOR: u32 = 2;

/// Whether the adapter's video memory has room for the `bytes` a clip keeps, given its usage and budget (None when it
/// cannot say). Asked once the clip's reader is open and its size known.
pub fn fits(bytes: u64, memory: Option<(u64, u64)>) -> bool {
    memory.is_none_or(|(used, budget)| used.saturating_add(bytes) <= budget)
}

/// A clip's place on the hardware decoder, given back when dropped.
pub struct Place {
    places: &'static Places,
}

impl Drop for Place {
    fn drop(&mut self) {
        self.places.state.lock().unwrap().held -= 1;
    }
}

/// Where a clip decodes as it is opened.
#[derive(Default)]
pub enum Start {
    /// on the hardware decoder if a place is free then, else in software
    #[default]
    Asks,
    /// on the hardware decoder, in this place
    With(Place),
    /// in software, the places being for the clips beside it: it asks for none until it is on screen
    Software,
}

/// The places of one hardware decoder (the process's: one GPU decodes every clip).
pub struct Places {
    state: Mutex<State>,
}

impl Default for Places {
    fn default() -> Self {
        Places::new(START)
    }
}

struct State {
    held: usize,
    /// places the busy share allows now
    cap: usize,
    /// the fewest it falls to
    floor: usize,
    /// clips turned away at the cap since the cap was last settled on ([`Places::busy`]), each counted once however often it asked (a clip coming into
    /// view asks at every draw)
    refused: Vec<u64>,
    /// saturated samples in a row
    full: u32,
    /// samples in a row with room for a clip turned away
    roomy: u32,
    /// the fewest more clips any of those had room for
    fits: usize,
    /// how many clips more each of the last two samples had room for, at what each held one cost then
    room: [usize; 2],
}

impl State {
    fn turned_away(&mut self, clip: u64) {
        if !self.refused.contains(&clip) {
            self.refused.push(clip);
        }
    }

    /// The clips turned away so far are answered: the cap rose for them, or there was no room.
    fn settle(&mut self) {
        self.refused.clear();
        self.roomy = 0;
        self.fits = usize::MAX;
    }
}

static PLACES: std::sync::OnceLock<Places> = std::sync::OnceLock::new();
static SOFTWARE: std::sync::OnceLock<Places> = std::sync::OnceLock::new();

/// The process's places on the hardware decoder.
pub fn places() -> &'static Places {
    PLACES.get_or_init(Places::default)
}

/// The process's places for decoding in software (#1656): one for each clip decoding on the CPU, capped by the
/// computer's CPU busy share as the hardware places are by the decoder's ([`sample_cpu`]). They start with no cap
/// ([`Places::open`]), and fall to at the least as many as the cores hold software decoders at once
/// ([`super::cpu::threads`]), so a computer that is busy anyway still plays.
pub fn software() -> &'static Places {
    SOFTWARE.get_or_init(|| {
        if crate::parallel::threads() {
            let _ = std::thread::Builder::new()
                .name("moga-cpu-busy".into())
                .spawn(sample_cpu);
        }
        Places::open((crate::parallel::available() / super::cpu::threads()).max(1))
    })
}

impl Places {
    /// Places that start with no cap, until the busy share first says the computer is saturated; then they fall to the
    /// places held, and on towards `floor`. Software decoders start so: what one costs differs by a hundred times
    /// between a 4K H.264 clip and a 720p ProRes proxy, and a cap that starts low holds back cheap clips for the
    /// seconds it takes to grow (eight ProRes proxies on BEAR-PC, 0.97 of frames on time fell to 0.90).
    pub fn open(floor: usize) -> Self {
        let p = Places::new(floor);
        p.state.lock().unwrap().cap = usize::MAX;
        p
    }

    /// Places that start at, and never fall below, `floor`.
    pub fn new(floor: usize) -> Self {
        Places {
            state: Mutex::new(State {
                held: 0,
                cap: floor,
                floor,
                refused: Vec::new(),
                full: 0,
                roomy: 0,
                fits: usize::MAX,
                room: [0; 2],
            }),
        }
    }

    /// A place, taken before the clip's reader is opened ([`fits`] then checks its frames against video memory).
    /// `extra` places past the cap are given to clips read ahead for a coming cut, as the clips they replace are about
    /// to let go of theirs.
    pub fn take(&'static self, extra: usize) -> Option<Place> {
        let mut s = self.state.lock().unwrap();
        if s.held >= s.cap.saturating_add(extra) {
            // a clip opening, not one asking at each draw: all such count as one
            s.turned_away(0);
            return None;
        }
        s.held += 1;
        Some(Place { places: self })
    }

    /// A place for a clip about to be opened for a coming cut, beside the clips it replaces: up to
    /// [`super::PREROLL_STEPS`] past the cap, which those are about to give back, or as many as the decoder has room
    /// for. (Eight 720p clips that took over from eight others at one cut keep it 15 % busy, and with three at most the
    /// last four opened only once the cut had come.) Taken before the thread that opens it
    /// starts: of clips opened at once for one free place, any could have come first there, and the others opened in
    /// software (#2986).
    pub fn take_ahead(&'static self) -> Option<Place> {
        // looked at first: a clip that waits asks at every draw, and is no clip turned away each time
        self.room_ahead().then(|| self.take(self.ahead())).flatten()
    }

    /// Whether [`Places::take_ahead`] would give a place now.
    pub fn room_ahead(&self) -> bool {
        self.room(self.ahead())
    }

    /// How many places past the cap clips opened for a coming cut may take now.
    fn ahead(&self) -> usize {
        let [a, b] = self.state.lock().unwrap().room;
        super::PREROLL_STEPS.max(a.min(b))
    }

    /// A place whatever the cap: for a clip let in by [`Places::offer`] a moment before, which a clip opening at the
    /// same time may have filled.
    pub fn hold(&'static self) -> Place {
        self.state.lock().unwrap().held += 1;
        Place { places: self }
    }

    /// Whether a place would be given now (asked before anything is opened for one).
    pub fn room(&self, extra: usize) -> bool {
        let s = self.state.lock().unwrap();
        s.held < s.cap.saturating_add(extra)
    }

    /// Whether a clip about to open would get a place now; if not, it counts as turned away, so the cap may rise.
    /// `clip` names it (any number but 0), so asking again before the next sample counts it once.
    pub fn offer(&self, clip: u64) -> bool {
        let mut s = self.state.lock().unwrap();
        if s.held < s.cap {
            return true;
        }
        s.turned_away(clip.max(1));
        false
    }

    /// A clip on screen decodes in software for want of a place: the cap may rise. `clip` as for [`Places::offer`].
    pub fn missed(&self, clip: u64) {
        self.state.lock().unwrap().turned_away(clip.max(1));
    }

    /// A sample of the busy share, 0 to 1, over the second before it. With room and clips turned away for [`ROOM_FOR`]
    /// samples, the cap rises by as many places as the room held at what each held place cost (one when none is held),
    /// at most one per clip turned away; saturated for [`FULL_FOR`] samples, it falls by one.
    pub fn busy(&self, share: f64) {
        let mut s = self.state.lock().unwrap();
        if s.held > 0 && share <= 0.0 {
            // none of the clips held decoded: that says nothing of what they cost
            s.full = 0;
            return;
        }
        let fits = if s.held > 0 {
            ((ROOM - share).max(0.0) / (share / s.held as f64)) as usize
        } else {
            usize::from(share < ROOM)
        };
        s.room = [s.room[1], fits];
        if share >= FULL {
            s.settle();
            s.full += 1;
            if s.full >= FULL_FOR {
                s.full = 0;
                // below the places held: no clip comes in until one goes
                s.cap = s.cap.min(s.held).saturating_sub(1).max(s.floor);
            }
            return;
        }
        s.full = 0;
        if fits == 0 || s.refused.is_empty() {
            s.settle();
            return;
        }
        s.roomy += 1;
        s.fits = s.fits.min(fits);
        if s.roomy >= ROOM_FOR {
            s.cap = s.cap.saturating_add(s.fits.min(s.refused.len()));
            s.settle();
        }
    }

    /// Places held now (for tests and reports).
    pub fn held(&self) -> usize {
        self.state.lock().unwrap().held
    }

    /// The cap the busy share sets now (for tests and reports).
    pub fn cap(&self) -> usize {
        self.state.lock().unwrap().cap
    }
}

/// Samples the computer's CPU busy share once a second for [`software`]: all processes, as a software decoder competes
/// with every one of them. Where the system gives no such times nothing is sampled and the software places stay at
/// their floor.
fn sample_cpu() {
    let Some(mut last) = cpu_times() else {
        return;
    };
    loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        let Some(now) = cpu_times() else {
            continue;
        };
        let (busy, total) = (now.0.saturating_sub(last.0), now.1.saturating_sub(last.1));
        last = now;
        if total > 0 {
            software().busy(busy as f64 / total as f64);
        }
    }
}

/// The CPU time spent busy and in all since boot, in the system's own units, summed over cores.
#[cfg(target_os = "linux")]
fn cpu_times() -> Option<(u64, u64)> {
    // the first line of /proc/stat: cpu user nice system idle iowait irq softirq steal guest guest_nice, in ticks
    let stat = std::fs::read_to_string("/proc/stat").ok()?;
    let ticks: Vec<u64> = stat
        .lines()
        .next()?
        .split_whitespace()
        .skip(1)
        .take(8)
        .map(|n| n.parse().ok())
        .collect::<Option<_>>()?;
    let total: u64 = ticks.iter().sum();
    let idle = ticks[3] + ticks.get(4).copied().unwrap_or(0);
    Some((total - idle, total))
}

#[cfg(windows)]
fn cpu_times() -> Option<(u64, u64)> {
    use windows::Win32::Foundation::FILETIME;
    let (mut idle, mut kernel, mut user) = (
        FILETIME::default(),
        FILETIME::default(),
        FILETIME::default(),
    );
    // SAFETY: three FILETIMEs the call writes
    unsafe {
        windows::Win32::System::Threading::GetSystemTimes(
            Some(&mut idle),
            Some(&mut kernel),
            Some(&mut user),
        )
    }
    .ok()?;
    let t = |f: FILETIME| (u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime);
    // kernel time includes the idle time
    let total = t(kernel) + t(user);
    Some((total - t(idle), total))
}

#[cfg(not(any(target_os = "linux", windows)))]
fn cpu_times() -> Option<(u64, u64)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn leaked() -> &'static Places {
        Box::leak(Box::new(Places::default()))
    }

    #[test]
    fn before_anything_is_sampled_the_places_are_the_old_count() {
        let p = leaked();
        let held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        assert!(p.take(0).is_none());
        // a cut read ahead may take one past them
        let ahead = p.take(1);
        assert!(ahead.is_some());
        drop((held, ahead));
        assert_eq!(p.held(), 0);
    }

    /// The busy share for as many samples as the cap takes to rise.
    fn settled(p: &Places, share: f64) {
        for _ in 0..ROOM_FOR {
            p.busy(share);
        }
    }

    /// #2986: the second in which six 4K clips open, or their cut comes, is no measure of what they cost.
    #[test]
    fn a_second_before_the_clips_held_decode_is_no_room() {
        let p = leaked();
        let _held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        for next in [0.92, 0.99, 0.8] {
            assert!(!p.offer(1));
            p.busy(0.0);
            p.busy(0.25);
            assert!(!p.offer(1));
            // full, or with less room than one of them takes
            p.busy(next);
            assert_eq!(p.cap(), START);
        }
    }

    /// #2986: eight cheap clips that take over from eight others are all open before the cut; dear ones wait for the
    /// places those give back.
    #[test]
    fn clips_for_a_coming_cut_take_what_the_decoder_has_room_for() {
        let opened = |share| {
            let p = leaked();
            let _held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
            settled(p, share);
            let ahead: Vec<_> = std::iter::from_fn(|| p.take_ahead()).take(8).collect();
            ahead.len()
        };
        assert_eq!(opened(0.15), 8);
        assert_eq!(opened(0.95), super::super::PREROLL_STEPS);
    }

    #[test]
    fn a_decoder_with_room_gives_a_place_to_each_clip_turned_away() {
        // eight 720p proxies keep an RTX 3090's NVDEC about 20% busy
        let p = leaked();
        let mut held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        for _ in 0..2 {
            assert!(p.take(0).is_none());
            settled(p, 0.2);
            held.push(p.take(0).unwrap());
        }
        assert_eq!(p.cap(), START + 2);
        // none turned away: the cap stays
        settled(p, 0.2);
        assert_eq!(p.cap(), START + 2);
    }

    #[test]
    fn a_saturated_decoder_takes_no_more_and_falls_back_to_the_old_count() {
        let p = leaked();
        let mut held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        for _ in 0..3 {
            assert!(p.take(0).is_none());
            settled(p, 0.5);
            held.push(p.take(0).unwrap());
        }
        assert_eq!(p.cap(), START + 3);
        // six 4K clips: the engine at 98–100% between cuts
        p.busy(0.99);
        assert_eq!(p.cap(), START + 3);
        p.busy(0.99);
        assert_eq!(p.cap(), START + 2);
        for _ in 0..10 {
            p.busy(1.0);
        }
        assert_eq!(p.cap(), START);
    }

    #[test]
    fn a_moment_idle_at_a_cut_does_not_count_as_room_without_a_clip_turned_away() {
        let p = leaked();
        p.busy(0.99);
        // a seek leaves the engine idle for a moment: the run of saturated samples starts again
        p.busy(0.6);
        p.busy(0.99);
        assert_eq!(p.cap(), START);
        assert_eq!(p.state.lock().unwrap().full, 1);
    }

    #[test]
    fn between_room_and_saturated_the_cap_holds() {
        let p = leaked();
        let _held: Vec<_> = (0..START).map(|_| p.take(0).unwrap()).collect();
        assert!(p.take(0).is_none());
        settled(p, 0.9);
        assert_eq!(p.cap(), START);
    }

    #[test]
    fn a_decoder_with_room_takes_as_many_as_its_room_holds_at_once() {
        // eight 720p proxies software-decoding: two held at 20% of the CPU, six turned away
        let p: &'static Places = Box::leak(Box::new(Places::new(2)));
        let _held = [p.take(0).unwrap(), p.take(0).unwrap()];
        for clip in 1..=6 {
            // a clip asks at every draw: counted once
            assert!(!p.offer(clip));
            assert!(!p.offer(clip));
        }
        // each held one costs 10%: the room to 85% holds six more, as many as were turned away
        settled(p, 0.2);
        assert_eq!(p.cap(), 8);
        // with less room, fewer
        let q: &'static Places = Box::leak(Box::new(Places::new(2)));
        let _held = [q.take(0).unwrap(), q.take(0).unwrap()];
        for clip in 1..=6 {
            assert!(!q.offer(clip));
        }
        settled(q, 0.6);
        assert_eq!(q.cap(), 2);
        for clip in 1..=6 {
            assert!(!q.offer(clip));
        }
        settled(q, 0.55);
        assert_eq!(q.cap(), 2 + 1);
    }

    #[test]
    fn a_clip_let_in_holds_its_place_whatever_the_cap() {
        let p: &'static Places = Box::leak(Box::new(Places::new(1)));
        assert!(p.offer(1));
        let a = p.hold();
        // a clip opening at the same moment was let in too
        let b = p.hold();
        assert_eq!(p.held(), 2);
        assert!(!p.offer(1));
        drop((a, b));
        assert!(p.offer(1));
    }

    #[test]
    fn a_saturated_computer_keeps_the_software_floor() {
        let p: &'static Places = Box::leak(Box::new(Places::new(2)));
        for _ in 0..10 {
            p.busy(1.0);
        }
        assert_eq!(p.cap(), 2);
    }

    #[test]
    fn software_places_start_open_and_close_on_the_clips_held_once_the_computer_saturates() {
        let p: &'static Places = Box::leak(Box::new(Places::open(2)));
        let held: Vec<_> = (0..6).map(|_| p.take(0).unwrap()).collect();
        // cheap clips: a quiet computer lets every one in
        p.busy(0.1);
        assert!(p.offer(1));
        // six 4K clips in software saturate it: no new one comes in, the six held go on
        p.busy(0.99);
        p.busy(0.99);
        assert_eq!(p.cap(), 5);
        assert!(!p.offer(1));
        assert_eq!(p.held(), 6);
        for _ in 0..10 {
            p.busy(1.0);
        }
        assert_eq!(p.cap(), 2);
        drop(held);
    }

    #[test]
    fn video_memory_bounds_a_place_whatever_the_decoder_allows() {
        const GB: u64 = 1 << 30;
        assert!(fits(GB, Some((5 * GB, 6 * GB))));
        assert!(!fits(GB, Some((6 * GB, 6 * GB))));
        assert!(fits(GB, None));
    }
}
