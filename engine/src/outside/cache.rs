//! A page's frames kept on disk, so a frame drawn once is not drawn again (docs/decisions/gpu-engine.md, "Html frames
//! kept"). [`Cached`] wraps an outside renderer: a frame asked for whose picture is kept is read back from disk into
//! its target, and the renderer is not asked; a frame the renderer draws exactly (`Got::Fresh`) is kept.
//!
//! A frame is named by what decides its pixels: the page's own folder (every file in it, by content), its src, size,
//! scale, frame rate, frame, length and parameters, the clock shim, and the mode. A page's files edited name new
//! frames, so the old ones are never shown again and age out. A preview takes an export's frame of the same size (the
//! same frame, waited for), never the other way round: a page may draw less in a preview (`moga.mode`). Pages on the
//! web (an http(s) src) are not kept: what they show can change without MOGA knowing.
//!
//! Frames are MOG2 files (crate::baked), `<dir>/<name>.rgba.z`, written on a thread of their own. Past the budget
//! the frames used longest ago go first, down to four fifths of it, as the other caches of out/baked/ do.
//!
//! Drawing never waits for that thread: a frame is not kept when [`QUEUE`] others wait to be written or the memory
//! account ([`crate::memory`]) has no room for its copies. It is drawn again the next time it is asked for.

use super::{Got, Mode, OutsideRenderer, Request, Target};
use crate::memory::{Charge, Class, Ledger};
use std::cell::LazyCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};
use std::time::{Duration, SystemTime};

/// A frame to keep: its name, its pixels, its width, and what its copies take of the memory account.
type Keep = (String, Vec<u8>, u32, Charge);

/// What the writer is handed.
enum Write {
    Frame(Keep),
    /// take these frames away again
    Forget(Vec<String>),
    /// say whether every frame handed over since this was last asked is on disk
    Saved(mpsc::Sender<bool>),
}

/// How long [`OutsideRenderer::saved`] waits for the writer: past it the frames are not said to be on disk, so a disk
/// that hangs does not hold up the pages a preview asks for next.
const SAVED: Duration = Duration::from_secs(2);

/// How many of a page's frames kept since it was opened are known by name, to be taken away should it turn out to do
/// what its clock does not reach. It nearly always shows that as it loads, before any is kept.
const RECENT: usize = 10_000;

/// Frames waiting for the writer, at most: enough for the pages of one frame, handed over together. The end of a run
/// waits for no more than these and the one being written.
const QUEUE: usize = 4;

pub(crate) const SUFFIX: &str = ".rgba.z";
/// Past its budget the folder drops to this share of it, so a long run does not drop a frame for every one it keeps.
pub(crate) const LOW_WATER: f64 = 0.8;

/// How a page's frames were come by, for a report.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Counts {
    /// read from disk
    pub kept: usize,
    /// asked of the renderer
    pub drawn: usize,
    /// drawn and handed to the writer
    pub written: usize,
    /// drawn and not kept: the writer was behind, memory had no room for the copies, or the page was edited meanwhile
    pub skipped: usize,
    /// drawn and not kept, as the page may draw it otherwise the next time ([`OutsideRenderer::live`])
    pub live: usize,
}

/// A frame drawn exactly into a texture, being copied back to be kept.
struct Copy {
    name: String,
    width: u32,
    height: u32,
    buffer: wgpu::Buffer,
    charge: Charge,
}

/// A file of a page's folder, hashed: again only when its size or time changes.
struct Seen {
    len: u64,
    modified: Option<SystemTime>,
    hash: u128,
}

type Renderer = Result<Box<dyn OutsideRenderer>, String>;
type Start = Box<dyn FnOnce() -> Renderer>;

/// An outside renderer whose exact frames are kept on disk (see the module).
pub struct Cached {
    inner: LazyCell<Renderer, Start>,
    /// the project's folder, which a page's src is relative to
    base: PathBuf,
    /// the folder whose moga.json says which domains its pages may read
    settings: PathBuf,
    dir: PathBuf,
    /// each file of the pages' folders, hashed, and each folder's hash as this frame found it
    files: HashMap<PathBuf, Seen>,
    folders: HashMap<PathBuf, u128>,
    /// the hash of the files each page the renderer was asked for was opened from, by src
    opened: HashMap<String, u128>,
    /// the frames of each page kept since this began, by src
    recent: HashMap<String, Vec<String>>,
    /// The page server asks twice in one frame, before and after pumping the browser.
    holds: HashMap<Target, String>,
    preview_cache: Option<bool>,
    copies: Vec<Copy>,
    /// whether a frame since the last pump was asked of the renderer: a frame whose pages were all kept waits for none
    asked: bool,
    writer: Option<(mpsc::SyncSender<Write>, std::thread::JoinHandle<()>)>,
    /// the device of the copies back, waited for on it once a frame is done
    device: Option<(wgpu::Device, wgpu::Queue)>,
    /// the command buffers the system had stopped when copies were last handed on ([`crate::gpu::stopped`])
    stopped: u64,
    counts: std::rc::Rc<std::cell::Cell<Counts>>,
    ledger: Arc<Ledger>,
}

impl Cached {
    /// The folder whose moga.json says which domains a page may read, in place of the project's: an export's own copy.
    pub fn settings(mut self, dir: impl Into<PathBuf>) -> Self {
        self.settings = dir.into();
        self
    }

