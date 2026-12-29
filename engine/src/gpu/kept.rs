//! The shaders D3D12's compiler made, kept from one start to the next. Vulkan's drivers and Metal keep what they
//! compiled themselves; on D3D12 the driver keeps only its own half, and DXC, linked into this program, compiled every
//! shader again at each start (#2401: about 1.3 s of processor time). wgpu's pipeline cache holds DXC's output there
//! (engine/vendor/README.md), and this file keeps that cache in the MOGA home, `shaders/`.
//!
//! What it holds is keyed by the shader's own text, so a changed shader is compiled again and a stale entry is never
//! drawn with; wgpu refuses a file another version of the compiler made. It does not look for damage, and D3D12 refuses
//! a pipeline of damaged bytecode at every start, so the file ends in a hash of its own and is begun anew where that
//! does not match. The file is named by the engine's shaders, so an update begins a new one and the one before goes.

use std::sync::Arc;

/// The cache a renderer makes its pipelines with; none where the backend keeps its own, or there is no place for it.
#[derive(Clone, Default)]
pub(super) struct Kept(Option<Arc<File>>);

#[cfg_attr(target_arch = "wasm32", allow(dead_code))]
struct File {
    cache: wgpu::PipelineCache,
    path: std::path::PathBuf,
    /// the bytes of the cache the file holds, as this process read or wrote it: what is made only grows
    bytes: std::sync::Mutex<usize>,
    /// a thread is about to write it
    due: std::sync::atomic::AtomicBool,
}

/// A file past this is begun anew: people's own shaders gather in it.
#[cfg(not(target_arch = "wasm32"))]
const MOST: u64 = 64 * 1024 * 1024;
/// How long the shaders a frame made are gathered before they are written.
#[cfg(not(target_arch = "wasm32"))]
const GATHER: std::time::Duration = std::time::Duration::from_secs(2);

impl Kept {
    pub(super) fn cache(&self) -> Option<&wgpu::PipelineCache> {
        self.0.as_ref().map(|f| &f.cache)
    }
}

#[cfg(target_arch = "wasm32")]
impl Kept {
    pub(super) fn open(_: &wgpu::Device) -> Self {
        Self(None)
    }
    pub(super) fn save(&self) {}
    pub(super) fn save_soon(&self) {}
}

#[cfg(not(target_arch = "wasm32"))]
impl Kept {
    /// What was kept for `device`.
    pub(super) fn open(device: &wgpu::Device) -> Self {
        // tests make devices by the dozen and must leave the person's home alone
        if cfg!(test) {
            return Self(None);
        }
        Self(
            crate::memory::device::moga_home()
                .and_then(|home| File::open(device, &home.join("shaders"))),
        )
    }

    #[cfg(test)]
    pub(super) fn open_in(device: &wgpu::Device, dir: &std::path::Path) -> Self {
        Self(File::open(device, dir))
    }

    /// Writes what was made since, on this thread.
    pub(super) fn save(&self) {
        if let Some(file) = &self.0 {
            file.save();
        }
    }

