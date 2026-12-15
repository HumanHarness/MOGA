//! The colour description in an H.264 or HEVC stream's sequence parameter set (its VUI: primaries, transfer, matrix,
//! ITU-T H.273 code points), set to what the film is tagged with, in place, in a finished MP4.
//!
//! Players and ffprobe read the stream's own description before the `colr` box. Media Foundation's sink writer puts
//! the media type's tags in `colr`, but NVIDIA's MFTs write a VUI of their own and know no `MFVideoPrimaries` past
//! BT.2020: a Display P3 film came out with `colour_primaries` 0 (reserved) in its stream, so it read as untagged
//! (#1525). [`describe`] rewrites the three codes in every SPS of the file (the sample entry's `avcC` or `hvcC`, and
//! those repeated in the samples), parsing each SPS up to its VUI.
//!
//! The codes are 8 bits each and are written over the old ones, bit for bit, so nothing moves. An SPS is escaped
//! (an emulation prevention byte after two zero bytes); a code changed in place could make one needed or one there
//! stale, so each SPS written is unescaped again and must read back as before but for the codes, or the file is
//! left as it is and the export fails with why.

use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

use super::light::{child, children, moov, samples};

/// Sets the colour description (primaries, transfer, matrix: H.273 code points) of every sequence parameter set in
/// the H.264 or HEVC MP4 at `path` that says another.
pub fn describe(path: &Path, codes: [u8; 3]) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut f = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(fail)?;
    let (moov_at, mut moov) = moov(&mut f).map_err(|e| format!("{}: {e}", path.display()))?;
    let Some(track) = video_track(&moov) else {
        return Err(format!("{}: no H.264 or HEVC track", path.display()));
    };
    let hevc = track.hevc;
    // the parameter sets in the sample entry
    let mut changed = false;
    for (a, b) in track.sets.clone() {
        if set_codes(&mut moov[a..b], hevc, codes)
            .map_err(|e| format!("{}: {e}", path.display()))?
        {
            changed = true;
        }
    }
    if changed {
        f.seek(SeekFrom::Start(moov_at)).map_err(fail)?;
        f.write_all(&moov).map_err(fail)?;
    }
    // and any the encoder repeats in the samples, before each keyframe's slices
    let stbl = &moov[track.stbl.0..track.stbl.1];
    for (offset, size) in samples(stbl) {
        let mut at = 0u64;
        let n = track.nal_length as u64;
        while at + n + 2 <= size {
            f.seek(SeekFrom::Start(offset + at)).map_err(fail)?;
            let mut head = [0u8; 6];
            f.read_exact(&mut head[..track.nal_length + 2])
                .map_err(fail)?;
            let len = head[..track.nal_length]
                .iter()
                .fold(0u64, |v, &b| (v << 8) | b as u64);
            if len < 2 || at + n + len > size {
                break;
            }
            let kind = nal_kind(head[track.nal_length], hevc);
            if is_slice(kind, hevc) {
                break;
            }
            if is_sps(kind, hevc) && len <= 4096 {
                let body = offset + at + n;
                let mut nal = vec![0u8; len as usize];
                f.seek(SeekFrom::Start(body)).map_err(fail)?;
                f.read_exact(&mut nal).map_err(fail)?;
                if set_codes(&mut nal, hevc, codes)
                    .map_err(|e| format!("{}: {e}", path.display()))?
                {
                    f.seek(SeekFrom::Start(body)).map_err(fail)?;
                    f.write_all(&nal).map_err(fail)?;
                }
            }
            at += n + len;
        }
    }
    f.flush().map_err(fail)
}

/// The video track as [`describe`] needs it: its sample table, its NAL units' length field and the SPS units in its
/// sample entry (ranges in the moov).
struct Track {
    hevc: bool,
    stbl: (usize, usize),
    nal_length: usize,
    sets: Vec<(usize, usize)>,
}