    /// Keep exact frames in `dir` (made if missing), at most `budget` bytes. Start the
    /// browser only on a miss. CEF can start once per process, so keep a failure too.
    pub fn new(
        start: impl FnOnce() -> Renderer + 'static,
        base: impl Into<PathBuf>,
        dir: impl Into<PathBuf>,
        budget: u64,
    ) -> Result<Self, String> {
        let (base, dir) = (base.into(), dir.into());
        std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        let (send, take) = mpsc::sync_channel(QUEUE);
        let at = dir.clone();
        let writer = std::thread::Builder::new()
            .name("moga page frames".into())
            .spawn(move || write_frames(&at, budget, take))
            .map_err(|e| format!("page frames: {e}"))?;
        Ok(Self {
            inner: LazyCell::new(Box::new(start)),
            settings: base.clone(),
            base,
            dir,
            files: HashMap::new(),
            folders: HashMap::new(),
            opened: HashMap::new(),
            recent: HashMap::new(),
            holds: HashMap::new(),
            preview_cache: None,
            copies: vec![],
            asked: false,
            writer: Some((send, writer)),
            device: None,
            stopped: 0,
            counts: Default::default(),
            ledger: Ledger::shared(),
        })
    }

    /// How its frames were come by so far, read as it goes (the renderer itself is handed to the engine).
    pub fn counts(&self) -> std::rc::Rc<std::cell::Cell<Counts>> {
        self.counts.clone()
    }

    fn count(&self, f: impl FnOnce(&mut Counts)) {
        let mut c = self.counts.get();
        f(&mut c);
        self.counts.set(c);
    }

    /// The hash of every file in `folder` and below, by path and content; a file hashed before is hashed again only
    /// when its size or time changed. Hidden files, `node_modules` and the project's own `out/` are left out. The
    /// domains the project's pages may read from are hashed with them.
    fn folder_hash(&mut self, folder: &Path) -> Result<u128, String> {
        if let Some(h) = self.folders.get(folder) {
            return Ok(*h);
        }
        // the project's own out/ (the frames kept here among them), as the folders walked name it: canonical
        let out = self
            .base
            .canonicalize()
            .unwrap_or_else(|_| self.base.clone())
            .join("out");
        let mut paths = vec![];
        let mut stack = vec![folder.to_path_buf()];
        while let Some(d) = stack.pop() {
            let entries = std::fs::read_dir(&d).map_err(|e| format!("{}: {e}", d.display()))?;
            for e in entries.flatten() {
                let name = e.file_name();
                let name = name.to_string_lossy();
                let path = e.path();
                if name.starts_with('.') || name == "node_modules" || path == out {
                    continue;
                }
                match e.file_type() {
                    Ok(t) if t.is_dir() => stack.push(path),
                    Ok(t) if t.is_file() => paths.push(path),
                    _ => {}
                }
            }
        }
        let mut files = vec![];
        for path in paths {
            let meta = std::fs::metadata(&path).map_err(|e| format!("{}: {e}", path.display()))?;
            let modified = meta.modified().ok();
            let same = self.files.get(&path).is_some_and(|s| {
                s.len == meta.len() && s.modified == modified && modified.is_some()
            });
            if !same {
                let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
                let hash = xxhash_rust::xxh3::xxh3_128(&bytes);
                self.files.insert(
                    path.clone(),
                    Seen {
                        len: meta.len(),
                        modified,
                        hash,
                    },
                );
            }
            // '/' between names on every system, so a page names the same frames everywhere
            let rel = path.strip_prefix(folder).unwrap_or(&path);
            let rel: Vec<_> = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect();
            files.push((rel.join("/"), self.files[&path].hash));
        }
        // what the project lets its pages read from the web decides what they show, as their files do
        let domains = super::domains::of_project(&self.settings);
        if !domains.is_empty() {
            let said = xxhash_rust::xxh3::xxh3_128(domains.join("\n").as_bytes());
            files.push((super::domains::HASHED_AS.to_owned(), said));
        }
        let hash = super::folder_hash(files.iter().map(|(p, h)| (p.as_str(), *h)));
        self.folders.insert(folder.to_path_buf(), hash);
        Ok(hash)
    }

    /// The folder of the page `src`. None for a page not kept (on the web, or not found).
    fn folder_of(&self, src: &str) -> Option<PathBuf> {
        if !super::kept(src) {
            return None;
        }
        let base = self.base.canonicalize().ok()?;
        let file = base.join(src).canonicalize().ok()?;
        if !file.starts_with(&base) {
            return None;
        }
        Some(file.parent()?.to_path_buf())
    }

    /// The hash of the page's files as this frame found them. None for a page not kept.
    fn files_of(&mut self, src: &str) -> Option<u128> {
        let folder = self.folder_of(src)?;
        self.folder_hash(&folder).ok()
    }

    /// Whether the page's files are still those of `files`, looked at again now.
    fn unchanged(&mut self, src: &str, files: u128) -> bool {
        if let Some(folder) = self.folder_of(src) {
            self.folders.remove(&folder);
        }
        self.files_of(src) == Some(files)
    }

