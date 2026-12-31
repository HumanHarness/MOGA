//! Whole frames a preview drew, kept on the GPU by what they show and drawn again from there
//! (docs/decisions/media.md#frame-cache): a stretch played once plays again at the film's rate however heavy its
//! layers or its clips are.
//!
//! A frame is found by its place: the composition as it stands ([`crate::changed::Fingerprint::identity`]), the film frame
//! and where it is in the view ([`Place`], [`FrameCache::show_place`]). Found so, nothing is sampled, hashed or painted. A
//! host tells the cache the composition's identity whenever an edit could change what it draws, with the film frames the
//! edit changed ([`FrameCache::set_edit`]): the places of every other frame carry over, so an edit to one clip plays the
//! rest from the cache; an undo, or solo or hide turned off again, gives back an identity seen before, and its places with
//! it. A frame drawn is kept under its place's key ([`FrameCache::place_key`]), played, paused or filled alike: the same
//! names its file, and a file under any other name would be read by nobody (#2897).
//!
//! Only a frame drawn whole is kept: every clip at its own frame, every picture there, every page at its time
//! ([`FrameCache::draw`]).
//!
//! What it keeps is charged to the memory ledger as [`Class::Later`], up to [`HEADROOM`] short of its budget, so the
//! clips' read-ahead finds room before the cache gives any back, and no further than the GPU has room for
//! ([`crate::memory::video`]), and no further than whole frames may go ([`Ledger::frames_most`]). Past that it gives
//! back frames from before the latest edit first, then the one shown last ([`FrameCache::give_way`]): a looping play
//! shows next what it showed longest ago. With disk backing, a moving window protects the playhead and read-ahead.
//! Without it, keep the older one: a looping play longer than the cache otherwise let every frame go just before it
//! came round again, and the second round found none (4K, BEAR-PC). Frames last shown before the latest edit, or of
//! another view size, make room for new ones. Exports never use it: only a preview makes one.
//!
//! A host can keep its frames on disk as well ([`FrameCache::keep_on_disk`], [`disk`]): written as they are kept, and
//! read back ahead of the frames it will show ([`FrameCache::want`], [`FrameCache::tend`]).

use std::collections::HashMap;
use std::sync::Arc;

#[cfg(not(target_arch = "wasm32"))]
pub mod disk;
mod hash;

use crate::Prims;
use crate::gpu::Renderer;
use crate::memory::{Charge, Class, Ledger};

pub use crate::memory::HEADROOM;

/// Compositions shown before whose places are kept ([`FrameCache::set_edit`]): a run of undos, or solo and hide
/// turned on and off, finds them. Each holds one key per place found (a few dozen bytes a frame).
const PAST_EDITS: usize = 32;

/// Feeds `h` what `frame` draws, for a key of its content ([`crate::protocol::frame_key`]): the engine that draws it, the
/// host's `stamp` for the project's files, and what `painter` draws it with, the faces its words can be drawn with and the
/// working space. Under the `version` of what keeps it. None when part of the frame does not serialize: a key that stopped
/// short would name other frames too.
pub(crate) fn describe(
    h: &mut xxhash_rust::xxh3::Xxh3Default,
    version: &str,
    frame: &crate::scene::Frame,
    stamp: &str,
    painter: &mut crate::Painter,
) -> Option<()> {
    use serde::Serialize;
    for part in [version, env!("CARGO_PKG_VERSION"), stamp] {
        h.update(part.as_bytes());
        h.update(&[0]);
    }
    h.update(&painter.faces_of(frame).to_le_bytes());
    let mut hasher = hash::Hasher(h);
    painter.working.from_bt709.serialize(&mut hasher).ok()?;
    frame.serialize(&mut hasher).ok()
}

/// Where a frame is shown: `at` names its film frame, the view's size and where the frame is in it (a host's hash
/// of them), `film` the film frame alone, so an edit can carry the places of the frames it did not change.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    pub at: u64,
    pub film: i64,
}

/// Where a frame is shown: the view, and the pixels the frame is drawn at, fewer than the view's when the preview is set
/// to a lower resolution. It is then drawn and kept at `size` and scaled up as it is shown.
#[derive(Clone, Copy)]
pub struct Target<'a> {
    pub view: &'a wgpu::TextureView,
    pub size: (u32, u32),
}

impl<'a> From<&'a wgpu::TextureView> for Target<'a> {
    fn from(view: &'a wgpu::TextureView) -> Self {
        let t = view.texture();
        Target {
            view,
            size: (t.width(), t.height()),
        }
    }
}

impl Target<'_> {
    fn drawn(&self) -> (u32, u32, wgpu::TextureFormat) {
        (self.size.0, self.size.1, self.view.texture().format())
    }

    fn scaled(&self) -> bool {
        let t = self.view.texture();
        (t.width(), t.height()) != self.size
    }
}

/// A frame kept: its texture, when it was last shown, in which edit, and what it costs.
struct Kept {
    texture: wgpu::Texture,
    shown: u64,
    edit: u128,
    charge: Charge,
    film: Option<i64>,
    uploaded: bool,
}

/// How a [`FrameCache`] has done since it was made.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CacheStats {
    /// frames drawn from the cache
    pub hits: u64,
    /// frames painted ([`FrameCache::draw`])
    pub misses: u64,
    /// frames painted and kept (the rest were not drawn whole, or found no room)
    pub kept: u64,
    /// frames given back to the ledger
    pub evicted: u64,
    /// frames held now, and their bytes
    pub frames: usize,
    pub bytes: u64,
    /// what the disk tier has done ([`FrameCache::keep_on_disk`])
    pub disk: DiskStats,
}

/// What a frame cache's disk tier has done since it was made ([`FrameCache::keep_on_disk`]).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DiskStats {
    /// frames the store confirmed writing
    pub written: u64,
    /// GPU copies started, including those whose write fails.
    pub readbacks: u64,
    /// Valid files found by the background check before a write.
    pub verified: u64,
    /// frames kept in memory only: [`IN_FLIGHT`] were on their way
    pub skipped: u64,
    /// frames read back whole
    pub read: u64,
    /// frames asked for that the store did not have, or had damaged
    pub missed: u64,
    pub retried: u64,
    pub uploaded: u64,
    pub reused: u64,
    pub yielded: u64,
    pub cancelled: u64,
    pub cheaper_draw: u64,
    /// what drawing a frame and reading one back cost as last weighed, in microseconds; 0 until known
    pub draw_us: u64,
    pub read_us: u64,
    pub pending_reads: usize,
    pub pending_writes: usize,
    pub deferred: usize,
}

/// Film frames and the keys they are kept under, by place ([`Place::at`]).
type Places = HashMap<u64, (i64, u128)>;

/// Asks the driver what a texture takes on the GPU ([`crate::memory::video::texture_bytes`]).
type Measure = fn(&wgpu::Device, &wgpu::Texture) -> Option<u64>;
#[cfg(not(any(test, target_arch = "wasm32")))]
const MEASURE: Measure = crate::memory::video::texture_bytes;
/// A browser does not say. The tests' frames are a few pixels, which every driver rounds up to a size of its own.
#[cfg(any(test, target_arch = "wasm32"))]
const MEASURE: Measure = |_, _| None;

pub struct FrameCache {
    ledger: Arc<Ledger>,
    /// what a frame of a size and format takes on the GPU, as the driver said of the last one made ([`FrameCache::cost`])
    cost: Option<((u32, u32, wgpu::TextureFormat), u64)>,
    measure: Measure,
    kept: HashMap<u128, Kept>,
    /// a texture painted into and not kept, reused for the next frame of its size and format
    spare: Option<wgpu::Texture>,
    /// counts the frames looked up: when each kept one was last shown
    clock: u64,
    /// film frames and their keys by place ([`FrameCache::show_place`]), for the edit they were found in
    places: Places,
    /// the composition as it stands ([`FrameCache::set_edit`]): what decides what each place draws
    edit: u128,
    /// the places of the compositions shown before, by their edit, the latest left last: an undo, or solo or hide
    /// turned off again, finds them as they were
    past: Vec<(u128, Places)>,
    /// what a frame that is not kept is drawn into where it is scaled up to its view ([`Target`]), used again for the next
    through: Option<(wgpu::Texture, Charge)>,
    /// the pass that copies a kept frame to a view, by the view's format and whether it scales the frame up
    copies: HashMap<(wgpu::TextureFormat, bool), wgpu::RenderPipeline>,
    /// the size and format of the frames shown now: when room is short, those kept at another go first
    showing: Option<(u32, u32, wgpu::TextureFormat)>,
    stats: CacheStats,
    window: Option<(i64, i64)>,
    #[cfg(not(target_arch = "wasm32"))]
    reuse_cost: Option<std::time::Duration>,
    #[cfg(not(target_arch = "wasm32"))]
    reads: std::collections::VecDeque<std::time::Duration>,
    #[cfg(not(target_arch = "wasm32"))]
    last_read: Option<i64>,
    /// how long a sampled read takes from its pixels to the end of its GPU work, the least of the last [`READS`] ([`disk::Disk::sample`])
    #[cfg(not(target_arch = "wasm32"))]
    landing: std::time::Duration,
    #[cfg(not(target_arch = "wasm32"))]
    landings: std::collections::VecDeque<std::time::Duration>,
    /// when the frame about to be drawn was begun ([`FrameCache::time_redraw`])
    #[cfg(not(target_arch = "wasm32"))]
    began: Option<std::time::Instant>,
    /// what the last draw of each film frame cost in this edit, at the size in `drawn_at`; None for one with media or pages
    #[cfg(not(target_arch = "wasm32"))]
    draws: std::collections::BTreeMap<i64, Option<std::time::Duration>>,
    #[cfg(not(target_arch = "wasm32"))]
    drawn_at: Option<(u32, u32, wgpu::TextureFormat)>,
    /// A failed eviction proved that every retained frame belongs to this edit and size.
    full: Option<(u32, u32, wgpu::TextureFormat)>,
    /// where kept frames are also written, and read back from ([`FrameCache::keep_on_disk`])
    #[cfg(not(target_arch = "wasm32"))]
    disk: Option<disk::Disk>,
}

