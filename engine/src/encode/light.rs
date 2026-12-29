//! HDR10's content light levels (CTA-861.3), measured over a PQ film as it is drawn and written into the file once it
//! is finished.
//!
//! A film's light is only known at its end, but encoders write it at the start: in the stream (HEVC's content light
//! level SEI, before every keyframe) and in the index (the sample entry's `clli` box). So every backend writes
//! [`UNMEASURED`] (65535, 65535) there, and [`stamp`] puts the measured levels in its place, byte for byte: the
//! placeholder's bytes need no emulation prevention, and [`Light::coded`] keeps the levels' from needing any either.
//! A file whose sample entry has no `clli` (ffmpeg's muxer, given its encoder's metadata only in the stream) gets one,
//! with the mastering display (`mdcv`) when it lacks that too, through [`super::faststart`].

#[cfg(not(target_arch = "wasm32"))]
use std::fs::{File, OpenOptions};
#[cfg(not(target_arch = "wasm32"))]
use std::io::{Read, Seek, SeekFrom, Write};
#[cfg(not(target_arch = "wasm32"))]
use std::path::Path;

#[cfg(not(target_arch = "wasm32"))]
use super::faststart::{faststart, mdcv_box};

/// What every backend writes for the content light levels until [`stamp`] knows them: 65535 cd/m² each, big-endian.
pub const UNMEASURED: [u8; 4] = [0xff; 4];

/// A film's content light levels, cd/m².
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Light {
    /// the brightest pixel's brightest component
    pub max_cll: u16,
    /// the brightest frame's mean of each pixel's brightest component
    pub max_fall: u16,
}

impl Light {
    /// The levels of a film made of two parts, either of which may not say.
    pub fn brighter(a: Option<Self>, b: Option<Self>) -> Option<Self> {
        let (Some(x), Some(y)) = (a, b) else {
            return a.or(b);
        };
        Some(Self {
            max_cll: x.max_cll.max(y.max_cll),
            max_fall: x.max_fall.max(y.max_fall),
        })
    }

    /// The levels as written (MaxCLL then MaxFALL, big-endian), each raised by at most 1 cd/m² so no two zero bytes
    /// meet in them or before the byte after them: in the stream, two zero bytes and a third below 4 would need an
    /// emulation prevention byte, which a stamp in place cannot add.
    pub fn coded(self) -> [u8; 4] {
        let (mut cll, mut fall) = (self.max_cll.max(1), self.max_fall.max(1));
        if fall & 0xff == 0 {
            fall += 1;
        }
        if cll & 0xff == 0 && fall >> 8 == 0 {
            cll += 1;
        }
        let [a, b] = cll.to_be_bytes();
        let [c, d] = fall.to_be_bytes();
        [a, b, c, d]
    }
}

/// The GPU pass that measures each frame ([`light.wgsl`](light.wgsl)) and what it has found so far.
pub struct Meter {
    measure: wgpu::ComputePipeline,
    fold: wgpu::ComputePipeline,
    layout: wgpu::BindGroupLayout,
    light: wgpu::Buffer,
    read: wgpu::Buffer,
}

