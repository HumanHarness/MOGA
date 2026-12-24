//! Live readers open a completed local proxy once, pin it until the decoder
//! closes and sample its pictures on the source's timeline. See ops/proxy-variants.ts.
use super::{Decoder, Error, Timing};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

fn modified(stat: &fs::Metadata) -> Option<u128> {
    Some(
        stat.modified()
            .ok()?
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_nanos(),
    )
}

#[cfg(windows)]
fn changed(path: &Path, _: &fs::Metadata) -> Option<i128> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        FILE_BASIC_INFO, FileBasicInfo, GetFileInformationByHandleEx,
    };
    let file = fs::File::open(path).ok()?;
    let mut info = FILE_BASIC_INFO::default();
    // std's change_time is still unstable. Read the NT change timestamp Node
    // exposes as ctimeNs. Its units are 100 ns since the start of 1601.
    unsafe {
        GetFileInformationByHandleEx(
            HANDLE(file.as_raw_handle()),
            FileBasicInfo,
            (&raw mut info).cast(),
            size_of::<FILE_BASIC_INFO>() as u32,
        )
        .ok()?;
    }
    Some((i128::from(info.ChangeTime) - 116_444_736_000_000_000) * 100)
}

#[cfg(unix)]
fn changed(_: &Path, stat: &fs::Metadata) -> Option<i128> {
    use std::os::unix::fs::MetadataExt;
    Some(i128::from(stat.ctime()) * 1_000_000_000 + i128::from(stat.ctime_nsec()))
}

#[cfg(not(any(windows, unix)))]
fn changed(_: &Path, _: &fs::Metadata) -> Option<i128> {
    None
}

fn fingerprint(path: &Path) -> Option<String> {
    let file = fs::canonicalize(path).ok()?;
    let stat = file.metadata().ok()?;
    let name = file.to_str()?;
    #[cfg(windows)]
    let name = if let Some(unc) = name.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        name.strip_prefix(r"\\?\").unwrap_or(name).to_owned()
    };
    let data = format!(
        "{name}\0{}\0{}\0{}",
        stat.len(),
        modified(&stat)?,
        changed(&file, &stat)?
    );
    Some(format!("{:x}", Sha256::digest(data)))
}

#[derive(Deserialize)]
struct Settings {
    mode: String,
    format: String,
    size: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            mode: "auto".into(),
            format: "h264".into(),
            size: 720,
        }
    }
}

#[derive(Deserialize)]
struct Completion {
    id: String,
    format: String,
    size: u32,
    width: u32,
    height: u32,
    encoder: String,
    bytes: u64,
    modified: String,
    auto: bool,
    frames: usize,
    #[serde(flatten)]
    timing: Timing,
}

pub(super) struct Reader(PathBuf);