/// How many film frames a measured cost speaks for.
#[cfg(not(target_arch = "wasm32"))]
const REFRESH: u64 = 32;

/// How many reads the cost of one is taken from.
#[cfg(not(target_arch = "wasm32"))]
const READS: usize = 8;

/// Takes `cost` in as the latest of the last [`READS`] and answers the middle one, the lower of two.
#[cfg(not(target_arch = "wasm32"))]
fn middle(
    last: &mut std::collections::VecDeque<std::time::Duration>,
    cost: std::time::Duration,
) -> std::time::Duration {
    last.truncate(READS - 1);
    last.push_front(cost);
    let mut sorted: Vec<_> = last.iter().copied().collect();
    sorted.sort();
    sorted[(sorted.len() - 1) / 2]
}

/// Takes `cost` in as the latest of the last [`READS`] and answers the least of them.
#[cfg(not(target_arch = "wasm32"))]
fn least(
    last: &mut std::collections::VecDeque<std::time::Duration>,
    cost: std::time::Duration,
) -> std::time::Duration {
    last.truncate(READS - 1);
    last.push_front(cost);
    last.iter().min().copied().unwrap_or(cost)
}

impl FrameCache {
    pub fn new(ledger: Arc<Ledger>) -> Self {
        Self {
            ledger,
            cost: None,
            measure: MEASURE,
            kept: HashMap::new(),
            spare: None,
            through: None,
            showing: None,
            clock: 0,
            places: HashMap::new(),
            edit: 0,
            past: Vec::new(),
            copies: HashMap::new(),
            stats: CacheStats::default(),
            window: None,
            #[cfg(not(target_arch = "wasm32"))]
            reuse_cost: None,
            #[cfg(not(target_arch = "wasm32"))]
            reads: Default::default(),
            #[cfg(not(target_arch = "wasm32"))]
            last_read: None,
            #[cfg(not(target_arch = "wasm32"))]
            landing: std::time::Duration::ZERO,
            #[cfg(not(target_arch = "wasm32"))]
            landings: Default::default(),
            #[cfg(not(target_arch = "wasm32"))]
            began: None,
            #[cfg(not(target_arch = "wasm32"))]
            draws: Default::default(),
            #[cfg(not(target_arch = "wasm32"))]
            drawn_at: None,
            full: None,
            #[cfg(not(target_arch = "wasm32"))]
            disk: None,
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    /// Writes every frame kept from now on to `store` as well, and reads frames back from it ([`FrameCache::want`]),
    /// named with `stamp`, the host's word for the project's files ([`disk`]). Called again with the same store, it
    /// only takes the new stamp.
    pub fn keep_on_disk(&mut self, store: Arc<dyn disk::Store>, stamp: &str) {
        if self.disk.is_none() {
            let mut disk = disk::Disk::new(store, stamp);
            disk.ledger = self.ledger.clone();
            self.disk = Some(disk);
        } else {
            self.update_stamp(stamp)
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn update_stamp(&mut self, stamp: &str) {
        if self.disk.as_ref().is_some_and(|d| !d.matches(stamp)) {
            self.clear();
            self.disk.as_mut().unwrap().set_stamp(stamp);
        }
    }

    /// A paused host sleeps until read completion or the return of enough room.
    /// Pass None when playback takes over. Retire even nearby paused seeks.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn pause_reads(&mut self, place: Option<u128>, wake: impl Fn() + Send + Sync + 'static) {
        if let Some(d) = &mut self.disk {
            d.pause(place, wake);
        }
    }

    /// Check unknown files on the reader before copying a redraw back.
    /// The host must tend reads and drain deferred writes while idle.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn verify_writes(&mut self) {
        if let Some(d) = &mut self.disk {
            d.verify_writes = true;
        }
    }

    /// Protect the playhead and the frames the host will request next.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn playhead(&mut self, film: i64, last: i64) {
        if let Some((previous, end)) = self.window
            && (film < previous || film > end.saturating_add(1))
            && let Some(d) = &mut self.disk
        {
            self.last_read = None;
            d.cancel();
        }
        if let Some(d) = &mut self.disk {
            d.advance(film, last);
        }
        self.window = Some((film, last));
        self.look();
    }

    /// Tells the disk tier what [`FrameCache::room`] would let go of for a frame read.
    #[cfg(not(target_arch = "wasm32"))]
    fn look(&mut self) {
        let window = self.window;
        if let Some(d) = &mut self.disk {
            d.gives = self
                .kept
                .values()
                .filter(|k| {
                    disk::Disk::takes(k.texture.format())
                        && !window
                            .is_some_and(|(a, b)| k.film.is_some_and(|f| (a..=b).contains(&f)))
                        || self.full.is_none() && k.edit != self.edit
                })
                .map(|k| k.charge.bytes())
                .sum();
        }
    }

    /// Gives back what frames read and not yet shown hold while the ledger is past its budget, for a host that draws
    /// nothing now. A paused view reads them again once there is room.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn give_back_reads(&mut self) {
        let Some(d) = &mut self.disk else {
            return;
        };
        if !self.ledger.over() {
            return;
        }
        for l in d.take_loaded(None) {
            if l.px.is_some() {
                d.stats.yielded += 1;
                d.retry_paused(l);
            }
        }
        d.dispatch();
    }

