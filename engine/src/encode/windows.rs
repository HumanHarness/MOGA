//! Media Foundation's sink writer (Windows): H.264 or HEVC through the GPU's own encoder (NVENC, Quick Sync or AMF,
//! each a hardware MFT), muxed into an MP4 with the film's sound as AAC.
//!
//! Where wgpu's device is on the GPU of the decoders' D3D11 device, the planes are D3D11 textures handed to the
//! encoder where they lie, through that device's DXGI device manager ([`super::d3d11`]). Elsewhere (another GPU, a
//! renderer that cannot open shared textures, `MOGA_ZERO_COPY=off`) they are read back and handed over as
//! system-memory samples ([`super::readback`]), which the encoder copies to the GPU again. A computer whose only encoder
//! is Microsoft's software one is left to ffmpeg: libx264 is the better software encoder.
//!
//! Quality: the encoder's quality mode ([`CODECAPI_AVEncCommonQuality`], 0 to 100) from the CRF
//! ([`quality_for_crf`]); an encoder without a quality mode takes a bitrate instead.

use std::path::Path;

use windows::Win32::Media::MediaFoundation::{
    CODECAPI_AVEncCommonQuality, CODECAPI_AVEncCommonRateControlMode, CODECAPI_AVEncMPVGOPSize,
    IMFAttributes, IMFMediaType, IMFSample, IMFSinkWriter, IMFSourceReader, IMFTransform,
    MF_MT_AAC_PAYLOAD_TYPE, MF_MT_AUDIO_AVG_BYTES_PER_SECOND, MF_MT_AUDIO_BITS_PER_SAMPLE,
    MF_MT_AUDIO_BLOCK_ALIGNMENT, MF_MT_AUDIO_NUM_CHANNELS, MF_MT_AUDIO_SAMPLES_PER_SECOND,
    MF_MT_AVG_BITRATE, MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE,
    MF_MT_MPEG2_PROFILE, MF_MT_PIXEL_ASPECT_RATIO, MF_MT_SUBTYPE, MF_MT_TRANSFER_FUNCTION,
    MF_MT_VIDEO_NOMINAL_RANGE, MF_MT_VIDEO_PRIMARIES, MF_MT_YUV_MATRIX,
    MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SINK_WRITER_D3D_MANAGER,
    MF_SINK_WRITER_DISABLE_THROTTLING, MF_SOURCE_READER_FIRST_AUDIO_STREAM,
    MF_SOURCE_READERF_ENDOFSTREAM, MFAudioFormat_AAC, MFAudioFormat_PCM, MFCreateAttributes,
    MFCreateMediaType, MFCreateMemoryBuffer, MFCreateSample, MFCreateSinkWriterFromURL,
    MFCreateSourceReaderFromURL, MFMediaType_Audio, MFMediaType_Video, MFNominalRange_16_235,
    MFT_ENUM_HARDWARE_URL_Attribute, MFVideoFormat_H264, MFVideoFormat_HEVC, MFVideoFormat_NV12,
    MFVideoFormat_P010, MFVideoInterlace_Progressive, MFVideoPrimaries_BT709,
    MFVideoPrimaries_BT2020, MFVideoTransFunc_709, MFVideoTransFunc_2084, MFVideoTransFunc_HLG,
    MFVideoTransferMatrix_BT709, MFVideoTransferMatrix_BT2020_10,
    eAVEncCommonRateControlMode_Quality, eAVEncH264VProfile_High, eAVEncH265VProfile_Main_420_8,
    eAVEncH265VProfile_Main_420_10,
};
use windows::core::{GUID, HSTRING, Interface};

use super::d3d11::GpuPlanes;
use super::readback::Readback;
use super::sound::Step;
use super::{Backend, Codec, Layout, Planes, Rate, Settings, Summary};
use crate::colour::Output;

/// MFVideoPrimaries_Display_P3 (P3-D65), newer than these bindings, which end at ACES (12); the decoder reads it by
/// the same value (`crate::media::windows`).
const MF_VIDEO_PRIMARIES_DISPLAY_P3: i32 = 13;
/// Media Foundation counts time in 100 ns.
const TICKS: u64 = 10_000_000;
const AUDIO_RATE: u32 = 48_000;
const AUDIO_CHANNELS: u32 = 2;
/// What Media Foundation's AAC encoder takes as MF_MT_AUDIO_AVG_BYTES_PER_SECOND: 96, 128, 160 and 192 kbps.
const AAC_BYTES: [u32; 4] = [12_000, 16_000, 20_000, 24_000];