impl Meter {
    pub(super) fn options(device: &wgpu::Device) -> wgpu::PipelineCompilationOptions<'static> {
        let mut options = wgpu::PipelineCompilationOptions::default();
        if cfg!(all(target_vendor = "apple", target_arch = "aarch64"))
            && device.adapter_info().backend == wgpu::Backend::Metal
        {
            options.constants = &[("TRUNCATE_PQ", 1.0)];
        }
        options
    }

    pub(super) fn binding(&self) -> wgpu::BindGroupEntry<'_> {
        wgpu::BindGroupEntry {
            binding: 4,
            resource: self.light.as_entire_binding(),
        }
    }

    pub fn new(device: &wgpu::Device) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu light"),
            source: wgpu::ShaderSource::Wgsl(
                (crate::colour::wgsl() + include_str!("nv12.wgsl") + include_str!("light.wgsl"))
                    .into(),
            ),
        });
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu light"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = |entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(&pl),
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Self::options(device),
                cache: None,
            })
        };
        let buffer = |usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("moga-gpu light"),
                size: 16,
                usage,
                mapped_at_creation: false,
            })
        };
        Self {
            measure: pipeline("measure"),
            fold: pipeline("fold"),
            layout,
            light: buffer(wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC),
            read: buffer(wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ),
        }
    }

    /// Fold this frame into the film. Only the fragment path still needs to measure its pixels.
    pub(super) fn frame(
        &self,
        device: &wgpu::Device,
        pass: &mut wgpu::ComputePass<'_>,
        frame: &wgpu::TextureView,
        params: &wgpu::Buffer,
        measured: bool,
    ) {
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(frame),
                },
                self.binding(),
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: params.as_entire_binding(),
                },
            ],
        });
        pass.set_bind_group(0, &group, &[]);
        if !measured {
            let size = frame.texture().size();
            pass.set_pipeline(&self.measure);
            pass.dispatch_workgroups(size.width.div_ceil(16), size.height.div_ceil(16), 1);
        }
        pass.set_pipeline(&self.fold);
        pass.dispatch_workgroups(1, 1, 1);
    }

    /// The levels over every frame measured, read again when the system stopped the GPU's work meanwhile.
    pub fn light(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> Result<Light, String> {
        for _ in 0..crate::gpu::TRIES {
            let before = crate::gpu::stopped(queue);
            let light = self.read(device, queue)?;
            if crate::gpu::stopped(queue) == before {
                return Ok(light);
            }
        }
        Err(crate::gpu::STOPPED.into())
    }

    fn read(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> Result<Light, String> {
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("moga-gpu light"),
        });
        enc.copy_buffer_to_buffer(&self.light, 0, &self.read, 0, 16);
        let index = crate::gpu::taken(
            queue,
            queue.submit([enc.finish()]),
            "the film's light measure",
        )?;
        self.read.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        crate::gpu::wait(
            device,
            queue,
            wgpu::PollType::Wait {
                submission_index: Some(index),
                timeout: Some(crate::gpu::PATIENCE),
            },
        )
        .map_err(|e| format!("the GPU did not finish measuring the film's light: {e}"))?;
        let v: [u32; 4] = {
            let data = self
                .read
                .slice(..)
                .get_mapped_range()
                .map_err(|e| format!("the film's light could not be read: {e}"))?;
            bytemuck::pod_read_unaligned(&data[..16])
        };
        self.read.unmap();
        Ok(Light {
            max_cll: v[0].min(10_000) as u16,
            max_fall: v[1].min(10_000) as u16,
        })
    }
}

#[cfg(not(target_arch = "wasm32"))]
/// Puts `light` in the PQ film at `path` in place of every [`UNMEASURED`]: in its HEVC stream's content light level
/// SEI (in the samples, and beside its parameter sets in the `hvcC`) and in its video sample entry's `clli` box, which it is given (with an `mdcv`, if it has none) when it has none.
pub fn stamp(path: &Path, light: Light) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("{}: {e}", path.display());
    let coded = light.coded();
    let mut f = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(fail)?;
    let (moov_at, moov) = moov(&mut f).map_err(|e| format!("{}: {e}", path.display()))?;
    let Some(video) = video_track(&moov) else {
        return Err(format!("{}: no HEVC or ProRes track", path.display()));
    };
    let mut at = Vec::new();
    for (offset, size) in samples(video.stbl) {
        at.extend(sei_at(&mut f, offset, size, video.nal_length).map_err(fail)?);
    }
    if let Some((a, b)) = video.hvcc {
        at.extend(
            hvcc_unmeasured(&moov[a..b])
                .into_iter()
                .map(|i| moov_at + (a + i) as u64),
        );
    }
    for p in at {
        f.seek(SeekFrom::Start(p)).map_err(fail)?;
        f.write_all(&coded).map_err(fail)?;
    }
    let extra = match video.clli {
        Some(p) => {
            if moov[p..p + 4] == UNMEASURED {
                f.seek(SeekFrom::Start(moov_at + p as u64)).map_err(fail)?;
                f.write_all(&coded).map_err(fail)?;
            }
            Vec::new()
        }
        None if video.mdcv => boxed(b"clli", &coded),
        None => [mdcv_box(), boxed(b"clli", &coded)].concat(),
    };
    f.flush().map_err(fail)?;
    drop(f);
    if extra.is_empty() {
        Ok(())
    } else {
        faststart(path, &extra)
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    [&((body.len() + 8) as u32).to_be_bytes()[..], kind, body].concat()
}

#[cfg(not(target_arch = "wasm32"))]
/// The file's `moov` box, whole, and where it starts.
pub(super) fn moov(f: &mut File) -> Result<(u64, Vec<u8>), String> {
    let size = f.metadata().map_err(|e| e.to_string())?.len();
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
            break;
        }
        if &h[4..8] == b"moov" {
            let mut data = vec![0u8; len as usize];
            f.seek(SeekFrom::Start(at)).map_err(|e| e.to_string())?;
            f.read_exact(&mut data).map_err(|e| e.to_string())?;
            return Ok((at, data));
        }
        at += len;
    }
    Err("no index (moov)".into())
}

