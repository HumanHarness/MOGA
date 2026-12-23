//! The frame cache's disk tier (docs/decisions/media.md#frame-cache, #2095): every frame the cache keeps is also
//! written to a [`Store`] as MOG2 ([`crate::baked`]), and a frame a host will show soon is read back from there into
//! the cache, so a stretch played once plays at the film's rate after the project is closed and opened again.
//!
//! A frame is named by its key in the cache, the host's stamp for the project's files (a clip or picture replaced
//! under the same name names new frames, so a stale one is never shown) and the texture's size and format. Its file
//! carries a checksum: a damaged one is a miss. Copies back from the GPU, encoding and writing are on a thread of
//! their own, at most [`IN_FLIGHT`] frames at once: a frame kept while that many are on their way is kept in memory
//! only, so writing never holds up the drawing thread or grows without bound, and is written the next time it is
//! shown. Reads and decodes are on another.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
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
    /// Keeps `bytes` as `name`, returning true only on a successful write.
    fn put(&self, name: &str, bytes: &[u8]) -> bool;
}

/// Frames kept in a folder, at most `budget` bytes of them: past it the frames used longest ago go, down to four
/// fifths of it, as the other caches of `out/baked/` do.
pub struct Folder {
    dir: PathBuf,
    budget: u64,
    /// the bytes the folder holds, counted at the first write
    bytes: Mutex<Option<u64>>,
}

impl Folder {
    pub fn new(dir: impl Into<PathBuf>, budget: u64) -> Self {
        Self {
            dir: dir.into(),
            budget,
            bytes: Mutex::new(None),
        }
    }
}

impl Store for Folder {
    fn get(&self, name: &str) -> Option<Vec<u8>> {
        let path = self.dir.join(name);
        let bytes = std::fs::read(&path).ok()?;
        if let Ok(f) = std::fs::File::options().write(true).open(&path) {
            let _ = f.set_modified(SystemTime::now());
        }
        Some(bytes)
    }

    fn put(&self, name: &str, bytes: &[u8]) -> bool {
        use crate::outside::cache::{LOW_WATER, folder_bytes, prune};
        if std::fs::create_dir_all(&self.dir).is_err() {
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
            *total = prune(&self.dir, (self.budget as f64 * LOW_WATER) as u64);
            return path.is_file();
        }
        true
    }
}

/// Frames copied back from the GPU or queued to be written, at most: each holds a frame's pixels (33 MB at 4K).
pub const IN_FLIGHT: usize = 3;

/// The names [`Disk`] remembers as on disk at most (about 3 MB of them): far more frames than a bake budget holds.
const WRITTEN_MOST: usize = 1 << 16;

/// The file a frame kept under `key` is written to, for the project's files as `stamp` names them, at the texture's
/// size and format.
pub fn name(
    key: u128,
    stamp: &str,
    width: u32,
    height: u32,
    format: wgpu::TextureFormat,
) -> String {
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    h.update(b"moga-frame-disk-1\0");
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
    device: wgpu::Device,
    buffer: wgpu::Buffer,
    done: Receiver<bool>,
    submitted: Option<wgpu::SubmissionIndex>,
    name: String,
    width: u32,
    height: u32,
}

/// A frame to read: its key, where it shows, the composition it was asked in, its file, and its size.
struct Read {
    key: u128,
    /// the file was written whole under this name, as far as this cache knows when asking: missing, it was pruned
    kept: bool,
    place: Place,
    edit: u128,
    name: String,
    size: (u32, u32, wgpu::TextureFormat),
}

/// A frame read: what was asked, and its pixels when the store had it whole.
pub(crate) struct Loaded {
    pub key: u128,
    /// see [`Read::kept`]
    kept: bool,
    /// the file it was read from
    name: String,
    pub place: Place,
    pub edit: u128,
    pub size: (u32, u32, wgpu::TextureFormat),
    pub px: Option<Vec<u8>>,
}

pub(crate) struct Disk {
    stamp: String,
    writes: Sender<Write>,
    reads: Sender<Read>,
    loaded: Receiver<Loaded>,
    /// frames copied back or queued to be written, not yet written
    in_flight: Arc<AtomicUsize>,
    /// files asked for and not yet read, or found missing (asked again only under another stamp)
    asked: HashSet<String>,
    /// files written or read whole, under any stamp: frames not to write again. A stamp the project's files come back
    /// to (a file changed, then changed back) names the same files, so they are not forgotten when the stamp moves.
    written: HashSet<String>,
    /// files queued to be written and not yet put, by name; the writer sends each name back once put (`put`)
    writing: HashSet<String>,
    put: Receiver<(String, bool)>,
    /// reads asked and not yet answered
    pending: usize,
    pub stats: DiskStats,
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
        if let Some(disk) = &mut cache.disk {
            disk.set_stamp(stamp);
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
            disk.owner = Some(self.clone());
            cache.disk = Some(disk);
        }
    }
}

