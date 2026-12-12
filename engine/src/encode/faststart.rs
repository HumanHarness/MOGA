//! An MP4's index (`moov`) moved in front of its media (`mdat`), as ffmpeg's `-movflags +faststart` writes it: a film
//! that plays as it downloads. For a muxer that can only put it at the end (Media Foundation's sink writer, whose own
//! `MF_MPEG4SINK_MOOV_BEFORE_MDAT` fails the file on its write-only stream).
//!
//! The file is copied once, box by box, with the index first and every chunk offset in it (`stco`, `co64`) moved on by
//! the index's size; the copy then replaces the file.

use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

/// A top-level box: its type, where it starts and how long it is (header included).
struct Top {
    kind: [u8; 4],
    at: u64,
    len: u64,
}

fn top_boxes(f: &mut File, size: u64) -> Result<Vec<Top>, String> {
    let mut out = Vec::new();
    let mut at = 0;
    while at + 8 <= size {
        f.seek(SeekFrom::Start(at)).map_err(|e| e.to_string())?;
        let mut h = [0u8; 16];
        f.read_exact(&mut h[..8]).map_err(|e| e.to_string())?;
        let mut len = u32::from_be_bytes(h[..4].try_into().unwrap()) as u64;
        if len == 1 {
            f.read_exact(&mut h[8..]).map_err(|e| e.to_string())?;
            len = u64::from_be_bytes(h[8..].try_into().unwrap());
        } else if len == 0 {
            len = size - at;
        }
        if len < 8 || at + len > size {
            return Err(format!("a box at {at} runs past the file's end"));
        }
        out.push(Top {
            kind: h[4..8].try_into().unwrap(),
            at,
            len,
        });
        at += len;
    }
    Ok(out)
}

/// Moves every chunk offset in the boxes of `data` (a box's payload) on by `shift`; false when one would no longer fit
/// in 32 bits.
fn shift_offsets(data: &mut [u8], shift: u64) -> bool {
    let mut at = 0;
    while at + 8 <= data.len() {
        let len = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) as usize;
        if len < 8 || at + len > data.len() {
            return true;
        }
        let kind: [u8; 4] = data[at + 4..at + 8].try_into().unwrap();
        let body = &mut data[at + 8..at + len];
        match &kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => {
                if !shift_offsets(body, shift) {
                    return false;
                }
            }
            b"stco" | b"co64" if body.len() >= 8 => {
                let n = u32::from_be_bytes(body[4..8].try_into().unwrap()) as usize;
                let wide = &kind == b"co64";
                let step = if wide { 8 } else { 4 };
                for e in body[8..].chunks_exact_mut(step).take(n) {
                    if wide {
                        let v = u64::from_be_bytes(e.try_into().unwrap()) + shift;
                        e.copy_from_slice(&v.to_be_bytes());
                    } else {
                        let v = u32::from_be_bytes(e.try_into().unwrap()) as u64 + shift;
                        let Ok(v) = u32::try_from(v) else {
                            return false;
                        };
                        e.copy_from_slice(&v.to_be_bytes());
                    }
                }
            }
            _ => {}
        }
        at += len;
    }
    true
}