#[cfg(not(target_arch = "wasm32"))]
/// The boxes in `data[from..to]`: each one's type and its payload's range.
pub(super) fn children(data: &[u8], from: usize, to: usize) -> Vec<([u8; 4], usize, usize)> {
    let mut out = Vec::new();
    let mut at = from;
    while at + 8 <= to {
        let len = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) as usize;
        if len < 8 || at + len > to {
            break;
        }
        out.push((data[at + 4..at + 8].try_into().unwrap(), at + 8, at + len));
        at += len;
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn child(data: &[u8], from: usize, to: usize, kind: &[u8; 4]) -> Option<(usize, usize)> {
    children(data, from, to)
        .into_iter()
        .find(|(k, ..)| k == kind)
        .map(|(_, a, b)| (a, b))
}

#[cfg(not(target_arch = "wasm32"))]
/// The video track of a film MOGA writes, as [`stamp`] needs it.
pub(super) struct Video<'a> {
    /// the sample table's payload
    pub(super) stbl: &'a [u8],
    /// the bytes of each NAL unit's length in the samples (hvcC's), 0 for ProRes (no NAL units)
    pub(super) nal_length: usize,
    /// where in the moov the sample entry's `clli` payload starts
    clli: Option<usize>,
    /// where in the moov the sample entry's `hvcC` payload is
    pub(super) hvcc: Option<(usize, usize)>,
    mdcv: bool,
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn video_track(moov: &[u8]) -> Option<Video<'_>> {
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
            let hevc = matches!(&entry, b"hvc1" | b"hev1");
            if !hevc
                && !matches!(
                    &entry,
                    b"apch" | b"apcn" | b"apcs" | b"apco" | b"ap4h" | b"ap4x"
                )
            {
                continue;
            }
            // a video sample entry's own fields are 78 bytes; its boxes follow
            let boxes = children(moov, (ea + 78).min(eb), eb);
            let hvcc = boxes
                .iter()
                .find(|(k, a, b)| k == b"hvcC" && b - a > 21)
                .map(|(_, a, b)| (*a, *b));
            let nal_length = match hvcc {
                Some((a, _)) => (moov[a + 21] & 3) as usize + 1,
                None if hevc => 4,
                None => 0,
            };
            return Some(Video {
                stbl: &moov[stbl.0..stbl.1],
                nal_length,
                clli: boxes
                    .iter()
                    .find(|(k, a, b)| k == b"clli" && b - a >= 4)
                    .map(|(_, a, _)| *a),
                mdcv: boxes.iter().any(|(k, ..)| k == b"mdcv"),
                hvcc,
            });
        }
    }
    None
}