    /// The kept frame `name` into `target`; false when there is none (or it no longer reads, and is removed).
    fn read(&mut self, name: &str, target: &Target) -> bool {
        let (w, h) = target.size();
        let file = format!("{name}{SUFFIX}");
        let path = self.dir.join(&file);
        let size = (w * h * 4) as usize;
        let Ok(meta) = std::fs::metadata(&path) else {
            return false;
        };
        if meta.len() > (size + size / 100 + 1024) as u64 {
            let _ = std::fs::remove_file(&path);
            return false;
        }
        let Ok(bytes) = std::fs::read(&path) else {
            return false;
        };
        let Ok(px) = crate::baked::decode_bands(&file, &bytes, size) else {
            let _ = std::fs::remove_file(&path);
            return false;
        };
        match target {
            Target::Texture { queue, texture, .. } => queue.write_texture(
                texture.as_image_copy(),
                &px,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(w * 4),
                    rows_per_image: None,
                },
                wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
            ),
            Target::Pixels(pixels) => pixels.set(px),
        }
        // used now: the last to go past the budget
        if let Ok(f) = std::fs::File::options().write(true).open(&path) {
            let _ = f.set_modified(SystemTime::now());
        }
        true
    }

    /// Keeps the frame drawn into `target` as `name`, if memory has room for its copies. A texture's is copied back,
    /// and handed to the writer once the frame is done ([`OutsideRenderer::end_frame`]).
    fn keep(&mut self, name: String, target: &Target) {
        let (width, height) = target.size();
        // the mapped copy of a texture, its pixels and at worst as much encoded, until it is written
        let (row, copies) = match target {
            Target::Texture { .. } => ((width * 4).div_ceil(256) * 256, 3),
            Target::Pixels(_) => (width * 4, 2),
        };
        let bytes = u64::from(row) * u64::from(height) * copies;
        if !self.ledger.room_for(Class::Later, bytes) {
            self.count(|c| c.skipped += 1);
            return;
        }
        let charge = self.ledger.charge(Class::Later, bytes);
        match target {
            Target::Texture {
                device,
                queue,
                texture,
            } => {
                self.device = Some((device.clone(), queue.clone()));
                self.copy_back(device, queue, texture, name, charge);
            }
            Target::Pixels(pixels) => {
                let rgba = pixels.rgba().to_vec();
                self.hand((name, rgba, width, charge));
            }
        }
    }

    /// Hands a frame to the writer, unless it is behind.
    fn hand(&self, keep: Keep) {
        let sent = (self.writer.as_ref())
            .is_some_and(|(send, _)| send.try_send(Write::Frame(keep)).is_ok());
        self.count(|c| {
            if sent {
                c.written += 1;
            } else {
                c.skipped += 1;
            }
        });
    }

    /// Starts copying `texture` back, to be kept as `name`.
    fn copy_back(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        texture: &wgpu::Texture,
        name: String,
        charge: Charge,
    ) {
        let (width, height) = (texture.width(), texture.height());
        let padded = (width * 4).div_ceil(256) * 256;
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga-gpu page frame kept"),
            size: (padded * height) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = device.create_command_encoder(&Default::default());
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
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([enc.finish()]);
        buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        self.copies.push(Copy {
            name,
            width,
            height,
            buffer,
            charge,
        });
    }

    /// The copies started this frame, handed to the writer: their maps are done once the device has been polled.
    fn hand_copies(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) {
        if self.copies.is_empty() {
            return;
        }
        if crate::gpu::poll(device, wgpu::PollType::wait_indefinitely()).is_err() {
            self.copies.clear();
            return;
        }
        // one may be of a page the GPU never drew: none is kept
        let stopped = crate::gpu::stopped(queue);
        if stopped != std::mem::replace(&mut self.stopped, stopped) {
            self.copies.clear();
            return;
        }
        for c in std::mem::take(&mut self.copies) {
            let row = (c.width * 4) as usize;
            let padded = row.div_ceil(256) * 256;
            // a copy whose map failed is not kept, as when the poll fails: the page draws that frame again
            let Ok(data) = c.buffer.slice(..).get_mapped_range() else {
                continue;
            };
            let mut px = Vec::with_capacity(row * c.height as usize);
            for y in 0..c.height as usize {
                px.extend_from_slice(&data[y * padded..y * padded + row]);
            }
            drop(data);
            self.hand((c.name, px, c.width, c.charge));
        }
    }
}

impl OutsideRenderer for Cached {
    fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String> {
        let export = request.mode == Mode::Export;
        let native = !export && self.preview_cache.is_some();
        let files = self.files_of(request.src);
        let own = files
            .filter(|_| !native || self.preview_cache == Some(true))
            .map(|f| match native {
                true => super::preview_name(request, f),
                false => super::frame_name(request, f, export),
            });
        if let Some((own, files)) = own.as_ref().zip(files) {
            let export_name = (!export && !native).then(|| super::frame_name(request, files, true));
            for name in export_name.iter().chain([own]) {
                if self.holds.get(target) == Some(name) {
                    return Ok(Got::Fresh);
                }
                if self.read(name, target) {
                    if let Some(Ok(inner)) = LazyCell::get_mut(&mut self.inner) {
                        inner.overwritten(target);
                    }
                    self.holds.insert(target.clone(), name.clone());
                    self.count(|c| c.kept += 1);
                    return Ok(Got::Fresh);
                }
            }
        }
        self.holds.remove(target);
        self.asked = true;
        let inner = self.inner.as_mut().map_err(|error| error.clone())?;
        // a page kept open since before an edit still shows what it was opened from
        if let Some(files) = files
            && (self.opened.insert(request.src.to_owned(), files)).is_some_and(|was| was != files)
        {
            inner.edited(request.src);
        }
        let got = inner.frame(request, target)?;
        let live = inner.live(request.src).is_some();
        if got == Got::Fresh {
            self.count(|c| c.drawn += 1);
            if live {
                self.count(|c| c.live += 1);
            } else if let Some((own, files)) = own.zip(files) {
                if self.unchanged(request.src, files) {
                    let recent = self.recent.entry(request.src.to_owned()).or_default();
                    if recent.len() < RECENT {
                        recent.push(own.clone());
                    }
                    self.holds.insert(target.clone(), own.clone());
                    self.keep(own, target);
                } else {
                    // edited while it drew: the picture, and the page open, may be of either, so the one has no name
                    // to be kept under and the other is opened again
                    self.count(|c| c.skipped += 1);
                    if let Some(Ok(inner)) = LazyCell::get_mut(&mut self.inner) {
                        inner.edited(request.src);
                    }
                }
            }
        }
        Ok(got)
    }