fn video_track(moov: &[u8]) -> Option<Track> {
    for (kind, a, b) in children(moov, 8, moov.len()) {
        if &kind != b"trak" {
            continue;
        }
        let Some(stbl) = child(moov, a, b, b"mdia")
            .and_then(|(a, b)| child(moov, a, b, b"minf"))
            .and_then(|(a, b)| child(moov, a, b, b"stbl"))
        else {
            continue;
        };
        let Some((sa, sb)) = child(moov, stbl.0, stbl.1, b"stsd") else {
            continue;
        };
        for (entry, ea, eb) in children(moov, (sa + 8).min(sb), sb) {
            let hevc = match &entry {
                b"hvc1" | b"hev1" => true,
                b"avc1" | b"avc3" => false,
                _ => continue,
            };
            // a video sample entry's own fields are 78 bytes; its boxes follow
            let boxes = children(moov, (ea + 78).min(eb), eb);
            let config: &[u8; 4] = if hevc { b"hvcC" } else { b"avcC" };
            let (ca, cb) = boxes
                .iter()
                .find(|(k, ..)| k == config)
                .map(|(_, a, b)| (*a, *b))?;
            let (nal_length, sets) = if hevc {
                hvcc_sets(&moov[ca..cb])?
            } else {
                avcc_sets(&moov[ca..cb])?
            };
            return Some(Track {
                hevc,
                stbl,
                nal_length,
                sets: sets.into_iter().map(|(a, b)| (ca + a, ca + b)).collect(),
            });
        }
    }
    None
}

/// An `avcC`'s NAL length field and where its SPS units are in it.
fn avcc_sets(c: &[u8]) -> Option<(usize, Vec<(usize, usize)>)> {
    let nal_length = (*c.get(4)? & 3) as usize + 1;
    let mut out = Vec::new();
    let mut at = 6;
    for _ in 0..(*c.get(5)? & 31) {
        let len = u16::from_be_bytes([*c.get(at)?, *c.get(at + 1)?]) as usize;
        at += 2;
        c.get(at..at + len)?;
        out.push((at, at + len));
        at += len;
    }
    Some((nal_length, out))
}

/// An `hvcC`'s NAL length field and where its SPS units are in it.
fn hvcc_sets(c: &[u8]) -> Option<(usize, Vec<(usize, usize)>)> {
    let nal_length = (*c.get(21)? & 3) as usize + 1;
    let mut out = Vec::new();
    let mut at = 23;
    for _ in 0..*c.get(22)? {
        let kind = *c.get(at)? & 63;
        let n = u16::from_be_bytes([*c.get(at + 1)?, *c.get(at + 2)?]);
        at += 3;
        for _ in 0..n {
            let len = u16::from_be_bytes([*c.get(at)?, *c.get(at + 1)?]) as usize;
            at += 2;
            c.get(at..at + len)?;
            if kind == 33 {
                out.push((at, at + len));
            }
            at += len;
        }
    }
    Some((nal_length, out))
}

fn nal_kind(first: u8, hevc: bool) -> u8 {
    if hevc { (first >> 1) & 63 } else { first & 31 }
}

fn is_sps(kind: u8, hevc: bool) -> bool {
    kind == if hevc { 33 } else { 7 }
}

/// A picture's coded slice: the parameter sets and SEI come before it.
fn is_slice(kind: u8, hevc: bool) -> bool {
    if hevc {
        kind < 32
    } else {
        (1..=5).contains(&kind)
    }
}

/// A NAL unit's payload without its emulation prevention bytes, and for each payload byte where it is in the unit.
fn unescape(nal: &[u8]) -> (Vec<u8>, Vec<usize>) {
    let (mut rbsp, mut at) = (Vec::with_capacity(nal.len()), Vec::with_capacity(nal.len()));
    let mut zeros = 0;
    for (i, &b) in nal.iter().enumerate() {
        if zeros >= 2 && b == 3 {
            zeros = 0;
            continue;
        }
        zeros = if b == 0 { zeros + 1 } else { 0 };
        rbsp.push(b);
        at.push(i);
    }
    (rbsp, at)
}

struct Bits<'a> {
    data: &'a [u8],
    at: usize,
}

