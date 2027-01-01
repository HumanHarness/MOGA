//! The frame cache's disk tier (docs/decisions/media.md#frame-cache, #2095): every frame the cache keeps is also
//! written to a [`Store`] as MOG2 ([`crate::baked`]), and a frame a host will show soon is read back from there into
//! the cache, so a stretch played once plays at the film's rate after the project is closed and opened again.
//!
//! A frame is named by its key in the cache, the host's stamp for the project's files (a clip or picture replaced
//! under the same name names new frames, so a stale one is never shown) and the texture's size and format. Its file
//! carries a checksum: a damaged one is a miss. Copies back from the GPU, encoding and writing are on a thread of
//! their own, at most [`IN_FLIGHT`] frames at once: a frame kept while that many are on their way is kept in memory
//! only, so writing never holds up the drawing thread or grows without bound, and is written the next time it is
//! shown or at rest. The reader holds at most three grants, including decoded frames awaiting upload.

use crate::memory::{Charge, Class, Ledger, RoomWake};
type Wake = Arc<dyn Fn() + Send + Sync>;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

pub use super::DiskStats;
use super::Place;

/// Where frames are kept on disk, by name (`<32 hex digits>.rgba.z`). The Studio's stage keeps them through the
/// project's server, in `out/baked/engine/` within the preview's bake budget (`ops/engine-baked.ts`); [`Folder`]
/// keeps them in a folder of its own.
pub trait Store: Send + Sync {
    /// The bytes kept as `name`, if any; a read counts as a use, so the frame is among the last to go.
    fn get(&self, name: &str) -> Option<Vec<u8>>;
    fn limited(&self, name: &str, max: u64) -> Option<Vec<u8>> {
        self.get(name).filter(|b| b.len() as u64 <= max)
    }
    /// Keeps `bytes` as `name`, returning true only on a successful write.
    fn put(&self, name: &str, bytes: &[u8]) -> bool;
    /// When the frame it let go of for room that was used last had been used: a store full of frames of now is not
    /// worth filling further ([`Disk::crowded`]).
    fn let_go(&self) -> Option<SystemTime> {
        None
    }
    /// The film whose frames are kept has stood as it does since `when`: a store that is full lets go of frames used
    /// before then first, and takes no frame in place of one of this film it just used.
    fn stands(&self, _when: SystemTime) {}
}

/// Frames kept in a folder, at most `budget` bytes of them: past it the frames used longest ago go, down to four
/// fifths of it, as the other caches of `out/baked/` do.
pub struct Folder {
    dir: PathBuf,
    budget: u64,
    /// the bytes the folder holds, counted at the first write
    bytes: Mutex<Option<u64>>,
    let_go: Mutex<Option<SystemTime>>,
}

impl Folder {
    pub fn new(dir: impl Into<PathBuf>, budget: u64) -> Self {
        Self {
            dir: dir.into(),
            budget,
            bytes: Mutex::new(None),
            let_go: Mutex::new(None),
        }
    }
}

impl Store for Folder {
    fn get(&self, name: &str) -> Option<Vec<u8>> {
        self.limited(name, self.budget)
    }
    fn limited(&self, name: &str, max: u64) -> Option<Vec<u8>> {
        use std::io::Read;
        let path = self.dir.join(name);
        let file = std::fs::File::open(&path).ok()?;
        let size = file.metadata().ok()?.len();
        if size > max {
            return None;
        }
        let mut bytes = vec![0; usize::try_from(size).ok()?];
        file.take(size).read_exact(&mut bytes).ok()?;
        if let Ok(f) = std::fs::File::options().write(true).open(&path) {
            let _ = f.set_modified(SystemTime::now());
        }
        Some(bytes)
    }

    fn put(&self, name: &str, bytes: &[u8]) -> bool {
        use crate::outside::cache::{LOW_WATER, folder_bytes, prune};
        if bytes.len() as u64 > self.budget || std::fs::create_dir_all(&self.dir).is_err() {
            return false;
        }
        if !crate::disk_room::leaves_room(&self.dir, bytes.len() as u64) {
            return false;
        }
        // counted before the first write, so it is not counted twice
        let mut held = self.bytes.lock().expect("folder bytes");
        let total = held.get_or_insert_with(|| folder_bytes(&self.dir));
        let path = self.dir.join(name);
        let part = self.dir.join(format!("{name}.{}.part", std::process::id()));
        let previous = path.metadata().map_or(0, |m| m.len());
        if std::fs::write(&part, bytes).is_err() || std::fs::rename(&part, &path).is_err() {
            let _ = std::fs::remove_file(&part);
            return false;
        }
        *total = total.saturating_sub(previous) + bytes.len() as u64;
        if *total > self.budget {
            let (left, newest) = prune(&self.dir, (self.budget as f64 * LOW_WATER) as u64);
            *total = left;
            let mut let_go = self.let_go.lock().expect("folder let go");
            *let_go = newest.max(*let_go);
            return path.is_file();
        }
        true
    }

    fn let_go(&self) -> Option<SystemTime> {
        *self.let_go.lock().expect("folder let go")
    }
}

/// Frames copied back from the GPU or queued to be written, at most: each holds a frame's pixels (33 MB at 4K).
pub const IN_FLIGHT: usize = 3;

/// How often room coming back wakes a paused view for a write that then still finds none: past it the write is tried
/// every [`WRITE_LATER`]. A draw's own memory, given back as it ends, would otherwise wake the view for good.
const WRITE_TRIES: usize = 8;
const WRITE_LATER: Duration = Duration::from_secs(5);
/// When a host that nothing wakes tries a write again.
pub(super) const WRITE_AGAIN: Duration = Duration::from_millis(30);

/// The names [`Disk`] remembers as on disk at most (about 3 MB of them): far more frames than a bake budget holds.
const WRITTEN_MOST: usize = 1 << 16;