/// The rate of those nearest `kbps`, in bytes a second.
fn aac_bytes(kbps: u32) -> u32 {
    let want = kbps.saturating_mul(125);
    *AAC_BYTES.iter().min_by_key(|b| b.abs_diff(want)).unwrap()
}

/// The encoder's quality (0 to 100) for an x264 CRF: the one whose VMAF equals libx264's at that CRF. Fitted on
/// BEAR-PC (RTX 3090, NVIDIA's H.264 MFT) over engine/fixture/source/film.tsx and a film of cuts, each against its own
/// lossless reference, CRF 14 to 28: within 0.9 VMAF and 8 % of libx264's bytes at every point. NVENC's scale is flatter
/// than VideoToolbox's (that line, 107.7 − 2.1·CRF, spent 1.9× the bytes at CRF 28), and coarse: 78 and 80 write the
/// same file.
pub fn quality_for_crf(crf: f32) -> u32 {
    ((1.28 - 0.034 * crf).clamp(0.0, 1.0) * 100.0).round() as u32
}

fn mf(what: &str) -> impl Fn(windows::core::Error) -> String + '_ {
    move |e| format!("Media Foundation: {what}: {e}")
}

pub struct MediaFoundation {
    writer: IMFSinkWriter,
    planes: Input,
    s: Settings,
    rate: crate::time::Rate,
    sound: Option<Sound>,
    /// the encoder's name, from its MFT ("NVIDIA H.264 Encoder MFT")
    encoder: String,
    /// how its rate is set ("quality 70", "8000 kbps")
    by: String,
    frames: u64,
}

/// Where the encoder's frames come from.
enum Input {
    /// D3D11 textures, handed over on the GPU
    Gpu(GpuPlanes),
    /// planes read back into memory
    Memory(Readback),
}

/// The film's sound, read as PCM and written as it goes, up to the frame written last.
struct Sound {
    reader: IMFSourceReader,
    stream: u32,
    /// a sample read that starts after the frame written last: written with the next
    held: Option<IMFSample>,
    done: bool,
}

/// A media type with `set` applied.
fn media_type(
    set: impl FnOnce(&IMFMediaType) -> windows::core::Result<()>,
) -> Result<IMFMediaType, String> {
    unsafe {
        let t = MFCreateMediaType().map_err(mf("a media type"))?;
        set(&t).map_err(mf("a media type"))?;
        Ok(t)
    }
}

fn pair(a: u32, b: u32) -> u64 {
    ((a as u64) << 32) | b as u64
}