impl Bits<'_> {
    fn bit(&mut self) -> Option<u32> {
        let b = *self.data.get(self.at / 8)?;
        let v = (b >> (7 - self.at % 8)) & 1;
        self.at += 1;
        Some(v as u32)
    }

    fn bits(&mut self, n: usize) -> Option<u32> {
        (0..n).try_fold(0u32, |v, _| Some((v << 1) | self.bit()?))
    }

    fn skip(&mut self, n: usize) -> Option<()> {
        if (self.at + n).div_ceil(8) > self.data.len() {
            return None;
        }
        self.at += n;
        Some(())
    }

    /// ue(v)
    fn ue(&mut self) -> Option<u32> {
        let mut zeros = 0;
        while self.bit()? == 0 {
            zeros += 1;
            if zeros > 31 {
                return None;
            }
        }
        Some(((1u64 << zeros) - 1 + self.bits(zeros)? as u64) as u32)
    }

    /// se(v)
    fn se(&mut self) -> Option<i32> {
        let k = self.ue()? as i64;
        Some(if k % 2 == 1 { (k + 1) / 2 } else { -(k / 2) } as i32)
    }
}

/// Where in an SPS's payload (header included) the colour description's three codes start, in bits; None when its
/// VUI has no colour description, or it cannot be read.
fn codes_at(rbsp: &[u8], hevc: bool) -> Option<usize> {
    let mut r = Bits { data: rbsp, at: 0 };
    if hevc {
        r.skip(16)?; // NAL header
        r.skip(4)?; // sps_video_parameter_set_id
        let sub_layers = r.bits(3)? as usize;
        r.skip(1)?;
        // profile_tier_level: the general profile (88 bits) and level (8)
        r.skip(96)?;
        let mut present = Vec::new();
        for _ in 0..sub_layers {
            present.push((r.bit()?, r.bit()?));
        }
        if sub_layers > 0 {
            r.skip(2 * (8 - sub_layers))?;
        }
        for (profile, level) in present {
            r.skip(88 * profile as usize + 8 * level as usize)?;
        }
        r.ue()?; // sps_seq_parameter_set_id
        if r.ue()? == 3 {
            r.skip(1)?;
        }
        r.ue()?;
        r.ue()?; // width, height
        if r.bit()? == 1 {
            (0..4).try_for_each(|_| r.ue().map(drop))?;
        }
        r.ue()?;
        r.ue()?; // bit depths
        let poc_bits = r.ue()? as usize + 4;
        let all = r.bit()? == 1;
        for _ in if all { 0 } else { sub_layers }..=sub_layers {
            (0..3).try_for_each(|_| r.ue().map(drop))?;
        }
        (0..6).try_for_each(|_| r.ue().map(drop))?;
        if r.bit()? == 1 && r.bit()? == 1 {
            hevc_scaling_lists(&mut r)?;
        }
        r.skip(2)?; // amp, sample_adaptive_offset
        if r.bit()? == 1 {
            r.skip(8)?;
            r.ue()?;
            r.ue()?;
            r.skip(1)?;
        }
        let sets = r.ue()? as usize;
        let mut deltas: Vec<usize> = Vec::with_capacity(sets);
        for i in 0..sets {
            let n = short_term_set(&mut r, i, &deltas)?;
            deltas.push(n);
        }
        if r.bit()? == 1 {
            for _ in 0..r.ue()? {
                r.skip(poc_bits + 1)?;
            }
        }
        r.skip(2)?; // temporal_mvp, strong_intra_smoothing
    } else {
        r.skip(8)?; // NAL header
        let profile = r.bits(8)?;
        r.skip(16)?; // constraint flags, level
        r.ue()?;
        if matches!(
            profile,
            100 | 110 | 122 | 244 | 44 | 83 | 86 | 118 | 128 | 138 | 139 | 134 | 135
        ) {
            let chroma = r.ue()?;
            if chroma == 3 {
                r.skip(1)?;
            }
            r.ue()?;
            r.ue()?;
            r.skip(1)?;
            if r.bit()? == 1 {
                for i in 0..if chroma == 3 { 12 } else { 8 } {
                    if r.bit()? == 1 {
                        avc_scaling_list(&mut r, if i < 6 { 16 } else { 64 })?;
                    }
                }
            }
        }
        r.ue()?; // log2_max_frame_num
        match r.ue()? {
            0 => {
                r.ue()?;
            }
            1 => {
                r.skip(1)?;
                r.se()?;
                r.se()?;
                for _ in 0..r.ue()? {
                    r.se()?;
                }
            }
            _ => {}
        }
        r.ue()?;
        r.skip(1)?;
        r.ue()?;
        r.ue()?; // size in macroblocks
        if r.bit()? == 0 {
            r.skip(1)?;
        }
        r.skip(1)?;
        if r.bit()? == 1 {
            (0..4).try_for_each(|_| r.ue().map(drop))?;
        }
    }
    // vui_parameters_present_flag, then the VUI's start, the same in both
    if r.bit()? == 0 {
        return None;
    }
    if r.bit()? == 1 && r.bits(8)? == 255 {
        r.skip(32)?;
    }
    if r.bit()? == 1 {
        r.skip(1)?;
    }
    if r.bit()? == 0 {
        return None;
    }
    r.skip(4)?; // video_format, video_full_range_flag
    if r.bit()? == 0 {
        return None;
    }
    r.skip(24)?;
    Some(r.at - 24)
}