impl Disk {
    pub fn new(store: Arc<dyn Store>, stamp: &str) -> Self {
        let (writes, write_rx) = channel::<Write>();
        let (reads, read_rx) = channel::<Read>();
        let (loaded_tx, loaded) = channel::<Loaded>();
        let (put_tx, put) = channel();
        let in_flight = Arc::new(AtomicUsize::new(0));
        let writer = {
            let (store, in_flight) = (store.clone(), in_flight.clone());
            // sched: later via disk (the files go to the preview's bake budget, out/baked/engine/)
            std::thread::Builder::new()
                .name("moga frame cache write".into())
                .spawn(move || {
                    while let Ok(mut w) = write_rx.recv() {
                        let kept = encode(&mut w, Duration::from_secs(5))
                            .is_some_and(|bytes| store.put(&w.name, &bytes));
                        in_flight.fetch_sub(1, Ordering::Relaxed);
                        let _ = put_tx.send((w.name, kept));
                    }
                })
                .ok()
        };
        // sched: ahead via ledger (what it reads is charged when the cache takes it in, FrameCache::tend)
        let reader = std::thread::Builder::new()
            .name("moga frame cache read".into())
            .spawn(move || {
                while let Ok(r) = read_rx.recv() {
                    let (w, h, _) = r.size;
                    let px = store.get(&r.name).and_then(|bytes| {
                        crate::baked::decode_bands(&r.name, &bytes, (w * h * 4) as usize).ok()
                    });
                    let loaded = Loaded {
                        key: r.key,
                        kept: r.kept,
                        name: r.name,
                        place: r.place,
                        edit: r.edit,
                        size: r.size,
                        px,
                    };
                    if loaded_tx.send(loaded).is_err() {
                        break;
                    }
                }
            })
            .ok();
        Self {
            stamp: stamp.to_owned(),
            writes,
            reads,
            loaded,
            in_flight,
            asked: HashSet::new(),
            written: HashSet::new(),
            writing: HashSet::new(),
            put,
            pending: 0,
            stats: DiskStats::default(),
            workers: Workers { writer, reader },
            owner: None,
        }
    }

    /// The project's files now stand as `stamp` names them: frames are named anew, and asked for again.
    pub fn set_stamp(&mut self, stamp: &str) {
        if stamp != self.stamp {
            self.stamp = stamp.to_owned();
            self.asked.clear();
        }
    }

    /// Whether frames of this format can be written: four bytes a pixel.
    pub fn takes(format: wgpu::TextureFormat) -> bool {
        format.block_copy_size(None) == Some(4)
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
            return;
        }
        if self.in_flight.load(Ordering::Relaxed) >= IN_FLIGHT {
            self.stats.skipped += 1;
            return;
        }
        let padded = (width * 4).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT)
            * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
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
        let write = Write {
            device: gpu.device.clone(),
            buffer,
            done,
            submitted,
            name: name.clone(),
            width,
            height,
        };
        if self.writes.send(write).is_err() {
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
        key: u128,
        place: Place,
        edit: u128,
        size: (u32, u32, wgpu::TextureFormat),
    ) {
        if !Self::takes(size.2) {
            return;
        }
        let name = name(key, &self.stamp, size.0, size.1, size.2);
        if !self.asked.insert(name.clone()) {
            return;
        }
        self.settle();
        let kept = self.written.contains(&name) && !self.writing.contains(&name);
        let read = Read {
            key,
            kept,
            place,
            edit,
            name,
            size,
        };
        if self.reads.send(read).is_ok() {
            self.pending += 1;
        }
    }

    /// Whether reads asked for are not answered yet.
    pub fn reading(&self) -> bool {
        self.pending > 0
    }

    fn finish(&mut self, (name, kept): (String, bool)) -> bool {
        self.writing.remove(&name);
        if kept {
            self.stats.written += 1;
            self.mark_written(name);
        }
        kept
    }

    fn settle(&mut self) {
        while let Ok(result) = self.put.try_recv() {
            self.finish(result);
        }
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
    pub fn take_loaded(&mut self) -> Vec<Loaded> {
        self.settle();
        let mut out = vec![];
        while let Ok(l) = self.loaded.try_recv() {
            self.pending = self.pending.saturating_sub(1);
            let (w, h, f) = l.size;
            let file = name(l.key, &self.stamp, w, h, f);
            if l.name != file {
                continue;
            }
            if l.px.is_some() {
                self.stats.read += 1;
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

/// The frame `w` copied back, as MOG2: None when its copy failed.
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

#[cfg(test)]
fn pending_write(gpu: &crate::gpu::Renderer) -> (Sender<bool>, Write) {
    let (tell, done) = channel();
    let write = Write {
        device: gpu.device.clone(),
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
        disk.writes.send(write).unwrap();
        assert!(!disk.put.recv_timeout(Duration::from_secs(2)).unwrap().1);
        assert_eq!(outstanding.load(Ordering::Relaxed), 0);
    }
    let (tell, write) = pending_write(&gpu);
    outstanding.fetch_add(1, Ordering::Relaxed);
    disk.writes.send(write).unwrap();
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
