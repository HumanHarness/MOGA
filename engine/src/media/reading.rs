//! Which file each clip is read from: its own, or a proxy of it (`proxy.rs`). The two are different pictures, so a host
//! that keeps frames names them by it ([`Media::file_read`], #2898).
//!
//! What a draw read decides. A clip opened before its proxy was made reads its original until it moves at the
//! preview's next rest (`moving.rs`), one can be held at its original, and a file that does not open gives way to the
//! other. So the files are noted as clips are drawn; a draw that read another file than told before is not whole
//! ([`Media::read_as_told`]), and the next one goes by what it read. A clip not drawn yet is told as [`Media::told`] had
//! it, found the way a reader opening it chooses.

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use super::{Media, Source, Stream, path_in, proxy};

/// Each clip's own file, and the one it is read from.
pub type Read = HashMap<PathBuf, PathBuf>;

#[derive(Default)]
pub(super) struct Reading {
    told: Read,
    /// what the clips of the draw being drawn were read from; two elements of one file can differ while one moves
    drawn: HashMap<PathBuf, BTreeSet<PathBuf>>,
    moved: bool,
}

impl Reading {
    fn told<'a>(&'a self, own: &'a Path) -> &'a Path {
        self.told.get(own).map_or(own, PathBuf::as_path)
    }
}

/// The files `srcs` of the project in `root` would be read from, were they opened now. It looks at files, so not on the
/// drawing thread.
pub fn files_read<'a>(root: &Path, srcs: impl IntoIterator<Item = &'a str>) -> Read {
    srcs.into_iter()
        .map(|src| path_in(root, src))
        .map(|own| {
            let read = proxy::chosen(root, &own);
            (own, read)
        })
        .collect()
}

impl Media {
    /// Goes by `read` ([`files_read`]) for clips not drawn yet.
    pub fn told(mut self, read: Read) -> Self {
        self.reading.told = read;
        self
    }

    /// The file `src` is read from, by its name under the project's proxies; None for its own.
    pub fn file_read(&self, src: &str) -> Option<String> {
        let own = self.path(src);
        let read = self.reading.told(&own);
        (read != own).then(|| {
            let folder = read.parent().and_then(Path::file_name).unwrap_or_default();
            folder.to_string_lossy().into_owned()
        })
    }

    /// Whether the clips of the draw just drawn were read from the files told before it.
    pub fn read_as_told(&self) -> bool {
        let mut drawn = self.reading.drawn.iter();
        drawn.all(|(own, read)| read.iter().all(|r| r == self.reading.told(own)))
    }

    /// Takes up what the last draw read. Whether any file is another than told before, since this was asked last.
    pub fn read_anew(&mut self) -> bool {
        self.take_up_read();
        std::mem::take(&mut self.reading.moved)
    }

    pub(super) fn take_up_read(&mut self) {
        for (own, read) in std::mem::take(&mut self.reading.drawn) {
            // two files at once: once the element that moves last has moved
            if let (Some(read), 1) = (read.first(), read.len())
                && read != self.reading.told(&own)
            {
                self.reading.told.insert(own, read.clone());
                self.reading.moved = true;
            }
        }
    }

    /// Notes the file the clip `key` just drew from. One a layer reads its own way is always read from its own file.
    pub(super) fn note_read(&mut self, key: &Stream) {
        if key.reading.is_none()
            && let Some(Ok(clip)) = self.clips.get(key)
            && let Source::Ahead(reader) = &clip.decoder
            && let Some(file) = reader.file()
        {
            let file = file.to_owned();
            let own = self.path(&key.src);
            self.reading.drawn.entry(own).or_default().insert(file);
        }
    }
}
