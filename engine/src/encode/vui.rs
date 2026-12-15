//! The colour description an H.264 or HEVC stream's sequence parameter set (SPS) names in its video usability
//! information (VUI): primaries, transfer and matrix (ITU-T H.273 code points), put right in a finished film.
//!
//! Media Foundation's MP4 sink writes the tags it is given in the sample entry's `colr` box, but NVIDIA's encoders
//! write a VUI of their own, and leave what they do not know as 0 (reserved): the transfer of an HLG film (given
//! `MFVideoTransFunc_HLG`; PQ's 16 and the primaries and matrix come out as asked), and the primaries of a Display P3
//! one (`MFVideoPrimaries_Display_P3`, #1525), in H.264 and HEVC alike. Players and decoders (ffmpeg's among them) take
//! the stream's values over the box's, so such a film plays untagged. [`describe`] writes the codes the film was made
//! in into every SPS of the file (in the `avcC` or `hvcC`, and in the samples when the encoder repeats it there), in
//! place.
//!
//! The fields are 8 bits each, together, at a bit offset that depends on everything before them in the SPS, so the SPS
//! is read up to them (ITU-T H.264 7.3.2.1.1, H.265 7.3.2.2). The stream escapes its bytes (emulation prevention): the
//! SPS is read and changed unescaped, then escaped again. A write in place needs the escaped SPS to keep its length,
//! which it does unless an emulation prevention byte depended on the bits that change; such a file is an error, never
//! a corrupted stream.

use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

/// `nal` (an SPS NAL unit, header included, escaped as in the stream; HEVC's when `hevc`, else H.264's) with its VUI's
/// colour description set to `codes` (primaries, transfer, matrix): `Ok(None)` when it already names them, `Err` when
/// it has no colour description to change or the change would alter its length.
pub(crate) fn sps_with_codes(
    nal: &[u8],
    hevc: bool,
    codes: [u8; 3],
) -> Result<Option<Vec<u8>>, String> {
    let mut rbsp = unescape(nal);
    let at = codes_bit(&rbsp, hevc)?;
    let want = u32::from_be_bytes([0, codes[0], codes[1], codes[2]]);
    if read_bits(&rbsp, at, 24) == want {
        return Ok(None);
    }
    write_bits(&mut rbsp, at, 24, want);
    let out = escape(&rbsp);
    if out.len() != nal.len() {
        return Err(format!(
            "the SPS would change from {} to {} bytes, which cannot be written in place",
            nal.len(),
            out.len()
        ));
    }
    Ok(Some(out))
}

/// The NAL unit's bytes without its emulation prevention bytes (each 3 after two zero bytes).
fn unescape(nal: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(nal.len());
    let mut zeros = 0;
    for &b in nal {
        if zeros >= 2 && b == 3 {
            zeros = 0;
            continue;
        }
        zeros = if b == 0 { zeros + 1 } else { 0 };
        out.push(b);
    }
    out
}

/// The NAL unit's bytes with an emulation prevention byte before any byte of 0 to 3 that follows two zero bytes.
fn escape(rbsp: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(rbsp.len() + 4);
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

fn read_bits(data: &[u8], at: usize, n: usize) -> u32 {
    (0..n).fold(0, |v, i| {
        let bit = at + i;
        (v << 1) | u32::from(data[bit / 8] >> (7 - bit % 8) & 1)
    })
}

fn write_bits(data: &mut [u8], at: usize, n: usize, v: u32) {
    for i in 0..n {
        let bit = at + i;
        let mask = 1 << (7 - bit % 8);
        if v >> (n - 1 - i) & 1 == 1 {
            data[bit / 8] |= mask;
        } else {
            data[bit / 8] &= !mask;
        }
    }
}

/// Reads an unescaped NAL unit bit by bit.
struct Bits<'a> {
    data: &'a [u8],
    at: usize,
}