impl MediaFoundation {
    pub fn open(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        s: &Settings,
        usage: wgpu::TextureUsages,
    ) -> Result<Self, String> {
        crate::media::windows::start().map_err(|e| e.to_string())?;
        let layout = s.layout()?;
        let codec = match s.codec {
            Codec::H264 => MFVideoFormat_H264,
            Codec::Hevc => MFVideoFormat_HEVC,
            Codec::ProRes | Codec::Vp9 => {
                return Err("Media Foundation has no ProRes or VP9 encoder".into());
            }
        };
        let (primaries, transfer, matrix) = match s.colour {
            Output::Srgb => (
                MFVideoPrimaries_BT709.0,
                MFVideoTransFunc_709.0,
                MFVideoTransferMatrix_BT709.0,
            ),
            Output::Pq => (
                MFVideoPrimaries_BT2020.0,
                MFVideoTransFunc_2084.0,
                MFVideoTransferMatrix_BT2020_10.0,
            ),
            Output::Hlg => (
                MFVideoPrimaries_BT2020.0,
                MFVideoTransFunc_HLG.0,
                MFVideoTransferMatrix_BT2020_10.0,
            ),
            // P3-D65 with BT.709's curve and matrix, as Apple writes Display P3 video (and the ffmpeg path, smpte432)
            Output::DisplayP3 => (
                MF_VIDEO_PRIMARIES_DISPLAY_P3,
                MFVideoTransFunc_709.0,
                MFVideoTransferMatrix_BT709.0,
            ),
            Output::ExtendedLinear => unreachable!("refused by Settings::layout"),
        };
        let (w, h) = (s.width, s.height);
        let rate = crate::time::Rate::from_f64(s.fps);
        let gop = ((s.fps * s.keyframe).round() as u32).max(1);
        // a bitrate for an encoder without a quality mode (and the one H.264 types must carry): about 0.1 bit a pixel
        // at CRF 18, halved every 6 CRF as x264's sizes are
        let kbps = match s.rate {
            Rate::Bitrate(k) => k,
            Rate::Crf(c) => bitrate_for_crf(w, h, s.fps, c),
            Rate::Quality(q) => bitrate_for_crf(w, h, s.fps, (1.0 - q) * 51.0),
        };
        let path = crate::media::windows::plain(&s.path);
        let _ = std::fs::remove_file(&path);
        let gpu = super::d3d11::available(device, layout);
        unsafe {
            let mut attrs: Option<IMFAttributes> = None;
            MFCreateAttributes(&mut attrs, 3).map_err(mf("attributes"))?;
            let attrs = attrs.ok_or("Media Foundation: no attributes")?;
            attrs
                .SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)
                .map_err(mf("attributes"))?;
            attrs
                .SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1)
                .map_err(mf("attributes"))?;
            // the encoder on the decoders' device, which takes the planes there as they are
            if let Some((_, manager)) = &gpu {
                attrs
                    .SetUnknown(&MF_SINK_WRITER_D3D_MANAGER, manager)
                    .map_err(mf("attributes"))?;
            }
            // (MF_MPEG4SINK_MOOV_BEFORE_MDAT fails the file at Finalize, 0x80070005: the sink writer's own byte stream
            // is write-only, and one opened for reading and writing ends corrupt. The index is moved after, by
            // `super::faststart`.)
            let writer = MFCreateSinkWriterFromURL(&HSTRING::from(path.as_os_str()), None, &attrs)
                .map_err(mf("the file"))?;
            let video = |t: &IMFMediaType, subtype: &GUID| -> windows::core::Result<()> {
                t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                t.SetGUID(&MF_MT_SUBTYPE, subtype)?;
                t.SetUINT64(&MF_MT_FRAME_SIZE, pair(w, h))?;
                t.SetUINT64(&MF_MT_FRAME_RATE, pair(rate.num, rate.den))?;
                t.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pair(1, 1))?;
                t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
                t.SetUINT32(&MF_MT_VIDEO_PRIMARIES, primaries as u32)?;
                t.SetUINT32(&MF_MT_TRANSFER_FUNCTION, transfer as u32)?;
                t.SetUINT32(&MF_MT_YUV_MATRIX, matrix as u32)?;
                t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)
            };
            let out = media_type(|t| {
                video(t, &codec)?;
                t.SetUINT32(&MF_MT_AVG_BITRATE, kbps * 1000)?;
                let profile = match (s.codec, layout) {
                    (Codec::H264, _) => eAVEncH264VProfile_High.0,
                    (_, Layout::P010) => eAVEncH265VProfile_Main_420_10.0,
                    _ => eAVEncH265VProfile_Main_420_8.0,
                };
                t.SetUINT32(&MF_MT_MPEG2_PROFILE, profile as u32)
            })?;
            let stream = writer.AddStream(&out).map_err(mf("the video stream"))?;
            let input = media_type(|t| {
                video(
                    t,
                    if layout == Layout::P010 {
                        &MFVideoFormat_P010
                    } else {
                        &MFVideoFormat_NV12
                    },
                )
            })?;
            // quality mode where the encoder has it, else the bitrate on the type
            let params = |quality: Option<u32>| -> Result<IMFAttributes, String> {
                let mut p: Option<IMFAttributes> = None;
                MFCreateAttributes(&mut p, 3).map_err(mf("attributes"))?;
                let p = p.ok_or("Media Foundation: no attributes")?;
                p.SetUINT32(&CODECAPI_AVEncMPVGOPSize, gop)
                    .map_err(mf("attributes"))?;
                if let Some(q) = quality {
                    p.SetUINT32(
                        &CODECAPI_AVEncCommonRateControlMode,
                        eAVEncCommonRateControlMode_Quality.0 as u32,
                    )
                    .map_err(mf("attributes"))?;
                    p.SetUINT32(&CODECAPI_AVEncCommonQuality, q)
                        .map_err(mf("attributes"))?;
                }
                Ok(p)
            };
            let quality = match s.rate {
                Rate::Crf(c) => Some(quality_for_crf(c)),
                Rate::Quality(q) => Some((q.clamp(0.0, 1.0) * 100.0).round() as u32),
                Rate::Bitrate(_) => None,
            };
            let by = match quality {
                Some(q)
                    if writer
                        .SetInputMediaType(stream, &input, &params(Some(q))?)
                        .is_ok() =>
                {
                    format!("quality {q}")
                }
                _ => {
                    writer
                        .SetInputMediaType(stream, &input, &params(None)?)
                        .map_err(mf("the encoder for these frames"))?;
                    format!("{kbps} kbps")
                }
            };
            let encoder = encoder_of(&writer, stream)?;
            let sound = match &s.sound {
                Some(file) => Some(Sound::open(&writer, file, s.audio_kbps)?),
                None => None,
            };
            // a writer given the device manager takes samples in memory too: what an export the GPU path refuses
            // gets
            let planes = match gpu.map(|(d3d, manager)| {
                GpuPlanes::new(device, queue, &d3d, &manager, &input, layout, (w, h), usage)
            }) {
                Some(Ok(p)) => Input::Gpu(p),
                Some(Err(e)) => {
                    eprintln!("moga-gpu: the encoder's frames are read back ({e})");
                    Input::Memory(Readback::new(device, queue, layout, w, h, usage))
                }
                None => Input::Memory(Readback::new(device, queue, layout, w, h, usage)),
            };
            writer.BeginWriting().map_err(mf("starting the file"))?;
            Ok(Self {
                writer,
                planes,
                s: s.clone(),
                rate,
                sound,
                encoder,
                by,
                frames: 0,
            })
        }
    }
}

