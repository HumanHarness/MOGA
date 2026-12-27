//! The MOGA the app carries, unpacked at the first start of a version (`features/engine.ts`, #3098): a tar compressed
//! with Zstandard, cut into the assets `scripts/engine-build.ts` writes. It goes from an asset straight to its files.
//! Before, the assets were written out in pieces, joined to one file and given to the system's `tar`, so the archive was
//! written twice before a file of it was, and all of it was in the app's memory at once.
//!
//! One thread reads the archive and the large files; the small ones, most of some 6,000, are written by several, as a
//! virus scanner looks at each file as it is closed and holds up whoever closes it.

use std::{
    fs::File,
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{
        Arc, Mutex,
        mpsc::{Receiver, SyncSender, sync_channel},
    },
    thread::JoinHandle,
};

use nsh_core::prelude::*;

/// Up to this a file is read whole and handed to a writer.
const SMALL: u64 = 1 << 20;
/// Small files read and not yet written, at most.
const WAITING: usize = 32;

/// An archive being unpacked into a folder.
#[class]
pub struct Unpacking {
    parts: Option<SyncSender<Vec<u8>>>,
    done: Option<JoinHandle<Result<(), String>>>,
}

#[class]
impl Unpacking {
    /// Unpacks into `folder`, made if it is missing, over what is there.
    pub fn new(folder: String) -> Self {
        // the part being read and one that waits
        let (parts, come) = sync_channel(1);
        // sched: exempt it runs once a version, before the MOGA that keeps the accounts is there to start
        let done = std::thread::Builder::new()
            .name("moga-unpack".into())
            .spawn(move || unpack(Parts::new(come), Path::new(&folder)).map_err(|e| e.to_string()));
        Unpacking {
            parts: Some(parts),
            done: done.ok(),
        }
    }

    /// Hands over the archive's next part. Resolves once there is room for another.
    pub async fn part(this: Instance<Unpacking>, bytes: Vec<u8>) -> Result<(), JsError> {
        let parts = this.with(|u| u.parts.clone());
        // refused once the unpacking has failed: `end` says why
        blocking(move || parts.is_some_and(|p| p.send(bytes).is_ok()))
            .await
            .map(|_| ())
            .map_err(|e| JsError::Error(e.to_string()))
    }

    /// No part is left. Resolves once every file is written, and rejects with why one was not.
    pub async fn end(this: Instance<Unpacking>) -> Result<(), JsError> {
        let done = this.with_mut(|u| {
            u.parts = None;
            u.done.take()
        });
        blocking(move || match done {
            Some(done) => done.join().unwrap_or_else(|_| Err("it stopped".into())),
            None => Err("no thread for it".into()),
        })
        .await
        .unwrap_or_else(|e| Err(e.to_string()))
        .map_err(JsError::Error)
    }
}

/// The parts, read as one.
struct Parts {
    come: Receiver<Vec<u8>>,
    part: io::Cursor<Vec<u8>>,
}

impl Parts {
    fn new(come: Receiver<Vec<u8>>) -> Self {
        Parts {
            come,
            part: Default::default(),
        }
    }
}

impl Read for Parts {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        loop {
            let n = self.part.read(into)?;
            if n > 0 || into.is_empty() {
                return Ok(n);
            }
            match self.come.recv() {
                Ok(part) => self.part = io::Cursor::new(part),
                Err(_) => return Ok(0),
            }
        }
    }
}

struct Small {
    path: PathBuf,
    bytes: Vec<u8>,
    /// whether it is a program, where the system asks
    runs: bool,
}

impl Small {
    fn write(self) -> io::Result<()> {
        let mut options = File::options();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(
            &mut options,
            if self.runs { 0o755 } else { 0o644 },
        );
        #[cfg(not(unix))]
        let _ = self.runs;
        let mut file = match options.open(&self.path) {
            // left by an unpacking that was stopped: a new file in its place, as the large ones are
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                std::fs::remove_file(&self.path)?;
                options.open(&self.path)?
            }
            opened => opened?,
        };
        file.write_all(&self.bytes)
    }
}