impl Bits<'_> {
    fn u(&mut self, n: usize) -> Result<u32, String> {
        if self.at + n > self.data.len() * 8 {
            return Err("the SPS ends before its colour description".into());
        }
        let v = read_bits(self.data, self.at, n);
        self.at += n;
        Ok(v)
    }

    fn flag(&mut self) -> Result<bool, String> {
        Ok(self.u(1)? == 1)
    }

    fn skip(&mut self, n: usize) -> Result<(), String> {
        self.u(0)?;
        if self.at + n > self.data.len() * 8 {
            return Err("the SPS ends before its colour description".into());
        }
        self.at += n;
        Ok(())
    }

    /// An unsigned Exp-Golomb number, ue(v).
    fn ue(&mut self) -> Result<u32, String> {
        let mut zeros = 0;
        while !self.flag()? {
            zeros += 1;
            if zeros > 31 {
                return Err("the SPS has a malformed number".into());
            }
        }
        Ok((1u32 << zeros) - 1 + self.u(zeros)?)
    }

    /// A signed Exp-Golomb number, se(v).
    fn se(&mut self) -> Result<i32, String> {
        let k = self.ue()?;
        Ok(if k % 2 == 1 {
            k.div_ceil(2) as i32
        } else {
            -((k / 2) as i32)
        })
    }
}

/// The bit offset, in the unescaped SPS (header included), of its VUI's colour description: `colour_primaries`, then
/// `transfer_characteristics` and `matrix_coefficients`, 8 bits each.
fn codes_bit(rbsp: &[u8], hevc: bool) -> Result<usize, String> {
    if rbsp.len() < 3 || !is_sps(rbsp[0], hevc) {
        return Err("not a sequence parameter set".into());
    }
    let mut b = if hevc {
        hevc_to_vui(rbsp)?
    } else {
        avc_to_vui(rbsp)?
    };
    // vui_parameters_present_flag, then the start of the VUI, the same in both
    if !b.flag()? {
        return Err("the SPS has no video usability information".into());
    }
    if b.flag()? && b.u(8)? == 255 {
        // aspect_ratio_info_present_flag, aspect_ratio_idc of EXTENDED_SAR: sar_width, sar_height
        b.skip(32)?;
    }
    if b.flag()? {
        b.skip(1)?; // overscan_info_present_flag: overscan_appropriate_flag
    }
    if !b.flag()? {
        return Err("the SPS has no video signal type".into());
    }
    b.skip(4)?; // video_format, video_full_range_flag
    if !b.flag()? {
        return Err("the SPS has no colour description".into());
    }
    Ok(b.at)
}

/// An H.264 SPS read up to `vui_parameters_present_flag` (7.3.2.1.1).
fn avc_to_vui(rbsp: &[u8]) -> Result<Bits<'_>, String> {
    let mut b = Bits { data: rbsp, at: 8 };
    let profile = b.u(8)?; // profile_idc
    b.skip(16)?; // constraint flags, level_idc
    b.ue()?; // seq_parameter_set_id
    if matches!(
        profile,
        100 | 110 | 122 | 244 | 44 | 83 | 86 | 118 | 128 | 138 | 139 | 134 | 135
    ) {
        let chroma = b.ue()?; // chroma_format_idc
        if chroma == 3 {
            b.skip(1)?; // separate_colour_plane_flag
        }
        b.ue()?; // bit_depth_luma_minus8
        b.ue()?; // bit_depth_chroma_minus8
        b.skip(1)?; // qpprime_y_zero_transform_bypass_flag
        if b.flag()? {
            // seq_scaling_matrix_present_flag: a list present flag each, then the list (7.3.2.1.1.1)
            for i in 0..if chroma == 3 { 12 } else { 8 } {
                if b.flag()? {
                    let (mut last, mut next) = (8i32, 8i32);
                    for _ in 0..if i < 6 { 16 } else { 64 } {
                        if next != 0 {
                            next = (last + b.se()? + 256) % 256;
                        }
                        if next != 0 {
                            last = next;
                        }
                    }
                }
            }
        }
    }
    b.ue()?; // log2_max_frame_num_minus4
    match b.ue()? {
        // pic_order_cnt_type
        0 => {
            b.ue()?; // log2_max_pic_order_cnt_lsb_minus4
        }
        1 => {
            b.skip(1)?; // delta_pic_order_always_zero_flag
            b.se()?; // offset_for_non_ref_pic
            b.se()?; // offset_for_top_to_bottom_field
            for _ in 0..b.ue()? {
                b.se()?; // offset_for_ref_frame
            }
        }
        _ => {}
    }
    b.ue()?; // max_num_ref_frames
    b.skip(1)?; // gaps_in_frame_num_value_allowed_flag
    b.ue()?; // pic_width_in_mbs_minus1
    b.ue()?; // pic_height_in_map_units_minus1
    if !b.flag()? {
        b.skip(1)?; // frame_mbs_only_flag 0: mb_adaptive_frame_field_flag
    }
    b.skip(1)?; // direct_8x8_inference_flag
    if b.flag()? {
        // frame cropping: left, right, top, bottom offsets
        for _ in 0..4 {
            b.ue()?;
        }
    }
    Ok(b)
}