/// The start of frame `n` at `rate`, in ticks: exact for whole and NTSC rates.
fn at(rate: crate::time::Rate, n: u64) -> i64 {
    (n * TICKS * rate.den as u64 / rate.num as u64) as i64
}

/// Frame `n` (packed planes) into the file, and the sound up to its end.
fn write_frame(
    writer: &IMFSinkWriter,
    sound: &mut Option<Sound>,
    rate: crate::time::Rate,
    n: u64,
    frame: &[u8],
    frames: &mut u64,
) -> Result<(), String> {
    let len = frame.len() as u32;
    let sample = unsafe {
        let buffer = MFCreateMemoryBuffer(len).map_err(mf("a frame"))?;
        let mut data: *mut u8 = std::ptr::null_mut();
        buffer.Lock(&mut data, None, None).map_err(mf("a frame"))?;
        std::ptr::copy_nonoverlapping(frame.as_ptr(), data, frame.len());
        buffer.Unlock().map_err(mf("a frame"))?;
        buffer.SetCurrentLength(len).map_err(mf("a frame"))?;
        let sample = MFCreateSample().map_err(mf("a frame"))?;
        sample.AddBuffer(&buffer).map_err(mf("a frame"))?;
        sample
    };
    write_sample(writer, sound, rate, n, &sample, frames)
}

/// Frame `n` (`sample`, its picture) into the file at its time, and the sound up to its end.
fn write_sample(
    writer: &IMFSinkWriter,
    sound: &mut Option<Sound>,
    rate: crate::time::Rate,
    n: u64,
    sample: &IMFSample,
    frames: &mut u64,
) -> Result<(), String> {
    let (start, next) = (at(rate, n), at(rate, n + 1));
    unsafe {
        sample.SetSampleTime(start).map_err(mf("a frame"))?;
        sample
            .SetSampleDuration(next - start)
            .map_err(mf("a frame"))?;
        writer
            .WriteSample(0, sample)
            .map_err(|e| format!("Media Foundation: frame {n}: {e}"))?;
    }
    if let Some(sound) = sound {
        sound.write(writer, next, i64::MAX)?;
    }
    *frames += 1;
    Ok(())
}