    fn parts(
        &mut self,
        request: &Request,
        area: [f64; 4],
        left: &mut dyn FnMut() -> bool,
    ) -> Result<String, String> {
        let files = self.files_of(request.src);
        let inner = self.inner.as_mut().map_err(|error| error.clone())?;
        // a page kept open since before an edit still says what it was opened from
        if let Some(files) = files
            && (self.opened.insert(request.src.to_owned(), files)).is_some_and(|was| was != files)
        {
            inner.edited(request.src);
        }
        inner.parts(request, area, left)
    }

    fn pump(&mut self, budget: Duration, first: bool) {
        if std::mem::take(&mut self.asked)
            && let Some(Ok(inner)) = LazyCell::get_mut(&mut self.inner)
        {
            inner.pump(budget, first);
        }
    }

    fn preview_cache(&mut self, persistent: bool) {
        self.preview_cache = Some(persistent);
    }

    fn page_name(&self, target: &Target) -> Option<&str> {
        self.holds.get(target).map(String::as_str)
    }

    fn end_frame(&mut self) {
        if let Some((device, queue)) = self.device.take() {
            self.hand_copies(&device, &queue);
        }
        if let Some(Ok(inner)) = LazyCell::get_mut(&mut self.inner) {
            // a page seen only now doing what its clock does not reach: what it drew before is no surer
            self.recent.retain(|src, names| {
                if inner.live(src).is_none() {
                    return true;
                }
                // the writer is behind: asked again after the next frame
                let forget = Write::Forget(std::mem::take(names));
                match (self.writer.as_ref()).map(|(send, _)| send.try_send(forget)) {
                    Some(Err(mpsc::TrySendError::Full(Write::Forget(back)))) => {
                        *names = back;
                        true
                    }
                    _ => false,
                }
            });
            inner.end_frame();
        }
        // A bake draws into a fresh target. Keeping its key would keep the whole picture alive.
        self.preview_cache = None;
        self.holds.clear();
        // a page's files may change before the next frame (the Studio edits them): found again then
        self.folders.clear();
        self.asked = false;
    }

    fn saved(&mut self) -> bool {
        let (say, said) = mpsc::channel();
        (self.writer.as_ref()).is_some_and(|(send, _)| send.try_send(Write::Saved(say)).is_ok())
            && said.recv_timeout(SAVED).unwrap_or(false)
    }

    fn finish_writes(&mut self) {
        if let Some((send, writer)) = self.writer.take() {
            drop(send);
            let _ = writer.join();
        }
    }

    fn live(&self, src: &str) -> Option<String> {
        LazyCell::get(&self.inner)?.as_ref().ok()?.live(src)
    }

    fn edited(&mut self, src: &str) {
        if let Some(Ok(inner)) = LazyCell::get_mut(&mut self.inner) {
            inner.edited(src);
        }
    }

    fn reloads(&self) -> usize {
        LazyCell::get(&self.inner)
            .and_then(|r| r.as_ref().ok())
            .map_or(0, |inner| inner.reloads())
    }

    fn opened(&self) -> usize {
        LazyCell::get(&self.inner)
            .and_then(|r| r.as_ref().ok())
            .map_or(0, |inner| inner.opened())
    }
}

impl Drop for Cached {
    fn drop(&mut self) {
        self.finish_writes();
    }
}

/// The writer's thread: each frame as MOG2, written to a part file and renamed (a reader never sees half of one),
/// then the folder brought within `budget`.
fn write_frames(dir: &Path, budget: u64, take: mpsc::Receiver<Write>) {
    let mut bytes = folder_bytes(dir);
    let mut saved = true;
    while let Ok(write) = take.recv() {
        let (name, px, width, _charge) = match write {
            Write::Frame(keep) => keep,
            Write::Forget(names) => {
                for name in names {
                    let _ = std::fs::remove_file(dir.join(format!("{name}{SUFFIX}")));
                }
                bytes = folder_bytes(dir);
                continue;
            }
            Write::Saved(say) => {
                let _ = say.send(std::mem::replace(&mut saved, true));
                continue;
            }
        };
        let file = format!("{name}{SUFFIX}");
        let path = dir.join(&file);
        if path.exists() {
            continue;
        }
        let data = crate::baked::encode(&file, &px, width as usize);
        if !crate::disk_room::leaves_room(dir, data.len() as u64) {
            saved = false;
            continue;
        }
        let part = dir.join(format!("{file}.{}.part", std::process::id()));
        if std::fs::write(&part, &data).is_err() || std::fs::rename(&part, &path).is_err() {
            let _ = std::fs::remove_file(&part);
            saved = false;
            continue;
        }
        bytes += data.len() as u64;
        if bytes > budget {
            bytes = prune(dir, (budget as f64 * LOW_WATER) as u64).0;
        }
    }
}

fn frames(dir: &Path) -> Vec<(PathBuf, u64, SystemTime)> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return vec![];
    };
    entries
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(SUFFIX))
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            Some((
                e.path(),
                m.len(),
                m.modified().unwrap_or(SystemTime::UNIX_EPOCH),
            ))
        })
        .collect()
}

pub(crate) fn folder_bytes(dir: &Path) -> u64 {
    frames(dir).iter().map(|f| f.1).sum()
}

/// Removes the frames used longest ago until the folder holds at most `to` bytes: the bytes it holds then, and when
/// the last of the frames removed had been used.
pub(crate) fn prune(dir: &Path, to: u64) -> (u64, Option<SystemTime>) {
    let mut all = frames(dir);
    all.sort_by_key(|f| f.2);
    let mut bytes: u64 = all.iter().map(|f| f.1).sum();
    let mut newest = None;
    for (path, len, used) in all {
        if bytes <= to {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            bytes -= len;
            newest = Some(used);
        }
    }
    (bytes, newest)
}