/// An HEVC SPS read up to `vui_parameters_present_flag` (7.3.2.2).
fn hevc_to_vui(rbsp: &[u8]) -> Result<Bits<'_>, String> {
    let mut b = Bits { data: rbsp, at: 16 };
    b.skip(4)?; // sps_video_parameter_set_id
    let sub_layers = b.u(3)? as usize; // sps_max_sub_layers_minus1
    b.skip(1)?; // sps_temporal_id_nesting_flag
    profile_tier_level(&mut b, sub_layers)?;
    b.ue()?; // sps_seq_parameter_set_id
    if b.ue()? == 3 {
        b.skip(1)?; // separate_colour_plane_flag
    }
    b.ue()?; // pic_width_in_luma_samples
    b.ue()?; // pic_height_in_luma_samples
    if b.flag()? {
        // conformance window: left, right, top, bottom offsets
        for _ in 0..4 {
            b.ue()?;
        }
    }
    b.ue()?; // bit_depth_luma_minus8
    b.ue()?; // bit_depth_chroma_minus8
    let poc_lsb_bits = b.ue()? as usize + 4; // log2_max_pic_order_cnt_lsb_minus4
    let first = if b.flag()? { 0 } else { sub_layers }; // sps_sub_layer_ordering_info_present_flag
    for _ in first..=sub_layers {
        b.ue()?; // sps_max_dec_pic_buffering_minus1
        b.ue()?; // sps_max_num_reorder_pics
        b.ue()?; // sps_max_latency_increase_plus1
    }
    for _ in 0..6 {
        // log2_min_luma_coding_block_size_minus3 to max_transform_hierarchy_depth_intra
        b.ue()?;
    }
    if b.flag()? && b.flag()? {
        // scaling_list_enabled_flag, sps_scaling_list_data_present_flag
        scaling_list_data(&mut b)?;
    }
    b.skip(2)?; // amp_enabled_flag, sample_adaptive_offset_enabled_flag
    if b.flag()? {
        // pcm_enabled_flag: sample bit depths, then block sizes, then pcm_loop_filter_disabled_flag
        b.skip(8)?;
        b.ue()?;
        b.ue()?;
        b.skip(1)?;
    }
    let sets = b.ue()? as usize; // num_short_term_ref_pic_sets
    if sets > 64 {
        return Err("the SPS has more than 64 reference picture sets".into());
    }
    let mut deltas: Vec<Vec<i32>> = Vec::with_capacity(sets);
    for i in 0..sets {
        let set = st_ref_pic_set(&mut b, i, &deltas)?;
        deltas.push(set);
    }
    if b.flag()? {
        // long_term_ref_pics_present_flag
        for _ in 0..b.ue()? {
            b.skip(poc_lsb_bits + 1)?; // lt_ref_pic_poc_lsb_sps, used_by_curr_pic_lt_sps_flag
        }
    }
    b.skip(2)?; // sps_temporal_mvp_enabled_flag, strong_intra_smoothing_enabled_flag
    Ok(b)
}