    /// The frame about to be drawn was begun at `began`: what it costs, the GPU's work included, is measured off the
    /// drawing thread. A draw with media is not: it owes decoder work.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn time_redraw(&mut self, began: std::time::Instant) {
        self.began = Some(began);
    }

    /// What drawing the frame `film` cost at its last draw, or that of the frames nearest to it, fewer than
    /// [`REFRESH`] away: the lower of two, as one delayed draw must not switch a whole window to reading. None when
    /// not known, or when the nearest had media.
    #[cfg(not(target_arch = "wasm32"))]
    fn draw_cost(&self, film: i64) -> Option<std::time::Duration> {
        if let Some(cost) = self.draws.get(&film) {
            return *cost;
        }
        let mut near: Vec<_> = self
            .draws
            .range(film.saturating_sub_unsigned(REFRESH - 1)..film.saturating_add_unsigned(REFRESH))
            .collect();
        near.sort_by_key(|(at, _)| film.abs_diff(**at));
        let cost = (*near.first()?.1)?;
        let second = near.get(1).and_then(|(_, cost)| **cost);
        Some(second.map_or(cost, |second| cost.min(second)))
    }

    /// Whether drawing the frame `film` costs less than reading it back; not when either is not known.
    #[cfg(not(target_arch = "wasm32"))]
    fn cheap(&self, film: i64) -> bool {
        self.draw_cost(film)
            .zip(self.reuse_cost)
            .is_some_and(|(draw, read)| draw < read)
    }

    /// What reading a frame back cost: the middle of the last [`READS`]. A read waits for whatever else the machine
    /// does, and a few slow ones must not turn a heavy film back to being drawn. Nor may the best of eight stand
    /// against one draw: where both cost the same, that had a light film written over and over for nothing.
    #[cfg(not(target_arch = "wasm32"))]
    fn note_reuse(&mut self, cost: std::time::Duration) {
        self.reuse_cost = Some(middle(&mut self.reads, cost));
    }

    /// Whether a frame is worth a file, by where it is in the film: not when it is cheap to draw again.
    #[cfg(not(target_arch = "wasm32"))]
    fn worth_writing(&self, film: Option<i64>) -> bool {
        !film.is_some_and(|film| self.cheap(film))
    }

    /// Takes in what the last frame drawn cost, and has one file read back when none was for [`REFRESH`] frames: the
    /// cost of a read is known before the film first comes round, and follows the disk as it changes.
    #[cfg(not(target_arch = "wasm32"))]
    fn weigh(&mut self, gpu: &Renderer) {
        let Some(d) = &mut self.disk else {
            return;
        };
        if let Some(t) = d.take_timed()
            // a frame that cost less than `cost` is known to be cheap only below what a read costs
            && (t.exact || self.reuse_cost.is_some_and(|reuse| t.cost < reuse))
        {
            self.draws.insert(t.film, Some(t.cost));
        }
        let Some((head, _)) = self
            .window
            .filter(|(head, _)| self.draw_cost(*head).is_some())
        else {
            return;
        };
        if self.last_read.is_some_and(|at| head.abs_diff(at) < REFRESH) {
            return;
        }
        let d = self.disk.as_mut().unwrap();
        let known = self.kept.iter().find_map(|(&key, k)| {
            let t = &k.texture;
            let size = (t.width(), t.height(), t.format());
            d.confirmed(key, size).then_some((key, t))
        });
        if let Some((key, texture)) = known {
            d.sample(gpu, key, self.edit, texture);
        }
    }

    /// Whether a frame ahead is drawn when its turn comes rather than read. Where frames are cheap, one is read all
    /// the same every [`REFRESH`] frames, as the film before any read is known: what a read costs follows the disk.
    /// What a draw costs needs no such look: a film read back that turned cheap loses little by it.
    #[cfg(not(target_arch = "wasm32"))]
    fn prefer_draw(&self, film: i64) -> bool {
        let Some((head, _)) = self.window else {
            return false;
        };
        if self.draw_cost(film).is_none() || (self.reuse_cost.is_some() && !self.cheap(film)) {
            return false;
        }
        if self.last_read.is_none_or(|at| head.abs_diff(at) >= REFRESH) {
            return film != head + 1 || self.disk.as_ref().is_some_and(disk::Disk::prefetching);
        }
        true
    }

    /// Gives a resident frame whose write was put off one more turn, and answers when to come back if nothing else
    /// draws. None with writes still put off: the cache wakes the host ([`FrameCache::pause_reads`]) once one can go.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn maintain(&mut self, gpu: &Renderer) -> Option<std::time::Duration> {
        let d = self.disk.as_mut()?;
        d.settle();
        if d.write_waits() {
            return None;
        }
        let mut put_off = std::mem::take(&mut d.retry);
        put_off.retain(|key| {
            let film = self.kept.get(key).and_then(|k| k.film);
            self.worth_writing(film)
        });
        let d = self.disk.as_mut()?;
        d.retry = put_off;
        while let Some(key) = d.retry.iter().next().copied() {
            let Some(k) = self.kept.get(&key) else {
                d.retry.remove(&key);
                continue;
            };
            d.keep(gpu, key, &k.texture);
            if d.retry.contains(&key) {
                return d.rest(k.texture.width(), k.texture.height());
            }
            break;
        }
        (!d.retry.is_empty()).then_some(disk::WRITE_AGAIN)
    }

    #[cfg(not(target_arch = "wasm32"))]
    /// Asks the disk tier for the frame at `place`, at the view's `size`, unless it is held in memory: it comes in
    /// at a later [`FrameCache::tend`]. A host playing asks for the frames it will show next.
    pub fn want(&mut self, gpu: &Renderer, place: Place, size: (u32, u32, wgpu::TextureFormat)) {
        if self.disk.is_none() || self.holds_place(place) {
            return;
        }
        let key = self.place_key(place);
        if self.prefer_draw(place.film) {
            self.disk.as_mut().unwrap().stats.cheaper_draw += 1;
            return;
        }
        if self.kept.contains_key(&key) {
            return;
        }
        let edit = self.edit;
        let frame = self.cost(size);
        if let Some(d) = &mut self.disk {
            d.ledger = self.ledger.clone();
            d.frame = frame;
            d.want(gpu, key, place, edit, size);
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    /// Whether the disk tier has the frame at `place`, at the view's `size`: None until it has been looked for, by the
    /// reader, which wakes a paused view with its answer. A host that fills frames asks first, so one kept before and
    /// gone from memory since is not drawn again.
    pub fn on_disk(&mut self, place: Place, size: (u32, u32, wgpu::TextureFormat)) -> Option<bool> {
        let key = self.place_key(place);
        let edit = self.edit;
        match &mut self.disk {
            Some(d) if disk::Disk::takes(size.2) => {
                d.ledger = self.ledger.clone();
                d.there(key, edit, size)
            }
            _ => Some(false),
        }
    }

    /// Whether the frames kept are written to disk as well.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn backed(&self) -> bool {
        self.disk.is_some()
    }

    /// Whether a frame kept waits to be written: a host that fills frames lets it go first, or the next one filled
    /// could take its place before the disk has it.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn write_put_off(&self) -> bool {
        self.disk.as_ref().is_some_and(|d| !d.retry.is_empty())
    }

    #[cfg(not(target_arch = "wasm32"))]
    /// Whether frames asked for ([`FrameCache::want`]) are still being read from disk: a host that rests draws again
    /// once they are in, rather than draw (or fill) a frame the disk holds.
    pub fn reading_back(&self) -> bool {
        self.disk.as_ref().is_some_and(|d| d.reading())
    }

    #[cfg(not(target_arch = "wasm32"))]
    /// Takes in the frames read from disk since the last call, where there is room for them and the composition
    /// still stands as it did when they were asked for. A host calls it once a frame, before it shows one.
    pub fn tend(&mut self, gpu: &Renderer) {
        self.look();
        self.weigh(gpu);
        let head = self.window.map(|(head, _)| {
            let held = |k: &Kept| k.film == Some(head) && k.edit == self.edit;
            (head, self.kept.values().any(held))
        });
        let Some(d) = &mut self.disk else {
            return;
        };
        let head = head.filter(|_| d.paused.is_none());
        let loaded = d.take_loaded(head);
        let held = |l: &disk::Loaded| l.reservation.as_ref().map_or(0, Charge::bytes);
        let mut staged = d.read_bytes.load(std::sync::atomic::Ordering::Acquire)
            + loaded.iter().map(held).sum::<u64>();
        for mut l in loaded {
            let credit = staged;
            staged -= held(&l);
            if !l.whole {
                let key = l.key;
                drop(l);
                let worth = self.worth_writing(self.kept.get(&key).and_then(|k| k.film));
                let disk = self.disk.as_mut().unwrap();
                if worth
                    && disk.retry.contains(&key)
                    && let Some(k) = self.kept.get(&key)
                {
                    disk.keep(gpu, key, &k.texture);
                }
                continue;
            };
            let Some((place, px)) = l.place.zip(l.px.take()) else {
                // read to check it, or to know what a read costs ([`FrameCache::weigh`])
                if let Some(landing) = l.landing {
                    // the first is taken twice, so that one slow sample decides nothing there either
                    if !self.reads.is_empty() {
                        self.last_read = self.window.map(|(head, _)| head);
                    }
                    let landing = least(&mut self.landings, landing);
                    self.landing = landing;
                    self.note_reuse(l.latency + landing);
                }
                continue;
            };
            if l.edit != self.edit || self.kept.contains_key(&l.key) {
                continue;
            }
            let upload = std::time::Instant::now();
            let bytes = self.cost(l.size);
            if self
                .window
                .is_some_and(|(first, last)| !(first..=last).contains(&place.film))
            {
                self.disk.as_mut().unwrap().stats.cancelled += 1;
                continue;
            }
            // The read grant already covers decoded pixels and a second copy for upload.
            if self.ledger.over() {
                let d = self.disk.as_mut().unwrap();
                d.stats.yielded += 1;
                d.retry_paused(l);
                continue;
            }
            if !self.room(bytes, l.size, true, credit) {
                // the budget fell, or a frame drawn took the room, while it was read
                let d = self.disk.as_mut().unwrap();
                d.stats.yielded += 1;
                d.retry_paused(l);
                continue;
            }
            let Some(texture) = self.texture(gpu, l.size) else {
                let d = self.disk.as_mut().unwrap();
                d.stats.yielded += 1;
                d.retry_paused(l);
                continue;
            };
            px.copy_to(&gpu.device, &gpu.queue, &texture);
            drop(px);
            drop(l.reservation);
            self.last_read = Some(place.film);
            self.note_reuse(l.latency + upload.elapsed().max(self.landing));
            self.disk.as_mut().unwrap().stats.uploaded += 1;
            let charge = self.ledger.charge_frame(self.cost(l.size));
            self.places.insert(place.at, (place.film, l.key));
            self.kept.insert(
                l.key,
                Kept {
                    texture,
                    film: Some(place.film),
                    uploaded: true,
                    shown: self.clock,
                    edit: self.edit,
                    charge,
                },
            );
        }
        self.look();
        self.disk.as_mut().unwrap().dispatch();
        self.catch_up(gpu);
    }

    /// Playing, writes the frame next to go of those whose write was put off, once the writer has a place free. Left to
    /// the next rest ([`FrameCache::maintain`]), a play longer than memory let go of frames that were nowhere else: 120
    /// of a 60 s film's 1800 were drawn again (#3236, BEAR-PC).
    #[cfg(not(target_arch = "wasm32"))]
    fn catch_up(&mut self, gpu: &Renderer) {
        let Some(d) = &self.disk else {
            return;
        };
        if d.paused.is_some() || d.write_waits() || !d.write_free() {
            return;
        }
        let put_off = d.retry.iter().filter_map(|&key| {
            let k = self.kept.get(&key)?;
            self.worth_writing(k.film)
                .then(|| (self.turn_to_go(k), key))
        });
        let Some((_, key)) = put_off.min() else {
            return;
        };
        let texture = self.kept[&key].texture.clone();
        self.disk.as_mut().unwrap().keep(gpu, key, &texture);
    }

    /// Where a kept frame stands among those to be let go for another, the first the least.
    #[cfg(not(target_arch = "wasm32"))]
    fn turn_to_go(&self, k: &Kept) -> (u8, u64) {
        // The just-passed frame is furthest away on the next loop.
        // Replacing the oldest instead would pull the entire film
        // back from disk even with most of it already resident.
        match (self.window, k.film) {
            (Some((first, _)), Some(f)) if f < first => (0, first.abs_diff(f)),
            (Some((first, _)), Some(f)) => (1, u64::MAX - first.abs_diff(f)),
            _ => (2, k.shown),
        }
    }

    pub fn stats(&self) -> CacheStats {
        CacheStats {
            frames: self.kept.len(),
            bytes: self.kept.values().map(|k| k.charge.bytes()).sum(),
            #[cfg(not(target_arch = "wasm32"))]
            disk: self.disk.as_ref().map_or_else(DiskStats::default, |d| {
                let us = |cost: Option<std::time::Duration>| {
                    cost.map_or(0, |c| u64::try_from(c.as_micros()).unwrap_or(u64::MAX))
                };
                DiskStats {
                    draw_us: us(self.window.and_then(|(head, _)| self.draw_cost(head))),
                    read_us: us(self.reuse_cost),
                    ..d.snapshot()
                }
            }),
            ..self.stats
        }
    }

    /// Lets every frame go: the project's files changed under their keys' stamp.
    pub fn clear(&mut self) {
        self.stats.evicted += self.kept.len() as u64;
        self.full = None;
        self.window = None;
        self.spare = None;
        self.through = None;
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(d) = &mut self.disk {
            self.draws.clear();
            self.last_read = None;
            d.cancel();
            d.retry.clear();
            self.reuse_cost = None;
            self.reads.clear();
        }
        self.kept.clear();
        self.places.clear();
        self.past.clear();
    }

    /// The composition now stands as `edit` names it ([`crate::changed::Fingerprint::identity`]), changed from the
    /// one before in the film frames `changed` answers true for ([`crate::changed::Fingerprint::changed`]): the
    /// places of every other frame carry over, and the places found when the composition last stood so (before an
    /// edit that an undo took back, or a solo turned off again) are found again, with every frame kept under their
    /// keys. The places it had are put by for an undo. Frames not shown in this edit make room for new ones first.
    pub fn set_edit(&mut self, edit: u128, changed: impl Fn(i64) -> bool) {
        if edit == self.edit {
            return;
        }
        self.full = None;
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(d) = &mut self.disk {
            self.draws.clear();
            self.last_read = None;
            d.stands();
            d.cancel();
            d.retry.clear();
        }
        let places = std::mem::take(&mut self.places);
        let mut found = match self.past.iter().position(|(e, _)| *e == edit) {
            Some(i) => self.past.remove(i).1,
            None => HashMap::new(),
        };
        for (&place, &(film, key)) in &places {
            if !changed(film) {
                found.entry(place).or_insert((film, key));
            }
        }
        for (_, key) in found.values() {
            if let Some(kept) = self.kept.get_mut(key) {
                kept.edit = edit;
            }
        }
        if !places.is_empty() {
            self.past.retain(|(e, _)| *e != self.edit);
            self.past.push((self.edit, places));
            if self.past.len() > PAST_EDITS {
                self.past.remove(0);
            }
        }
        self.places = found;
        self.edit = edit;
    }

    /// Draws the frame found at `place` into `target` and answers true, or answers false. A miss here
    /// is not counted: the lookup by its key follows ([`FrameCache::show`]).
    pub fn show_place<'t>(
        &mut self,
        gpu: &mut Renderer,
        place: Place,
        target: impl Into<Target<'t>>,
    ) -> bool {
        let Some(&(_, key)) = self.places.get(&place.at) else {
            return false;
        };
        if self.show(gpu, key, None, target) {
            return true;
        }
        self.places.remove(&place.at);
        false
    }

    /// The key of the frame at `place`, by its place alone: found again there while the composition stands as it does
    /// ([`FrameCache::set_edit`]), never by its content. Hashing a frame of 56,320 stars took 65 ms against 33 ms to
    /// sample it and 46 ms to draw it (BEAR-PC), so the first round of a heavy composition played at less than half its
    /// rate when its frames were hashed.
    pub fn place_key(&self, place: Place) -> u128 {
        let mut h = xxhash_rust::xxh3::Xxh3Default::new();
        h.update(b"place\0");
        h.update(&place.at.to_le_bytes());
        h.update(&self.edit.to_le_bytes());
        h.digest128()
    }

    /// Whether a frame is kept under `key`.
    pub fn holds(&self, key: u128) -> bool {
        self.kept.contains_key(&key)
    }

    /// Whether a frame is found at `place`.
    pub fn holds_place(&self, place: Place) -> bool {
        self.places
            .get(&place.at)
            .is_some_and(|(_, k)| self.kept.contains_key(k))
    }

    /// Whether the frame at `place`, at the view's `size`, comes from the cache once its turn comes: it is held, or on
    /// disk and read before then (a playing host takes in one frame ahead a draw, so most of them are still to come).
    /// None while the reader has yet to say whether the disk has it.
    pub fn comes_kept(&self, place: Place, size: (u32, u32, wgpu::TextureFormat)) -> Option<bool> {
        if self.holds_place(place) {
            return Some(true);
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(d) = &self.disk
            && disk::Disk::takes(size.2)
            && !self.prefer_draw(place.film)
        {
            return d.comes(self.place_key(place), size);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = size;
        Some(false)
    }

    /// Draws the frame kept under `key` into `target` and answers true, remembering it at `place`, or answers false
    /// when none is kept (the caller paints it and hands it to [`FrameCache::draw`]).
    pub fn show<'t>(
        &mut self,
        gpu: &mut Renderer,
        key: u128,
        place: Option<Place>,
        target: impl Into<Target<'t>>,
    ) -> bool {
        let target = target.into();
        let Some(texture) = self.take_up(gpu, key, place, target.drawn()) else {
            return false;
        };
        self.copy(gpu, &texture, target.view);
        true
    }

    /// As [`FrameCache::show_place`] for a view that shows the frame at `place` already, `drawn` its size and format:
    /// what the cache does for a frame shown, with nothing drawn.
    pub fn still_shows(
        &mut self,
        gpu: &mut Renderer,
        place: Place,
        drawn: (u32, u32, wgpu::TextureFormat),
    ) -> bool {
        (self.places.get(&place.at).copied())
            .is_some_and(|(_, key)| self.take_up(gpu, key, None, drawn).is_some())
    }

    /// The frame kept under `key`, shown now.
    fn take_up(
        &mut self,
        gpu: &mut Renderer,
        key: u128,
        place: Option<Place>,
        drawn: (u32, u32, wgpu::TextureFormat),
    ) -> Option<wgpu::Texture> {
        self.clock += 1;
        let fits = |t: &wgpu::Texture| (t.width(), t.height(), t.format()) == drawn;
        let kept = (self.kept.get_mut(&key)).filter(|k| fits(&k.texture))?;
        kept.shown = self.clock;
        kept.edit = self.edit;
        if let Some(place) = place {
            self.places.insert(place.at, (place.film, key));
        }
        #[cfg(not(target_arch = "wasm32"))]
        if kept.uploaded
            && let Some(d) = &mut self.disk
        {
            d.stats.reused += 1;
            kept.uploaded = false;
        }
        let texture = kept.texture.clone();
        #[cfg(not(target_arch = "wasm32"))]
        let film = kept.film;
        self.stats.hits += 1;
        self.showing = Some(drawn);
        // a frame kept while the disk tier had no room for its write is written the next time it is shown
        #[cfg(not(target_arch = "wasm32"))]
        if self.worth_writing(film)
            && let Some(d) = &mut self.disk
        {
            d.keep(gpu, key, &texture);
        }
        Some(texture)
    }

    /// Draws `prims` into `target` through a texture of the cache's, and keeps it under `key` when `whole` (nothing the
    /// frame shows was missing or from an earlier frame when it was painted) and every page it drew was at its time.
    pub fn draw<'t>(
        &mut self,
        gpu: &mut Renderer,
        key: u128,
        place: Option<Place>,
        prims: &Prims,
        whole: bool,
        target: impl Into<Target<'t>>,
    ) {
        self.stats.misses += 1;
        let target = target.into();
        self.showing = Some(target.drawn());
        self.paint(
            gpu,
            key,
            place,
            prims,
            whole,
            target.drawn(),
            Some(target.view),
        );
    }

    /// Draws `prims` into `target` and keeps nothing: the frame shown last, drawn again.
    pub fn draw_again<'t>(
        &mut self,
        gpu: &mut Renderer,
        prims: &Prims,
        target: impl Into<Target<'t>>,
    ) {
        let target = target.into();
        if !target.scaled() {
            self.through = None;
            return gpu.draw(prims, target.view);
        }
        let (width, height, format) = target.drawn();
        let fits = |t: &wgpu::Texture| (t.width(), t.height(), t.format()) == target.drawn();
        let (texture, charge) = match self.through.take() {
            Some(held) if fits(&held.0) => held,
            _ => {
                let Some(texture) = new_texture(gpu, &self.ledger, width, height, format) else {
                    // drawn straight into a view of more pixels, the frame would fill only its corner
                    return gpu.refuse_frame("no room for the frame at the picked resolution");
                };
                let charge = (self.ledger).charge(Class::Now, self.cost(target.drawn()));
                (texture, charge)
            }
        };
        gpu.draw(prims, &texture.create_view(&Default::default()));
        // refused, the texture holds an older frame, or could not be made (as in `paint`)
        if gpu.refused_frame().is_none() {
            self.copy(gpu, &texture, target.view);
            self.through = Some((texture, charge));
        }
    }

    /// Draws `prims` for `place` into a texture of the cache's of `size`, shown nowhere, and keeps it under the
    /// place's key ([`FrameCache::place_key`]) when `whole`: a host filling the frames it will play while it rests.
    /// Whether it was kept: not when not whole or there is no room, nor when the GPU refused it, which only then
    /// [`Renderer::refused_frame`] says.
    pub fn fill(
        &mut self,
        gpu: &mut Renderer,
        place: Place,
        prims: &Prims,
        whole: bool,
        size: (u32, u32, wgpu::TextureFormat),
    ) -> bool {
        let key = self.place_key(place);
        gpu.forget_refusal();
        self.paint(gpu, key, Some(place), prims, whole, size, None)
    }

    /// Paints `prims` through a texture of the cache's of `size` into `view`, if any, keeping it under `key` when
    /// `whole`; whether it was kept.
    #[allow(clippy::too_many_arguments)]
    fn paint(
        &mut self,
        gpu: &mut Renderer,
        key: u128,
        place: Option<Place>,
        prims: &Prims,
        whole: bool,
        (width, height, format): (u32, u32, wgpu::TextureFormat),
        view: Option<&wgpu::TextureView>,
    ) -> bool {
        self.clock += 1;
        let bytes = self.cost((width, height, format));
        #[cfg(not(target_arch = "wasm32"))]
        if (self.drawn_at.replace((width, height, format)))
            .is_some_and(|last| last != (width, height, format))
        {
            self.draws.clear();
        }
        // a frame cheap to draw again takes no other's place: kept where there is room, as without a disk. One with
        // pages is not cheap: a browser drew them first, which is not in what the frame cost here
        #[cfg(not(target_arch = "wasm32"))]
        let worth = !prims.outside.is_empty() || self.worth_writing(place.map(|p| p.film));
        #[cfg(target_arch = "wasm32")]
        let worth = false;
        // Resting, a frame filled ahead takes the place of one outside the playhead's window as well, once memory is
        // full: the disk holds more of the film than memory does. Not once the disk is full of this film too.
        #[cfg(not(target_arch = "wasm32"))]
        let rotate = worth && (view.is_some() || self.disk.as_ref().is_some_and(|d| !d.crowded()));
        #[cfg(target_arch = "wasm32")]
        let rotate = worth;
        // a frame that will not be kept is drawn straight into the view: through a texture of the cache's, every
        // miss of 16 tracks of 4K in real time (one frame in 2,000 kept) cost about 4 ms more (BEAR-PC)
        if !whole || !self.room(bytes, (width, height, format), rotate, 0) {
            if let Some(view) = view {
                let size = (width, height);
                self.draw_again(gpu, prims, Target { view, size });
                #[cfg(not(target_arch = "wasm32"))]
                self.time_drawn(gpu, place, prims);
            }
            return false;
        }
        let Some(texture) = self.texture(gpu, (width, height, format)) else {
            if let Some(view) = view {
                let size = (width, height);
                self.draw_again(gpu, prims, Target { view, size });
            }
            return false;
        };
        let pages_late = gpu.outside_stale + gpu.outside_behind;
        gpu.draw(prims, &texture.create_view(&Default::default()));
        // a frame the GPU could not hold was not drawn (`Renderer::refused_frame`): the texture holds an older one,
        // which is neither shown nor kept; the host says why. Nor is it drawn into again: it may be what could not be made
        if gpu.refused_frame().is_some() {
            return false;
        }
        #[cfg(not(target_arch = "wasm32"))]
        self.time_drawn(gpu, place, prims);
        if let Some(view) = view {
            self.copy(gpu, &texture, view);
        }
        // a page late or behind as it drew: not kept
        if gpu.outside_stale + gpu.outside_behind != pages_late {
            self.spare = Some(texture);
            return false;
        }
        let charge = (self.ledger).charge_frame(self.cost((width, height, format)));
        self.stats.kept += 1;
        if let Some(place) = place {
            self.places.insert(place.at, (place.film, key));
        }
        #[cfg(not(target_arch = "wasm32"))]
        if worth && let Some(d) = &mut self.disk {
            d.keep(gpu, key, &texture);
        }
        self.kept.insert(
            key,
            Kept {
                texture,
                film: place.map(|p| p.film),
                uploaded: false,
                shown: self.clock,
                edit: self.edit,
                charge,
            },
        );
        true
    }

    /// Has the frame just drawn timed, when its host asked for it ([`FrameCache::time_redraw`]).
    #[cfg(not(target_arch = "wasm32"))]
    fn time_drawn(&mut self, gpu: &Renderer, place: Option<Place>, prims: &Prims) {
        if let Some(began) = self.began.take()
            && gpu.refused_frame().is_none()
            && let Some(place) = place
            && let Some(d) = &mut self.disk
        {
            if prims.pictures.is_empty() && prims.outside.is_empty() {
                d.time(gpu, place.film, began);
            } else {
                self.draws.insert(place.film, None);
            }
        }
    }

    /// Gives back, least recently shown first, until the ledger holds no more than the cache fills it to: the clips'
    /// read-ahead comes first, and finds its [`HEADROOM`] again by the next draw. A host calls it once a frame.
    pub fn give_way(&mut self) {
        let limit = self.limit();
        let edit = self.edit;
        // layers no longer drawn are the layer cache's to give back
        let over = |l: &Ledger| l.used_beside_spare() > limit || l.frames() > l.frames_most();
        while over(&self.ledger) && self.ledger.held(Class::Later) > 0 {
            // frames that will not be shown again as they are (another edit's, or another resolution's) first, then the one shown last: a looping play
            // shows next what it showed longest ago, so letting that go first gave back each frame just before it
            // came round again, and the second round of a film found almost none of the first's (BEAR-PC)
            let showing = self.showing;
            let other = |k: &Kept| {
                k.edit != edit
                    || showing.is_some_and(|size| {
                        (k.texture.width(), k.texture.height(), k.texture.format()) != size
                    })
            };
            if !self.evict(other, false) && self.rotate().is_none() && !self.evict(|_| true, true) {
                break;
            }
        }
    }

    /// What a frame of `size` takes on the GPU once it is kept: what the driver said of the last one of its kind, its
    /// pixels until one was made.
    pub fn cost(&self, size: (u32, u32, wgpu::TextureFormat)) -> u64 {
        match self.cost {
            Some((of, bytes)) if of == size => bytes,
            _ => Self::frame_bytes(size),
        }
    }

    fn frame_bytes((width, height, format): (u32, u32, wgpu::TextureFormat)) -> u64 {
        (u64::from(width) * u64::from(height))
            .saturating_mul(u64::from(format.block_copy_size(None).unwrap_or(4)))
    }

    fn limit(&self) -> u64 {
        self.ledger.fills_to()
    }

    /// Makes room for a frame of `bytes` in a view of `size` by letting go of frames that will not be shown again as
    /// they are. A host with disk backing may then rotate frames outside its window.
    /// Read grants already cover the pixels being transferred. Count each once.
    fn room(
        &mut self,
        bytes: u64,
        size: (u32, u32, wgpu::TextureFormat),
        rotate: bool,
        credit: u64,
    ) -> bool {
        let limit = self.limit().saturating_add(credit);
        // layers no longer drawn give way to it: the layer cache lets them go as it next looks
        let ledger = self.ledger.clone();
        let used = || ledger.used_beside_spare();
        let others = used().saturating_sub(self.ledger.held(Class::Later));
        // A 4K write can need more than the gap above the GPU window. Keep
        // room for one copy when possible, within the same account.
        #[cfg(not(target_arch = "wasm32"))]
        let limit = if self.disk.is_some() && credit == 0 && rotate && disk::Disk::takes(size.2) {
            let remaining = self
                .ledger
                .budget()
                .saturating_sub(disk::Disk::write_bytes(size.0, size.1));
            if remaining >= others.saturating_add(bytes) {
                limit.min(remaining)
            } else {
                limit
            }
        } else {
            limit
        };
        // the frames' own limit is held to by itself: readers give back what they hold as this looks
        let most = self.ledger.frames_most();
        if others + bytes > limit || bytes > most {
            return false;
        }
        let edit = self.edit;
        while used() + bytes > limit || ledger.frames() + bytes > most {
            let stale = |k: &Kept| {
                k.edit != edit
                    || (k.texture.width(), k.texture.height(), k.texture.format()) != size
            };
            if self.full == Some(size) || !self.evict(stale, false) {
                if rotate && let Some(texture) = self.rotate() {
                    self.spare = Some(texture);
                    continue;
                }
                self.full = Some(size);
                return false;
            }
        }
        self.full = None;
        true
    }

    /// A texture for a frame to keep: the one the frame it replaces was in, or a new one, 33 MB to clear at 4K. None
    /// when the device has no memory for one: the frame is drawn and not kept.
    fn texture(
        &mut self,
        gpu: &Renderer,
        (width, height, format): (u32, u32, wgpu::TextureFormat),
    ) -> Option<wgpu::Texture> {
        match self.spare.take() {
            Some(t) if t.width() == width && t.height() == height && t.format() == format => {
                Some(t)
            }
            _ => {
                let texture = new_texture(gpu, &self.ledger, width, height, format)?;
                if self
                    .cost
                    .is_none_or(|(of, _)| of != (width, height, format))
                {
                    self.cost = (self.measure)(&gpu.device, &texture)
                        .map(|bytes| ((width, height, format), bytes));
                }
                Some(texture)
            }
        }
    }

    /// Pressure and new arrivals use the same order. Evicting the most
    /// recent upload here would request it again on every playback tick.
    fn rotate(&mut self) -> Option<wgpu::Texture> {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(d) = &self.disk {
            let victim = self
                .kept
                .iter()
                .filter(|(_, k)| {
                    disk::Disk::takes(k.texture.format())
                        && !self
                            .window
                            .is_some_and(|(a, b)| k.film.is_some_and(|f| (a..=b).contains(&f)))
                })
                .min_by_key(|(key, k)| (d.retry.contains(key), self.turn_to_go(k)))
                .map(|(&key, _)| key);
            if let Some(key) = victim {
                let texture = self.kept.get(&key).map(|k| k.texture.clone());
                self.remove(key);
                return texture;
            }
        }
        None
    }

    /// Lets go of the least recently shown frame of those `may` allows, or the most recently shown when `last`;
    /// false when there is none.
    fn evict(&mut self, may: impl Fn(&Kept) -> bool, last: bool) -> bool {
        let candidates = self.kept.iter().filter(|(_, k)| may(k));
        let found = if last {
            candidates.max_by_key(|(_, k)| k.shown)
        } else {
            candidates.min_by_key(|(_, k)| k.shown)
        };
        let Some(&key) = found.map(|(key, _)| key) else {
            return false;
        };
        self.remove(key);
        true
    }

    fn remove(&mut self, key: u128) {
        self.full = None;
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(d) = &mut self.disk {
            d.retry.remove(&key);
        }
        self.kept.remove(&key);
        // Most places are unique during playback. Compact aliases in batches.
        if self.places.len() > self.kept.len().saturating_mul(2) + 1024 {
            self.places.retain(|_, (_, k)| self.kept.contains_key(k));
        }
        self.stats.evicted += 1;
    }

    /// Copies `texture` into `view` (of its format), scaled to the view where it is smaller, and submits it.
    fn copy(&mut self, gpu: &Renderer, texture: &wgpu::Texture, view: &wgpu::TextureView) {
        let device = &gpu.device;
        let v = view.texture();
        let format = v.format();
        let scaled = (texture.width(), texture.height()) != (v.width(), v.height());
        let pipeline = self
            .copies
            .entry((format, scaled))
            .or_insert_with(|| copy_pipeline(device, format, scaled));
        let texture = texture.create_view(&Default::default());
        let mut entries = vec![wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&texture),
        }];
        let smooth = scaled.then(|| {
            device.create_sampler(&wgpu::SamplerDescriptor {
                label: Some("moga frame cache scale"),
                mag_filter: wgpu::FilterMode::Linear,
                min_filter: wgpu::FilterMode::Linear,
                ..Default::default()
            })
        });
        if let Some(smooth) = &smooth {
            entries.push(wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(smooth),
            });
        }
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("moga frame cache copy"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &entries,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("moga frame cache copy"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
        gpu.queue.submit([encoder.finish()]);
    }
}

