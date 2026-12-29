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
pub(super) struct Top {
    pub kind: [u8; 4],
    pub at: u64,
    pub len: u64,
}

pub(super) fn top_boxes(f: &mut File, size: u64) -> Result<Vec<Top>, String> {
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

/// The boxes of an index (its payload) with every table of 32-bit chunk offsets (`stco`) made one of 64 bits (`co64`),
/// the boxes around them grown to match.
fn widened(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() * 2);
    let mut rest = data;
    while let Some((head, _)) = rest.split_first_chunk::<8>() {
        let [a, b, c, d, kind @ ..] = *head;
        let len = u32::from_be_bytes([a, b, c, d]) as usize;
        let Some(body) = rest.get(8..len) else {
            break;
        };
        let (kind, new) = match &kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => (kind, widened(body)),
            // a full box (version, flags) and the entry count, then the offsets
            b"stco" if body.len() >= 8 => {
                let wide = body[8..].as_chunks::<4>().0.iter();
                let wide = wide.flat_map(|v| u64::from(u32::from_be_bytes(*v)).to_be_bytes());
                (*b"co64", body[..8].iter().copied().chain(wide).collect())
            }
            _ => (kind, body.to_vec()),
        };
        out.extend_from_slice(&((new.len() + 8) as u32).to_be_bytes());
        out.extend_from_slice(&kind);
        out.extend_from_slice(&new);
        rest = &rest[len..];
    }
    out.extend_from_slice(rest);
    out
}

/// An index (its payload) with every chunk offset moved on by what `shift` says for the payload's size: in 64 bits
/// when one no longer fits in 32, which makes the index larger.
fn moved(index: Vec<u8>, shift: impl Fn(u64) -> u64) -> Vec<u8> {
    let mut new = index.clone();
    if shift_offsets(&mut new, shift(index.len() as u64)) {
        return new;
    }
    let mut wide = widened(&index);
    let by = shift(wide.len() as u64);
    shift_offsets(&mut wide, by);
    wide
}

/// The boxes of `data` (a box's payload) with `extra` appended to every HEVC or ProRes sample entry (`hvc1`, `hev1`,
/// `apch` and its kin), the boxes around them grown to match.
fn add_to_video(data: &[u8], extra: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() + extra.len());
    let mut at = 0;
    while at + 8 <= data.len() {
        let len = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) as usize;
        if len < 8 || at + len > data.len() {
            break;
        }
        let kind: [u8; 4] = data[at + 4..at + 8].try_into().unwrap();
        let body = &data[at + 8..at + len];
        let new: Vec<u8> = match &kind {
            b"trak" | b"mdia" | b"minf" | b"stbl" => add_to_video(body, extra),
            // a full box (version, flags), the entry count, then the sample entries
            b"stsd" if body.len() >= 8 => {
                [&body[..8], &add_to_video(&body[8..], extra)[..]].concat()
            }
            b"hvc1" | b"hev1" | b"apch" | b"apcn" | b"apcs" | b"apco" | b"ap4h" | b"ap4x" => {
                [body, extra].concat()
            }
            _ => body.to_vec(),
        };
        out.extend_from_slice(&((new.len() + 8) as u32).to_be_bytes());
        out.extend_from_slice(&kind);
        out.extend_from_slice(&new);
        at += len;
    }
    out.extend_from_slice(&data[at..]);
    out
}

/// HDR10's mastering display as the box an MP4's video sample entry carries it in (ISO/IEC 23001-8, as ffmpeg's muxer
/// writes it): a P3-D65 display of 1000 cd/m² (0.0001 black), as most HDR10 is. The same as the ffmpeg path's x265
/// `master-display`.
pub fn mdcv_box() -> Vec<u8> {
    let mut mdcv = Vec::new();
    // display primaries G, B, R then the white point, in 0.00002; luminance in 0.0001 cd/m²
    for v in [13250u16, 34500, 7500, 3000, 34000, 16000, 15635, 16450] {
        mdcv.extend_from_slice(&v.to_be_bytes());
    }
    mdcv.extend_from_slice(&10_000_000u32.to_be_bytes());
    mdcv.extend_from_slice(&1u32.to_be_bytes());
    [&((mdcv.len() + 8) as u32).to_be_bytes()[..], b"mdcv", &mdcv].concat()
}