/// Whether a NAL unit's first byte names a sequence parameter set.
fn is_sps(first: u8, hevc: bool) -> bool {
    if hevc {
        (first >> 1) & 63 == 33
    } else {
        first & 31 == 7
    }
}

/// profile_tier_level(1, sub_layers) (7.3.3).
fn profile_tier_level(b: &mut Bits, sub_layers: usize) -> Result<(), String> {
    // general profile space, tier, profile, compatibility flags, constraint flags, level
    b.skip(2 + 1 + 5 + 32 + 4 + 43 + 1 + 8)?;
    let mut present = Vec::with_capacity(sub_layers);
    for _ in 0..sub_layers {
        present.push((b.flag()?, b.flag()?));
    }
    if sub_layers > 0 {
        b.skip(2 * (8 - sub_layers))?; // reserved_zero_2bits
    }
    for (profile, level) in present {
        if profile {
            b.skip(88)?;
        }
        if level {
            b.skip(8)?;
        }
    }
    Ok(())
}

/// scaling_list_data() (7.3.4).
fn scaling_list_data(b: &mut Bits) -> Result<(), String> {
    for size in 0..4 {
        let step = if size == 3 { 3 } else { 1 };
        for _ in (0..6).step_by(step) {
            if !b.flag()? {
                b.ue()?; // scaling_list_pred_matrix_id_delta
            } else {
                let coefs = 64.min(1 << (4 + (size << 1)));
                if size > 1 {
                    b.se()?; // scaling_list_dc_coef_minus8
                }
                for _ in 0..coefs {
                    b.se()?; // scaling_list_delta_coef
                }
            }
        }
    }
    Ok(())
}

/// st_ref_pic_set(idx) in an SPS (7.3.7), returning the set's picture order count deltas (7.4.8), which a later set
/// predicted from it needs to know how many flags it has.
fn st_ref_pic_set(b: &mut Bits, idx: usize, sets: &[Vec<i32>]) -> Result<Vec<i32>, String> {
    if idx != 0 && b.flag()? {
        // inter_ref_pic_set_prediction_flag: from the set before (delta_idx_minus1 is only in slice headers)
        let sign = b.flag()?;
        let abs = b.ue()? as i32 + 1;
        let delta_rps = if sign { -abs } else { abs };
        let base = &sets[idx - 1];
        let mut out = Vec::new();
        // a flag for each of the base set's deltas, then one for the base picture itself (delta 0)
        for j in 0..=base.len() {
            let used = b.flag()?;
            let use_delta = used || b.flag()?;
            let d = base.get(j).copied().unwrap_or(0) + delta_rps;
            if use_delta && d != 0 {
                out.push(d);
            }
        }
        return Ok(out);
    }
    let negative = b.ue()?;
    let positive = b.ue()?;
    if negative > 16 || positive > 16 {
        return Err("the SPS has a reference picture set too large".into());
    }
    let mut out = Vec::new();
    let mut poc = 0;
    for _ in 0..negative {
        poc -= b.ue()? as i32 + 1;
        b.skip(1)?;
        out.push(poc);
    }
    poc = 0;
    for _ in 0..positive {
        poc += b.ue()? as i32 + 1;
        b.skip(1)?;
        out.push(poc);
    }
    Ok(out)
}

/// The SPS units of an `hvcC` payload's arrays: each one's byte range in the payload.
fn hvcc_sets(c: &[u8]) -> Option<Vec<(usize, usize)>> {
    // 22 bytes of profile and sizes, the count of arrays, then each: its NAL type, a count, and each unit's length and
    // bytes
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
    Some(out)
}