/// The file a preview's frame kept under `key` is written to, for the project's files as `stamp` names them, at the
/// texture's size and format. It says the frame is a preview's: an export that reads kept frames one day must find only
/// its own (docs/decisions/frame-supply.md#quality).
pub fn name(
    key: u128,
    stamp: &str,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
) -> String {
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    h.update(b"moga-frame-disk-2\0preview\0");
    h.update(env!("CARGO_PKG_VERSION").as_bytes());
    h.update(&[0]);
    h.update(&key.to_le_bytes());
    h.update(stamp.as_bytes());
    h.update(&[0]);
    h.update(&width.to_le_bytes());
    h.update(&height.to_le_bytes());
    h.update(format!("{format:?}").as_bytes());
    format!("{:032x}.rgba.z", h.digest128())
}

/// A frame being copied back from the GPU, to be written once the copy is done.
struct Write {
    reservation: Option<Charge>,
    generation: usize,
    device: wgpu::Device,
    queue: wgpu::Queue,
    /// the command buffers the system had stopped when all that is kept was last let go of ([`crate::gpu::stopped`])
    stopped: u64,
    buffer: wgpu::Buffer,
    done: Receiver<bool>,
    submitted: Option<wgpu::SubmissionIndex>,
    name: String,
    width: u32,
    height: u32,
}

/// What the writer thread is asked for, in turn.
enum Job {
    Write(Write),
    Time(Drawn),
}

/// A frame just drawn, whose GPU work is to be timed.
struct Drawn {
    epoch: usize,
    film: i64,
    /// when the drawing thread began it
    began: Instant,
    device: wgpu::Device,
    submitted: Option<wgpu::SubmissionIndex>,
}

/// What drawing a frame cost, the GPU's work included ([`Disk::take_timed`]).
pub(crate) struct Timed {
    epoch: usize,
    pub film: i64,
    pub cost: Duration,
    /// false when the GPU was done before the writer looked: the frame cost `cost` at most
    pub exact: bool,
}

/// Waits for the GPU to finish a frame drawn. None when it does not in the time a readback gets, or its device is lost.
fn time(d: &Drawn) -> Option<Timed> {
    let wait = |timeout| {
        crate::gpu::poll(
            &d.device,
            wgpu::PollType::Wait {
                submission_index: d.submitted.clone(),
                timeout: Some(timeout),
            },
        )
    };
    let done = wait(Duration::ZERO).is_ok();
    if !done {
        wait(Duration::from_secs(5)).ok()?;
    }
    Some(Timed {
        epoch: d.epoch,
        film: d.film,
        cost: d.began.elapsed(),
        exact: !done,
    })
}

/// A frame to read: its key, where it shows, the composition it was asked in, its file, and its size.
struct Read {
    epoch: usize,
    key: u128,
    /// the file was written whole under this name, as far as this cache knows when asking: missing, it was pruned
    kept: bool,
    place: Option<Place>,
    edit: u128,
    name: String,
    size: (u32, u32, wgpu::TextureFormat),
    /// what its pixels are readied for the GPU on; None to check the file only
    device: Option<wgpu::Device>,
    sample: Option<Sample>,
}

/// Where a frame read for its cost alone goes ([`Disk::sample`]): the texture it is kept in, which holds the same
/// pixels already.
struct Sample {
    queue: wgpu::Queue,
    texture: wgpu::Texture,
}

impl Sample {
    /// Copies `px` in and waits for the GPU, as showing the frame would. How long it took, None when the GPU hangs or
    /// its device is lost.
    /// The GPU ends what it was given before first: a heavy frame being drawn is no part of what a read costs.
    fn land(&self, device: &wgpu::Device, px: &Pixels) -> Option<Duration> {
        let finish = || {
            crate::gpu::wait(
                device,
                &self.queue,
                wgpu::PollType::Wait {
                    submission_index: self.queue.submit([]),
                    timeout: Some(Duration::from_secs(5)),
                },
            )
            .ok()
        };
        finish()?;
        let start = Instant::now();
        px.copy_to(device, &self.queue, &self.texture);
        finish()?;
        Some(start.elapsed())
    }
}

/// A frame's pixels in memory the GPU reads, filled on the reader's thread: 33 MB at 4K, which took the drawing
/// thread 5 ms of a frame's time.
pub(crate) struct Pixels {
    buffer: wgpu::Buffer,
    padded: u32,
}

impl Pixels {
    fn new(device: &wgpu::Device, px: &[u8], width: u32, height: u32) -> Option<Self> {
        let row = width as usize * 4;
        let padded = (width * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga frame cache from disk"),
            size: u64::from(padded) * u64::from(height),
            usage: wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: true,
        });
        {
            let mut to = buffer.slice(..).get_mapped_range_mut().ok()?;
            for (y, line) in px.chunks_exact(row).enumerate() {
                let at = y * padded as usize;
                to.slice(at..at + row).copy_from_slice(line);
            }
        }
        buffer.unmap();
        Some(Self { buffer, padded })
    }

    /// Has the GPU copy them into `texture`, of the frame's own size.
    pub fn copy_to(&self, device: &wgpu::Device, queue: &wgpu::Queue, texture: &wgpu::Texture) {
        let mut enc = device.create_command_encoder(&Default::default());
        enc.copy_buffer_to_texture(
            wgpu::TexelCopyBufferInfo {
                buffer: &self.buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.padded),
                    rows_per_image: None,
                },
            },
            texture.as_image_copy(),
            texture.size(),
        );
        queue.submit([enc.finish()]);
    }
}

/// A frame read: what was asked, and its pixels when the store had it whole.
pub(crate) struct Loaded {
    /// what it was granted, until it is uploaded; none left when it has no pixels to show
    pub reservation: Option<Charge>,
    /// from the file to its pixels
    pub latency: Duration,
    /// what the upload and its GPU work took after that: for a sample only
    pub landing: Option<Duration>,
    epoch: usize,
    pub key: u128,
    /// see [`Read::kept`]
    kept: bool,
    /// the file it was read from
    name: String,
    pub place: Option<Place>,
    pub edit: u128,
    pub size: (u32, u32, wgpu::TextureFormat),
    /// whether the store had the frame whole
    pub whole: bool,
    /// see [`Read::device`]
    device: Option<wgpu::Device>,
    /// its pixels, when it is to be shown
    pub px: Option<Pixels>,
}