/// A texture for a kept frame: drawn into, or written from disk, then copied to a view and back to disk.
fn new_texture(
    gpu: &Renderer,
    ledger: &Ledger,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
) -> Option<wgpu::Texture> {
    let texture = wgpu::TextureDescriptor {
        label: Some("moga frame cache"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT
            | wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_SRC
            | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    };
    // a browser answers only later, so there the device's own handler has it
    #[cfg(target_arch = "wasm32")]
    {
        let _ = ledger;
        Some(gpu.device.create_texture(&texture))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let made = crate::gpu::refused_while(&gpu.device, || gpu.device.create_texture(&texture));
        pollster::block_on(made)
            .inspect_err(|e| {
                if e.memory {
                    ledger.refused();
                }
            })
            .ok()
    }
}

/// Texel for texel (`copy_fs`) where a kept frame is the view's size and format, so reading and writing it changes
/// nothing (an sRGB format decodes and encodes the same value). One drawn smaller is spread over the view (`scale_fs`).
const COPY: &str = "
@group(0) @binding(0) var kept: texture_2d<f32>;
@group(0) @binding(1) var smooth_: sampler;

struct Corner {
    @builtin(position) at: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn copy_vs(@builtin(vertex_index) i: u32) -> Corner {
    let xy = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));
    return Corner(vec4<f32>(xy * 2.0 - 1.0, 0.0, 1.0), vec2<f32>(xy.x, 1.0 - xy.y));
}

