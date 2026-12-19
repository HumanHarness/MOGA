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

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use super::Place;

/// Where frames are kept on disk, by name (`<32 hex digits>.rgba.z`). The Studio's stage keeps them through the
/// project's server, in `out/baked/engine/` within the preview's bake budget (`ops/engine-baked.ts`); [`Folder`]
/// keeps them in a folder of its own.
pub trait Store: Send + Sync {
    /// The bytes kept as `name`, if any; a read counts as a use, so the frame is among the last to go.
    fn get(&self, name: &str) -> Option<Vec<u8>>;
    /// Keeps `bytes` as `name`, whole or not at all, within the store's budget.
    fn put(&self, name: &str, bytes: &[u8]);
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

    fn put(&self, name: &str, bytes: &[u8]) {
        use crate::outside::cache::{LOW_WATER, folder_bytes, prune};
        if std::fs::create_dir_all(&self.dir).is_err() {
            return;
        }
        // counted before the first write, so it is not counted twice
        let mut held = self.bytes.lock().expect("folder bytes");
        let total = held.get_or_insert_with(|| folder_bytes(&self.dir));
        let path = self.dir.join(name);
        let part = self.dir.join(format!("{name}.{}.part", std::process::id()));
        if std::fs::write(&part, bytes).is_err() || std::fs::rename(&part, &path).is_err() {
            let _ = std::fs::remove_file(&part);
            return;
        }
        *total += bytes.len() as u64;
        if *total > self.budget {
            *total = prune(&self.dir, (self.budget as f64 * LOW_WATER) as u64);
        }
    }
}

/// Frames copied back from the GPU or queued to be written, at most: each holds a frame's pixels (33 MB at 4K).
pub const IN_FLIGHT: usize = 3;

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
    place: Place,
    edit: u128,
    name: String,
    size: (u32, u32, wgpu::TextureFormat),
}

/// A frame read: what was asked, and its pixels when the store had it whole.
pub(crate) struct Loaded {
    pub key: u128,
    pub place: Place,
    pub edit: u128,
    pub size: (u32, u32, wgpu::TextureFormat),
    pub px: Option<Vec<u8>>,
}

/// What a disk tier has done since it was made.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DiskStats {
    /// frames handed to the store
    pub written: u64,
    /// frames kept in memory only: [`IN_FLIGHT`] were on their way
    pub skipped: u64,
    /// frames read back whole
    pub read: u64,
    /// frames asked for that the store did not have, or had damaged
    pub missed: u64,
}

pub(crate) struct Disk {
    stamp: String,
    writes: Option<Sender<Write>>,
    reads: Sender<Read>,
    loaded: Receiver<Loaded>,
    /// frames copied back or queued to be written, not yet written
    in_flight: Arc<AtomicUsize>,
    /// files asked for and not yet read, or found missing (asked again only under another stamp)
    asked: HashSet<String>,
    /// files written under this stamp, by key: kept frames not to write again
    written: HashMap<u128, String>,
    written_count: Arc<AtomicUsize>,
    pub stats: DiskStats,
    writer: Option<std::thread::JoinHandle<()>>,
}

impl Disk {
    pub fn new(store: Arc<dyn Store>, stamp: &str) -> Self {
        let (writes, write_rx) = channel::<Write>();
        let (reads, read_rx) = channel::<Read>();
        let (loaded_tx, loaded) = channel::<Loaded>();
        let in_flight = Arc::new(AtomicUsize::new(0));
        let written_count = Arc::new(AtomicUsize::new(0));
        let writer = {
            let (store, in_flight, written) =
                (store.clone(), in_flight.clone(), written_count.clone());
            // sched: later via disk (the files go to the preview's bake budget, out/baked/engine/)
            std::thread::Builder::new()
                .name("moga frame cache write".into())
                .spawn(move || {
                    while let Ok(w) = write_rx.recv() {
                        if let Some(bytes) = encode(&w) {
                            store.put(&w.name, &bytes);
                            written.fetch_add(1, Ordering::Relaxed);
                        }
                        in_flight.fetch_sub(1, Ordering::Relaxed);
                    }
                })
                .ok()
        };
        // sched: ahead via ledger (what it reads is charged when the cache takes it in, FrameCache::tend)
        let _ = std::thread::Builder::new()
            .name("moga frame cache read".into())
            .spawn(move || {
                while let Ok(r) = read_rx.recv() {
                    let (w, h, _) = r.size;
                    let px = store.get(&r.name).and_then(|bytes| {
                        crate::baked::decode_bands(&r.name, &bytes, (w * h * 4) as usize).ok()
                    });
                    let loaded = Loaded {
                        key: r.key,
                        place: r.place,
                        edit: r.edit,
                        size: r.size,
                        px,
                    };
                    if loaded_tx.send(loaded).is_err() {
                        break;
                    }
                }
            });
        Self {
            stamp: stamp.to_owned(),
            writes: Some(writes),
            reads,
            loaded,
            in_flight,
            asked: HashSet::new(),
            written: HashMap::new(),
            written_count,
            stats: DiskStats::default(),
            writer,
        }
    }

    /// The project's files now stand as `stamp` names them: frames are named anew, and none written before is
    /// counted as written.
    pub fn set_stamp(&mut self, stamp: &str) {
        if stamp != self.stamp {
            self.stamp = stamp.to_owned();
            self.asked.clear();
            self.written.clear();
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
        if self.written.get(&key) == Some(&name) {
            return;
        }
        if self.in_flight.load(Ordering::Relaxed) >= IN_FLIGHT {
            self.stats.skipped += 1;
            return;
        }
        let Some(writes) = &self.writes else {
            return;
        };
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
        let (tell, done) = sync_channel(1);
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
        if writes.send(write).is_err() {
            self.in_flight.fetch_sub(1, Ordering::Relaxed);
            return;
        }
        self.written.insert(key, name);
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
        let _ = self.reads.send(Read {
            key,
            place,
            edit,
            name,
            size,
        });
    }

    /// The frames read since the last call, whole or missed.
    pub fn take_loaded(&mut self) -> Vec<Loaded> {
        self.stats.written = self.written_count.load(Ordering::Relaxed) as u64;
        let mut out = vec![];
        while let Ok(l) = self.loaded.try_recv() {
            let (w, h, f) = l.size;
            let file = name(l.key, &self.stamp, w, h, f);
            if l.px.is_some() {
                self.stats.read += 1;
                // read again if it goes from memory and is asked for again
                self.asked.remove(&file);
            } else {
                self.stats.missed += 1;
                // one written here may only have been on its way: asked again later. Any other stays missing, so
                // a stretch never kept is not asked for again every frame.
                if self.written.get(&l.key) == Some(&file) {
                    self.asked.remove(&file);
                }
            }
            out.push(l);
        }
        out
    }
}

impl Drop for Disk {
    fn drop(&mut self) {
        // the frames on their way are written before the cache goes (a player that closes keeps what it played)
        drop(self.writes.take());
        if let Some(writer) = self.writer.take() {
            let _ = writer.join();
        }
    }
}

/// The frame `w` copied back, as MOG2: None when its copy failed.
fn encode(w: &Write) -> Option<Vec<u8>> {
    // the copy is done, and its map's callback run, once its submission is
    w.device
        .poll(wgpu::PollType::Wait {
            submission_index: w.submitted.clone(),
            timeout: None,
        })
        .ok()?;
    if !w.done.try_recv().unwrap_or(false) {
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