/// Puts the MP4 at `path`'s index in front of its media. A file already so, or whose offsets would outgrow 32 bits once
/// moved (past 4 GB), is left as it is.
pub fn faststart(path: &Path) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut f = File::open(path).map_err(fail)?;
    let size = f.metadata().map_err(fail)?.len();
    let boxes = top_boxes(&mut f, size).map_err(|e| format!("{}: {e}", path.display()))?;
    let Some(moov) = boxes.iter().position(|b| &b.kind == b"moov") else {
        return Err(format!("{}: no index (moov)", path.display()));
    };
    let Some(mdat) = boxes.iter().position(|b| &b.kind == b"mdat") else {
        return Ok(());
    };
    if moov < mdat {
        return Ok(());
    }
    let m = &boxes[moov];
    let mut index = vec![0u8; m.len as usize];
    f.seek(SeekFrom::Start(m.at)).map_err(fail)?;
    f.read_exact(&mut index).map_err(fail)?;
    let header = if u32::from_be_bytes(index[..4].try_into().unwrap()) == 1 {
        16
    } else {
        8
    };
    if !shift_offsets(&mut index[header..], m.len) {
        return Ok(());
    }
    let tmp = path.with_extension("faststart.tmp");
    {
        let mut out = BufWriter::new(File::create(&tmp).map_err(fail)?);
        let mut copy = |b: &Top, out: &mut BufWriter<File>| -> std::io::Result<()> {
            f.seek(SeekFrom::Start(b.at))?;
            std::io::copy(&mut (&mut f).take(b.len), out)?;
            Ok(())
        };
        for b in &boxes[..mdat] {
            copy(b, &mut out).map_err(fail)?;
        }
        out.write_all(&index).map_err(fail)?;
        for (i, b) in boxes.iter().enumerate().skip(mdat) {
            if i != moov {
                copy(b, &mut out).map_err(fail)?;
            }
        }
        out.flush().map_err(fail)?;
    }
    drop(f);
    std::fs::rename(&tmp, path).map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut v = ((body.len() + 8) as u32).to_be_bytes().to_vec();
        v.extend_from_slice(kind);
        v.extend_from_slice(body);
        v
    }

    /// An MP4's shape: ftyp, mdat (two chunks), then moov whose stco points at them.
    fn file() -> (Vec<u8>, [&'static [u8]; 2]) {
        let chunks: [&[u8]; 2] = [b"first chunk", b"second"];
        let ftyp = boxed(b"ftyp", b"isom\0\0\0\0");
        let mdat = boxed(b"mdat", &[chunks[0], chunks[1]].concat());
        let at = (ftyp.len() + 8) as u32;
        let mut stco = vec![0, 0, 0, 0, 0, 0, 0, 2];
        stco.extend_from_slice(&at.to_be_bytes());
        stco.extend_from_slice(&(at + chunks[0].len() as u32).to_be_bytes());
        let stbl = boxed(b"stbl", &boxed(b"stco", &stco));
        let trak = boxed(b"trak", &boxed(b"mdia", &boxed(b"minf", &stbl)));
        let moov = boxed(b"moov", &[boxed(b"mvhd", &[0; 12]), trak].concat());
        ([ftyp, mdat, moov].concat(), chunks)
    }

    /// The chunk offsets in a file's moov, and the bytes at each.
    fn chunks(data: &[u8]) -> Vec<Vec<u8>> {
        let at = data.windows(4).position(|w| w == b"stco").unwrap() + 4;
        let n = u32::from_be_bytes(data[at + 4..at + 8].try_into().unwrap()) as usize;
        (0..n)
            .map(|i| {
                let o =
                    u32::from_be_bytes(data[at + 8 + 4 * i..at + 12 + 4 * i].try_into().unwrap());
                data[o as usize..o as usize + 6].to_vec()
            })
            .collect()
    }

    #[test]
    fn the_index_goes_first_and_its_offsets_still_find_the_chunks() {
        let (data, want) = file();
        let path = std::env::temp_dir().join(format!("faststart-{}.mp4", std::process::id()));
        std::fs::write(&path, &data).unwrap();
        faststart(&path).unwrap();
        let out = std::fs::read(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(out.len(), data.len());
        let moov = out.windows(4).position(|w| w == b"moov").unwrap();
        let mdat = out.windows(4).position(|w| w == b"mdat").unwrap();
        assert!(moov < mdat);
        assert_eq!(chunks(&out), [want[0][..6].to_vec(), want[1][..6].to_vec()]);
        // a file already so is left alone
        std::fs::write(&path, &out).unwrap();
        faststart(&path).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), out);
        let _ = std::fs::remove_file(&path);
    }
}