/// x264's size at CRF `crf`, roughly, as a bitrate: about 0.1 bit a pixel at 18, half that every 6 CRF.
fn bitrate_for_crf(w: u32, h: u32, fps: f64, crf: f32) -> u32 {
    let bits = 0.1 * 2f64.powf((18.0 - crf as f64) / 6.0);
    ((w as f64 * h as f64 * fps * bits) / 1000.0)
        .round()
        .max(100.0) as u32
}

/// The encoder the sink writer chose for the stream, by its MFT's friendly name; an error when it is a software one.
unsafe fn encoder_of(writer: &IMFSinkWriter, stream: u32) -> Result<String, String> {
    unsafe {
        let mut mft: *mut core::ffi::c_void = std::ptr::null_mut();
        writer
            .GetServiceForStream(stream, &GUID::zeroed(), &IMFTransform::IID, &mut mft)
            .map_err(mf("the encoder"))?;
        let mft = IMFTransform::from_raw(mft);
        let attrs = mft.GetAttributes().map_err(mf("the encoder"))?;
        // a hardware MFT carries its device's URL; Microsoft's software encoders do not
        if attrs
            .GetStringLength(&MFT_ENUM_HARDWARE_URL_Attribute)
            .is_err()
        {
            return Err(
                "no hardware encoder for this codec (only Microsoft's software one)".into(),
            );
        }
        let name = string(
            &attrs,
            &windows::Win32::Media::MediaFoundation::MFT_FRIENDLY_NAME_Attribute,
        )
        .unwrap_or_else(|| "hardware MFT".into());
        Ok(name)
    }
}

fn string(attrs: &IMFAttributes, key: &GUID) -> Option<String> {
    unsafe {
        let len = attrs.GetStringLength(key).ok()?;
        let mut buf = vec![0u16; len as usize + 1];
        attrs.GetString(key, &mut buf, None).ok()?;
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }
}

impl Sound {
    /// The sound's first audio track as 16-bit PCM, 48 kHz stereo (the AAC encoder takes no other), and an AAC stream
    /// for it in `writer` at about `kbps`.
    fn open(writer: &IMFSinkWriter, file: &Path, kbps: u32) -> Result<Self, String> {
        let first = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
        unsafe {
            let path = crate::media::windows::plain(file);
            let reader = MFCreateSourceReaderFromURL(&HSTRING::from(path.as_os_str()), None)
                .map_err(mf("the sound"))?;
            let pcm = |t: &IMFMediaType| -> windows::core::Result<()> {
                t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
                t.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
                t.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
                t.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, AUDIO_RATE)?;
                t.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, AUDIO_CHANNELS)?;
                t.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, 2 * AUDIO_CHANNELS)?;
                t.SetUINT32(
                    &MF_MT_AUDIO_AVG_BYTES_PER_SECOND,
                    AUDIO_RATE * 2 * AUDIO_CHANNELS,
                )
            };
            let input = media_type(pcm)?;
            reader
                .SetCurrentMediaType(first, None, &input)
                .map_err(mf("the sound as 48 kHz stereo PCM"))?;
            let aac = media_type(|t| {
                t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
                t.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC)?;
                t.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
                t.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, AUDIO_RATE)?;
                t.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, AUDIO_CHANNELS)?;
                t.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, aac_bytes(kbps))?;
                t.SetUINT32(&MF_MT_AAC_PAYLOAD_TYPE, 0)
            })?;
            let stream = writer.AddStream(&aac).map_err(mf("the sound's stream"))?;
            writer
                .SetInputMediaType(stream, &input, None)
                .map_err(mf("the AAC encoder"))?;
            Ok(Self {
                reader,
                stream,
                held: None,
                done: false,
            })
        }
    }

    /// Writes the samples that end by `until` (ticks); the film ends at `end`, where the sound is cut.
    fn write(&mut self, writer: &IMFSinkWriter, until: i64, end: i64) -> Result<(), String> {
        let first = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
        let bytes_per_tick = (AUDIO_RATE * 2 * AUDIO_CHANNELS) as f64 / TICKS as f64;
        while !self.done {
            unsafe {
                let sample = match self.held.take() {
                    Some(s) => s,
                    None => {
                        let mut flags = 0u32;
                        let mut sample: Option<IMFSample> = None;
                        self.reader
                            .ReadSample(first, 0, None, Some(&mut flags), None, Some(&mut sample))
                            .map_err(mf("reading the sound"))?;
                        if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                            self.done = true;
                        }
                        match sample {
                            Some(s) => s,
                            None => continue,
                        }
                    }
                };
                let at = sample.GetSampleTime().unwrap_or(0);
                let length = sample.GetSampleDuration().unwrap_or(0);
                match super::sound::step(at, length, until, end) {
                    Step::End => {
                        self.done = true;
                        break;
                    }
                    Step::Hold => {
                        self.held = Some(sample);
                        break;
                    }
                    Step::Cut { keep } => {
                        // the film ends inside this sample: only what comes before its end
                        let block = 2 * AUDIO_CHANNELS;
                        let bytes = ((keep as f64 * bytes_per_tick) as u32) / block * block;
                        let buffer = sample
                            .ConvertToContiguousBuffer()
                            .map_err(mf("the sound"))?;
                        buffer.SetCurrentLength(bytes).map_err(mf("the sound"))?;
                        sample.SetSampleDuration(keep).map_err(mf("the sound"))?;
                        self.done = true;
                    }
                    Step::Write => {}
                }
                writer
                    .WriteSample(self.stream, &sample)
                    .map_err(mf("writing the sound"))?;
            }
        }
        Ok(())
    }
}