#[cfg(test)]
mod tests {
    use super::super::Pixels;
    use super::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    /// Draws each frame asked for as a flat colour from its frame number, and counts what it was asked.
    struct Flat(Rc<RefCell<Vec<i64>>>);

    impl OutsideRenderer for Flat {
        fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String> {
            let n = (request.t * request.fps + 1e-6).floor() as i64;
            self.0.borrow_mut().push(n);
            let (w, h) = target.size();
            let px: Vec<u8> = (0..w * h)
                .flat_map(|i| [n as u8, (i % 251) as u8, 7, 255])
                .collect();
            match target {
                Target::Texture { queue, texture, .. } => queue.write_texture(
                    texture.as_image_copy(),
                    &px,
                    wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(w * 4),
                        rows_per_image: None,
                    },
                    wgpu::Extent3d {
                        width: w,
                        height: h,
                        depth_or_array_layers: 1,
                    },
                ),
                Target::Pixels(pixels) => pixels.set(px),
            }
            Ok(Got::Fresh)
        }
    }

    fn tempdir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("moga-page-cache-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("pages/box")).unwrap();
        std::fs::write(d.join("pages/box/index.html"), "<p>box</p>").unwrap();
        std::fs::write(d.join("pages/box/box.css"), "p{color:red}").unwrap();
        d
    }

    fn read_back(t: &Target) -> Vec<u8> {
        let device = match t {
            Target::Texture { device, .. } => device,
            Target::Pixels(pixels) => return pixels.rgba().to_vec(),
        };
        let mut c = Cached {
            preview_cache: None,
            inner: LazyCell::new(Box::new(|| unreachable!())),
            base: PathBuf::new(),
            settings: PathBuf::new(),
            dir: PathBuf::new(),
            files: HashMap::new(),
            folders: HashMap::new(),
            opened: HashMap::new(),
            recent: HashMap::new(),
            holds: HashMap::new(),
            copies: vec![],
            asked: false,
            writer: None,
            device: None,
            stopped: 0,
            counts: Default::default(),
            ledger: Arc::default(),
        };
        c.keep(String::new(), t);
        let copy = c.copies.pop().unwrap();
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let row = (copy.width * 4) as usize;
        let padded = row.div_ceil(256) * 256;
        let data = copy.buffer.slice(..).get_mapped_range().unwrap();
        (0..copy.height as usize)
            .flat_map(|y| data[y * padded..y * padded + row].to_vec())
            .collect()
    }

    fn texture(gpu: &(wgpu::Device, wgpu::Queue), w: u32, h: u32) -> Target {
        let (device, queue) = gpu.clone();
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::COPY_SRC
                | wgpu::TextureUsages::COPY_DST
                | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        Target::Texture {
            device,
            queue,
            texture,
        }
    }

    /// Until every frame handed over is on disk: its memory is given back only then.
    fn written(cache: &Cached) {
        while cache.ledger.held(Class::Later) > 0 {
            std::thread::yield_now();
        }
    }

    #[test]
    fn page_texture_monkey_releases_each_batch_and_reuses_a_second_ask() {
        let Ok((_, device, queue)) = pollster::block_on(crate::gpu::device(None)) else {
            eprintln!("no GPU adapter: skipped");
            return;
        };
        let gpu = (device, queue);
        let project = tempdir("textures");
        let mut cache = Cached::new(
            || Ok(Box::new(Flat(Default::default()))),
            &project,
            project.join("out/baked/pages"),
            1 << 30,
        )
        .unwrap();
        cache.ledger = Arc::default();
        let mut seed = 0x12ce_f00du32;
        let mut random = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed >> 16
        };
        let mut expected = std::collections::HashSet::new();
        for step in 0..32 {
            let preview = random() % 2 == 0;
            let mut batch = Vec::new();
            for _ in 0..1 + random() % 3 {
                // Keep the modes disjoint so a newly written export cannot supersede a preview between asks.
                let frame = random() % 8 + if preview { 8 } else { 0 };
                let w = 16 + random() % 3 * 16;
                // into a texture, as an export draws, or into memory, as the page server does
                let target = if random() % 2 == 0 {
                    texture(&gpu, w, 16)
                } else {
                    Target::Pixels(Pixels::new(w, 16))
                };
                let request = Request {
                    src: "pages/box/index.html",
                    t: f64::from(frame) / 30.0,
                    fps: 30.0,
                    css: [w, 16],
                    scale: 1.0,
                    params: &[],
                    duration: 2.0,
                    mode: if preview {
                        Mode::Preview {
                            budget: Duration::ZERO,
                        }
                    } else {
                        Mode::Export
                    },
                };
                assert_eq!(cache.frame(&request, &target), Ok(Got::Fresh));
                let files = cache.files_of(request.src).unwrap();
                expected.insert(super::super::frame_name(&request, files, !preview));
                batch.push((target, request, frame));
            }
            if preview {
                let before = cache.counts().get();
                cache.pump(Duration::ZERO, false);
                for (target, request, _) in &batch {
                    assert_eq!(cache.frame(request, target), Ok(Got::Fresh));
                }
                assert_eq!(cache.counts().get(), before, "second ask at step {step}");
            }
            cache.end_frame();
            written(&cache);
            assert!(cache.holds.is_empty(), "retained targets at step {step}");
            for (target, _, frame) in batch {
                assert_eq!(read_back(&target)[0], frame as u8);
            }
        }
        cache.finish_writes();
        assert_eq!(
            frames(&project.join("out/baked/pages")).len(),
            expected.len()
        );
        drop(cache);
        let _ = std::fs::remove_dir_all(project);
    }

    #[test]
    fn a_frame_drawn_once_is_read_back_after_and_an_edit_draws_it_again() {
        let Ok((_, device, queue)) = pollster::block_on(crate::gpu::device(None)) else {
            eprintln!("no GPU adapter: skipped");
            return;
        };
        let gpu = (device, queue);
        kept_and_edited("kept-texture", || texture(&gpu, 40, 20));
    }

    /// As the page server keeps them: with no GPU device at all.
    #[test]
    fn a_frame_drawn_into_memory_is_kept_the_same_way() {
        kept_and_edited("kept-memory", || Target::Pixels(Pixels::new(40, 20)));
    }

    /// A browser: a page keeps the document it was opened from until it is told that its files are others. Now and
    /// then the files are edited while it draws.
    struct Browser {
        page: PathBuf,
        shows: Option<u8>,
        /// what the next frame drawn is to find the page edited to, before it or after it
        meanwhile: Rc<std::cell::Cell<Option<(bool, u8)>>>,
    }

    impl Browser {
        fn write(page: &Path, version: u8) {
            // another length each time: a file's time may not move between two writes
            std::fs::write(page, "x".repeat(usize::from(version))).unwrap();
        }
    }

    impl OutsideRenderer for Browser {
        fn frame(&mut self, _: &Request, target: &Target) -> Result<Got, String> {
            let edit = self.meanwhile.take();
            if let Some((true, to)) = edit {
                Self::write(&self.page, to);
            }
            let page = &self.page;
            let version =
                *(self.shows).get_or_insert_with(|| std::fs::metadata(page).unwrap().len() as u8);
            if let Some((false, to)) = edit {
                Self::write(&self.page, to);
            }
            let Target::Pixels(pixels) = target else {
                unreachable!("drawn into memory here")
            };
            let (w, h) = pixels.size();
            pixels.set(vec![version; (w * h * 4) as usize]);
            Ok(Got::Fresh)
        }

        fn edited(&mut self, _: &str) {
            self.shows = None;
        }
    }

    /// Edits, undone and made again, between frames and in the middle of them: a frame shows the files as they are,
    /// from disk or drawn, unless they changed while it was drawn.
    #[test]
    fn page_edit_monkey_never_shows_or_keeps_the_page_as_it_was() {
        let project = tempdir("edits");
        let page = project.join("pages/box/index.html");
        for seed in [0x0ed1u32, 0x2416, 0x0f24, 7] {
            let dir = project.join(format!("out/baked/pages-{seed}"));
            let mut random = {
                let mut state = seed;
                move |n: u32| {
                    state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                    (state >> 16) % n
                }
            };
            let meanwhile = Rc::new(std::cell::Cell::new(None));
            let start = |meanwhile: &Rc<std::cell::Cell<Option<(bool, u8)>>>| {
                let (page, meanwhile) = (page.clone(), meanwhile.clone());
                let browser = move || {
                    Ok(Box::new(Browser {
                        page,
                        shows: None,
                        meanwhile,
                    }) as Box<dyn OutsideRenderer>)
                };
                let mut cache = Cached::new(browser, &project, &dir, 1 << 30).unwrap();
                cache.ledger = Arc::default();
                cache
            };
            let mut now = 1u8;
            Browser::write(&page, now);
            let mut cache = start(&meanwhile);
            let mut kept = 0;
            for step in 0..400 {
                match random(8) {
                    0 => {
                        now = 1 + random(2) as u8;
                        Browser::write(&page, now);
                    }
                    1 => {
                        written(&cache);
                        kept += cache.counts().get().kept;
                        drop(cache);
                        cache = start(&meanwhile);
                    }
                    _ => {
                        let edit = (random(6) == 0).then(|| (random(2) == 0, 1 + random(2) as u8));
                        meanwhile.set(edit);
                        let request = Request {
                            src: "pages/box/index.html",
                            t: f64::from(random(40)) / 30.0,
                            fps: 30.0,
                            css: [4, 4],
                            scale: 1.0,
                            params: &[],
                            duration: 2.0,
                            mode: Mode::Export,
                        };
                        let target = Target::Pixels(Pixels::new(4, 4));
                        assert_eq!(cache.frame(&request, &target), Ok(Got::Fresh));
                        cache.end_frame();
                        written(&cache);
                        let shown = read_back(&target)[0];
                        // taken only when the browser was asked
                        let edited = edit.filter(|_| meanwhile.take().is_none());
                        assert!(
                            shown == now || edited.is_some(),
                            "seed {seed}, step {step}: shows {shown} of {now}"
                        );
                        now = edited.map_or(now, |(_, to)| to);
                    }
                }
            }
            assert!(kept > 0, "nothing came from disk");
        }
        let _ = std::fs::remove_dir_all(project);
    }

    /// A page is seen reaching past its clock at some frame, as one that opens a socket when it is clicked through.
    #[test]
    fn page_live_monkey_keeps_no_frame_of_a_page_once_it_is_seen_live() {
        struct Turns {
            at: i64,
            live: bool,
        }
        impl OutsideRenderer for Turns {
            fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String> {
                self.live |= (request.t * request.fps).round() as i64 >= self.at;
                Flat(Default::default()).frame(request, target)
            }
            fn live(&self, _: &str) -> Option<String> {
                self.live.then(|| "opens a live connection".into())
            }
        }
        let project = tempdir("live");
        let mut state = 0x0f24u32;
        let mut random = |n: u32| {
            state = state.wrapping_mul(1664525).wrapping_add(1013904223);
            (state >> 16) % n
        };
        for round in 0..24 {
            let dir = project.join(format!("out/baked/pages-{round}"));
            let at = i64::from(random(30));
            let mut cache = Cached::new(
                move || Ok(Box::new(Turns { at, live: false })),
                &project,
                &dir,
                1 << 30,
            )
            .unwrap();
            cache.ledger = Arc::default();
            let mut seen = false;
            for _ in 0..40 {
                let frame = random(20);
                let request = Request {
                    src: "pages/box/index.html",
                    t: f64::from(frame) / 30.0,
                    fps: 30.0,
                    css: [8, 8],
                    scale: 1.0,
                    params: &[],
                    duration: 2.0,
                    mode: Mode::Export,
                };
                let target = Target::Pixels(Pixels::new(8, 8));
                cache.frame(&request, &target).unwrap();
                cache.end_frame();
                seen |= i64::from(frame) >= at;
                assert!(cache.saved());
                assert_eq!(cache.live("pages/box/index.html").is_some(), seen);
                assert_eq!(
                    frames(&dir).is_empty(),
                    seen,
                    "round {round}: live from {at}"
                );
            }
        }
        let _ = std::fs::remove_dir_all(project);
    }

    fn kept_and_edited(tag: &str, new_target: impl Fn() -> Target) {
        let project = tempdir(tag);
        let request = |t: f64, mode| Request {
            src: "pages/box/index.html",
            t,
            fps: 30.0,
            css: [20, 10],
            scale: 2.0,
            params: &[],
            duration: 2.0,
            mode,
        };
        let preview = Mode::Preview {
            budget: Duration::ZERO,
        };
        let run = |frames: &[(f64, Mode)]| {
            let asked = Rc::new(RefCell::new(vec![]));
            let starts = Rc::new(std::cell::Cell::new(0));
            let started = starts.clone();
            let calls = asked.clone();
            let mut c = Cached::new(
                move || {
                    started.set(started.get() + 1);
                    Ok(Box::new(Flat(calls)))
                },
                &project,
                project.join("out/baked/pages"),
                1 << 30,
            )
            .unwrap();
            let mut seen = vec![];
            for (t, mode) in frames {
                let target = new_target();
                assert_eq!(c.frame(&request(*t, *mode), &target), Ok(Got::Fresh));
                c.end_frame();
                seen.push(read_back(&target));
            }
            c.pump(Duration::ZERO, false);
            assert_eq!(c.reloads(), 0);
            let counts = c.counts().get();
            assert_eq!(starts.get(), usize::from(counts.drawn > 0));
            drop(c);
            (asked.take(), counts, seen)
        };
        // an export draws every frame and keeps it
        let (asked, counts, drawn) = run(&[(0.0, Mode::Export), (1.0 / 30.0, Mode::Export)]);
        assert_eq!(asked, vec![0, 1]);
        assert_eq!(
            counts,
            Counts {
                kept: 0,
                drawn: 2,
                written: 2,
                skipped: 0,
                live: 0,
            }
        );
        // the same export again draws none, and shows the same pixels; a preview takes the export's frames too
        let (asked, counts, again) = run(&[(0.0, Mode::Export), (1.0 / 30.0, preview)]);
        assert_eq!(asked, Vec::<i64>::new());
        assert_eq!(counts.kept, 2);
        assert_eq!(again, drawn);
        // A failed browser start is terminal for misses, but warm frames stay usable.
        let attempts = Rc::new(std::cell::Cell::new(0));
        let counter = attempts.clone();
        let mut failed = Cached::new(
            move || {
                counter.set(counter.get() + 1);
                Err("no browser".into())
            },
            &project,
            project.join("out/baked/pages"),
            1 << 30,
        )
        .unwrap();
        let mut seed = 0xbac0u32;
        let target = new_target();
        let mut missed = false;
        for step in 0..64 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let frame = if step == 0 { 0 } else { seed >> 30 };
            let mode = if seed & 1 == 0 { preview } else { Mode::Export };
            let result = failed.frame(&request(f64::from(frame) / 30.0, mode), &target);
            if frame < 2 {
                assert_eq!(result, Ok(Got::Fresh));
            } else {
                missed = true;
                assert_eq!(result, Err("no browser".into()));
            }
            failed.pump(Duration::ZERO, false);
            failed.end_frame();
            assert_eq!(attempts.get(), usize::from(missed));
        }
        assert!(missed);
        drop(failed);
        // a frame only previewed is kept for previews, not exports
        let (asked, _, _) = run(&[(2.0 / 30.0, preview)]);
        assert_eq!(asked, vec![2]);
        assert_eq!(run(&[(2.0 / 30.0, preview)]).0, Vec::<i64>::new());
        assert_eq!(run(&[(2.0 / 30.0, Mode::Export)]).0, vec![2]);
        // Even with both legacy keys present, an exact preview needs its own
        // clock identity. A transient draw must neither read nor replace it.
        let native = |persistent| {
            let calls = Rc::new(RefCell::new(Vec::new()));
            let mut cache = Cached::new(
                move || Ok(Box::new(Flat(calls))),
                &project,
                project.join("out/baked/pages"),
                1 << 30,
            )
            .unwrap();
            cache.preview_cache(persistent);
            let target = new_target();
            assert_eq!(
                cache.frame(&request(2.0 / 30.0, preview), &target),
                Ok(Got::Fresh)
            );
            let name = cache.page_name(&target).map(str::to_owned);
            cache.end_frame();
            cache.finish_writes();
            (cache.counts().get(), name)
        };
        let (first, exact) = native(true);
        assert_eq!((first.drawn, first.written, first.kept), (1, 1, 0));
        let exact = exact.unwrap();
        assert_eq!(native(true).0.kept, 1);
        let (live, name) = native(false);
        assert_eq!((live.drawn, live.written, live.kept, name), (1, 0, 0, None));
        let path = project
            .join("out/baked/pages")
            .join(format!("{exact}{SUFFIX}"));
        std::fs::write(&path, b"truncated").unwrap();
        assert_eq!(native(true).0.drawn, 1);
        assert_eq!(native(true).0.kept, 1);
        // the page's css edited: its frames are drawn again
        std::fs::write(project.join("pages/box/box.css"), "p{color:blue}").unwrap();
        assert_eq!(run(&[(0.0, Mode::Export)]).0, vec![0]);
        assert_ne!(native(true).1.as_deref(), Some(exact.as_str()));
        std::fs::write(project.join("pages/box/box.css"), "p{color:red}").unwrap();
        assert_eq!(native(true).0.kept, 1);
        let _ = std::fs::remove_dir_all(&project);
    }

    /// The writer held up from the start: every frame is still drawn, none waits, and what is held stays bounded, by
    /// the queue and by the memory account.
    #[test]
    fn a_blocked_writer_neither_holds_up_an_export_nor_changes_its_picture() {
        let Ok((_, device, queue)) = pollster::block_on(crate::gpu::device(None)) else {
            eprintln!("no GPU adapter: skipped");
            return;
        };
        let gpu = (device, queue);
        let project = tempdir("blocked");
        let dir = project.join("out/baked/pages");
        // one 40x20 frame: rows padded to 256 bytes, three copies
        let one = 256 * 20 * 3;
        for (budget, kept) in [(1 << 30, QUEUE), (one * 2 + 1, 2)] {
            let mut cache = Cached::new(
                || Ok(Box::new(Flat(Default::default()))),
                &project,
                &dir,
                1 << 30,
            )
            .unwrap();
            cache.finish_writes();
            // nothing is taken from the queue until the export is over
            let (send, take) = mpsc::sync_channel(QUEUE);
            let (go, wait) = mpsc::channel::<()>();
            let at = dir.clone();
            let writer = std::thread::spawn(move || {
                let _ = wait.recv();
                write_frames(&at, 1 << 30, take);
            });
            cache.writer = Some((send, writer));
            cache.ledger = Arc::new(Ledger::new(budget));
            let request = |frame: u32| Request {
                src: "pages/box/index.html",
                t: f64::from(frame) / 30.0,
                fps: 30.0,
                css: [20, 10],
                scale: 2.0,
                params: &[],
                duration: 2.0,
                mode: Mode::Export,
            };
            for frame in 0..30 {
                let target = texture(&gpu, 40, 20);
                assert_eq!(cache.frame(&request(frame), &target), Ok(Got::Fresh));
                cache.end_frame();
                let want: Vec<u8> = (0..40 * 20)
                    .flat_map(|i| [frame as u8, (i % 251) as u8, 7, 255])
                    .collect();
                assert_eq!(read_back(&target), want, "frame {frame}");
            }
            assert_eq!(
                cache.counts().get(),
                Counts {
                    kept: 0,
                    drawn: 30,
                    written: kept,
                    skipped: 30 - kept,
                    live: 0
                }
            );
            // the writer has not said they are on disk
            assert!(kept < QUEUE || !cache.saved());
            // the frame being handed over is counted before the queue turns it away
            assert!(cache.ledger.peak() <= budget.min(one * (QUEUE as u64 + 1)));
            go.send(()).unwrap();
            cache.finish_writes();
            assert_eq!(cache.ledger.used(), 0);
            assert_eq!(frames(&dir).len(), kept);
            std::fs::remove_dir_all(&dir).unwrap();
        }
        let _ = std::fs::remove_dir_all(&project);
    }

    #[test]
    fn a_frame_the_disk_refuses_is_not_said_to_be_saved() {
        let Ok((_, device, queue)) = pollster::block_on(crate::gpu::device(None)) else {
            eprintln!("no GPU adapter: skipped");
            return;
        };
        let gpu = (device, queue);
        let project = tempdir("refused");
        let dir = project.join("out/baked/pages");
        let mut cache = Cached::new(
            || Ok(Box::new(Flat(Default::default()))),
            &project,
            &dir,
            1 << 30,
        )
        .unwrap();
        let mut draw = |frame: u32| {
            let target = texture(&gpu, 40, 20);
            let request = Request {
                src: "pages/box/index.html",
                t: f64::from(frame) / 30.0,
                fps: 30.0,
                css: [20, 10],
                scale: 2.0,
                params: &[],
                duration: 2.0,
                mode: Mode::Export,
            };
            assert_eq!(cache.frame(&request, &target), Ok(Got::Fresh));
            cache.end_frame();
            cache.saved()
        };
        assert!(draw(0));
        // the folder is gone: nothing can be written
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(!draw(1));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(draw(1), "drawn and written once the folder is back");
        drop(cache);
        let _ = std::fs::remove_dir_all(&project);
    }

    #[test]
    fn past_its_budget_the_frames_used_longest_ago_go_first() {
        let dir = std::env::temp_dir().join(format!("moga-page-prune-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let now = SystemTime::now();
        for (i, age) in [3u64, 1, 2].iter().enumerate() {
            let path = dir.join(format!("{i}{SUFFIX}"));
            std::fs::write(&path, vec![0u8; 100]).unwrap();
            std::fs::File::options()
                .write(true)
                .open(&path)
                .unwrap()
                .set_modified(now - Duration::from_secs(age * 60))
                .unwrap();
        }
        assert_eq!(prune(&dir, 200).0, 200);
        assert!(!dir.join(format!("0{SUFFIX}")).exists());
        assert_eq!(prune(&dir, 100).0, 100);
        assert!(dir.join(format!("1{SUFFIX}")).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