@fragment
fn copy_fs(@builtin(position) at: vec4<f32>) -> @location(0) vec4<f32> {
    return textureLoad(kept, vec2<i32>(at.xy), 0);
}

@fragment
fn scale_fs(corner: Corner) -> @location(0) vec4<f32> {
    return textureSampleLevel(kept, smooth_, corner.uv, 0.0);
}
";

fn copy_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    scaled: bool,
) -> wgpu::RenderPipeline {
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("moga frame cache copy"),
        source: wgpu::ShaderSource::Wgsl(COPY.into()),
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("moga frame cache copy"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &module,
            entry_point: Some("copy_vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &module,
            entry_point: Some(if scaled { "scale_fs" } else { "copy_fs" }),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

/// Whether the frame last painted drew everything it shows: no picture or clip missing, every clip at its own frame.
/// (Pages are judged as the frame is drawn, [`FrameCache::draw`].)
pub fn painted_whole(painter: &crate::Painter, prims: &Prims) -> bool {
    prims.missing.is_empty()
        && painter.media.as_ref().is_none_or(|m| {
            let t = m.timeliness();
            t.behind == 0 && t.waiting == 0 && m.read_as_told()
        })
}

// the GPU tests need a native device
#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    const SEVEN: Place = Place { at: 7, film: 0 };
    use super::*;
    use crate::gpu::device;
    use crate::protocol::Copy;
    use crate::scene::Frame;
    use serde_json::json;

    include!("frame_cache/pressure.rs");

    pub(super) fn renderer() -> Renderer {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        Renderer::new(device, queue)
    }

    /// A key for `frame` by what it draws.
    fn key_of(frame: &Frame, painter: &mut crate::Painter) -> u128 {
        let key = crate::protocol::frame_key(frame, "", painter, &Default::default()).unwrap();
        xxhash_rust::xxh3::xxh3_128(key.as_bytes())
    }

    fn frame(colour: &str, picture: Option<&str>) -> Frame {
        let mut items =
            vec![json!({"kind":"box","place":{"x":2,"y":2},"w":12,"h":4,"fill":colour})];
        if let Some(src) = picture {
            items.push(json!({"kind":"image","place":{"x":0,"y":0},"w":4,"h":4,"src":src}));
        }
        serde_json::from_value(json!({"width":16,"height":8,"ground":"#203040","items":items}))
            .unwrap()
    }

    /// Draws `frame` through `cache` into a target of its own and reads it back; whether it came from the cache.
    fn through(
        cache: &mut FrameCache,
        gpu: &mut Renderer,
        painter: &mut crate::Painter,
        frame: &Frame,
    ) -> (bool, Vec<u8>) {
        let key = key_of(frame, painter);
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        let hit = cache.show(gpu, key, None, &view);
        if !hit {
            let (prims, _) = painter.paint(frame);
            let whole = painted_whole(painter, &prims);
            cache.draw(gpu, key, None, &prims, whole, &view);
        }
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        let copy = Copy::new(&gpu.device, &mut enc, &[(&target, 4)]);
        gpu.queue.submit([enc.finish()]);
        (
            hit,
            pollster::block_on(copy.take(&gpu.device, &gpu.queue)).unwrap(),
        )
    }

    #[test]
    fn a_texture_that_could_not_be_made_refuses_one_frame_only() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let red = frame("#ff0000", None);
        let (prims, _) = painter.paint(&red);
        let size = (16, 8, wgpu::TextureFormat::Rgba8Unorm);
        // as the Studio's device does: an error outside a frame is logged
        gpu.device.on_uncaptured_error(Arc::new(|_| {}));
        // one with no usage is refused, and still says its size and format
        let scope = gpu.device.push_error_scope(wgpu::ErrorFilter::Validation);
        cache.spare = Some(gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: size.0,
                height: size.1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: size.2,
            usage: wgpu::TextureUsages::empty(),
            view_formats: &[],
            texture_binding_view_dimension: None,
        }));
        assert!(pollster::block_on(scope.pop()).is_some());
        assert!(!cache.fill(&mut gpu, SEVEN, &prims, true, size));
        assert!(gpu.refused_frame().is_some());
        assert!(cache.fill(&mut gpu, SEVEN, &prims, true, size));
        assert_eq!(gpu.refused_frame(), None);
    }

    #[test]
    fn a_frame_drawn_again_comes_from_the_cache_as_it_was_drawn() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let red = frame("#ff0000", None);
        let (hit, painted) = through(&mut cache, &mut gpu, &mut painter, &red);
        assert!(!hit);
        let (hit, again) = through(&mut cache, &mut gpu, &mut painter, &red);
        assert!(hit);
        assert_eq!(painted, again);
        // another frame is not that one
        let (hit, blue) = through(&mut cache, &mut gpu, &mut painter, &frame("#0000ff", None));
        assert!(!hit);
        assert_ne!(blue, painted);
        assert_eq!(cache.stats().frames, 2);
    }

    #[test]
    fn a_frame_drawn_without_what_it_shows_is_not_kept() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        painter.media = Some(crate::media::Media::new(crate::media::native(), "/"));
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let missing = frame("#ff0000", Some("missing.png"));
        through(&mut cache, &mut gpu, &mut painter, &missing);
        let (hit, _) = through(&mut cache, &mut gpu, &mut painter, &missing);
        assert!(!hit);
        assert_eq!(cache.stats().kept, 0);
    }

    #[test]
    fn a_full_cache_keeps_what_it_has_until_an_edit_leaves_it_behind() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        // 16 × 8 × 4 bytes a frame: room for two below the headroom
        let each = 16 * 8 * 4;
        let ledger = Arc::new(Ledger::new(2 * each * HEADROOM / (HEADROOM - 1) + 1));
        let mut cache = FrameCache::new(ledger.clone());
        let [a, b, c] = ["#ff0000", "#00ff00", "#0000ff"].map(|c| frame(c, None));
        through(&mut cache, &mut gpu, &mut painter, &a);
        through(&mut cache, &mut gpu, &mut painter, &b);
        // full: a new frame does not push out one that will come round again
        through(&mut cache, &mut gpu, &mut painter, &c);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        assert!(through(&mut cache, &mut gpu, &mut painter, &b).0);
        assert!(!through(&mut cache, &mut gpu, &mut painter, &c).0);
        // after an edit, a shown again is current; b, not shown since, makes room for c
        cache.set_edit(1, |_| true);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        through(&mut cache, &mut gpu, &mut painter, &c);
        assert!(through(&mut cache, &mut gpu, &mut painter, &c).0);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        assert!(!through(&mut cache, &mut gpu, &mut painter, &b).0);
        assert!(ledger.peak() <= ledger.budget());
        // the clips' read-ahead takes what the cache holds: it gives way, the frame shown last first (a looping play
        // comes to it last)
        let ahead = ledger.charge(Class::Ahead, each);
        cache.give_way();
        assert!(ledger.used() <= cache.limit());
        assert_eq!(cache.stats().frames, 1);
        assert!(through(&mut cache, &mut gpu, &mut painter, &c).0);
        drop((ahead, cache));
        assert_eq!(ledger.used(), 0);
    }

    /// A frame found by its place is drawn with nothing hashed; an edit forgets places, and the frame is found again
    /// by its key.
    #[test]
    fn a_place_finds_its_frame_until_an_edit() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let red = frame("#ff0000", None);
        let key = key_of(&red, &mut painter);
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        assert!(!cache.show_place(&mut gpu, SEVEN, &view));
        assert!(!cache.show(&mut gpu, key, Some(SEVEN), &view));
        let (prims, _) = painter.paint(&red);
        cache.draw(&mut gpu, key, Some(SEVEN), &prims, true, &view);
        assert!(cache.show_place(&mut gpu, SEVEN, &view));
        cache.set_edit(1, |_| true);
        assert!(!cache.show_place(&mut gpu, SEVEN, &view));
        assert!(cache.show(&mut gpu, key, Some(SEVEN), &view));
        assert!(cache.show_place(&mut gpu, SEVEN, &view));
        let s = cache.stats();
        assert_eq!((s.hits, s.misses), (3, 1));
    }

    /// A frame drawn at a lower resolution fills its view, kept or not, and is kept at the pixels it was drawn at.
    #[test]
    fn a_frame_drawn_smaller_fills_its_view() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let ledger = Arc::new(Ledger::new(1 << 20));
        let mut cache = FrameCache::new(ledger.clone());
        // the left half red, the right half blue
        let halves: Frame = serde_json::from_value(json!({
            "width": 4, "height": 2, "ground": "#0000ff",
            "items": [{"kind":"box","place":{"x":1,"y":1},"w":2,"h":2,"fill":"#ff0000"}],
        }))
        .unwrap();
        let (prims, _) = painter.paint(&halves);
        let view = gpu.target(16, 8);
        let seen = view.create_view(&Default::default());
        let small = Target {
            view: &seen,
            size: (4, 2),
        };
        let corners = |gpu: &Renderer| {
            let mut enc = gpu.device.create_command_encoder(&Default::default());
            let copy = Copy::new(&gpu.device, &mut enc, &[(&view, 4)]);
            gpu.queue.submit([enc.finish()]);
            let px = pollster::block_on(copy.take(&gpu.device, &gpu.queue)).unwrap();
            [0, 15, 7 * 16, 8 * 16 - 1].map(|i: usize| [px[4 * i], px[4 * i + 2]])
        };
        let filled = [[255, 0], [0, 255], [255, 0], [0, 255]];
        // not whole, so not kept
        cache.draw(&mut gpu, 1, Some(SEVEN), &prims, false, small);
        assert_eq!(corners(&gpu), filled);
        assert_eq!(cache.stats().frames, 0);
        cache.draw(&mut gpu, 1, Some(SEVEN), &prims, true, small);
        assert_eq!(corners(&gpu), filled);
        assert_eq!(cache.stats().bytes, 4 * 2 * 4);
        clear(&gpu, &seen);
        assert!(cache.show_place(&mut gpu, SEVEN, small));
        assert_eq!(corners(&gpu), filled);
        // the view at its own pixels does not take it for its frame
        assert!(!cache.show(&mut gpu, 1, None, &seen));
        drop(cache);
        assert_eq!(ledger.used(), 0);
    }

    /// When room is short, a frame kept at another resolution goes before one kept at the resolution shown.
    #[test]
    fn another_resolution_gives_way_first() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let ledger = Arc::new(Ledger::new(4096));
        let mut cache = FrameCache::new(ledger.clone());
        let (prims, _) = painter.paint(&frame("#ff0000", None));
        let view = gpu.target(16, 8);
        let view = view.create_view(&Default::default());
        let small = Target {
            view: &view,
            size: (8, 4),
        };
        let film = |film| Place {
            at: film as u64,
            film,
        };
        cache.draw(&mut gpu, 1, Some(film(1)), &prims, true, &view);
        cache.draw(&mut gpu, 2, Some(film(2)), &prims, true, small);
        cache.draw(&mut gpu, 3, Some(film(3)), &prims, true, &view);
        let pressure = ledger.charge(Class::Now, 4096 - 4096 / HEADROOM - 1024);
        cache.give_way();
        assert_eq!([1, 2, 3].map(|key| cache.holds(key)), [true, false, true]);
        drop(pressure);
    }

    fn clear(gpu: &Renderer, view: &wgpu::TextureView) {
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        gpu.queue.submit([enc.finish()]);
    }

    /// An edit that changed other film frames carries this one's place over: it is found with nothing hashed.
    #[test]
    fn an_edit_carries_the_places_it_did_not_change() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        let other = Place { at: 8, film: 3 };
        cache.set_edit(10, |_| true);
        let (prims, _) = painter.paint(&frame("#ff0000", None));
        cache.draw(
            &mut gpu,
            cache.place_key(SEVEN),
            Some(SEVEN),
            &prims,
            true,
            &view,
        );
        cache.draw(
            &mut gpu,
            cache.place_key(other),
            Some(other),
            &prims,
            true,
            &view,
        );
        // frame 3 changed, frame 0 did not
        cache.set_edit(11, |film| film == 3);
        assert!(cache.show_place(&mut gpu, SEVEN, &view));
        assert!(!cache.show_place(&mut gpu, other, &view));
        // an undo finds both again
        cache.set_edit(10, |film| film == 3);
        assert!(cache.show_place(&mut gpu, other, &view));
    }

    /// An undo (or solo turned off again) brings back an edit seen before: its places find their frames again, with
    /// nothing hashed, while the edit between found none of them.
    #[test]
    fn an_undo_finds_its_places_again() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        cache.set_edit(10, |_| true);
        let (prims, _) = painter.paint(&frame("#ff0000", None));
        cache.draw(
            &mut gpu,
            cache.place_key(SEVEN),
            Some(SEVEN),
            &prims,
            true,
            &view,
        );
        let before = cache.place_key(SEVEN);
        cache.set_edit(11, |_| true);
        assert!(!cache.show_place(&mut gpu, SEVEN, &view));
        assert_ne!(cache.place_key(SEVEN), before);
        let (prims, _) = painter.paint(&frame("#0000ff", None));
        cache.draw(
            &mut gpu,
            cache.place_key(SEVEN),
            Some(SEVEN),
            &prims,
            true,
            &view,
        );
        cache.set_edit(10, |_| true);
        assert_eq!(cache.place_key(SEVEN), before);
        assert!(cache.show_place(&mut gpu, SEVEN, &view));
        cache.set_edit(11, |_| true);
        assert!(cache.show_place(&mut gpu, SEVEN, &view));
        assert_eq!(cache.stats().hits, 2);
    }

    /// Draws `frame` at `place` through `cache` as a host playing does (kept by its place, taken in from disk first),
    /// and reads it back; whether it came from the cache.
    fn at_place(
        cache: &mut FrameCache,
        gpu: &mut Renderer,
        painter: &mut crate::Painter,
        frame: &Frame,
        place: Place,
    ) -> (bool, Vec<u8>) {
        cache.tend(gpu);
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        let hit = cache.show_place(gpu, place, &view);
        if !hit {
            let (prims, _) = painter.paint(frame);
            let whole = painted_whole(painter, &prims);
            let key = cache.place_key(place);
            cache.draw(gpu, key, Some(place), &prims, whole, &view);
        }
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        let copy = Copy::new(&gpu.device, &mut enc, &[(&target, 4)]);
        gpu.queue.submit([enc.finish()]);
        (
            hit,
            pollster::block_on(copy.take(&gpu.device, &gpu.queue)).unwrap(),
        )
    }

    /// Asks for the frame at `place` from disk and waits until the read is back.
    fn read_back(
        cache: &mut FrameCache,
        gpu: &Renderer,
        place: Place,
        format: wgpu::TextureFormat,
    ) {
        let before = cache.stats().disk;
        cache.want(gpu, place, (16, 8, format));
        for _ in 0..500 {
            cache.tend(gpu);
            let now = cache.stats().disk;
            if now.read + now.missed > before.read + before.missed {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        panic!("no read came back");
    }

    #[derive(Default)]
    pub(super) struct TestStore(std::sync::Mutex<std::collections::HashMap<String, Vec<u8>>>);

    impl disk::Store for TestStore {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.0.lock().unwrap().get(name).cloned()
        }

        fn put(&self, name: &str, bytes: &[u8]) -> bool {
            self.0
                .lock()
                .unwrap()
                .insert(name.to_owned(), bytes.to_vec());
            true
        }
    }

    fn with_disk(store: &Arc<TestStore>) -> FrameCache {
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        cache.keep_on_disk(store.clone(), "stamp-a");
        cache.set_edit(5, |_| true);
        cache
    }

    #[test]
    fn a_full_cache_stops_rereading_the_tail_until_it_can_fit() {
        let store = Arc::new(TestStore::default());
        let mut gpu = renderer();
        let format = gpu.target(16, 8).format();
        let mut painter = crate::Painter::new(false);
        let red = frame("#ff0000", None);
        let tail = Place {
            at: 1799,
            film: 1799,
        };
        let near = Place {
            at: 1798,
            film: 1798,
        };
        let mut writer = with_disk(&store);
        let (_, pixels) = at_place(&mut writer, &mut gpu, &mut painter, &red, tail);
        assert!(writer.disk.as_mut().unwrap().wait_for_write());
        drop(writer);
        let each = 16 * 8 * 4;
        // The former two-frame budget cannot hold a staging grant. Decline
        // before reading, then try again as soon as the account has room.
        let budget = 2 * each * HEADROOM / (HEADROOM - 1) + 1;
        for change in ["budget", "other user", "edit", "clear", "evict", "size"] {
            let mut cache = with_disk(&store);
            let ledger = cache.ledger.clone();
            ledger.set_budget(budget);
            let other = ledger.charge(Class::Ahead, each);
            at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
            for p in [near, tail, near, tail] {
                cache.want(&gpu, p, (16, 8, format));
                assert!(!cache.reading_back(), "{change}: frame {}", p.film);
            }
            assert!(cache.holds_place(SEVEN));
            assert!(!cache.holds_place(tail));
            assert_eq!(cache.stats().disk.read, 0);
            assert_eq!(cache.stats().disk.yielded, 4);
            if change == "budget" {
                ledger.set_budget(16 * budget)
            } else {
                if change == "evict" {
                    let _more = ledger.charge(Class::Ahead, each);
                    cache.give_way();
                    assert!(!cache.holds_place(SEVEN));
                }
                drop(other);
                ledger.set_budget(8 * budget);
            }
            match change {
                "edit" => {
                    cache.set_edit(6, |_| true);
                    read_back(&mut cache, &gpu, tail, format);
                    assert_eq!(cache.stats().disk.missed, 1);
                    cache.set_edit(5, |_| true);
                }
                "clear" => cache.clear(),
                "size" => {
                    cache.want(&gpu, near, (8, 8, format));
                    assert!(cache.reading_back());
                    cache.clear();
                }
                _ => {}
            }
            read_back(&mut cache, &gpu, tail, format);
            assert_eq!(
                at_place(&mut cache, &mut gpu, &mut painter, &red, tail),
                (true, pixels.clone()),
                "{change}"
            );
            drop(cache);
            assert_eq!(ledger.held(Class::Later), 0);
        }
    }

    #[test]
    fn a_read_under_an_older_stamp_is_not_shown() {
        let store = Arc::new(TestStore::default());
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let red = frame("#ff0000", None);
        at_place(&mut with_disk(&store), &mut gpu, &mut painter, &red, SEVEN);
        assert_eq!(store.0.lock().unwrap().len(), 1);
        let mut cache = with_disk(&store);
        cache.want(&gpu, SEVEN, (16, 8, gpu.target(16, 8).format()));
        assert!(cache.reading_back());
        cache.clear();
        cache.keep_on_disk(store, "stamp-b");
        let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while cache.reading_back() {
            assert!(std::time::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(2));
            cache.tend(&gpu);
        }
        assert!(!cache.holds_place(SEVEN));
        assert_eq!(cache.stats().disk.read, 0);
    }

    #[test]
    fn a_frame_written_since_it_was_missing_is_read_back() {
        let store = Arc::new(TestStore::default());
        let mut cache = with_disk(&store);
        let mut gpu = renderer();
        let format = gpu.target(16, 8).format();
        let mut painter = crate::Painter::new(false);
        let red = frame("#ff0000", None);
        read_back(&mut cache, &gpu, SEVEN, format);
        assert_eq!(cache.stats().disk.missed, 1);
        let (_, drawn) = at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
        cache.clear();
        read_back(&mut cache, &gpu, SEVEN, format);
        assert_eq!(
            at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN),
            (true, drawn)
        );
    }

    /// A host filling frames asks the disk first, and a frame it has is not drawn again; one it lacks is.
    #[test]
    fn a_frame_to_fill_is_looked_for_on_disk_once() {
        let store = Arc::new(TestStore::default());
        let mut gpu = renderer();
        let format = gpu.target(16, 8).format();
        let size = (16, 8, format);
        let mut painter = crate::Painter::new(false);
        let red = frame("#ff0000", None);
        at_place(&mut with_disk(&store), &mut gpu, &mut painter, &red, SEVEN);
        let eight = Place { at: 8, film: 8 };
        // the project opened again: neither is in memory
        let mut cache = with_disk(&store);
        let find = |cache: &mut FrameCache, gpu: &Renderer, place| {
            for _ in 0..500 {
                if let Some(there) = cache.on_disk(place, size) {
                    return there;
                }
                std::thread::sleep(std::time::Duration::from_millis(2));
                cache.tend(gpu);
            }
            panic!("no answer from the disk");
        };
        assert!(find(&mut cache, &gpu, SEVEN));
        assert!(!find(&mut cache, &gpu, eight));
        let looks = |cache: &FrameCache| {
            let disk = cache.stats().disk;
            (disk.verified, disk.missed)
        };
        assert_eq!(looks(&cache), (1, 1));
        assert_eq!(cache.on_disk(SEVEN, size), Some(true));
        assert_eq!(cache.on_disk(eight, size), Some(false));
        assert!(!cache.reading_back());
        // looked at, not taken into memory: it is still read to be shown
        assert!(!cache.holds_place(SEVEN));
        read_back(&mut cache, &gpu, SEVEN, format);
        assert!(cache.holds_place(SEVEN));
        // the one it lacked is drawn, and counts from then on, on its way there or arrived
        at_place(&mut cache, &mut gpu, &mut painter, &red, eight);
        cache.clear();
        assert_eq!(cache.on_disk(eight, size), Some(true));
        assert_eq!(looks(&cache), (1, 1));
        // of other files, nothing is known
        cache.keep_on_disk(store, "stamp-b");
        assert!(!find(&mut cache, &gpu, SEVEN));
    }

    #[test]
    fn a_pruned_frame_is_written_again() {
        let store = Arc::new(TestStore::default());
        let mut cache = with_disk(&store);
        let mut gpu = renderer();
        let format = gpu.target(16, 8).format();
        let mut painter = crate::Painter::new(false);
        let red = frame("#ff0000", None);
        at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
        let original = std::mem::take(&mut *store.0.lock().unwrap());
        assert_eq!(original.len(), 1);
        cache.clear();
        read_back(&mut cache, &gpu, SEVEN, format);
        assert_eq!(cache.stats().disk.missed, 1);
        assert!(!at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN).0);
        drop(cache);
        assert_eq!(*store.0.lock().unwrap(), original);
    }

    /// A frame kept is written to disk and, in a cache made again (the project closed and opened), read back and
    /// shown as it was drawn; under another stamp (a clip replaced), or damaged, it is a miss.
    #[test]
    fn a_frame_kept_on_disk_is_shown_again_after_a_reopen() {
        let dir = std::env::temp_dir().join(format!("moga-frame-disk-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let store: Arc<dyn disk::Store> = Arc::new(disk::Folder::new(&dir, 1 << 30));
        let mut gpu = renderer();
        let format = gpu.target(16, 8).format();
        let mut painter = crate::Painter::new(false);
        let red = frame("#ff0000", None);
        let drawn = {
            let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
            cache.keep_on_disk(store.clone(), "stamp-a");
            cache.set_edit(5, |_| true);
            let (hit, drawn) = at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
            assert!(!hit);
            drawn
            // dropped: what was on its way is written
        };
        let files: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().collect();
        assert_eq!(files.len(), 1, "{files:?}");
        let reopen = |stamp: &str| {
            let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
            cache.keep_on_disk(store.clone(), stamp);
            cache.set_edit(5, |_| true);
            cache
        };
        let mut cache = reopen("stamp-a");
        read_back(&mut cache, &gpu, SEVEN, format);
        assert_eq!(cache.stats().disk.read, 1);
        let (hit, shown) = at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
        assert!(hit);
        assert_eq!(shown, drawn);
        // shown from what was read, it is not written again
        // (std::fs::metadata, not DirEntry::metadata: on Windows that is the time when the folder was listed)
        let stamp =
            |f: &std::fs::DirEntry| std::fs::metadata(f.path()).unwrap().modified().unwrap();
        let before = stamp(&files[0]);
        std::thread::sleep(std::time::Duration::from_millis(20));
        assert!(at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN).0);
        assert_eq!(stamp(&files[0]), before);
        // nor when the project's files change and change back: the same stamp names the same file
        cache.keep_on_disk(store.clone(), "stamp-b");
        cache.keep_on_disk(store.clone(), "stamp-a");
        assert!(!cache.holds_place(SEVEN));
        read_back(&mut cache, &gpu, SEVEN, format);
        let before = stamp(&files[0]);
        assert!(at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN).0);
        assert_eq!(cache.stats().disk.written, 0);
        drop(cache);
        let now: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().collect();
        assert_eq!(now.len(), 1, "{now:?}");
        assert_eq!(stamp(&now[0]), before);
        // the project's files changed: the frame is not found
        let mut cache = reopen("stamp-b");
        read_back(&mut cache, &gpu, SEVEN, format);
        assert_eq!(cache.stats().disk.missed, 1);
        assert!(!at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN).0);
        // a damaged file is a miss
        let file = files[0].path();
        let mut bytes = std::fs::read(&file).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 0xff;
        std::fs::write(&file, bytes).unwrap();
        let mut cache = reopen("stamp-a");
        read_back(&mut cache, &gpu, SEVEN, format);
        assert_eq!(cache.stats().disk.missed, 1);
        assert!(!at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN).0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A frame filled while the preview rests is drawn nowhere and found at its place as if it had been played.
    #[test]
    fn a_frame_filled_is_found_at_its_place() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let red = frame("#ff0000", None);
        let format = gpu.target(16, 8).format();
        let (prims, _) = painter.paint(&red);
        assert!(cache.fill(&mut gpu, SEVEN, &prims, true, (16, 8, format)));
        let (hit, filled) = at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
        assert!(hit);
        let mut fresh = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        assert_eq!(
            at_place(&mut fresh, &mut gpu, &mut painter, &red, SEVEN).1,
            filled
        );
        // a frame not drawn whole is not kept
        assert!(!cache.fill(
            &mut gpu,
            Place { at: 8, film: 1 },
            &prims,
            false,
            (16, 8, format)
        ));
    }

    /// Past its budget a folder lets go of the frames used longest ago, down to four fifths of it.
    #[test]
    fn a_folder_past_its_budget_lets_the_frames_used_longest_ago_go() {
        use disk::Store;
        let dir = std::env::temp_dir().join(format!("moga-frame-folder-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let folder = disk::Folder::new(&dir, 3000);
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        for (i, name) in ["a", "b", "c"].iter().enumerate() {
            folder.put(&format!("{name}.rgba.z"), &[0; 900]);
            let f = std::fs::File::options()
                .write(true)
                .open(dir.join(format!("{name}.rgba.z")))
                .unwrap();
            f.set_modified(old + std::time::Duration::from_secs(i as u64))
                .unwrap();
        }
        // a, read now, is used last
        assert!(folder.get("a.rgba.z").is_some());
        folder.put("d.rgba.z", &[0; 900]);
        let mut left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["a.rgba.z", "d.rgba.z"]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// A key by content covers all a frame draws: two frames get the same key exactly when their whole description is the
/// same. The fixtures draw every kind of item, the stdlib's shapes (`Item::Geometry`, built in Rust) included.
#[cfg(test)]
mod key_tests {
    use crate::protocol::frame_key;

    #[test]
    fn frames_share_a_key_exactly_when_they_draw_the_same() {
        let sources = [
            include_str!("../fixture/source/field.tsx"),
            include_str!("../fixture/source/cards.tsx"),
            include_str!("../fixture/source/layers.tsx"),
            include_str!("../fixture/source/paths.tsx"),
            include_str!("../fixture/source/text-on-path.tsx"),
            include_str!("../fixture/source/blur.tsx"),
            include_str!("../fixture/source/motion-path.tsx"),
            include_str!("../fixture/source/particles.tsx"),
        ];
        let mut painter = crate::Painter::new(false);
        let mut by_key = std::collections::HashMap::new();
        let mut geometry = 0;
        for source in sources {
            let comp = crate::format::compile(source).comp.unwrap();
            for k in 0..8 {
                let frame = comp.frame(k as f64 * 0.37);
                let text = format!("{frame:?}");
                geometry += text.matches("Geometry {").count();
                let key = frame_key(&frame, "", &mut painter, &Default::default())
                    .expect("every item keys");
                let same = by_key.entry(key).or_insert_with(|| text.clone());
                assert!(*same == text, "two different frames share a key");
            }
        }
        assert!(geometry > 0, "the fixtures draw no stdlib shape");
        let texts: std::collections::HashSet<_> = by_key.values().collect();
        assert_eq!(texts.len(), by_key.len(), "one frame got two keys");
    }
}