impl Backend for MediaFoundation {
    fn name(&self) -> String {
        let codec = match self.s.codec {
            Codec::H264 => "H.264",
            Codec::Hevc if self.s.layout() == Ok(Layout::P010) => "HEVC Main 10",
            _ => "HEVC",
        };
        let from = match self.planes {
            Input::Gpu(_) => "from the GPU",
            Input::Memory(_) => "read back",
        };
        format!(
            "Media Foundation {codec}, {} at {} (hardware, {from})",
            self.encoder, self.by
        )
    }

    fn planes(&mut self) -> Result<Planes, String> {
        let (writer, sound, rate, frames) =
            (&self.writer, &mut self.sound, self.rate, &mut self.frames);
        match &mut self.planes {
            Input::Gpu(p) => {
                p.planes(|n, sample| write_sample(writer, sound, rate, n, &sample, frames))
            }
            Input::Memory(p) => Ok(p.planes()),
        }
    }

    // both keep frames in flight on the queue and wait only for the oldest
    fn waits_for_planes(&self) -> bool {
        false
    }

    fn submit(&mut self, n: u64) -> Result<(), String> {
        let (writer, sound, rate, frames) =
            (&self.writer, &mut self.sound, self.rate, &mut self.frames);
        match &mut self.planes {
            Input::Gpu(p) => p.push(n),
            Input::Memory(p) => p.push(n, |n, frame| {
                write_frame(writer, sound, rate, n, frame, frames)
            }),
        }
    }

    fn finish(mut self: Box<Self>) -> Result<Summary, String> {
        let name = self.name();
        let (writer, sound, rate, frames) =
            (&self.writer, &mut self.sound, self.rate, &mut self.frames);
        match &mut self.planes {
            Input::Gpu(p) => {
                while p.pop(|n, sample| write_sample(writer, sound, rate, n, &sample, frames))? {}
            }
            Input::Memory(p) => {
                while p.pop(|n, frame| write_frame(writer, sound, rate, n, frame, frames))? {}
            }
        }
        let end = at(self.rate, self.frames);
        if let Some(sound) = &mut self.sound {
            sound.write(&self.writer, end, end)?;
        }
        unsafe {
            self.writer.Finalize().map_err(mf("finishing the file"))?;
        }
        // HDR10's static metadata goes in the file, where players read it: Media Foundation's encoders write none
        let extra = if self.s.colour == Output::Pq {
            super::faststart::hdr10_boxes()
        } else {
            Vec::new()
        };
        super::faststart::faststart(&self.s.path, &extra)?;
        // the stream's own colour description, which players read first: NVIDIA's encoders write their own, with
        // HLG's transfer and Display P3's primaries as 0 (reserved), though the MP4 sink tags the box right
        super::vui::describe(&self.s.path, self.s.colour.h273())?;
        let bytes = std::fs::metadata(&self.s.path)
            .map(|m| m.len())
            .unwrap_or(0);
        Ok(Summary {
            encoder: name,
            frames: self.frames,
            bytes,
        })
    }
}