pub(crate) struct Disk {
    stamp: String,
    writes: Sender<Job>,
    timed: Receiver<Option<Timed>>,
    /// a frame drawn is on its way to be timed ([`Disk::time`])
    timing: bool,
    reads: Sender<(Read, Charge)>,
    queue: VecDeque<Read>,
    pub paused: Option<u128>,
    notify: Arc<Mutex<Option<Wake>>>,
    waiting: Option<Arc<RoomWake>>,
    /// the wait of a deferred write for room, while paused ([`Disk::rest`])
    write_room: Option<Arc<RoomWake>>,
    /// waits a paused view spent on one deferred write, at most [`WRITE_TRIES`]
    write_tries: usize,
    /// a paused view waits for the writer to finish one
    write_slot: Arc<AtomicBool>,
    epoch: Arc<AtomicUsize>,
    generation: Arc<AtomicUsize>,
    pub retry: HashSet<u128>,
    pub ledger: Arc<Ledger>,
    loaded: Receiver<Loaded>,
    /// read, and left for a later draw ([`Disk::take_loaded`]): still counted as on their way
    ready: VecDeque<Loaded>,
    /// frames copied back or queued to be written, not yet written
    in_flight: Arc<AtomicUsize>,
    /// files asked for and not yet read, or found missing (asked again only under another stamp)
    asked: HashSet<String>,
    active: HashMap<String, Option<Place>>,
    pub verify_writes: bool,
    /// files written or read whole, under any stamp: frames not to write again. A stamp the project's files come back
    /// to (a file changed, then changed back) names the same files, so they are not forgotten when the stamp moves.
    written: HashSet<String>,
    /// files queued to be written and not yet put, by name; the writer sends each name back once put (`put`)
    writing: HashSet<String>,
    put: Receiver<(String, bool)>,
    /// reads asked and not yet answered
    pending: usize,
    /// what reads asked and not yet taken in still hold of their grants
    pub read_bytes: Arc<AtomicU64>,
    /// what the cache would let go of for a frame read, as it last looked ([`Disk::grant`])
    pub gives: u64,
    /// what a frame read takes on the GPU once it is kept ([`super::FrameCache::cost`])
    pub frame: u64,
    pub stats: DiskStats,
    store: Arc<dyn Store>,
    /// since when the film has stood as it does ([`Disk::crowded`])
    since: SystemTime,
    /// the last write failed
    refused: bool,
    // Keep last so the channels close before a synchronous drop waits for writes.
    workers: Workers,
    owner: Option<Arc<DiskSlot>>,
}

#[derive(Default)]
struct Workers {
    writer: Option<std::thread::JoinHandle<()>>,
    reader: Option<std::thread::JoinHandle<()>>,
}

impl Drop for Workers {
    fn drop(&mut self) {
        if let Some(writer) = self.writer.take() {
            let _ = writer.join();
        }
    }
}

impl Drop for Disk {
    fn drop(&mut self) {
        self.cancel();
        if let Some(owner) = &self.owner {
            // Only handles leave the view. The channels close before the last owner can join.
            owner
                .retiring
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .push(std::mem::take(&mut self.workers));
        }
    }
}

/// Shared by the Studio's surfaces and their stages. Removing a view never waits on disk.
/// No new pair starts while any pair drains, so even simultaneous removals retain at most
/// the peak number of live pairs. The last owner waits for accepted writes (Workers::drop).
#[derive(Default)]
pub struct DiskSlot {
    retiring: Mutex<Vec<Workers>>,
}

impl DiskSlot {
    pub fn attach(
        self: &Arc<Self>,
        cache: &mut super::FrameCache,
        store: impl FnOnce() -> Arc<dyn Store>,
        stamp: &str,
    ) {
        // without a stamp nothing says which files a frame shows: read back once one is replaced, it would be the old one
        if stamp.is_empty() {
            cache.disk = None;
            return;
        }
        if cache.disk.is_some() {
            cache.update_stamp(stamp);
            return;
        }
        let mut retiring = self.retiring.lock().unwrap_or_else(|e| e.into_inner());
        retiring.retain(|pair| {
            pair.writer.as_ref().is_some_and(|w| !w.is_finished())
                || pair.reader.as_ref().is_some_and(|r| !r.is_finished())
        });
        if retiring.is_empty() {
            drop(retiring);
            let mut disk = Disk::new(store(), stamp);
            disk.ledger = cache.ledger.clone();
            disk.owner = Some(self.clone());
            cache.disk = Some(disk);
        }
    }
}