#[cfg(not(target_arch = "wasm32"))]
/// Each sample's offset in the file and size, from a sample table (`stsz`, `stsc`, `stco` or `co64`).
pub(super) fn samples(stbl: &[u8]) -> Vec<(u64, u64)> {
    let u32_at = |d: &[u8], i: usize| u32::from_be_bytes(d[i..i + 4].try_into().unwrap());
    let get = |k: &[u8; 4]| child(stbl, 0, stbl.len(), k).map(|(a, b)| &stbl[a..b]);
    let (Some(stsz), Some(stsc)) = (get(b"stsz"), get(b"stsc")) else {
        return Vec::new();
    };
    let chunks: Vec<u64> = if let Some(c) = get(b"stco") {
        (0..u32_at(c, 4) as usize)
            .map(|i| u32_at(c, 8 + 4 * i) as u64)
            .collect()
    } else if let Some(c) = get(b"co64") {
        (0..u32_at(c, 4) as usize)
            .map(|i| u64::from_be_bytes(c[8 + 8 * i..16 + 8 * i].try_into().unwrap()))
            .collect()
    } else {
        return Vec::new();
    };
    let fixed = u32_at(stsz, 4) as u64;
    let count = u32_at(stsz, 8) as usize;
    let size = |i: usize| {
        if fixed > 0 {
            fixed
        } else {
            u32_at(stsz, 12 + 4 * i) as u64
        }
    };
    // runs of chunks with as many samples each: (first chunk, from 1; samples per chunk)
    let runs: Vec<(usize, usize)> = (0..u32_at(stsc, 4) as usize)
        .map(|i| {
            (
                u32_at(stsc, 8 + 12 * i) as usize,
                u32_at(stsc, 12 + 12 * i) as usize,
            )
        })
        .collect();
    let mut out = Vec::with_capacity(count);
    for (r, &(first, per)) in runs.iter().enumerate() {
        let last = runs.get(r + 1).map_or(chunks.len(), |n| n.0 - 1);
        for &chunk in chunks.iter().take(last).skip(first.saturating_sub(1)) {
            let mut at = chunk;
            for _ in 0..per {
                if out.len() == count {
                    return out;
                }
                let s = size(out.len());
                out.push((at, s));
                at += s;
            }
        }
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
/// Where in a prefix SEI NAL unit (header included) a content light level payload of [`UNMEASURED`] is: its messages
/// are each a type and a size (255s, then the rest) and the payload.
fn unmeasured(nal: &[u8]) -> Vec<usize> {
    let mut out = Vec::new();
    let mut i = 2;
    while i < nal.len() && nal[i] != 0x80 {
        let mut read = || {
            let mut v = 0usize;
            while i < nal.len() && nal[i] == 0xff {
                v += 255;
                i += 1;
            }
            let last = nal.get(i).copied().unwrap_or(0) as usize;
            i += 1;
            v + last
        };
        let (kind, len) = (read(), read());
        // the payloads before ours are skipped as written: one holding an emulation prevention byte only makes a later
        // 0xff 0xff 0xff 0xff land elsewhere, where it is not taken
        if kind == 144 && len == 4 && nal.get(i..i + 4) == Some(&UNMEASURED[..]) {
            out.push(i);
        }
        i += len;
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
/// Where in an `hvcC` payload (the stream's parameter sets, and SEI an encoder such as x265 puts beside them) a
/// content light level payload of [`UNMEASURED`] is.
fn hvcc_unmeasured(hvcc: &[u8]) -> Vec<usize> {
    let mut out = Vec::new();
    if hvcc.len() < 23 {
        return out;
    }
    // 22 bytes of profile and sizes, the count of arrays, then each: its NAL type, a count, and each unit's length and
    // bytes
    let mut at = 23;
    for _ in 0..hvcc[22] {
        if at + 3 > hvcc.len() {
            break;
        }
        let kind = hvcc[at] & 63;
        let n = u16::from_be_bytes([hvcc[at + 1], hvcc[at + 2]]);
        at += 3;
        for _ in 0..n {
            if at + 2 > hvcc.len() {
                return out;
            }
            let len = u16::from_be_bytes([hvcc[at], hvcc[at + 1]]) as usize;
            at += 2;
            let Some(nal) = hvcc.get(at..at + len) else {
                return out;
            };
            if kind == 39 {
                out.extend(unmeasured(nal).into_iter().map(|i| at + i));
            }
            at += len;
        }
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
/// Where, in the file, the sample at `offset` (`size` long) holds a content light level SEI payload of
/// [`UNMEASURED`].
fn sei_at(f: &mut File, offset: u64, size: u64, nal_length: usize) -> std::io::Result<Vec<u64>> {
    let mut out = Vec::new();
    for (body, len) in leading_nals(f, offset, size, nal_length, 39)? {
        if len <= 4096 {
            let mut nal = vec![0u8; len];
            f.seek(SeekFrom::Start(body))?;
            f.read_exact(&mut nal)?;
            out.extend(unmeasured(&nal).into_iter().map(|i| body + i as u64));
        }
    }
    Ok(out)
}

#[cfg(not(target_arch = "wasm32"))]
/// Where, in the file, the sample at `offset` (`size` long) holds a NAL unit of type `kind` (header included), and
/// its length. Parameter sets and SEI come before the picture's slices, so only the NAL units up to the first slice
/// are read.
pub(super) fn leading_nals(
    f: &mut File,
    offset: u64,
    size: u64,
    nal_length: usize,
    kind: u8,
) -> std::io::Result<Vec<(u64, usize)>> {
    let mut out = Vec::new();
    if nal_length == 0 {
        return Ok(out);
    }
    let mut at = 0u64;
    while at + nal_length as u64 + 2 <= size {
        f.seek(SeekFrom::Start(offset + at))?;
        let mut head = [0u8; 6];
        f.read_exact(&mut head[..nal_length + 2])?;
        let len = head[..nal_length]
            .iter()
            .fold(0u64, |n, &b| (n << 8) | b as u64);
        let this = (head[nal_length] >> 1) & 63;
        let body = offset + at + nal_length as u64;
        if this < 32 || len < 2 || at + nal_length as u64 + len > size {
            break;
        }
        if this == kind {
            out.push((body, len as usize));
        }
        at += nal_length as u64 + len;
    }
    Ok(out)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn the_coded_levels_never_need_an_emulation_prevention_byte() {
        for cll in (0..=10_000u16).step_by(7).chain([256, 512, 0, 1, 255]) {
            for fall in (0..=4_000u16).step_by(13).chain([0, 256, 1, 512]) {
                let c = Light {
                    max_cll: cll,
                    max_fall: fall,
                }
                .coded();
                let back = (
                    u16::from_be_bytes([c[0], c[1]]),
                    u16::from_be_bytes([c[2], c[3]]),
                );
                assert!(
                    back.0 >= cll && back.0 - cll.max(1) <= 1,
                    "{cll} → {}",
                    back.0
                );
                assert!(
                    back.1 >= fall && back.1 - fall.max(1) <= 1,
                    "{fall} → {}",
                    back.1
                );
                // the size byte before, then whatever follows (a trailing 0x80, or the next message's type, 0 to 3)
                let s = [4, c[0], c[1], c[2], c[3], 0];
                assert!(
                    !s.windows(3).any(|w| w[0] == 0 && w[1] == 0 && w[2] <= 3),
                    "{cll}, {fall}: {s:?}"
                );
            }
        }
    }

    /// ffprobe's MaxCLL and MaxFALL of `path`: from its index, then from its first frame.
    fn probed(path: &Path) -> [Option<(u64, u64)>; 2] {
        let probe = |args: &[&str]| {
            let out = std::process::Command::new("ffprobe")
                .args(["-v", "error", "-select_streams", "v:0"])
                .args(args)
                .args(["-of", "json"])
                .arg(path)
                .output()
                .unwrap();
            serde_json::from_slice::<serde_json::Value>(&out.stdout).unwrap()
        };
        let find = |list: &serde_json::Value| {
            list.as_array()
                .into_iter()
                .flatten()
                .find_map(|d| Some((d["max_content"].as_u64()?, d["max_average"].as_u64()?)))
        };
        let s = probe(&["-show_entries", "stream_side_data"]);
        let f = probe(&[
            "-read_intervals",
            "%+#1",
            "-show_frames",
            "-show_entries",
            "frame=side_data_list",
        ]);
        [
            find(&s["streams"][0]["side_data_list"]),
            find(&f["frames"][0]["side_data_list"]),
        ]
    }

    /// x265's placeholder in the stream and beside its parameter sets, and ProRes with no metadata at all, all end with
    /// the measured levels in the index and (HEVC) the stream, as ffprobe reads them.
    #[test]
    fn a_stamped_film_says_its_light_wherever_it_is_read() {
        let dir = std::env::temp_dir().join(format!("moga-light-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let light = Light {
            max_cll: 1000,
            max_fall: 300,
        };
        for (name, codec) in [
            (
                "hevc.mp4",
                &[
                    "-c:v",
                    "libx265",
                    "-tag:v",
                    "hvc1",
                    "-x265-params",
                    "log-level=error:hdr10=1:repeat-headers=1:max-cll=65535,65535",
                ][..],
            ),
            ("prores.mov", &["-c:v", "prores_ks", "-profile:v", "3"][..]),
        ] {
            let path = dir.join(name);
            let ok = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                .arg("testsrc2=s=64x64:r=30:d=0.2,format=yuv422p10le")
                .args([
                    "-pix_fmt",
                    if name.ends_with("mp4") {
                        "yuv420p10le"
                    } else {
                        "yuv422p10le"
                    },
                ])
                .args(codec)
                .args([
                    "-color_primaries",
                    "bt2020",
                    "-color_trc",
                    "smpte2084",
                    "-colorspace",
                    "bt2020nc",
                ])
                .arg(&path)
                .status()
                .unwrap()
                .success();
            assert!(ok, "ffmpeg could not write {name}");
            stamp(&path, light).unwrap();
            let data = std::fs::read(&path).unwrap();
            assert!(
                !data
                    .windows(6)
                    .any(|w| w == [0x90, 4, 0xff, 0xff, 0xff, 0xff]),
                "{name}: a placeholder is left"
            );
            let [index, stream] = probed(&path);
            assert_eq!(index, Some((1000, 300)), "{name}: the index");
            if name.ends_with("mp4") {
                assert_eq!(stream, Some((1000, 300)), "{name}: the stream");
            }
            // stamping again finds nothing left to do
            stamp(&path, light).unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), data, "{name}: stamped twice");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
