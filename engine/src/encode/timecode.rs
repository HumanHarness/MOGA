//! A timecode track added to a finished MP4 for a muxer that will not write one: AVAssetWriter takes a timecode input
//! only into a QuickTime movie. The track is laid out as ffmpeg's MP4 muxer writes `-timecode`: one `tmcd` sample, the
//! frame number 0 (00:00:00:00), lasting the whole film, referenced from the picture's track (`tref` `tmcd`).
//!
//! The index (`moov`) is rewritten with the new track; the sample goes in a small `mdat` of its own. When the index is
//! the file's last box (as AVAssetWriter leaves it) both take its place; otherwise the old index becomes `free` space
//! and both go at the end. No media moves, so no chunk offset changes.

use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

use super::faststart::top_boxes;
use crate::time::Rate;

/// QuickTime's timecode flags (`kCMTimeCodeFlag_DropFrame`, `kCMTimeCodeFlag_24HourMax`).
const DROP_FRAME: u32 = 1;
const HOURS_24: u32 = 2;

fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    [&((body.len() + 8) as u32).to_be_bytes()[..], kind, body].concat()
}

/// A full box: version, flags, then `body`.
fn full(kind: &[u8; 4], version: u8, flags: u32, body: &[u8]) -> Vec<u8> {
    let vf = (u32::from(version) << 24 | flags).to_be_bytes();
    boxed(kind, &[&vf[..], body].concat())
}

/// The boxes in `data` (a box's payload), each whole (header included), with its type.
fn children(data: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut out = vec![];
    let mut at = 0;
    while at + 8 <= data.len() {
        let len = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) as usize;
        if len < 8 || at + len > data.len() {
            break;
        }
        out.push((
            data[at + 4..at + 8].try_into().unwrap(),
            &data[at..at + len],
        ));
        at += len;
    }
    out
}

/// The payload of the first box of `kind` in `data`.
fn child<'a>(data: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    children(data)
        .into_iter()
        .find(|(k, _)| k == kind)
        .map(|(_, b)| &b[8..])
}

/// A track's handler type (`vide`, `soun`, …): `mdia` › `hdlr`, after its version, flags and pre-defined field.
fn handler(trak: &[u8]) -> Option<[u8; 4]> {
    let hdlr = child(child(trak, b"mdia")?, b"hdlr")?;
    hdlr.get(8..12)?.try_into().ok()
}

/// The timecode track, number `id`, `film` long in the movie's time scale, its one sample at file offset `offset`.
fn track(id: u32, rate: Rate, frames: u64, film: u64, offset: u64) -> Result<Vec<u8>, String> {
    let too_long = |_| "the film is too long for a timecode track".to_string();
    let media = u32::try_from(frames * u64::from(rate.den)).map_err(too_long)?;
    let film = u32::try_from(film).map_err(too_long)?;
    let mut tkhd = vec![];
    for v in [0, 0, id, 0, film, 0, 0] {
        tkhd.extend(u32::to_be_bytes(v));
    }
    // layer, alternate group, volume, reserved
    tkhd.extend([0u8; 8]);
    for v in [0x1_0000u32, 0, 0, 0, 0x1_0000, 0, 0, 0, 0x4000_0000] {
        tkhd.extend(v.to_be_bytes());
    }
    // no width or height
    tkhd.extend([0u8; 8]);
    // in the movie, not enabled: ffmpeg's flags for it
    let tkhd = full(b"tkhd", 0, 2, &tkhd);

    let mut mdhd = vec![];
    for v in [0, 0, rate.num, media] {
        mdhd.extend(u32::to_be_bytes(v));
    }
    // language "und", quality
    mdhd.extend([0x55, 0xc4, 0, 0]);
    let mdhd = full(b"mdhd", 0, 0, &mdhd);
    let hdlr = full(
        b"hdlr",
        0,
        0,
        &[&[0u8; 4][..], b"tmcd", &[0; 12], b"TimeCodeHandler\0"].concat(),
    );

    let mut entry = vec![0u8; 6];
    entry.extend(1u16.to_be_bytes());
    let flags = HOURS_24 | if rate.drop_frame() { DROP_FRAME } else { 0 };
    for v in [0, flags, rate.num, rate.den] {
        entry.extend(u32::to_be_bytes(v));
    }
    entry.extend([rate.fps().round() as u8, 0, 0, 0]);
    let stsd = full(
        b"stsd",
        0,
        0,
        &[&1u32.to_be_bytes()[..], &boxed(b"tmcd", &entry)].concat(),
    );
    let words = |v: &[u32]| v.iter().flat_map(|v| v.to_be_bytes()).collect::<Vec<u8>>();
    let stts = full(b"stts", 0, 0, &words(&[1, 1, media]));
    let stsc = full(b"stsc", 0, 0, &words(&[1, 1, 1, 1]));
    let stsz = full(b"stsz", 0, 0, &words(&[4, 1]));
    let stco = match u32::try_from(offset) {
        Ok(o) => full(b"stco", 0, 0, &words(&[1, o])),
        Err(_) => full(
            b"co64",
            0,
            0,
            &[&1u32.to_be_bytes()[..], &offset.to_be_bytes()].concat(),
        ),
    };
    let stbl = boxed(b"stbl", &[stsd, stts, stsc, stsz, stco].concat());
    let dinf = boxed(
        b"dinf",
        &full(
            b"dref",
            0,
            0,
            &[&1u32.to_be_bytes()[..], &full(b"url ", 0, 1, &[])].concat(),
        ),
    );
    let minf = boxed(b"minf", &[full(b"nmhd", 0, 0, &[]), dinf, stbl].concat());
    let mdia = boxed(b"mdia", &[mdhd, hdlr, minf].concat());
    Ok(boxed(b"trak", &[tkhd, mdia].concat()))
}