impl Disk {
    pub fn new(store: Arc<dyn Store>, stamp: &str) -> Self {
        let held = store.clone();
        let (writes, write_rx) = channel::<Job>();
        let (reads, read_rx) = channel::<(Read, Charge)>();
        let (loaded_tx, loaded) = channel::<Loaded>();
        let (put_tx, put) = channel();
        let (timed_tx, timed) = channel();
        let in_flight = Arc::new(AtomicUsize::new(0));
        let epoch = Arc::new(AtomicUsize::new(0));
        let current = epoch.clone();
        let generation = Arc::new(AtomicUsize::new(0));
        let source = generation.clone();
        let notify = Arc::new(Mutex::new(None::<Wake>));
        let write_slot = Arc::new(AtomicBool::new(false));
        let read_bytes = Arc::new(AtomicU64::new(0));
        let granted = read_bytes.clone();
        let writer = {
            let (store, in_flight) = (store.clone(), in_flight.clone());
            let (slot, ended) = (write_slot.clone(), notify.clone());
            // sched: later via disk (the files go to the preview's bake budget, out/baked/engine/)
            std::thread::Builder::new()
                .name("moga frame cache write".into())
                .spawn(move || {
                    while let Ok(job) = write_rx.recv() {
                        let mut w = match job {
                            Job::Write(w) => w,
                            Job::Time(d) => {
                                let _ = timed_tx.send(time(&d));
                                continue;
                            }
                        };
                        // The file name is immutable even if a PUT already in progress finishes after a switch.
                        let kept = source.load(Ordering::Acquire) == w.generation
                            && encode(&mut w, Duration::from_secs(5)).is_some_and(|bytes| {
                                source.load(Ordering::Acquire) == w.generation
                                    && store.put(&w.name, &bytes)
                            });
                        drop(w.buffer);
                        drop(w.reservation);
                        // before the answer: a host that has it finds the place free
                        in_flight.fetch_sub(1, Ordering::SeqCst);
                        let _ = put_tx.send((w.name, kept));
                        if slot.swap(false, Ordering::SeqCst) {
                            let wake = ended.lock().unwrap().clone();
                            if let Some(wake) = wake {
                                wake();
                            }
                        }
                    }
                })
                .ok()
        };
        let complete = notify.clone();
        // sched: ahead via ledger (dispatch reserves the file and decoded pixels until upload)
        let reader = std::thread::Builder::new()
            .name("moga frame cache read".into())
            .spawn(move || {
                while let Ok((r, reservation)) = read_rx.recv() {
                    let start = Instant::now();
                    let mut latency = Duration::ZERO;
                    let (w, h, _) = r.size;
                    let raw = u64::from(w) * u64::from(h) * 4;
                    let mut landing = None;
                    let mut px = None;
                    let whole = (current.load(Ordering::Acquire) == r.epoch)
                        .then(|| store.limited(&r.name, reservation.bytes() - raw))
                        .flatten()
                        .and_then(|bytes| {
                            if current.load(Ordering::Acquire) != r.epoch {
                                return None;
                            }
                            let raw =
                                crate::baked::decode_bands(&r.name, &bytes, raw as usize).ok()?;
                            // A check of the file ends here, on this worker.
                            let Some(device) = &r.device else {
                                return Some(());
                            };
                            let pixels = Pixels::new(device, &raw, w, h)?;
                            latency = start.elapsed();
                            if let Some(sample) = &r.sample {
                                landing = sample.land(device, &pixels);
                            } else {
                                px = Some(pixels);
                            }
                            Some(())
                        })
                        .is_some();
                    // A file not there, or read for a check or its cost, is done with its memory here. Held until the
                    // next draw took the answer in, it had the cache let three frames go for nothing.
                    let bytes = reservation.bytes();
                    let reservation = px.is_some().then_some(reservation);
                    if reservation.is_none() {
                        granted.fetch_sub(bytes, Ordering::AcqRel);
                    }
                    let loaded = Loaded {
                        reservation,
                        latency,
                        landing,
                        epoch: r.epoch,
                        key: r.key,
                        kept: r.kept,
                        name: r.name,
                        place: r.place,
                        edit: r.edit,
                        size: r.size,
                        whole,
                        device: r.device,
                        px,
                    };
                    if loaded_tx.send(loaded).is_err() {
                        break;
                    }
                    let wake = complete.lock().unwrap().clone();
                    if let Some(wake) = wake {
                        wake();
                    }
                }
            })
            .ok();
        let since = SystemTime::now();
        held.stands(since);
        Self {
            stamp: stamp.to_owned(),
            writes,
            timed,
            timing: false,
            reads,
            epoch,
            generation,
            queue: VecDeque::new(),
            notify,
            paused: None,
            waiting: None,
            write_room: None,
            write_tries: 0,
            write_slot,
            retry: HashSet::new(),
            ledger: Ledger::shared(),
            loaded,
            ready: VecDeque::new(),
            in_flight,
            asked: HashSet::new(),
            active: HashMap::new(),
            verify_writes: false,
            written: HashSet::new(),
            writing: HashSet::new(),
            put,
            pending: 0,
            read_bytes,
            gives: 0,
            frame: 0,
            stats: DiskStats::default(),
            store: held,
            since,
            refused: false,
            workers: Workers { writer, reader },
            owner: None,
        }
    }

    /// The project's files now stand as `stamp` names them: frames are named anew, and asked for again.
    pub fn matches(&self, stamp: &str) -> bool {
        self.stamp == stamp
    }
    pub fn set_stamp(&mut self, stamp: &str) {
        if stamp != self.stamp {
            self.generation.fetch_add(1, Ordering::AcqRel);
            self.stamp = stamp.to_owned();
            self.stands();
            self.cancel();
            self.retry.clear();
        }
    }

    /// Whether frames of this format can be written: four bytes a pixel.
    pub fn takes(format: wgpu::TextureFormat) -> bool {
        format.block_copy_size(None) == Some(4)
    }

    pub fn write_bytes(width: u32, height: u32) -> u64 {
        let padded =
            (u64::from(width) * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT.into());
        u64::from(height)
            .saturating_mul(padded + u64::from(width) * 16)
            .saturating_add(512)
    }