fn avc_scaling_list(r: &mut Bits, size: usize) -> Option<()> {
    let (mut last, mut next) = (8i32, 8i32);
    for _ in 0..size {
        if next != 0 {
            next = (last + r.se()? + 256) % 256;
        }
        if next != 0 {
            last = next;
        }
    }
    Some(())
}

fn hevc_scaling_lists(r: &mut Bits) -> Option<()> {
    for size in 0..4 {
        let mut matrix = 0;
        while matrix < 6 {
            if r.bit()? == 0 {
                r.ue()?;
            } else {
                if size > 1 {
                    r.se()?;
                }
                for _ in 0..64.min(1 << (4 + (size << 1))) {
                    r.se()?;
                }
            }
            matrix += if size == 3 { 3 } else { 1 };
        }
    }
    Some(())
}

/// Reads short-term reference picture set `i` of an SPS; its count of delta POCs.
fn short_term_set(r: &mut Bits, i: usize, deltas: &[usize]) -> Option<usize> {
    if i != 0 && r.bit()? == 1 {
        // predicted from the set before (delta_idx is only in slice headers)
        r.skip(1)?;
        r.ue()?;
        let mut n = 0;
        for _ in 0..=*deltas.get(i - 1)? {
            let used = r.bit()? == 1;
            if used || r.bit()? == 1 {
                n += 1;
            }
        }
        return Some(n);
    }
    let (negative, positive) = (r.ue()? as usize, r.ue()? as usize);
    for _ in 0..negative + positive {
        r.ue()?;
        r.skip(1)?;
    }
    Some(negative + positive)
}