impl Drop for Reader {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

struct Proxy {
    file: PathBuf,
    timing: Timing,
    auto: bool,
    reader: Reader,
}

fn ready(root: &Path, key: &str, size: u32, format: &str) -> Option<Proxy> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let ext = match format {
        "h264" => "mp4",
        "prores" | "dnxhr" => "mov",
        _ => return None,
    };
    let id = format!("v2-{key}-{size}-{format}");
    let folder = root.join(format!("{id}.proxy"));
    let marker = folder.join("done");
    if !marker.is_file() {
        return None;
    }
    let pin = folder.join(format!(
        ".part-{}.reader-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    fs::File::create_new(&pin).ok()?;
    let reader = Reader(pin);
    if root.join(format!("{id}.proxy.writer")).exists() {
        return None;
    }
    let data: Completion = serde_json::from_slice(&fs::read(marker).ok()?).ok()?;
    let file = folder.join(format!("proxy.{ext}"));
    let stat = file.symlink_metadata().ok()?;
    let timing = data.timing;
    if data.id != id
        || data.size != size
        || data.format != format
        || !matches!(
            (format, data.encoder.as_str()),
            (
                "h264",
                "libx264" | "libopenh264" | "h264_nvenc" | "h264_vaapi" | "h264_videotoolbox"
            ) | ("prores", "prores_ks")
                | ("dnxhr", "dnxhd")
        )
        || !stat.is_file()
        || data.bytes == 0
        || stat.len() != data.bytes
        || modified(&stat)?.to_string() != data.modified
        || data.width.min(data.height) == 0
        || data.width % 2 != 0
        || data.height % 2 != 0
        || data.width.min(data.height) > size
        || data.width.max(data.height) > size * 16 / 9
        || data.frames != timing.times.len()
        || timing.times.windows(2).any(|w| w[0] >= w[1])
        || timing.end < *timing.times.last()?
    {
        return None;
    }
    Some(Proxy {
        file,
        timing,
        auto: data.auto,
        reader,
    })
}

/// A clip open to be read, from its own file or a proxy of it.
pub(super) struct Opened {
    pub decoder: Box<dyn Decoder>,
    pub timing: Timing,
    /// the file it reads
    pub file: PathBuf,
    /// held while a proxy is read, so that it is not deleted
    pub pin: Option<Reader>,
}

pub(super) fn select(
    project: Option<&Path>,
    path: &Path,
    open: impl Fn(&Path) -> Result<Box<dyn Decoder>, Error>,
) -> Result<Opened, Error> {
    let original = || {
        open(path).map(|decoder| Opened {
            timing: decoder.timing().clone(),
            decoder,
            file: path.to_owned(),
            pin: None,
        })
    };
    let Some(project) = project.filter(|p| !path.starts_with(p.join("out"))) else {
        return original();
    };
    let root = project.join("out/footage");
    if !root.is_dir() {
        return original();
    }
    let settings: Settings = fs::read(root.join("preview.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let mut failed = None;
    if settings.mode == "original" {
        match original() {
            Ok(result) => return Ok(result),
            Err(e) => failed = Some(e),
        }
    }
    let Some(key) = fingerprint(path) else {
        return failed.map_or_else(original, Err);
    };
    let mut sizes = [720, 540, 1080];
    sizes.sort_by_key(|&s| s != settings.size);
    for size in sizes {
        let Some(proxy) = ready(&root, &key, size, &settings.format) else {
            continue;
        };
        if settings.mode == "auto" && !proxy.auto && failed.is_none() {
            match original() {
                Ok(result) => return Ok(result),
                Err(e) => failed = Some(e),
            }
        }
        let Ok(decoder) = open(&proxy.file) else {
            continue;
        };
        if decoder.timing().times.len() == proxy.timing.times.len() {
            return Ok(Opened {
                decoder,
                timing: proxy.timing,
                file: proxy.file,
                pin: Some(proxy.reader),
            });
        }
    }
    failed.map_or_else(original, Err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::{Backend, Layout, Media, Pace, Picture};

    struct File(u8, Timing);
    impl Decoder for File {
        fn timing(&self) -> &Timing {
            &self.1
        }
        fn frame(&mut self, i: usize) -> Result<Picture, Error> {
            Ok(Picture::new(
                1,
                1,
                Layout::Rgba8,
                vec![self.0 + i as u8; 4],
                0,
            ))
        }
    }
    struct Files;
    impl Backend for Files {
        fn name(&self) -> &'static str {
            "test"
        }
        fn open_clip(
            &self,
            path: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            let value = fs::read(path).unwrap()[0];
            Ok(Box::new(File(
                value,
                Timing {
                    times: vec![0., if value > 0 { 0.5 } else { 0.25 }],
                    end: 1.,
                },
            )))
        }
    }

    /// A finished proxy of the source `key` names, as ops/proxy-variants.ts leaves one, whose pictures start at `value`.
    fn publish(
        root: &Path,
        key: &str,
        size: u32,
        format: &str,
        encoder: &str,
        value: u8,
        auto: bool,
    ) -> PathBuf {
        let cache = root.join("out/footage");
        let id = format!("v2-{key}-{size}-{format}");
        let folder = cache.join(format!("{id}.proxy"));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join(if format == "h264" {
            "proxy.mp4"
        } else {
            "proxy.mov"
        });
        fs::write(&file, [value]).unwrap();
        let marker = serde_json::json!({
            "id":id,"size":size,"format":format,"encoder":encoder,"bytes":1,
            "modified":modified(&file.metadata().unwrap()).unwrap().to_string(),
            "width":320,"height":180,"frames":2,"times":[0,0.25],"end":1,"auto":auto
        });
        fs::write(folder.join("done"), marker.to_string()).unwrap();
        folder
    }

    #[test]
    fn only_live_uses_the_selected_proxy_and_keeps_source_time() {
        let root = std::env::temp_dir().join(format!("moga-proxy-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let src = "a b.mp4";
        let file = root.join(src);
        fs::write(&file, [0]).unwrap();
        let key = fingerprint(&file).unwrap();
        let cache = root.join("out/footage");
        let publish = |size: u32, format: &str, encoder: &str, value: u8, auto: bool| {
            publish(&root, &key, size, format, encoder, value, auto)
        };
        let sample = |pace| {
            Media::new(Box::new(Files), &root)
                .pace(pace)
                .still(src, 1, 4.)
                .unwrap()
                .pixels[0]
        };
        assert_eq!(sample(Pace::Live), 1);
        let folder = publish(720, "h264", "libx264", 100, true);
        assert_eq!(sample(Pace::Live), 101);
        let mut preview = Media::new(Box::new(Files), &root).pace(Pace::Live);
        for (held, first_byte) in [(false, 101), (true, 1), (false, 101)] {
            preview.preview_original(src, held);
            assert_eq!(preview.still(src, 1, 4.).unwrap().pixels[0], first_byte);
        }
        drop(preview);
        assert_eq!(sample(Pace::Asked), 1);
        assert_eq!(sample(Pace::Every), 1);
        publish(540, "h264", "libopenh264", 110, true);
        publish(1080, "prores", "prores_ks", 120, true);
        publish(720, "dnxhr", "dnxhd", 130, false);
        let choose = |mode: &str, size: u32, format: &str| {
            fs::write(
                cache.join("preview.json"),
                serde_json::json!({"mode":mode,"size":size,"format":format}).to_string(),
            )
            .unwrap()
        };
        choose("original", 540, "h264");
        assert_eq!(sample(Pace::Live), 1);
        choose("proxy", 540, "h264");
        assert_eq!(sample(Pace::Live), 111);
        choose("proxy", 1080, "prores");
        assert_eq!(sample(Pace::Live), 121);
        choose("auto", 720, "dnxhr");
        assert_eq!(sample(Pace::Live), 1);
        choose("proxy", 720, "dnxhr");
        assert_eq!(sample(Pace::Live), 131);
        choose("proxy", 720, "h264");
        fs::write(folder.join("done"), r#"{"times":[0],"end":1}"#).unwrap();
        assert_eq!(sample(Pace::Live), 111);
        fs::write(&file, [0, 1]).unwrap();
        assert_eq!(sample(Pace::Live), 1);
        fs::remove_dir_all(root).unwrap();
    }

    /// A film opened before its proxy was made moves to it as the preview rests, and holds its picture until the
    /// proxy's is there (#2402).
    #[test]
    fn an_open_clip_moves_to_the_proxy_made_since() {
        let root = std::env::temp_dir().join(format!("moga-proxy-late-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let (src, other) = ("late.mp4", "other.mp4");
        fs::write(root.join(src), [0]).unwrap();
        fs::write(root.join(other), [0]).unwrap();
        let mut m = Media::new(Box::new(Files), &root).pace(Pace::Live);
        let first = |m: &mut Media, src: &str| m.still(src, 1, 4.).unwrap().pixels[0];
        // rests until nothing is moving; whether a clip moved
        let rest = |m: &mut Media| {
            let mut moved = m.rest(true);
            for _ in 0..500 {
                assert!([1, 101].contains(&m.still(src, 1, 4.).unwrap().pixels[0]));
                if !m.moving() {
                    return moved;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
                moved |= m.rest(true);
            }
            panic!("still moving");
        };
        assert_eq!((first(&mut m, src), first(&mut m, other)), (1, 1));
        // told of a proxy that is not there: it stays where it is
        m.proxies_changed(Some(src));
        assert!(!rest(&mut m));
        let key = fingerprint(&root.join(src)).unwrap();
        publish(&root, &key, 720, "h264", "libx264", 100, true);
        m.proxies_changed(Some(src));
        assert_eq!(first(&mut m, src), 1);
        // a clip that owes the frame shown is left to give it: its reader is the one asked
        m.timely.behind = 1;
        assert!(!m.rest(true) && !m.moving());
        // a play takes the clip on as it is, and it moves at the next rest
        assert!(!m.rest(false) && m.moving());
        m.play();
        assert!(!m.moving());
        m.timely.behind = 0;
        assert!(rest(&mut m));
        assert_eq!((first(&mut m, src), first(&mut m, other)), (101, 1));
        // its original looked at (as for its colours) while it moves: the move does not put the proxy back
        m.proxies_changed(Some(src));
        assert!(!m.rest(true) && m.moving());
        m.preview_original(src, true);
        assert!(!m.moving());
        assert_eq!(first(&mut m, src), 1);
        assert!(!rest(&mut m));
        assert_eq!(first(&mut m, src), 1);
        m.preview_original(src, false);
        assert_eq!(first(&mut m, src), 101);
        // the originals chosen: back again
        fs::write(
            root.join("out/footage/preview.json"),
            serde_json::json!({"mode":"original","size":720,"format":"h264"}).to_string(),
        )
        .unwrap();
        m.proxies_changed(None);
        assert!(rest(&mut m));
        assert_eq!(first(&mut m, src), 1);
        drop(m);
        fs::remove_dir_all(root).unwrap();
    }
}