    /// Starts copying `texture`, kept under `key`, back from the GPU to be written; nothing when it was written under
    /// this stamp already, or [`IN_FLIGHT`] frames are on their way (then it stays in memory only).
    pub fn keep(&mut self, gpu: &crate::gpu::Renderer, key: u128, texture: &wgpu::Texture) {
        let (width, height, format) = (texture.width(), texture.height(), texture.format());
        if !Self::takes(format) {
            return;
        }
        let name = name(key, &self.stamp, width, height, format);
        self.settle();
        if self.writing.contains(&name) || self.written.contains(&name) {
            self.retry.remove(&key);
            return;
        }
        // A redraw can beat its read, or skip prefetch altogether. Verify on
        // the reader, before allocating a GPU copy. Only a miss needs a PUT.
        if self.verify_writes && !self.asked.contains(&name) {
            if self.queue.is_empty() {
                self.ask(key, None, 0, (width, height, format), None, None);
            }
            // Reads that wait for more room than there is hold up the check, but not a write that fits: it is made
            // unchecked, a file written over itself at worst.
            if !self.asked.contains(&name) && self.waiting.is_none() {
                self.retry.insert(key);
                return;
            }
        }
        if self.active.contains_key(&name) {
            self.retry.insert(key);
            return;
        }
        let padded = (width * 4).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT)
            * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        // Map, unpadded pixels, predictor, compressed bands and assembled file.
        let bytes = Self::write_bytes(width, height);
        if self.in_flight.load(Ordering::Relaxed) >= IN_FLIGHT || !Self::admits(&self.ledger, bytes)
        {
            self.retry.insert(key);
            self.stats.skipped += 1;
            return;
        }
        let reservation = self.ledger.charge(Class::Later, bytes);
        if self.retry.remove(&key) {
            self.stats.retried += 1;
        }
        self.write_tries = 0;
        let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga frame cache to disk"),
            size: u64::from(padded) * u64::from(height),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded),
                    rows_per_image: None,
                },
            },
            texture.size(),
        );
        let submitted = gpu.queue.submit([enc.finish()]);
        let (tell, done) = channel();
        buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = tell.send(r.is_ok());
        });
        self.in_flight.fetch_add(1, Ordering::Relaxed);
        self.stats.readbacks += 1;
        let write = Write {
            reservation: Some(reservation),
            generation: self.generation.load(Ordering::Acquire),
            device: gpu.device.clone(),
            queue: gpu.queue.clone(),
            stopped: gpu.known_stopped(),
            buffer,
            done,
            submitted,
            name: name.clone(),
            width,
            height,
        };
        if self.writes.send(Job::Write(write)).is_err() {
            self.in_flight.fetch_sub(1, Ordering::Relaxed);
            return;
        }
        // asked for before it was written (and found missing then): asked again once it goes from memory
        self.asked.remove(&name);
        self.writing.insert(name);
    }

    /// Counts `name` as on disk: not written again. Past [`WRITTEN_MOST`] names the oldest are not told apart and all
    /// are forgotten, a frame written again at worst.
    fn mark_written(&mut self, name: String) {
        if self.written.len() >= WRITTEN_MOST {
            self.written.clear();
        }
        self.written.insert(name);
    }

    /// Asks for the frame kept under `key`, to show at `place` while the composition stands as `edit` names it, at
    /// `size`; nothing when it was asked for already under this stamp (or found missing then).
    pub fn want(
        &mut self,
        gpu: &crate::gpu::Renderer,
        key: u128,
        place: Place,
        edit: u128,
        size: (u32, u32, wgpu::TextureFormat),
    ) {
        self.ask(key, Some(place), edit, size, Some(gpu.device.clone()), None);
    }

    /// Reads the frame kept under `key` in `texture` back once more, for what a read costs up to the end of its GPU
    /// work. On the reader's thread, so the drawing thread pays for none of it.
    pub fn sample(
        &mut self,
        gpu: &crate::gpu::Renderer,
        key: u128,
        edit: u128,
        texture: &wgpu::Texture,
    ) {
        let size = (texture.width(), texture.height(), texture.format());
        let sample = Sample {
            queue: gpu.queue.clone(),
            texture: texture.clone(),
        };
        let device = Some(gpu.device.clone());
        self.ask(key, None, edit, size, device, Some(sample));
    }

    fn ask(
        &mut self,
        key: u128,
        place: Option<Place>,
        edit: u128,
        size: (u32, u32, wgpu::TextureFormat),
        device: Option<wgpu::Device>,
        sample: Option<Sample>,
    ) {
        if !Self::takes(size.2) {
            return;
        }
        let name = name(key, &self.stamp, size.0, size.1, size.2);
        if self.pending + self.queue.len() >= 16
            || self.writing.contains(&name)
            || self.asked.contains(&name)
        {
            return;
        }
        if self.asked.len() >= WRITTEN_MOST {
            self.asked = self.active.keys().cloned().collect();
        }
        if !self.asked.insert(name.clone()) {
            return;
        }
        self.active.insert(name.clone(), place);
        self.settle();
        let kept = self.written.contains(&name) && !self.writing.contains(&name);
        let read = Read {
            epoch: self.epoch.load(Ordering::Acquire),
            key,
            kept,
            place,
            edit,
            name,
            size,
            device,
            sample,
        };
        self.queue.push_back(read);
        self.dispatch();
    }

    pub fn pause(&mut self, place: Option<u128>, wake: impl Fn() + Send + Sync + 'static) {
        if self.paused == place {
            return;
        }
        if self.paused.is_some() {
            self.cancel();
        }
        self.paused = place;
        *self.notify.lock().unwrap() = place.map(|_| Arc::new(wake) as Wake);
    }

    /// Keep in-flight reads accounted for until completion. Queued frames
    /// behind the playhead must not crowd out the next window on a slow disk.
    pub fn advance(&mut self, film: i64, last: i64) {
        self.queue.retain(|r| {
            if r.place.is_some_and(|p| !(film..=last).contains(&p.film)) {
                self.asked.remove(&r.name);
                self.active.remove(&r.name);
                self.stats.cancelled += 1;
                false
            } else {
                true
            }
        });
    }

    pub fn cancel(&mut self) {
        self.waiting = None;
        self.write_room = None;
        self.write_tries = 0;
        self.write_slot.store(false, Ordering::SeqCst);
        self.epoch.fetch_add(1, Ordering::AcqRel);
        self.queue.clear();
        self.active.clear();
        self.asked.clear();
    }

    fn admits(ledger: &Ledger, bytes: u64) -> bool {
        ledger.used().saturating_add(bytes) <= ledger.budget()
            && ledger.room_beside(Class::Later, bytes)
    }

    /// Whether another frame may be copied back to be written.
    pub fn write_free(&self) -> bool {
        self.in_flight.load(Ordering::Relaxed) < IN_FLIGHT
    }

    /// Whether a write a paused view put off is waited for: nothing to try until the view is woken.
    pub fn write_waits(&self) -> bool {
        self.write_slot.load(Ordering::SeqCst)
            || self
                .write_room
                .as_ref()
                .is_some_and(|w| !w.ready.load(Ordering::Acquire))
    }

    /// The write of a frame this size was just put off: has the paused view woken once it can go, and answers None, or
    /// when to try again: it can go now, nothing would wake the view (a host that polls), or it was woken in vain
    /// [`WRITE_TRIES`] times.
    pub fn rest(&mut self, width: u32, height: u32) -> Option<Duration> {
        // The reader wakes the view with its answer. A read that waits for room itself says nothing of a write.
        if self.paused.is_some() && self.reading() {
            return None;
        }
        let Some(wake) = self.notify.lock().unwrap().clone() else {
            return Some(WRITE_AGAIN);
        };
        if self.in_flight.load(Ordering::SeqCst) >= IN_FLIGHT {
            self.write_slot.store(true, Ordering::SeqCst);
            // the last of them may have ended before the flag stood
            let woken = self.in_flight.load(Ordering::SeqCst) > 0
                || !self.write_slot.swap(false, Ordering::SeqCst);
            return (!woken).then_some(WRITE_AGAIN);
        }
        if self.write_tries >= WRITE_TRIES {
            return Some(WRITE_LATER);
        }
        self.write_tries += 1;
        let bytes = Self::write_bytes(width, height);
        let waiter = Arc::new(RoomWake {
            ready: Default::default(),
            fits: Box::new(move |ledger| Self::admits(ledger, bytes)),
            wake: Box::new(move || wake()),
        });
        self.ledger.when_room(&waiter);
        self.write_room = Some(waiter);
        None
    }

    pub fn retry_paused(&mut self, loaded: Loaded) {
        if self.paused.is_some() && self.asked.insert(loaded.name.clone()) {
            self.active.insert(loaded.name.clone(), loaded.place);
            self.queue.push_back(Read {
                epoch: loaded.epoch,
                key: loaded.key,
                kept: true,
                place: loaded.place,
                edit: loaded.edit,
                name: loaded.name,
                size: loaded.size,
                device: loaded.device,
                sample: None,
            });
        }
    }

    /// What a read of `raw` bytes may take. One to show ends as a frame the cache keeps, so it takes no more than the
    /// cache fills the ledger to once it lets go of `gives`. In the headroom past that, the read made the cache give
    /// back frames of the same window, and a host that asked for them again never stopped reading.
    fn grant(ledger: &Ledger, raw: u64, frame: u64, gives: Option<u64>) -> Option<u64> {
        let mut free = ledger.budget().saturating_sub(ledger.used());
        if let Some(gives) = gives {
            if !ledger.frame_fits(frame, gives) {
                return None;
            }
            let held = ledger.used_beside_spare();
            free = free.min((ledger.fills_to() + gives).saturating_sub(held));
        }
        let bytes = raw.saturating_mul(3).saturating_add(512).min(free);
        (bytes >= raw.saturating_mul(2)
            && ledger.used().saturating_add(bytes) <= ledger.budget()
            && ledger.room_beside(Class::Later, bytes))
        .then_some(bytes)
    }

    pub fn dispatch(&mut self) {
        if let Some(waiter) = &self.waiting {
            if !waiter.ready.load(Ordering::Acquire) {
                return;
            }
            self.waiting = None;
        }
        while self.pending < IN_FLIGHT
            && let Some(r) = self.queue.front()
        {
            let raw = u64::from(r.size.0)
                .saturating_mul(u64::from(r.size.1))
                .saturating_mul(4);
            let gives = r.place.map(|_| self.gives);
            let frame = self.frame;
            let Some(bytes) = Self::grant(&self.ledger, raw, frame, gives) else {
                if self.pending > 0 {
                    break;
                }
                if let Some(wake) = self.notify.lock().unwrap().clone() {
                    let waiter = Arc::new(RoomWake {
                        ready: Default::default(),
                        fits: Box::new(move |ledger| {
                            Self::grant(ledger, raw, frame, gives).is_some()
                        }),
                        wake: Box::new(move || wake()),
                    });
                    self.ledger.when_room(&waiter);
                    self.waiting = Some(waiter);
                    self.stats.yielded += 1;
                    break;
                }
                let r = self.queue.pop_front().unwrap();
                self.asked.remove(&r.name);
                self.active.remove(&r.name);
                self.stats.yielded += 1;
                continue;
            };
            let r = self.queue.pop_front().unwrap();
            let reservation = match r.place {
                Some(_) => (self.ledger).charge_read(Class::Ahead, bytes, frame),
                None => self.ledger.charge(Class::Ahead, bytes),
            };
            // counted before the reader can give it back
            self.read_bytes.fetch_add(bytes, Ordering::AcqRel);
            if self.reads.send((r, reservation)).is_ok() {
                self.pending += 1;
            } else {
                self.read_bytes.fetch_sub(bytes, Ordering::AcqRel);
            }
        }
    }

    /// Whether the frame kept under `key` is on disk, found out by the reader: None while it looks.
    pub fn there(
        &mut self,
        key: u128,
        edit: u128,
        size: (u32, u32, wgpu::TextureFormat),
    ) -> Option<bool> {
        let file = name(key, &self.stamp, size.0, size.1, size.2);
        // one on its way there counts: its write is not drawn again to be sure of it
        if self.confirmed(key, size) || self.writing.contains(&file) {
            return Some(true);
        }
        // one looked for and not found stays asked for, and is not looked for again
        let looked = self.asked.contains(&file);
        if !looked {
            self.ask(key, None, edit, size, None, None);
        }
        (looked && !self.active.contains_key(&file)).then_some(false)
    }

    /// Whether the frame kept under `key` can be read back: it is on disk or on its way there, and there is room to
    /// read. None when it was not asked for yet, or the reader has not answered.
    pub fn comes(&self, key: u128, size: (u32, u32, wgpu::TextureFormat)) -> Option<bool> {
        if self.waiting.is_some() {
            return Some(false);
        }
        let file = name(key, &self.stamp, size.0, size.1, size.2);
        if self.written.contains(&file) || self.writing.contains(&file) {
            return Some(true);
        }
        if let Some(l) = self.ready.iter().find(|l| l.name == file) {
            return Some(l.whole);
        }
        // one looked for and not found stays asked for
        (self.asked.contains(&file) && !self.active.contains_key(&file)).then_some(false)
    }

    /// The film stands differently from now on.
    pub fn stands(&mut self) {
        self.since = SystemTime::now();
        self.store.stands(self.since);
        self.refused = false;
    }

    /// Whether the store has no more room for this film: it let go of a frame used since the film has stood as it does,
    /// or did not take the last one. Another frame filled would only take the place of one as useful.
    pub fn crowded(&self) -> bool {
        self.refused || self.store.let_go().is_some_and(|used| used >= self.since)
    }

    pub fn confirmed(&self, key: u128, size: (u32, u32, wgpu::TextureFormat)) -> bool {
        self.written
            .contains(&name(key, &self.stamp, size.0, size.1, size.2))
    }

    pub fn prefetching(&self) -> bool {
        self.active.values().any(Option::is_some)
    }

    pub fn reading(&self) -> bool {
        self.pending > 0 || (self.waiting.is_none() && !self.queue.is_empty())
    }

    pub fn snapshot(&self) -> DiskStats {
        DiskStats {
            pending_reads: self.pending + self.queue.len(),
            pending_writes: self.writing.len(),
            deferred: self.retry.len(),
            ..self.stats
        }
    }

    fn finish(&mut self, (name, kept): (String, bool)) -> bool {
        self.writing.remove(&name);
        self.refused = !kept;
        if kept {
            self.stats.written += 1;
            self.mark_written(name);
        }
        kept
    }

    /// Has the GPU's work on the frame just drawn timed on the writer thread. Not behind
    /// another one or a write, where it would be timed late, so before the frame's own write is asked for.
    pub fn time(&mut self, gpu: &crate::gpu::Renderer, film: i64, began: Instant) {
        if self.timing || self.in_flight.load(Ordering::Relaxed) > 0 {
            return;
        }
        // an empty submission ends once all before it have
        let submitted = gpu.queue.submit([]);
        self.timing = self
            .writes
            .send(Job::Time(Drawn {
                epoch: self.epoch.load(Ordering::Acquire),
                film,
                began,
                device: gpu.device.clone(),
                submitted,
            }))
            .is_ok();
    }

    /// The frame timed since the last call, unless a jump or an edit came between.
    pub fn take_timed(&mut self) -> Option<Timed> {
        let timed = self.timed.try_recv().ok()?;
        self.timing = false;
        timed.filter(|t| t.epoch == self.epoch.load(Ordering::Acquire))
    }

    pub fn settle(&mut self) {
        while let Ok(result) = self.put.try_recv() {
            self.finish(result);
        }
    }

    /// Frames read and left for a later draw.
    #[cfg(test)]
    pub(super) fn waiting_to_show(&self) -> usize {
        self.ready.len()
    }

    #[cfg(test)]
    pub(super) fn wait_for_write(&mut self) -> bool {
        let result = self
            .put
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        self.finish(result)
    }

    // The pressure test submits one frame at a time. The GPU timeout belongs to encode:
    // a successful copy can still be in the store when that interval expires.
    #[cfg(test)]
    pub(super) fn wait_for_frame(&mut self, name: &str, deadline: Instant) -> bool {
        assert!(self.writing.contains(name), "no write queued for {name}");
        let remaining = || deadline.saturating_duration_since(Instant::now());
        assert!(!remaining().is_zero(), "write pass expired at {name}");
        let result = match self
            .put
            .recv_timeout(remaining().min(Duration::from_secs(5)))
        {
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                eprintln!("still waiting for {name} to be written");
                self.put.recv_timeout(remaining())
            }
            result => result,
        }
        .unwrap_or_else(|err| panic!("write of {name}: {err}"));
        assert_eq!(result.0, name);
        self.finish(result)
    }

    /// The frames read since the last call, whole or missed. A read asked under another stamp is left out: it is of
    /// files since changed, and taken in it would show (and be written as) a frame of the files as they were.
    ///
    /// Playing, `head` is the frame about to be shown and whether it is held. Then one frame ahead of it is given at
    /// most, and none when it has to be drawn: the slowest draws would have the GPU copy the most frames in as well.
    pub fn take_loaded(&mut self, head: Option<(i64, bool)>) -> Vec<Loaded> {
        self.settle();
        let mut out = vec![];
        self.dispatch();
        while self.ready.len() < IN_FLIGHT
            && let Ok(l) = self.loaded.try_recv()
        {
            self.ready.push_back(l);
        }
        let epoch = self.epoch.load(Ordering::Acquire);
        let mut turn = head.is_none_or(|(_, held)| held);
        for l in std::mem::take(&mut self.ready) {
            let ahead = l.epoch == epoch
                && l.px.is_some()
                && head
                    .zip(l.place)
                    .is_some_and(|((head, _), p)| p.film > head);
            if ahead && !std::mem::take(&mut turn) {
                self.ready.push_back(l);
                continue;
            }
            let held = l.reservation.as_ref().map_or(0, Charge::bytes);
            self.read_bytes.fetch_sub(held, Ordering::AcqRel);
            if l.epoch != epoch {
                self.pending -= 1;
                self.stats.cancelled += 1;
                continue;
            }
            self.pending = self.pending.saturating_sub(1);
            self.active.remove(&l.name);
            let (w, h, f) = l.size;
            let file = name(l.key, &self.stamp, w, h, f);
            if l.name != file {
                continue;
            }
            if l.whole {
                if l.place.is_some() {
                    self.stats.read += 1;
                } else {
                    self.stats.verified += 1;
                }
                self.retry.remove(&l.key);
                // read again if it goes from memory and is asked for again
                self.asked.remove(&file);
                // and not written again when it is shown: the file it came from is the one it would be written to
                self.mark_written(file);
            } else {
                self.stats.missed += 1;
                if self.written.contains(&file) || self.writing.contains(&file) {
                    // written here, if only on its way when asked: asked again later
                    self.asked.remove(&file);
                    if l.kept && !self.writing.contains(&file) {
                        // written whole before it was asked for, and gone: the folder let it go past its budget, so
                        // it is written again the next time it is shown
                        self.written.remove(&file);
                    }
                }
                // any other stays missing, so a stretch never kept is not asked for again every frame
            }
            out.push(l);
        }
        out
    }
}