/// Unpacks the compressed `archive` into `folder`.
fn unpack(archive: impl Read, folder: &Path) -> io::Result<()> {
    std::fs::create_dir_all(folder)?;
    // sched: exempt nothing else of MOGA works yet: the start waits for this
    let writers = std::thread::available_parallelism().map_or(4, |n| n.get().clamp(2, 8));
    let (hand, take) = sync_channel::<Small>(WAITING);
    let take = Arc::new(Mutex::new(take));
    // sched: exempt the writers counted above, gone when the archive is unpacked
    std::thread::scope(|scope| {
        let writers: Vec<_> = (0..writers)
            .map(|_| {
                let take = take.clone();
                scope.spawn(move || {
                    loop {
                        let next = take.lock().unwrap_or_else(|e| e.into_inner()).recv();
                        let Ok(small) = next else { return Ok(()) };
                        let path = small.path.clone();
                        small.write().map_err(|e| named(&path, e))?;
                    }
                })
            })
            .collect();
        // the writers alone hold the other end from here: with all of them failed, handing over fails too
        drop(take);
        let read = read(archive, folder, hand);
        let wrote: Vec<io::Result<()>> = writers
            .into_iter()
            .map(|w| {
                w.join()
                    .unwrap_or_else(|_| Err(io::Error::other("it stopped")))
            })
            .collect();
        // why a file was not written says more than that nobody took the next
        wrote.into_iter().collect::<io::Result<()>>()?;
        // last: what a hard link names is a file of the archive, which a writer may only now have written
        read?.into_iter().try_for_each(|l| l.make(folder))
    })
}

struct Link {
    at: PathBuf,
    /// for a hard link the file's path in the archive
    target: PathBuf,
    symbolic: bool,
}

impl Link {
    fn make(self, folder: &Path) -> io::Result<()> {
        let Link {
            at,
            target,
            symbolic,
        } = self;
        let made = match std::fs::remove_file(&at) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ if !symbolic => std::fs::hard_link(folder.join(target), &at),
            #[cfg(unix)]
            _ => std::os::unix::fs::symlink(target, &at),
            #[cfg(not(unix))]
            _ => Err(io::ErrorKind::Unsupported.into()),
        };
        made.map_err(|e| named(&at, e))
    }
}

fn named(path: &Path, e: io::Error) -> io::Error {
    io::Error::new(e.kind(), format!("{}: {e}", path.display()))
}

