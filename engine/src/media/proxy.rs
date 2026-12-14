//! Read the completed preview cache written by ops/proxy.ts. The source timestamps
//! in the completion marker keep the still map independent of the encoder's time base.
use super::Timing;
use std::path::{Path, PathBuf};

/// Mirror ops/references.ts clipFolder, including JS replacement of each UTF-16 code unit.
fn folder(root: &Path, path: &Path) -> Option<PathBuf> {
    let stat = path.metadata().ok()?;
    let ms = stat
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs_f64()
        * 1000.0;
    let name: String = path
        .file_name()?
        .to_str()?
        .encode_utf16()
        .map(|u| {
            let c = char::from_u32(u.into()).unwrap_or('_');
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    Some(root.join("out/footage").join(format!(
        "{name}-{}-{}.proxy",
        stat.len(),
        ms.round() as u64
    )))
}

pub(super) fn ready(root: &Path, path: &Path) -> Option<(PathBuf, Timing)> {
    if path.starts_with(root.join("out")) {
        return None;
    }
    let folder = folder(root, path)?;
    let timing: Timing = serde_json::from_slice(&std::fs::read(folder.join("done")).ok()?).ok()?;
    if timing.times.is_empty() || !timing.times.is_sorted() || timing.end < *timing.times.last()? {
        return None;
    }
    let file = folder.join("proxy.mp4");
    file.is_file().then_some((file, timing))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::{Backend, Decoder, Error, Layout, Media, Pace, Picture};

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
        fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
            let proxy = path.ends_with("proxy.mp4");
            Ok(Box::new(File(
                if proxy { 100 } else { 0 },
                Timing {
                    times: vec![0., if proxy { 0.5 } else { 0.25 }],
                    end: 1.,
                },
            )))
        }
    }

    #[test]
    fn only_live_uses_the_proxy_and_keeps_source_time() {
        let root = std::env::temp_dir().join(format!("moga-proxy-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let src = "a b.mp4";
        let file = root.join(src);
        std::fs::write(&file, b"source").unwrap();
        let cache = folder(&root, &file).unwrap();
        std::fs::create_dir_all(&cache).unwrap();
        let sample = |pace| {
            Media::new(Box::new(Files), &root)
                .pace(pace)
                .still(src, 1, 4.)
                .unwrap()
                .pixels[0]
        };
        std::fs::write(cache.join("done"), r#"{"times":[0,0.25],"end":1}"#).unwrap();
        assert_eq!(sample(Pace::Live), 1);
        std::fs::write(cache.join("proxy.mp4"), b"preview").unwrap();
        assert_eq!(sample(Pace::Live), 101);
        assert_eq!(sample(Pace::Asked), 1);
        assert_eq!(sample(Pace::Every), 1);
        std::fs::write(cache.join("done"), r#"{"times":[0],"end":1}"#).unwrap();
        assert_eq!(sample(Pace::Live), 1);
        std::fs::remove_dir_all(root).unwrap();
    }
}