/// The frame `w` copied back, as MOG2: None when its copy failed, or the system stopped some of the GPU's work since
/// what is kept was last known good: the frame, what it was drawn from, or the copy may be what is missing, and its file
/// would show that each time the project is opened.
fn encode(w: &mut Write, timeout: Duration) -> Option<Vec<u8>> {
    // Share the export readback limit across the submission and its callback. Drop joins this worker.
    let start = Instant::now();
    crate::gpu::poll(
        &w.device,
        wgpu::PollType::Wait {
            submission_index: w.submitted.clone(),
            timeout: Some(timeout),
        },
    )
    .ok()?;
    // Another thread polling the device may have taken the callback but not run it yet.
    if !w
        .done
        .recv_timeout(timeout.saturating_sub(start.elapsed()))
        .ok()?
    {
        return None;
    }
    if crate::gpu::stopped(&w.queue) != w.stopped {
        return None;
    }
    let row = (w.width * 4) as usize;
    let padded = row.div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT as usize)
        * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT as usize;
    let px = {
        let data = w.buffer.slice(..).get_mapped_range().ok()?;
        let mut px = Vec::with_capacity(row * w.height as usize);
        for y in 0..w.height as usize {
            px.extend_from_slice(&data[y * padded..y * padded + row]);
        }
        px
    };
    w.buffer.unmap();
    Some(crate::baked::encode(&w.name, &px, w.width as usize))
}