/// Whether a file is stored as its data and a map of where its holes are, in the way the `tar` crate reads as a plain
/// file (PAX, which bsdtar writes): it would come out as the map and the data, under another name.
fn is_sparse(entry: &mut tar::Entry<impl Read>) -> io::Result<bool> {
    let Some(extensions) = entry.pax_extensions()? else {
        return Ok(false);
    };
    for extension in extensions {
        if extension?.key_bytes().starts_with(b"GNU.sparse.") {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Reads the archive to its end, handing the small files to `hand`; answers its links, not yet made.
fn read(archive: impl Read, folder: &Path, hand: SyncSender<Small>) -> io::Result<Vec<Link>> {
    let mut archive = tar::Archive::new(zstd::Decoder::new(archive)?);
    let mut made = std::collections::HashSet::new();
    let mut links = Vec::new();
    for entry in archive.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        // an archive of ours names nothing outside its folder
        if !path
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
        {
            return Err(named(
                &path,
                io::Error::other("not inside the archive's folder"),
            ));
        }
        if is_sparse(&mut entry)? {
            return Err(named(&path, io::Error::other("stored without its holes")));
        }
        let to = folder.join(&path);
        let parent = to.parent().unwrap_or(folder);
        if !made.contains(parent) {
            std::fs::create_dir_all(parent).map_err(|e| named(parent, e))?;
            made.insert(parent.to_path_buf());
        }
        let kind = entry.header().entry_type();
        if kind.is_symlink() || kind.is_hard_link() {
            links.push(Link {
                at: to,
                target: entry.link_name()?.unwrap_or_default().into_owned(),
                symbolic: kind.is_symlink(),
            });
        } else if kind.is_file() && entry.size() <= SMALL {
            let mut bytes = Vec::with_capacity(entry.size() as usize);
            entry.read_to_end(&mut bytes)?;
            let runs = entry.header().mode()? & 0o100 != 0;
            let small = Small {
                path: to,
                bytes,
                runs,
            };
            if hand.send(small).is_err() {
                return Err(io::Error::other("no file can be written"));
            }
        } else {
            entry.unpack(&to).map_err(|e| named(&to, e))?;
        }
    }
    // to the end of what was compressed: a part cut short or left out is an error, also behind the last file
    io::copy(&mut archive.into_inner(), &mut io::sink())?;
    Ok(links)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn below(x: &mut u32, n: usize) -> usize {
        *x ^= *x << 13;
        *x ^= *x >> 17;
        *x ^= *x << 5;
        *x as usize % n
    }

    fn parts_of(whole: &[u8], x: &mut u32) -> Parts {
        let (send, come) = sync_channel(whole.len() + 1);
        let mut left = whole;
        while !left.is_empty() {
            let n = (1 + below(x, whole.len())).min(left.len());
            send.send(left[..n].to_vec()).unwrap();
            left = &left[n..];
        }
        Parts::new(come)
    }

    fn packed(files: &[(String, Vec<u8>)]) -> Vec<u8> {
        let mut tar = tar::Builder::new(zstd::Encoder::new(vec![], 1).unwrap());
        for (i, (name, bytes)) in files.iter().enumerate() {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_mode(if i % 2 == 0 { 0o755 } else { 0o644 });
            tar.append_data(&mut header, name, &bytes[..]).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap()
    }

    fn folder(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("moga-unpacking-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// Files of any size, in parts cut anywhere, come out as they went in, also over what an unpacking that was
    /// stopped left behind; one cut short is an error.
    #[test]
    fn any_archive_in_any_parts_comes_out_whole() {
        let dir = folder("whole");
        for seed in 1..13u32 {
            let mut x = seed.wrapping_mul(2_654_435_769);
            let files: Vec<_> = (0..below(&mut x, 60))
                .map(|i| {
                    let small = SMALL as usize;
                    let size =
                        [0, 1, 700, small - 1, small, small + 1, 3 * small][below(&mut x, 7)];
                    let deep = "a-folder-with-a-long-name/".repeat(below(&mut x, 6));
                    let bytes = (0..size)
                        .map(|b| (b * (i + 1)) as u8 ^ seed as u8)
                        .collect();
                    (format!("{deep}{i}.bin"), bytes)
                })
                .collect();
            let whole = packed(&files);
            unpack(parts_of(&whole, &mut x), &dir).unwrap();
            for (i, (name, bytes)) in files.iter().enumerate() {
                assert!(
                    std::fs::read(dir.join(name)).unwrap() == *bytes,
                    "seed {seed}: {name}"
                );
                #[cfg(unix)]
                if below(&mut x, 2) == 0 && seed == 1 {
                    use std::os::unix::fs::PermissionsExt;
                    let mode = std::fs::metadata(dir.join(name))
                        .unwrap()
                        .permissions()
                        .mode();
                    assert_eq!(mode & 0o100 != 0, i % 2 == 0, "{name}");
                }
                let _ = i;
            }
            let short = &whole[..below(&mut x, whole.len())];
            assert!(
                unpack(parts_of(short, &mut x), &dir).is_err(),
                "seed {seed}: cut short"
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn links_are_made_and_nothing_is_written_outside() {
        let dir = folder("links");
        let mut tar = tar::Builder::new(zstd::Encoder::new(vec![], 1).unwrap());
        let mut link = |kind, name: &str, target: &str| {
            let mut header = tar::Header::new_gnu();
            header.set_entry_type(kind);
            header.set_size(0);
            tar.append_link(&mut header, name, target).unwrap();
        };
        link(tar::EntryType::Symlink, "Current", "A");
        link(tar::EntryType::Link, "hard", "A/file");
        let mut header = tar::Header::new_gnu();
        header.set_size(2);
        header.set_mode(0o644);
        tar.append_data(&mut header, "A/file", &b"hi"[..]).unwrap();
        let whole = tar.into_inner().unwrap().finish().unwrap();
        // twice, as after an unpacking that was stopped
        for _ in 0..2 {
            unpack(&whole[..], &dir).unwrap();
            assert_eq!(std::fs::read(dir.join("Current/file")).unwrap(), b"hi");
            assert_eq!(std::fs::read(dir.join("hard")).unwrap(), b"hi");
        }
        let mut out = tar::Builder::new(zstd::Encoder::new(vec![], 1).unwrap());
        let mut header = tar::Header::new_gnu();
        header.set_size(2);
        header.as_mut_bytes()[..6].copy_from_slice(b"../out");
        header.set_cksum();
        out.append(&header, &b"hi"[..]).unwrap();
        let out = out.into_inner().unwrap().finish().unwrap();
        assert!(unpack(&out[..], &dir).is_err());
        assert!(!dir.with_file_name("out").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// A file stored as its data and a map of its holes (bsdtar's way) is refused, not written as if it were whole.
    #[test]
    fn a_file_stored_without_its_holes_is_refused() {
        let dir = folder("holes");
        let mut tar = tar::Builder::new(zstd::Encoder::new(vec![], 1).unwrap());
        let says = [("GNU.sparse.major", &b"1"[..]), ("GNU.sparse.name", b"a")];
        tar.append_pax_extensions(says).unwrap();
        let mut header = tar::Header::new_ustar();
        header.set_size(4);
        header.set_mode(0o644);
        tar.append_data(&mut header, "GNUSparseFile.0/a", &b"0\nhi"[..])
            .unwrap();
        let whole = tar.into_inner().unwrap().finish().unwrap();
        let why = unpack(&whole[..], &dir).unwrap_err().to_string();
        assert!(why.contains("holes"), "{why}");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