/// HDR10's static metadata as the boxes an MP4's HEVC sample entry carries it in: [`mdcv_box`], then the content light
/// levels yet to be measured ([`super::light::UNMEASURED`], which [`super::light::stamp`] replaces).
pub fn hdr10_boxes() -> Vec<u8> {
    let clli = super::light::UNMEASURED;
    [
        mdcv_box(),
        [&12u32.to_be_bytes()[..], b"clli", &clli].concat(),
    ]
    .concat()
}

/// Puts the MP4 at `path`'s index in front of its media, with `extra` boxes appended to its HEVC sample entries
/// ([`hdr10_boxes`]). A file already so with nothing to add is left as it is.
pub fn faststart(path: &Path, extra: &[u8]) -> Result<(), String> {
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
    if moov < mdat && extra.is_empty() {
        return Ok(());
    }
    let m = &boxes[moov];
    let mut old = vec![0u8; m.len as usize];
    f.seek(SeekFrom::Start(m.at)).map_err(fail)?;
    f.read_exact(&mut old).map_err(fail)?;
    let header = if u32::from_be_bytes(old[..4].try_into().unwrap()) == 1 {
        16
    } else {
        8
    };
    let body = if extra.is_empty() {
        old[header..].to_vec()
    } else {
        add_to_video(&old[header..], extra)
    };
    // the media moves by what now comes before it: the boxes that did but the old index, then the new index
    let before: u64 = boxes[..mdat]
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != moov)
        .map(|(_, b)| b.len)
        .sum();
    let body = moved(body, |len| before + 8 + len - boxes[mdat].at);
    let mut index = ((body.len() + 8) as u32).to_be_bytes().to_vec();
    index.extend_from_slice(b"moov");
    index.extend_from_slice(&body);
    let tmp = path.with_extension("faststart.tmp");
    {
        let mut out = BufWriter::new(File::create(&tmp).map_err(fail)?);
        let mut copy = |b: &Top, out: &mut BufWriter<File>| -> std::io::Result<()> {
            f.seek(SeekFrom::Start(b.at))?;
            std::io::copy(&mut (&mut f).take(b.len), out)?;
            Ok(())
        };
        for (i, b) in boxes[..mdat].iter().enumerate() {
            if i != moov {
                copy(b, &mut out).map_err(fail)?;
            }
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
        let entry = boxed(b"hvc1", &[0; 78]);
        let stsd = boxed(b"stsd", &[&[0, 0, 0, 0, 0, 0, 0, 1][..], &entry].concat());
        let stbl = boxed(b"stbl", &[stsd, boxed(b"stco", &stco)].concat());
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
        faststart(&path, &[]).unwrap();
        let out = std::fs::read(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(out.len(), data.len());
        let moov = out.windows(4).position(|w| w == b"moov").unwrap();
        let mdat = out.windows(4).position(|w| w == b"mdat").unwrap();
        assert!(moov < mdat);
        assert_eq!(chunks(&out), [want[0][..6].to_vec(), want[1][..6].to_vec()]);
        // a file already so is left alone
        std::fs::write(&path, &out).unwrap();
        faststart(&path, &[]).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), out);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn hdr10_metadata_goes_in_the_hevc_entry_and_the_chunks_are_still_found() {
        let (data, want) = file();
        let path = std::env::temp_dir().join(format!("faststart-hdr-{}.mp4", std::process::id()));
        for moov_first in [false, true] {
            std::fs::write(&path, &data).unwrap();
            if moov_first {
                faststart(&path, &[]).unwrap();
            }
            faststart(&path, &hdr10_boxes()).unwrap();
            let out = std::fs::read(&path).unwrap();
            assert_eq!(out.len(), data.len() + hdr10_boxes().len());
            let at = out.windows(4).position(|w| w == b"mdcv").unwrap();
            assert!(at < out.windows(4).position(|w| w == b"mdat").unwrap());
            assert_eq!(chunks(&out), [want[0][..6].to_vec(), want[1][..6].to_vec()]);
            // the sizes around the entry grew with it: stsd ends where stco begins
            let stsd = out.windows(4).position(|w| w == b"stsd").unwrap() - 4;
            let len = u32::from_be_bytes(out[stsd..stsd + 4].try_into().unwrap()) as usize;
            assert_eq!(&out[stsd + len + 4..stsd + len + 8], b"stco");
        }
        let _ = std::fs::remove_file(&path);
    }

    /// Every chunk offset in an index, 32 and 64 bits.
    fn offsets(data: &[u8]) -> Vec<u64> {
        let mut out = vec![];
        for at in 0..data.len().saturating_sub(12) {
            let step = match &data[at..at + 4] {
                b"stco" => 4,
                b"co64" => 8,
                _ => continue,
            };
            let n = u32::from_be_bytes(data[at + 8..at + 12].try_into().unwrap()) as usize;
            out.extend(
                data[at + 12..]
                    .chunks(step)
                    .take(n)
                    .map(|v| v.iter().fold(0u64, |all, byte| all << 8 | u64::from(*byte))),
            );
        }
        out
    }

    /// An index whose last chunks pass 4 GB once the media has moved keeps every chunk's place, and its video entry.
    #[test]
    fn offsets_past_4_gb_are_kept_in_64_bits() {
        let track = |at: &[u32]| {
            let count = (at.len() as u32).to_be_bytes();
            let table = at.iter().flat_map(|v| v.to_be_bytes()).collect::<Vec<_>>();
            let stco = boxed(b"stco", &[&[0; 4][..], &count, &table].concat());
            let entry = boxed(b"hvc1", &[0; 78]);
            let stsd = boxed(b"stsd", &[&[0, 0, 0, 0, 0, 0, 0, 1][..], &entry].concat());
            let stbl = boxed(b"stbl", &[stsd, stco].concat());
            boxed(b"trak", &boxed(b"mdia", &boxed(b"minf", &stbl)))
        };
        let before = [100, 7_000, u32::MAX - 400, u32::MAX - 3];
        let index = [
            boxed(b"mvhd", &[0; 12]),
            track(&before),
            track(&before[..2]),
        ]
        .concat();
        let size = std::cell::Cell::new(0);
        let new = moved(index.clone(), |len| {
            size.set(len);
            len + 8
        });
        assert_eq!(size.get(), new.len() as u64);
        let want: Vec<u64> = before
            .iter()
            .chain(&before[..2])
            .map(|v| u64::from(*v) + size.get() + 8)
            .collect();
        assert_eq!(offsets(&new), want);
        // the boxes around the tables still add up: what is added goes to every video entry
        assert_eq!(add_to_video(&new, b"12345678").len(), new.len() + 16);
        // nothing past 4 GB, nothing grows
        assert_eq!(moved(index.clone(), |_| 3).len(), index.len());
    }

    /// A random MP4's shape: a few free boxes around, `n` chunks of random sizes in the mdat, one or two tracks (one
    /// HEVC), and the index before or after the media.
    fn random_file(seed: u64) -> (Vec<u8>, Vec<Vec<u8>>) {
        let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
        let mut below = |n: u64| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x % n
        };
        let chunks: Vec<Vec<u8>> = (0..1 + below(12))
            .map(|i| {
                (0..6 + below(300))
                    .map(|j| (i * 31 + j * 7) as u8 | 1)
                    .collect()
            })
            .collect();
        let free = |n: u64| boxed(b"free", &vec![0; n as usize]);
        let ftyp = boxed(b"ftyp", b"isom\0\0\0\0");
        let lead = if below(2) == 0 {
            free(below(40))
        } else {
            Vec::new()
        };
        let moov_first = below(2) == 0;
        let tracks = 1 + below(2) as usize;
        let mdat = boxed(b"mdat", &chunks.concat());
        // the index's size does not depend on the offsets in it: build it once to learn where the media starts
        let index = |base: u32| {
            let mut traks = Vec::new();
            let mut at = base;
            let per = chunks.len().div_ceil(tracks);
            for t in 0..tracks {
                let mine = &chunks[(t * per).min(chunks.len())..((t + 1) * per).min(chunks.len())];
                let mut stco = vec![0, 0, 0, 0];
                stco.extend_from_slice(&(mine.len() as u32).to_be_bytes());
                for c in mine {
                    stco.extend_from_slice(&at.to_be_bytes());
                    at += c.len() as u32;
                }
                let entry = boxed(if t == 0 { b"hvc1" } else { b"mp4a" }, &[0; 78]);
                let stsd = boxed(b"stsd", &[&[0, 0, 0, 0, 0, 0, 0, 1][..], &entry].concat());
                let stbl = boxed(b"stbl", &[stsd, boxed(b"stco", &stco)].concat());
                traks.push(boxed(b"trak", &boxed(b"mdia", &boxed(b"minf", &stbl))));
            }
            boxed(
                b"moov",
                &[boxed(b"mvhd", &[0; 12]), traks.concat()].concat(),
            )
        };
        let len = index(0).len();
        let head = ftyp.len() + lead.len();
        let data = if moov_first {
            let moov = index((head + len + 8) as u32);
            [ftyp, lead, moov, mdat, free(below(20))].concat()
        } else {
            let moov = index((head + 8) as u32);
            [ftyp, lead, mdat, moov].concat()
        };
        (data, chunks)
    }

    /// Every chunk offset in a file's index, in order, and the bytes at each, `len` long.
    fn every_chunk(data: &[u8], lens: &[usize]) -> Vec<Vec<u8>> {
        let mut out = Vec::new();
        let mut from = 0;
        while let Some(p) = data[from..].windows(4).position(|w| w == b"stco") {
            let at = from + p + 4;
            let n = u32::from_be_bytes(data[at + 4..at + 8].try_into().unwrap()) as usize;
            for i in 0..n {
                let o =
                    u32::from_be_bytes(data[at + 8 + 4 * i..at + 12 + 4 * i].try_into().unwrap())
                        as usize;
                out.push(data[o..o + lens[out.len()]].to_vec());
            }
            from = at;
        }
        out
    }

    #[test]
    fn a_monkey_never_finds_a_chunk_lost_or_the_index_behind() {
        let path =
            std::env::temp_dir().join(format!("faststart-monkey-{}.mp4", std::process::id()));
        for seed in 1..=300u64 {
            let (data, want) = random_file(seed);
            let lens: Vec<usize> = want.iter().map(Vec::len).collect();
            assert_eq!(
                every_chunk(&data, &lens),
                want,
                "seed {seed}: the generator"
            );
            for extra in [Vec::new(), hdr10_boxes()] {
                std::fs::write(&path, &data).unwrap();
                faststart(&path, &extra).unwrap();
                let out = std::fs::read(&path).unwrap();
                let pos = |k: &[u8]| out.windows(4).position(|w| w == k).unwrap();
                assert!(
                    pos(b"moov") < pos(b"mdat"),
                    "seed {seed}: the index is behind"
                );
                assert_eq!(out.len(), data.len() + extra.len(), "seed {seed}: the size");
                assert_eq!(every_chunk(&out, &lens), want, "seed {seed}: a chunk moved");
                // again: nothing left to do but what extra adds
                faststart(&path, &[]).unwrap();
                assert_eq!(
                    std::fs::read(&path).unwrap(),
                    out,
                    "seed {seed}: not idempotent"
                );
            }
        }
        let _ = std::fs::remove_file(&path);
    }
}