/// Writes `codes` into an SPS (header included, escaped) in place; whether it changed. An error when its VUI has no
/// colour description to write over, or when the written unit would no longer read back as the same but for the codes.
fn set_codes(nal: &mut [u8], hevc: bool, codes: [u8; 3]) -> Result<bool, String> {
    let (rbsp, at) = unescape(nal);
    let Some(start) = codes_at(&rbsp, hevc) else {
        return Err("its stream's sequence parameter set has no colour description to tag".into());
    };
    let mut want = rbsp.clone();
    for (k, code) in codes.iter().enumerate() {
        for b in 0..8 {
            let bit = start + k * 8 + b;
            let mask = 0x80 >> (bit % 8);
            if code >> (7 - b) & 1 == 1 {
                want[bit / 8] |= mask;
            } else {
                want[bit / 8] &= !mask;
            }
        }
    }
    if want == rbsp {
        return Ok(false);
    }
    let mut written = nal.to_vec();
    for (i, (&new, &old)) in want.iter().zip(&rbsp).enumerate() {
        if new != old {
            written[at[i]] = new;
        }
    }
    if unescape(&written).0 != want {
        return Err(
            "its colour description cannot be written in place (the escaping would change)".into(),
        );
    }
    nal.copy_from_slice(&written);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Bits written most significant first.
    struct Writer(Vec<u8>, usize);

    impl Writer {
        fn bits(&mut self, v: u32, n: usize) {
            for i in (0..n).rev() {
                if self.1.is_multiple_of(8) {
                    self.0.push(0);
                }
                if v >> i & 1 == 1 {
                    *self.0.last_mut().unwrap() |= 0x80 >> (self.1 % 8);
                }
                self.1 += 1;
            }
        }

        fn ue(&mut self, v: u32) {
            let n = 32 - (v + 1).leading_zeros() as usize;
            self.bits(0, n - 1);
            self.bits(v + 1, n);
        }
    }

    /// The tail every test SPS shares: a VUI with a colour description of `codes`, then the rest of the unit.
    fn vui(w: &mut Writer, codes: [u8; 3]) {
        w.bits(1, 1); // vui_parameters_present
        w.bits(1, 1); // aspect_ratio_info_present
        w.bits(1, 8); // 1:1
        w.bits(0, 1); // overscan
        w.bits(1, 1); // video_signal_type_present
        w.bits(5, 3);
        w.bits(0, 1);
        w.bits(1, 1); // colour_description_present
        for c in codes {
            w.bits(c as u32, 8);
        }
        w.bits(0, 1); // chroma_loc_info_present
        w.bits(1, 1); // stop bit
    }

    /// An H.264 High profile SPS for 1920×1088, as Media Foundation's encoders write it.
    fn avc_sps(codes: [u8; 3]) -> Vec<u8> {
        let mut w = Writer(Vec::new(), 0);
        w.bits(0x67, 8);
        w.bits(100, 8);
        w.bits(0, 8);
        w.bits(40, 8);
        w.ue(0);
        w.ue(1); // 4:2:0
        w.ue(0);
        w.ue(0);
        w.bits(0, 1);
        w.bits(0, 1); // no scaling matrix
        w.ue(0);
        w.ue(0);
        w.ue(2);
        w.ue(1);
        w.bits(0, 1);
        w.ue(119);
        w.ue(67);
        w.bits(1, 1); // frame_mbs_only
        w.bits(1, 1);
        w.bits(1, 1); // cropping
        for v in [0, 0, 0, 4] {
            w.ue(v);
        }
        vui(&mut w, codes);
        w.0
    }

    /// An HEVC Main SPS with two short-term sets, the second predicted from the first.
    fn hevc_sps(codes: [u8; 3]) -> Vec<u8> {
        let mut w = Writer(Vec::new(), 0);
        w.bits(33 << 1, 8);
        w.bits(1, 8);
        w.bits(0, 4);
        w.bits(0, 3);
        w.bits(1, 1);
        w.bits(0x01, 8);
        w.bits(0x6000_0000, 32);
        w.bits(0, 32);
        w.bits(0, 16);
        w.bits(120, 8);
        w.ue(0);
        w.ue(1);
        w.ue(1920);
        w.ue(1080);
        w.bits(0, 1);
        w.ue(0);
        w.ue(0);
        w.ue(4);
        w.bits(1, 1);
        for v in [4, 2, 0] {
            w.ue(v);
        }
        for v in [0, 3, 0, 3, 0, 0] {
            w.ue(v);
        }
        w.bits(0, 1); // scaling lists
        w.bits(0, 2);
        w.bits(0, 1); // pcm
        w.ue(2);
        // set 0: one negative delta
        w.ue(1);
        w.ue(0);
        w.ue(0);
        w.bits(1, 1);
        // set 1: predicted
        w.bits(1, 1);
        w.bits(0, 1);
        w.ue(0);
        w.bits(1, 1);
        w.bits(0, 1);
        w.bits(1, 1);
        w.bits(0, 1); // long-term
        w.bits(1, 2);
        vui(&mut w, codes);
        w.0
    }

    fn escape(rbsp: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut zeros = 0;
        for &b in rbsp {
            if zeros >= 2 && b <= 3 {
                out.push(3);
                zeros = 0;
            }
            zeros = if b == 0 { zeros + 1 } else { 0 };
            out.push(b);
        }
        out
    }

    /// NVIDIA's MFT wrote primaries 0 for Display P3: both codecs' SPS come out tagged P3-D65, nothing else moved.
    #[test]
    fn a_reserved_primaries_code_becomes_p3() {
        for (hevc, make) in [(false, avc_sps as fn(_) -> _), (true, hevc_sps)] {
            let mut nal = escape(&make([0, 1, 1]));
            let len = nal.len();
            assert!(
                set_codes(&mut nal, hevc, [12, 1, 1]).unwrap(),
                "hevc {hevc}"
            );
            assert_eq!(nal.len(), len);
            assert_eq!(unescape(&nal).0, make([12, 1, 1]), "hevc {hevc}");
            // already right: left alone
            assert!(!set_codes(&mut nal, hevc, [12, 1, 1]).unwrap());
        }
    }

    #[test]
    fn an_sps_without_a_colour_description_is_an_error() {
        let mut sps = avc_sps([0, 1, 1]);
        sps.truncate(sps.len() - 5);
        assert!(set_codes(&mut sps, false, [12, 1, 1]).is_err());
    }

    /// Files written by ffmpeg with primaries 0 in their stream (as NVIDIA's MFT writes Display P3), H.264 and HEVC
    /// with parameter sets repeated in the samples: ffprobe reads them as P3-D65 afterwards, and they decode as before.
    #[test]
    fn a_files_stream_is_retagged_where_ffprobe_reads_it() {
        let dir = std::env::temp_dir().join(format!("moga-vui-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (name, codec, filter) in [
            ("avc.mp4", "libx264", "h264_metadata=colour_primaries=0"),
            ("hevc.mp4", "libx265", "hevc_metadata=colour_primaries=0"),
        ] {
            let path = dir.join(name);
            let made = std::process::Command::new("ffmpeg")
                .args([
                    "-v",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc2=s=320x180:r=30:d=1",
                ])
                .args(["-c:v", codec, "-pix_fmt", "yuv420p", "-g", "10"])
                .args([
                    "-colorspace",
                    "bt709",
                    "-color_trc",
                    "bt709",
                    "-color_primaries",
                    "bt709",
                ])
                .args(["-x265-params", "log-level=error:repeat-headers=1"])
                .args(["-x264-params", "repeat-headers=1"])
                .args(["-bsf:v", filter])
                .arg(&path)
                .status();
            let Ok(made) = made else {
                eprintln!("skipped: no ffmpeg");
                return;
            };
            assert!(made.success(), "{name}");
            let probe = |what: &str| {
                let out = std::process::Command::new("ffprobe")
                    .args(["-v", "error", "-select_streams", "v:0", "-show_entries"])
                    .arg(what)
                    .args(["-of", "csv=p=0"])
                    .arg(&path)
                    .output()
                    .unwrap();
                String::from_utf8_lossy(&out.stdout).trim().to_string()
            };
            let frames = probe("stream=nb_read_frames -count_frames");
            assert_eq!(probe("stream=color_primaries"), "reserved", "{name}");
            describe(&path, [12, 1, 1]).unwrap();
            assert_eq!(probe("stream=color_primaries"), "smpte432", "{name}");
            assert_eq!(probe("stream=color_transfer"), "bt709", "{name}");
            assert_eq!(
                probe("stream=nb_read_frames -count_frames"),
                frames,
                "{name}"
            );
            let decoded = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-xerror", "-i"])
                .arg(&path)
                .args(["-f", "null", "-"])
                .status()
                .unwrap();
            assert!(decoded.success(), "{name} no longer decodes cleanly");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