/// The SPS units of an `avcC` payload: each one's byte range in the payload.
fn avcc_sets(c: &[u8]) -> Option<Vec<(usize, usize)>> {
    // version, profile, compatibility, level, the NAL length field, then the count of SPS units and each one
    let mut out = Vec::new();
    let mut at = 6;
    for _ in 0..(*c.get(5)? & 31) {
        let len = u16::from_be_bytes([*c.get(at)?, *c.get(at + 1)?]) as usize;
        at += 2;
        c.get(at..at + len)?;
        out.push((at, at + len));
        at += len;
    }
    Some(out)
}

/// The H.264 or HEVC track of a film, as [`describe`] needs it.
struct Track {
    hevc: bool,
    /// the sample table's range in the moov
    stbl: (usize, usize),
    /// the bytes of each NAL unit's length in the samples
    nal_length: usize,
    /// the SPS units in the sample entry, as ranges in the moov
    sets: Vec<(usize, usize)>,
}

fn video_track(moov: &[u8]) -> Option<Track> {
    use super::light::{child, children};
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
        // a full box (version, flags) and the entry count, then the entries
        for (entry, ea, eb) in children(moov, (sa + 8).min(sb), sb) {
            let hevc = match &entry {
                b"hvc1" | b"hev1" => true,
                b"avc1" | b"avc3" => false,
                _ => continue,
            };
            // a video sample entry's own fields are 78 bytes; its boxes follow
            let config: &[u8; 4] = if hevc { b"hvcC" } else { b"avcC" };
            let (ca, cb) = child(moov, (ea + 78).min(eb), eb, config)?;
            let c = &moov[ca..cb];
            let (nal_length, sets) = if hevc {
                ((*c.get(21)? & 3) as usize + 1, hvcc_sets(c)?)
            } else {
                ((*c.get(4)? & 3) as usize + 1, avcc_sets(c)?)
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

/// Where, in the file, the sample at `offset` (`size` long) holds an SPS, and its length. Parameter sets come before
/// the picture's slices, so only the NAL units up to the first slice are read.
fn sample_sets(
    f: &mut std::fs::File,
    (offset, size): (u64, u64),
    nal_length: usize,
    hevc: bool,
) -> std::io::Result<Vec<(u64, usize)>> {
    let mut out = Vec::new();
    let n = nal_length as u64;
    let mut at = 0u64;
    while at + n + 2 <= size {
        f.seek(SeekFrom::Start(offset + at))?;
        let mut head = [0u8; 6];
        f.read_exact(&mut head[..nal_length + 1])?;
        let len = head[..nal_length]
            .iter()
            .fold(0u64, |v, &b| (v << 8) | b as u64);
        let first = head[nal_length];
        // a coded slice: HEVC's types below 32, H.264's 1 to 5
        let slice = if hevc {
            (first >> 1) & 63 < 32
        } else {
            (1..=5).contains(&(first & 31))
        };
        if slice || len < 2 || at + n + len > size {
            break;
        }
        if is_sps(first, hevc) {
            out.push((offset + at + n, len as usize));
        }
        at += n + len;
    }
    Ok(out)
}

/// Sets the colour description (primaries, transfer, matrix: H.273 code points) of every SPS in the H.264 or HEVC film
/// at `path` (in its `avcC` or `hvcC`, and in its samples) to `codes`, in place. A film with neither track is left as
/// it is.
pub fn describe(path: &Path, codes: [u8; 3]) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut f = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(fail)?;
    let (moov_at, moov) =
        super::light::moov(&mut f).map_err(|e| format!("{}: {e}", path.display()))?;
    let Some(track) = video_track(&moov) else {
        return Ok(());
    };
    let mut writes: Vec<(u64, Vec<u8>)> = Vec::new();
    let named = |e: String| format!("{}: {e}", path.display());
    for (a, b) in &track.sets {
        if let Some(nal) = sps_with_codes(&moov[*a..*b], track.hevc, codes).map_err(named)? {
            writes.push((moov_at + *a as u64, nal));
        }
    }
    for sample in super::light::samples(&moov[track.stbl.0..track.stbl.1]) {
        for (at, len) in sample_sets(&mut f, sample, track.nal_length, track.hevc).map_err(fail)? {
            let mut nal = vec![0u8; len];
            f.seek(SeekFrom::Start(at)).map_err(fail)?;
            f.read_exact(&mut nal).map_err(fail)?;
            if let Some(nal) = sps_with_codes(&nal, track.hevc, codes).map_err(named)? {
                writes.push((at, nal));
            }
        }
    }
    for (at, nal) in writes {
        f.seek(SeekFrom::Start(at)).map_err(fail)?;
        f.write_all(&nal).map_err(fail)?;
    }
    f.flush().map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    }

    /// SPS units of x265 HLG streams (1080p 10-bit, 720p 4:2:2 with a B-pyramid, 2160p with AMP, 360p with six
    /// references, 480p with the default scaling list, 480p 4:4:4) and the same after ffmpeg's `hevc_metadata` set their
    /// transfer to 0, as NVIDIA's encoder writes it.
    const X265: [(&str, &str); 6] = [
        (
            "420101022000000300900000030000030078a003c08010e4d964a924caf016a120012080000003008000000f04",
            "420101022000000300900000030000030078a003c08010e4d964a924caf016a122412080000003008000000f04",
        ),
        (
            "4201010408000003009d0800000300005db00280802d1365998a924caf016a12001208000003000800000300f040",
            "4201010408000003009d0800000300005db00280802d1365998a924caf016a12241208000003000800000300f040",
        ),
        (
            "420101022000000300900000030000030096a001e020021c4d96566924daf016a120012080000003008000000f04",
            "420101022000000300900000030000030096a001e020021c4d96566924daf016a122412080000003008000000f04",
        ),
        (
            "42010101600000030090000003000003005aa005020169659d964932bc05a848004820000003002000000303c1",
            "42010101600000030090000003000003005aa005020169659d964932bc05a848904820000003002000000303c1",
        ),
        (
            "42010101600000030090000003000003005aa005a201e165959a4932bc29a848004820000003002000000303c1",
            "42010101600000030090000003000003005aa005a201e165959a4932bc29a848904820000003002000000303c1",
        ),
        (
            "4201010408000003009c0800000300005a9000b4403c26cb2b249272bc05a848004820000003002000000303c1",
            "4201010408000003009c0800000300005a9000b4403c26cb2b249272bc05a848904820000003002000000303c1",
        ),
    ];

    /// BT.2100 HLG's codes: BT.2020 primaries, HLG, BT.2020 non-constant luminance.
    const HLG: [u8; 3] = [9, 18, 9];

    #[test]
    fn an_x265_sps_gets_hlg_back_bit_for_bit() {
        for (bad, good) in X265 {
            assert_eq!(
                sps_with_codes(&hex(bad), true, HLG).unwrap(),
                Some(hex(good)),
                "{bad}"
            );
            assert_eq!(sps_with_codes(&hex(good), true, HLG).unwrap(), None);
        }
    }

    /// The SPS NVIDIA's HEVC encoder for Media Foundation wrote for a 1080p HLG film (RTX 3090): primaries and matrix
    /// 9, transfer 0. ffmpeg's trace_headers puts the transfer at bit 255.
    const NVIDIA_HLG: &str = "420101222000000300900000030000030078a003c0801107cad96b4a421192c3014212001208000003000800000300f040";

    #[test]
    fn the_nvidia_sps_is_read_to_its_transfer_and_only_that_changes() {
        let nal = hex(NVIDIA_HLG);
        assert_eq!(codes_bit(&unescape(&nal), true).unwrap(), 247);
        let fixed = sps_with_codes(&nal, true, HLG).unwrap().unwrap();
        let rbsp = unescape(&fixed);
        assert_eq!(read_bits(&rbsp, 247, 8), 9);
        assert_eq!(read_bits(&rbsp, 255, 8), 18);
        assert_eq!(read_bits(&rbsp, 263, 8), 9);
        let changed: Vec<usize> = (0..nal.len()).filter(|&i| nal[i] != fixed[i]).collect();
        // rbsp byte 33, after the two emulation prevention bytes in the profile
        assert_eq!(changed, [35]);
    }

    #[test]
    fn a_change_an_emulation_prevention_byte_depends_on_is_refused() {
        // primaries, transfer and matrix all 0 leave bytes 31 and 32 zero and byte 33 at most 1, so the stream carries
        // an emulation prevention byte there that setting the transfer would make wrong
        let mut rbsp = unescape(&hex(NVIDIA_HLG));
        write_bits(&mut rbsp, 247, 24, 0);
        assert_eq!((rbsp[31], rbsp[32]), (0, 0));
        assert!(rbsp[33] <= 3);
        let nal = escape(&rbsp);
        assert_eq!(nal.len(), hex(NVIDIA_HLG).len() + 1);
        assert!(sps_with_codes(&nal, true, HLG).is_err());
    }

    /// An HLG film whose stream says transfer 0 (x265, its parameter sets in the `hvcC` and repeated in the samples, then
    /// ffmpeg's `hevc_metadata` as NVIDIA's encoder writes it) reads as HLG once set, and decodes to the same pictures.
    #[test]
    fn a_film_set_to_hlg_reads_as_hlg_and_its_pictures_are_unchanged() {
        let dir = std::env::temp_dir().join(format!("moga-vui-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (made, path) = (dir.join("made.hevc"), dir.join("hlg.mp4"));
        let ffmpeg = |args: &[&str]| {
            let ok = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-y"])
                .args(args)
                .status()
                .unwrap()
                .success();
            assert!(ok, "ffmpeg {args:?}");
        };
        ffmpeg(&[
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=64x64:r=30:d=0.2",
            "-pix_fmt",
            "yuv420p10le",
            "-c:v",
            "libx265",
            "-x265-params",
            "log-level=error:repeat-headers=1:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
            // a raw stream, whose parameter sets are in its samples
            "-f",
            "hevc",
            made.to_str().unwrap(),
        ]);
        ffmpeg(&[
            "-i",
            made.to_str().unwrap(),
            "-c",
            "copy",
            // hev1: newer ffmpeg takes the parameter sets out of an hvc1's samples
            "-tag:v",
            "hev1",
            "-bsf:v",
            "hevc_metadata=transfer_characteristics=0",
            path.to_str().unwrap(),
        ]);
        let probe = |args: &[&str]| {
            let out = std::process::Command::new("ffprobe")
                .args(["-v", "error", "-select_streams", "v:0"])
                .args(args)
                .arg(&path)
                .output()
                .unwrap();
            String::from_utf8(out.stdout).unwrap()
        };
        let transfer = || probe(&["-show_entries", "stream=color_transfer", "-of", "csv=p=0"]);
        let frames = || {
            let out = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-i"])
                .arg(&path)
                .args(["-f", "framemd5", "-"])
                .output()
                .unwrap();
            String::from_utf8(out.stdout).unwrap()
        };
        // every SPS in the file, the repeated ones in the samples too, as ffmpeg reads them (ffprobe names 0
        // "reserved" or "unknown" by its version)
        let transfers = || {
            let out = std::process::Command::new("ffmpeg")
                .args(["-v", "info", "-i"])
                .arg(&path)
                .args(["-c", "copy", "-bsf:v", "trace_headers", "-f", "null", "-"])
                .output()
                .unwrap();
            let trace = String::from_utf8_lossy(&out.stderr).into_owned();
            let values: Vec<String> = trace
                .lines()
                .filter(|l| l.contains("transfer_characteristics"))
                .filter_map(|l| l.rsplit("= ").next())
                .map(|v| v.trim().to_owned())
                .collect();
            assert!(values.len() > 1, "{trace}");
            values
        };
        assert!(transfers().iter().all(|v| v == "0"));
        let before = frames();
        describe(&path, HLG).unwrap();
        assert!(transfers().iter().all(|v| v == "18"));
        assert_eq!(transfer().trim(), "arib-std-b67");
        assert_eq!(frames(), before);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn escaping_round_trips_and_adds_a_byte_only_after_two_zeros() {
        let rbsp = [0x42, 0, 0, 1, 0, 0, 0, 0, 0, 3, 0xff, 0, 0];
        let escaped = escape(&rbsp);
        assert_eq!(
            escaped,
            [0x42, 0, 0, 3, 1, 0, 0, 3, 0, 0, 3, 0, 3, 0xff, 0, 0]
        );
        assert_eq!(unescape(&escaped), rbsp);
    }

    #[test]
    fn bits_are_written_where_they_are_read() {
        let mut data = [0u8; 3];
        write_bits(&mut data, 5, 8, 18);
        assert_eq!(read_bits(&data, 5, 8), 18);
        assert_eq!(data, [0b0000_0000, 0b1001_0000, 0]);
    }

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

    /// NVIDIA's H.264 encoder wrote primaries 0 for Display P3: the SPS comes out tagged P3-D65, nothing else moved.
    #[test]
    fn an_h264_sps_gets_p3_primaries() {
        let nal = escape(&avc_sps([0, 1, 1]));
        let fixed = sps_with_codes(&nal, false, [12, 1, 1]).unwrap().unwrap();
        assert_eq!(unescape(&fixed), avc_sps([12, 1, 1]));
        assert_eq!(sps_with_codes(&fixed, false, [12, 1, 1]).unwrap(), None);
        let mut cut = avc_sps([0, 1, 1]);
        cut.truncate(cut.len() - 5);
        assert!(sps_with_codes(&cut, false, [12, 1, 1]).is_err());
    }

    /// Files written by ffmpeg with primaries 0 in their stream (as NVIDIA's MFT writes Display P3), H.264 and HEVC
    /// with parameter sets repeated in the samples where the muxer keeps them: every SPS reads P3-D65 afterwards, and
    /// the pictures decode as before.
    #[test]
    fn a_files_stream_is_retagged_where_ffprobe_reads_it() {
        let dir = std::env::temp_dir().join(format!("moga-vui-p3-{}", std::process::id()));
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
            let frames = || {
                let out = std::process::Command::new("ffmpeg")
                    .args(["-v", "error", "-i"])
                    .arg(&path)
                    .args(["-f", "framemd5", "-"])
                    .output()
                    .unwrap();
                String::from_utf8(out.stdout).unwrap()
            };
            // every SPS in the file as ffmpeg reads it (ffprobe names 0 "reserved" or "unknown" by its version)
            let primaries = || {
                let out = std::process::Command::new("ffmpeg")
                    .args(["-v", "info", "-i"])
                    .arg(&path)
                    .args(["-c", "copy", "-bsf:v", "trace_headers", "-f", "null", "-"])
                    .output()
                    .unwrap();
                let trace = String::from_utf8_lossy(&out.stderr).into_owned();
                let values: Vec<String> = trace
                    .lines()
                    .filter(|l| l.contains("colour_primaries"))
                    .filter_map(|l| l.rsplit("= ").next())
                    .map(|v| v.trim().to_owned())
                    .collect();
                assert!(!values.is_empty(), "{trace}");
                values
            };
            assert!(primaries().iter().all(|v| v == "0"), "{name}");
            let before = frames();
            describe(&path, [12, 1, 1]).unwrap();
            assert!(primaries().iter().all(|v| v == "12"), "{name}");
            assert_eq!(probe("stream=color_primaries"), "smpte432", "{name}");
            assert_eq!(probe("stream=color_transfer"), "bt709", "{name}");
            assert_eq!(frames(), before, "{name}");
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