    /// Writes what was made since, off this thread, which may be drawing.
    pub(super) fn save_soon(&self) {
        use std::sync::atomic::Ordering::AcqRel;
        let Some(file) = self.0.clone() else { return };
        if file.due.swap(true, AcqRel) {
            return;
        }
        // no thread to be had: the next start compiles them again
        let _ = crate::parallel::spawn("moga-gpu-shaders".into(), move || {
            std::thread::sleep(GATHER);
            file.due.store(false, std::sync::atomic::Ordering::Release);
            file.save();
        });
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl File {
    fn open(device: &wgpu::Device, dir: &std::path::Path) -> Option<Arc<Self>> {
        if device.adapter_info().backend != wgpu::Backend::Dx12
            || !device.features().contains(wgpu::Features::PIPELINE_CACHE)
        {
            return None;
        }
        let name = format!("d3d12-{:016x}.bin", shaders_hash());
        clear(dir, &name);
        let path = dir.join(name);
        let data = read(&path);
        // SAFETY: the data is what `get_data` gave, in the person's own MOGA home, whole by its hash; wgpu checks which
        // compiler made it, and begins an empty cache where it was another (`fallback`)
        let cache = unsafe {
            device.create_pipeline_cache(&wgpu::PipelineCacheDescriptor {
                label: Some("moga-gpu"),
                data: data.as_deref(),
                fallback: true,
            })
        };
        Some(Arc::new(Self {
            cache,
            path,
            bytes: std::sync::Mutex::new(data.map_or(0, |d| d.len())),
            due: Default::default(),
        }))
    }

    fn save(&self) {
        let mut bytes = self.bytes.lock().unwrap_or_else(|e| e.into_inner());
        let Some(data) = self.cache.get_data() else {
            return;
        };
        let Some(dir) = self.path.parent() else {
            return;
        };
        if data.len() == *bytes
            || std::fs::create_dir_all(dir).is_err()
            || !crate::disk_room::leaves_room(dir, data.len() as u64)
        {
            return;
        }
        if write(&self.path, &data).is_ok() {
            *bytes = data.len();
        }
    }
}

/// What `write` put at `path`; none where it is not there, past `MOST`, or not as it was written.
#[cfg(not(target_arch = "wasm32"))]
fn read(path: &std::path::Path) -> Option<Vec<u8>> {
    if path.metadata().ok()?.len() > MOST {
        return None;
    }
    let mut data = std::fs::read(path).ok()?;
    let (held, hash) = data.split_last_chunk()?;
    let (len, whole) = (held.len(), hash_of(held) == *hash);
    data.truncate(len);
    whole.then_some(data)
}

/// `data` and its hash, at `path`. Another process writes the same file: each moves a whole one into place, and the last
/// one stays. It is on the disk before it is moved, or a power cut could leave the name on bytes never written.
#[cfg(not(target_arch = "wasm32"))]
fn write(path: &std::path::Path, data: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let part = path.with_extension(format!("{}.part", std::process::id()));
    let written = std::fs::File::create(&part)
        .and_then(|mut file| {
            file.write_all(data)?;
            file.write_all(&hash_of(data))?;
            file.sync_all()
        })
        .and_then(|()| std::fs::rename(&part, path));
    if written.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    written
}

#[cfg(not(target_arch = "wasm32"))]
fn hash_of(data: &[u8]) -> [u8; 16] {
    xxhash_rust::xxh3::xxh3_128(data).to_le_bytes()
}

/// Tells this engine's shaders from another version's.
#[cfg(not(target_arch = "wasm32"))]
fn shaders_hash() -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hash = std::hash::DefaultHasher::new();
    (super::shaders(), env!("CARGO_PKG_VERSION")).hash(&mut hash);
    hash.finish()
}

/// Removes what other versions kept here, and what a process that was killed left half written, once a day old: another
/// version may be running now.
#[cfg(not(target_arch = "wasm32"))]
fn clear(dir: &std::path::Path, name: &str) {
    const OLD: std::time::Duration = std::time::Duration::from_secs(24 * 60 * 60);
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .is_ok_and(|t| t.elapsed().is_ok_and(|e| e > OLD));
        if old && entry.file_name() != name {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    /// A file changed since it was written is not taken, whatever its length: wgpu checks only that.
    #[test]
    fn a_damaged_file_is_not_taken() {
        let dir = std::env::temp_dir().join(format!("moga-shaders-damaged-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("kept.bin");
        let data: Vec<u8> = (0..20_000u32).flat_map(|i| i.to_le_bytes()).collect();
        write(&path, &data).unwrap();
        assert_eq!(read(&path).as_ref(), Some(&data));

        let whole = std::fs::read(&path).unwrap();
        let end = whole.len();
        let damaged = |change: &dyn Fn(&mut Vec<u8>)| {
            let mut bytes = whole.clone();
            change(&mut bytes);
            assert_ne!(bytes, whole);
            std::fs::write(&path, bytes).unwrap();
            read(&path)
        };
        assert_eq!(damaged(&|b| b[end - 4096..].fill(0)), None, "zeroed tail");
        assert_eq!(damaged(&|b| b.fill(0)), None, "all zeros");
        assert_eq!(damaged(&|b| b[end / 2] ^= 1), None, "one bit");
        assert_eq!(damaged(&|b| b[16] ^= 1), None, "the header");
        assert_eq!(damaged(&|b| b.truncate(end / 2)), None, "cut short");
        assert_eq!(damaged(&|b| b.clear()), None, "empty");
        // the cache alone, as it was written before the hash
        assert_eq!(damaged(&|b| b.truncate(data.len())), None, "no hash");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A second start makes its pipelines from what the first kept: it has nothing new to keep, and a damaged file is
    /// begun anew rather than drawn from.
    #[test]
    fn a_second_start_compiles_nothing_again() {
        let Some((_, device, _)) = crate::gpu::device_on(wgpu::Backends::DX12) else {
            eprintln!("skipped: no D3D12 device");
            return;
        };
        let dir = std::env::temp_dir().join(format!("moga-shaders-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let start = || {
            let kept = Kept::open_in(&device, &dir);
            let file = kept.0.clone().expect("D3D12 keeps shaders");
            let had = *file.bytes.lock().unwrap();
            let from = std::time::Instant::now();
            crate::gpu::Kit::new(&device, crate::gpu::FORMAT, kept, |_| {});
            let took = from.elapsed();
            let holds = file.cache.get_data().expect("its data").len();
            (had, holds, took, file.path.clone())
        };
        let (had, first, cold, path) = start();
        assert_eq!(had, 0);
        assert_eq!(read(&path).map(|d| d.len()), Some(first));
        let (had, second, warm, _) = start();
        assert_eq!((had, second), (first, first));
        eprintln!("{first} bytes kept; made in {cold:?}, then in {warm:?}");

        // the length wgpu checks, and nothing where the last shader was
        let mut data = std::fs::read(&path).unwrap();
        let tail = data.len() - 4096;
        data[tail..].fill(0);
        std::fs::write(&path, data).unwrap();
        let (had, again, ..) = start();
        assert_eq!((had, again), (0, first));
        assert_eq!(read(&path).map(|d| d.len()), Some(first));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