/// The picture's track with a `tref` › `tmcd` naming track `id`: added to its `tref`, or a new one after its `tkhd`.
fn refer(trak: &[u8], id: u32) -> Vec<u8> {
    let tmcd = boxed(b"tmcd", &id.to_be_bytes());
    let has_tref = child(trak, b"tref").is_some();
    let mut body = vec![];
    for (kind, b) in children(trak) {
        if &kind == b"tref" {
            body.extend(boxed(b"tref", &[&b[8..], &tmcd[..]].concat()));
        } else {
            body.extend(b);
        }
        if &kind == b"tkhd" && !has_tref {
            body.extend(boxed(b"tref", &tmcd));
        }
    }
    boxed(b"trak", &body)
}

/// Adds a timecode track from 00:00:00:00 at `rate` (drop-frame where it drops frame numbers) to the MP4 at `path`,
/// `frames` long, tied to its picture.
pub fn add(path: &Path, rate: Rate, frames: u64) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut f = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(fail)?;
    let size = f.metadata().map_err(fail)?.len();
    let boxes = top_boxes(&mut f, size).map_err(|e| format!("{}: {e}", path.display()))?;
    let at = boxes
        .iter()
        .position(|b| &b.kind == b"moov")
        .ok_or_else(|| format!("{}: no index (moov)", path.display()))?;
    let m = &boxes[at];
    let mut old = vec![0u8; m.len as usize];
    f.seek(SeekFrom::Start(m.at)).map_err(fail)?;
    f.read_exact(&mut old).map_err(fail)?;
    let header = if u32::from_be_bytes(old[..4].try_into().unwrap()) == 1 {
        16
    } else {
        8
    };
    let moov = &old[header..];

    let mvhd = child(moov, b"mvhd").ok_or("the index has no movie header (mvhd)")?;
    // the movie's time scale, after the creation and modification times (32 or 64 bits by version); the next free
    // track number ends the header
    let scale = match mvhd.first() {
        Some(1) if mvhd.len() >= 24 => &mvhd[20..24],
        Some(0) if mvhd.len() >= 16 => &mvhd[12..16],
        _ => return Err("the movie header (mvhd) is not one this reads".into()),
    };
    let scale = u32::from_be_bytes(scale.try_into().unwrap());
    let id = u32::from_be_bytes(mvhd[mvhd.len() - 4..].try_into().unwrap());
    // the film in the movie's time scale, from its frames rather than the header (which may hold the sound's end)
    let film = (frames * u64::from(rate.den) * u64::from(scale)).div_ceil(u64::from(rate.num));

    // the sample goes where the old index starts when that is the file's end, else after everything
    let last = at + 1 == boxes.len();
    let sample_box = if last { m.at } else { size };
    let offset = sample_box + 8;

    let mut body = vec![];
    let mut tied = false;
    // the new track goes after the last one, before anything else (udta)
    let mut after = 0;
    for (kind, b) in children(moov) {
        match &kind {
            b"mvhd" => {
                let mut b = b.to_vec();
                let n = b.len();
                b[n - 4..].copy_from_slice(&(id + 1).to_be_bytes());
                body.extend(b);
            }
            b"trak" if !tied && handler(&b[8..]) == Some(*b"vide") => {
                body.extend(refer(&b[8..], id));
                tied = true;
            }
            _ => body.extend(b),
        }
        if &kind == b"trak" {
            after = body.len();
        }
    }
    if !tied {
        return Err("the film has no picture track to tie a timecode to".into());
    }
    body.splice(after..after, track(id, rate, frames, film, offset)?);
    let index = boxed(b"moov", &body);

    if !last {
        // the old index stays as free space
        f.seek(SeekFrom::Start(m.at + 4)).map_err(fail)?;
        f.write_all(b"free").map_err(fail)?;
    }
    f.set_len(sample_box).map_err(fail)?;
    f.seek(SeekFrom::Start(sample_box)).map_err(fail)?;
    f.write_all(&boxed(b"mdat", &0u32.to_be_bytes()))
        .map_err(fail)?;
    f.write_all(&index).map_err(fail)?;
    f.sync_all().map_err(fail)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use crate::time::Rate;

    /// An MP4 whose index is not its last box (ffmpeg's faststart puts it first) keeps its media where it was, the old
    /// index left as free space.
    #[test]
    fn a_timecode_goes_into_an_mp4_whose_index_comes_first() {
        let dir = std::env::temp_dir().join(format!("moga-timecode-first-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("first.mp4");
        let made = std::process::Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:s=128x72:r=30000/1001",
            ])
            .args([
                "-frames:v",
                "10",
                "-c:v",
                "libx264",
                "-movflags",
                "+faststart",
            ])
            .arg(&path)
            .status()
            .unwrap();
        assert!(made.success());
        assert!(super::super::apple::tests::timecodes(&path).is_empty());
        super::add(&path, Rate::from_f64(29.97), 10).unwrap();
        assert_eq!(
            super::super::apple::tests::timecodes(&path),
            [("tmcd".to_string(), "00:00:00;00".to_string())]
        );
        let decode = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-i"])
            .arg(&path)
            .args(["-f", "null", "-"])
            .output()
            .unwrap();
        assert!(
            decode.status.success() && decode.stderr.is_empty(),
            "{}",
            String::from_utf8_lossy(&decode.stderr)
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