#[test]
fn submission_done_before_the_map_callback() {
    let gpu = super::tests::renderer();
    let (tell, mut write) = pending_write(&gpu);
    let (mapped, ready) = channel();
    write
        .buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |r| {
            mapped.send(r.is_ok()).unwrap();
        });
    let wait = Duration::from_secs(5);
    gpu.device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(wait),
        })
        .unwrap();
    assert!(ready.recv_timeout(wait).unwrap());
    // The submission is complete. Hold back delivery to the writer until it has started waiting.
    let (tx, rx) = channel();
    // sched: exempt test-only worker simulating delayed map delivery
    std::thread::scope(|scope| {
        scope.spawn(move || tx.send(encode(&mut write, wait)).unwrap());
        assert_eq!(
            rx.recv_timeout(Duration::from_millis(50)),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout)
        );
        tell.send(true).unwrap();
        assert!(rx.recv_timeout(wait).unwrap().is_some());
    });
}

/// A frame whose GPU work the system may have stopped never becomes a file, whichever part of it was stopped.
#[test]
fn a_frame_of_stopped_work_is_not_written() {
    let mut gpu = super::tests::renderer();
    let target = gpu.target(16, 8);
    let store = Arc::new(super::tests::TestStore::default());
    let mut disk = Disk::new(store.clone(), "stamp");
    let file = name(1, "stamp", 16, 8, target.format());
    // since what is kept was last let go of, before the copy was even asked for
    crate::gpu::pretend_stopped(&gpu.queue);
    disk.keep(&gpu, 1, &target);
    assert!(!disk.wait_for_write());
    assert!(store.get(&file).is_none());
    // drawn again since, it is
    assert!(gpu.recover_unwaited() && !gpu.recover_unwaited());
    disk.keep(&gpu, 1, &target);
    assert!(disk.wait_for_write());
    assert!(store.get(&file).is_some());
}

#[cfg(test)]
fn pending_write(gpu: &crate::gpu::Renderer) -> (Sender<bool>, Write) {
    let (tell, done) = channel();
    let write = Write {
        reservation: None,
        generation: 0,
        device: gpu.device.clone(),
        queue: gpu.queue.clone(),
        stopped: gpu.known_stopped(),
        buffer: gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: u64::from(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }),
        done,
        submitted: None,
        name: name(1, "stamp", 1, 1, wgpu::TextureFormat::Rgba8Unorm),
        width: 1,
        height: 1,
    };
    (tell, write)
}

#[test]
#[ignore = "holds a real write past the five-second readback limit"]
fn slow_store_confirms_the_frame_after_readback() {
    struct SlowStore(super::tests::TestStore);

    impl Store for SlowStore {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.0.get(name)
        }

        fn put(&self, name: &str, bytes: &[u8]) -> bool {
            std::thread::sleep(Duration::from_millis(5500));
            self.0.put(name, bytes)
        }
    }

    let gpu = super::tests::renderer();
    let target = gpu.target(16, 8);
    let name = name(1, "stamp", 16, 8, target.format());
    let store = Arc::new(SlowStore(Default::default()));
    let mut disk = Disk::new(store.clone(), "stamp");
    disk.keep(&gpu, 1, &target);
    assert!(disk.wait_for_frame(&name, Instant::now() + Duration::from_secs(15)));
    assert_eq!(disk.stats.written, 1);
    assert!(disk.writing.is_empty());
    drop(disk);
    assert!(store.get(&name).is_some());
}

#[test]
fn stalled_map_releases_writer() {
    let gpu = super::tests::renderer();
    let disk = Disk::new(Arc::new(super::tests::TestStore::default()), "stamp");
    let outstanding = disk.in_flight.clone();
    for result in [Some(false), None] {
        let (tell, write) = pending_write(&gpu);
        if let Some(ok) = result {
            tell.send(ok).unwrap();
        }
        drop(tell);
        outstanding.fetch_add(1, Ordering::Relaxed);
        disk.writes.send(Job::Write(write)).unwrap();
        assert!(!disk.put.recv_timeout(Duration::from_secs(2)).unwrap().1);
        assert_eq!(outstanding.load(Ordering::Relaxed), 0);
    }
    let (tell, write) = pending_write(&gpu);
    outstanding.fetch_add(1, Ordering::Relaxed);
    disk.writes.send(Job::Write(write)).unwrap();
    let result = disk.put.recv_timeout(std::time::Duration::from_secs(7));
    drop(tell);
    drop(disk);
    assert_eq!(outstanding.load(Ordering::Relaxed), 0);
    assert!(!result.unwrap().1);
}

#[test]
fn destroyed_device_does_not_confirm_a_pending_map() {
    let gpu = super::tests::renderer();
    let (tell, mut write) = pending_write(&gpu);
    write
        .buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |r| {
            let _ = tell.send(r.is_ok());
        });
    gpu.device.destroy();
    assert!(encode(&mut write, Duration::from_secs(5)).is_none());
}

#[test]
fn a_lost_device_says_nothing_of_what_a_read_costs() {
    let gpu = super::tests::renderer();
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d {
            width: 2,
            height: 2,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let sample = Sample {
        queue: gpu.queue.clone(),
        texture,
    };
    let pixels = Pixels::new(&gpu.device, &[0; 16], 2, 2).unwrap();
    assert!(sample.land(&gpu.device, &pixels).is_some());
    gpu.device.destroy();
    assert!(sample.land(&gpu.device, &pixels).is_none());
}
