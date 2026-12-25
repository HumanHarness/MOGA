//! VideoToolbox's hardware encoder (H.264, HEVC, HEVC Main 10; ProRes 422 HQ into a .mov) into a file written by
//! AVAssetWriter, on macOS and iOS, tagged with the export's colour space (BT.709, Display P3, BT.2100 PQ or HLG).
//!
//! The engine draws each frame's planes (NV12, or P010 / P210 for 10 bits) straight into an IOSurface-backed
//! `CVPixelBuffer` (crate::apple_surface),
//! which goes to `VTCompressionSessionEncodeFrame` as it is: the frame never reaches the CPU. Encoded samples come back
//! on VideoToolbox's thread and are appended to the file on ours, in decode order, as AVAssetWriter wants them.
//!
//! The film's sound, mixed beforehand, is read by an AVAssetReader as PCM and encoded to AAC by the writer, interleaved
//! with the picture: sound up to a second past each frame goes in before it, as the writer interleaves tracks by time.
//!
//! Every file carries a timecode track starting at 00:00:00:00 (drop-frame at 29.97, 59.94 and 119.88), tied to the
//! picture, as the ffmpeg backend's `-timecode` gives editors: written by AVAssetWriter into a QuickTime movie, and added
//! to an MP4 once it is written (super::timecode), as AVAssetWriter takes no timecode into an MP4.

use std::collections::VecDeque;
use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_av_foundation::{
    AVAssetReader, AVAssetReaderStatus, AVAssetReaderTrackOutput, AVAssetWriter,
    AVAssetWriterInput, AVAssetWriterStatus, AVFileTypeMPEG4, AVFileTypeQuickTimeMovie,
    AVMediaTypeAudio, AVMediaTypeTimecode, AVMediaTypeVideo, AVTrackAssociationTypeTimecode,
    AVURLAsset,
};
use objc2_core_foundation::{
    CFBoolean, CFData, CFDictionary, CFNumber, CFRetained, CFString, CFType,
};
use objc2_core_media::{
    CMBlockBuffer, CMSampleBuffer, CMSampleTimingInfo, CMTime, CMTimeCodeFormatDescription,
    CMTimeCodeFormatDescriptionCreate, kCMBlockBufferAssureMemoryNowFlag,
    kCMTimeCodeFlag_24HourMax, kCMTimeCodeFlag_DropFrame, kCMTimeCodeFormatType_TimeCode32,
    kCMTimeInvalid, kCMTimeZero, kCMVideoCodecType_AppleProRes422HQ, kCMVideoCodecType_H264,
    kCMVideoCodecType_HEVC,
};
use objc2_core_video::{
    CVAttachmentMode, CVPixelBuffer, kCVImageBufferColorPrimaries_ITU_R_709_2,
    kCVImageBufferColorPrimaries_ITU_R_2020, kCVImageBufferColorPrimaries_P3_D65,
    kCVImageBufferColorPrimariesKey, kCVImageBufferTransferFunction_ITU_R_709_2,
    kCVImageBufferTransferFunction_ITU_R_2100_HLG, kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ,
    kCVImageBufferTransferFunctionKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2,
    kCVImageBufferYCbCrMatrix_ITU_R_2020, kCVImageBufferYCbCrMatrixKey,
    kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
    kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange,
    kCVPixelFormatType_422YpCbCr10BiPlanarVideoRange,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};
use objc2_video_toolbox::{
    VTCompressionSession, VTEncodeInfoFlags, VTSessionSetProperty,
    kVTCompressionPropertyKey_AllowFrameReordering, kVTCompressionPropertyKey_AverageBitRate,
    kVTCompressionPropertyKey_ColorPrimaries, kVTCompressionPropertyKey_ContentLightLevelInfo,
    kVTCompressionPropertyKey_ExpectedFrameRate,
    kVTCompressionPropertyKey_HDRMetadataInsertionMode,
    kVTCompressionPropertyKey_MasteringDisplayColorVolume,
    kVTCompressionPropertyKey_MaxKeyFrameInterval,
    kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, kVTCompressionPropertyKey_ProfileLevel,
    kVTCompressionPropertyKey_Quality, kVTCompressionPropertyKey_RealTime,
    kVTCompressionPropertyKey_TransferFunction, kVTCompressionPropertyKey_YCbCrMatrix,
    kVTHDRMetadataInsertionMode_None, kVTProfileLevel_H264_High_AutoLevel,
    kVTProfileLevel_HEVC_Main_AutoLevel, kVTProfileLevel_HEVC_Main10_AutoLevel,
    kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder,
    kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder,
};

use super::{Backend, Codec, Layout, Planes, Rate, Settings, Summary};
use crate::apple_surface;
use crate::colour::{Output, Primaries, Transfer};

/// Core Video's tags for a colour space: primaries, transfer function, Y′CbCr matrix. SDR keeps BT.709's transfer
/// function, as Apple tags Display P3 video.
fn tags(c: Output) -> [&'static CFString; 3] {
    // SAFETY: Core Video's constants are immutable statics
    unsafe {
        let primaries = match c.primaries() {
            Primaries::DisplayP3 => kCVImageBufferColorPrimaries_P3_D65,
            Primaries::Bt2020 => kCVImageBufferColorPrimaries_ITU_R_2020,
            // an output is only ever BT.709, Display P3 or BT.2020
            _ => kCVImageBufferColorPrimaries_ITU_R_709_2,
        };
        let transfer = match c.transfer() {
            Transfer::Pq => kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ,
            Transfer::Hlg => kCVImageBufferTransferFunction_ITU_R_2100_HLG,
            _ => kCVImageBufferTransferFunction_ITU_R_709_2,
        };
        let matrix = match c.primaries() {
            Primaries::Bt2020 => kCVImageBufferYCbCrMatrix_ITU_R_2020,
            _ => kCVImageBufferYCbCrMatrix_ITU_R_709_2,
        };
        [primaries, transfer, matrix]
    }
}

/// HDR10's mastering display as SMPTE ST 2086 / the HEVC SEI lays it out (big-endian): P3-D65 primaries (G, B, R) and
/// white in units of 0.00002, 1000 cd/m² peak and 0.0001 black in units of 0.0001; what the ffmpeg backend writes too.
fn mastering_display() -> Vec<u8> {
    let mut b = vec![];
    for v in [13250u16, 34500, 7500, 3000, 34000, 16000, 15635, 16450] {
        b.extend(v.to_be_bytes());
    }
    b.extend(10_000_000u32.to_be_bytes());
    b.extend(1u32.to_be_bytes());
    b
}

/// Core Video's pixel format for a layout.
fn pixel_format(l: Layout) -> Result<u32, String> {
    Ok(match l {
        Layout::Nv12 => kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        Layout::P010 => kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange,
        Layout::P210 => kCVPixelFormatType_422YpCbCr10BiPlanarVideoRange,
        Layout::Rgba16 => return Err("VideoToolbox is given no transparency here".into()),
    })
}

/// VideoToolbox's `Quality` (0 to 1) for an x264 CRF: the one whose VMAF equals libx264's at that CRF. Fitted on a Mac
/// mini (M-series, 1080p60) over examples/sample el-ch1..3 and the transitions slideshow without its transitions, each
/// against its own lossless reference, CRF 16 to 32: a straight line within 0.009 of every point (docs/decisions/media.md,
/// backlog item 3). At equal VMAF VideoToolbox spends about 20 % more bytes than libx264; a line for equal size would sit
/// about 0.05 to 0.09 lower. Clamped to what the encoder takes.
pub fn quality_for_crf(crf: f32) -> f32 {
    (1.077 - 0.021 * crf).clamp(0.0, 1.0)
}

/// The timecode track's input and its one sample: frame 0 (00:00:00:00), counted in whole frames at the rate rounded
/// (30 at 29.97), drop-frame where the rate drops frame numbers, wrapping at 24 hours.
fn timecode(
    rate: crate::time::Rate,
) -> Result<(Retained<AVAssetWriterInput>, CFRetained<CMSampleBuffer>), String> {
    let flags = kCMTimeCodeFlag_24HourMax
        | if rate.drop_frame() {
            kCMTimeCodeFlag_DropFrame
        } else {
            0
        };
    // SAFETY: every out pointer is valid for its call; what Core Media creates comes back retained once
    unsafe {
        let frame = CMTime::new(rate.den as i64, rate.num as i32);
        let mut out: *const CMTimeCodeFormatDescription = std::ptr::null();
        let status = CMTimeCodeFormatDescriptionCreate(
            None,
            kCMTimeCodeFormatType_TimeCode32,
            frame,
            rate.fps().round() as u32,
            flags,
            None,
            NonNull::from(&mut out),
        );
        if status != 0 {
            return Err(format!(
                "Core Media refused the timecode's format (OSStatus {status})"
            ));
        }
        let format = CFRetained::from_raw(
            NonNull::new(out as *mut CMTimeCodeFormatDescription).ok_or("no timecode format")?,
        );
        // a TimeCode32 sample is the frame number, big-endian
        let bytes = 0i32.to_be_bytes();
        let mut block: *mut CMBlockBuffer = std::ptr::null_mut();
        let status = CMBlockBuffer::create_with_memory_block(
            None,
            std::ptr::null_mut(),
            bytes.len(),
            None,
            std::ptr::null(),
            0,
            bytes.len(),
            kCMBlockBufferAssureMemoryNowFlag,
            NonNull::from(&mut block),
        );
        if status != 0 {
            return Err(format!(
                "Core Media gave no block for the timecode (OSStatus {status})"
            ));
        }
        let block = CFRetained::from_raw(NonNull::new(block).ok_or("no timecode block")?);
        let status =
            CMBlockBuffer::replace_data_bytes(NonNull::from(&bytes).cast(), &block, 0, bytes.len());
        if status != 0 {
            return Err(format!(
                "Core Media could not fill the timecode (OSStatus {status})"
            ));
        }
        let timing = CMSampleTimingInfo {
            duration: frame,
            presentationTimeStamp: kCMTimeZero,
            decodeTimeStamp: kCMTimeInvalid,
        };
        let size = bytes.len();
        let mut sample: *mut CMSampleBuffer = std::ptr::null_mut();
        let status = CMSampleBuffer::create(
            None,
            Some(&block),
            true,
            None,
            std::ptr::null_mut(),
            Some(&format),
            1,
            1,
            &timing,
            1,
            &size,
            NonNull::from(&mut sample),
        );
        if status != 0 {
            return Err(format!(
                "Core Media gave no timecode sample (OSStatus {status})"
            ));
        }
        let sample = CFRetained::from_raw(NonNull::new(sample).ok_or("no timecode sample")?);
        let input =
            AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings_sourceFormatHint(
                AVMediaTypeTimecode.ok_or("no timecode media type")?,
                None,
                Some(&format),
            );
        input.setExpectsMediaDataInRealTime(false);
        input.setMediaTimeScale(rate.num as i32);
        Ok((input, sample))
    }
}

/// A marker at the end of the conversion submission. wgpu 29 forbids mixing raw commands
/// and ordinary passes on one encoder, so the marker has an encoder of its own.
pub(super) fn completion_marker(
    device: &wgpu::Device,
) -> Option<(wgpu::CommandBuffer, std::sync::mpsc::Receiver<()>)> {
    use objc2_metal::MTLCommandBuffer;
    use wgpu::hal::api::Metal;

    let mut marker = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("moga-gpu plane completion"),
    });
    let (tx, rx) = std::sync::mpsc::channel();
    // SAFETY: Metal copies the block, which owns only this submission's sender. The borrowed
    // buffer stays with wgpu, which finishes and commits it after this callback returns.
    unsafe {
        marker.as_hal_mut::<Metal, _, _>(|hal| {
            let raw = hal?.raw_command_buffer()?;
            let done = block2::RcBlock::new(move |_| {
                let _ = tx.send(());
            });
            raw.addCompletedHandler(block2::RcBlock::as_ptr(&done));
            Some(())
        })?;
    }
    Some((marker.finish(), rx))
}

/// How many frames' pixel buffers the engine may have in flight at once (the encoder holds a few for reordering).
const RING: usize = 8;

/// What VideoToolbox's callback hands back, read on our thread.
#[derive(Default)]
struct Encoded {
    samples: VecDeque<CFRetained<CMSampleBuffer>>,
    /// ring buffers VideoToolbox may still be reading: set when a frame is submitted, cleared when its callback comes
    /// (encoded, failed or dropped). VideoToolbox's hold on a buffer shows in no retain count we can see, and the
    /// textures keep each IOSurface in use, so this is the only sign a buffer is free to draw into again.
    busy: [bool; RING],
    error: Option<String>,
}

#[derive(Default)]
struct Callbacks {
    state: Mutex<Encoded>,
    available: Condvar,
}

impl Callbacks {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Encoded>, String> {
        self.state
            .lock()
            .map_err(|_| "encoder state poisoned".into())
    }

    fn free(&self, timeout: Duration) -> Result<usize, String> {
        // Each submit drains the samples, and every new sample frees a buffer in the same
        // callback. While the ring is full there is nothing to drain.
        let (mut e, _) = self
            .available
            .wait_timeout_while(self.lock()?, timeout, |s| {
                s.error.is_none() && s.busy.iter().all(|b| *b)
            })
            .map_err(|_| "encoder state poisoned")?;
        if let Some(err) = e.error.take() {
            return Err(err);
        }
        e.busy
            .iter()
            .position(|b| !b)
            .ok_or_else(|| "VideoToolbox kept every pixel buffer for 10 s".into())
    }
}

pub struct VideoToolbox {
    s: Settings,
    session: CFRetained<VTCompressionSession>,
    /// boxed so its address, VideoToolbox's refcon, stays put
    encoded: Box<Callbacks>,
    /// pixel buffers with their Y and CbCr textures; one is free when only this ring holds it
    ring: Vec<(CFRetained<CVPixelBuffer>, Vec<wgpu::Texture>)>,
    lent: Option<usize>,
    writer: Retained<AVAssetWriter>,
    input: Option<Retained<AVAssetWriterInput>>,
    sound: Option<Sound>,
    /// the frame rate as a fraction: frame n is at n · den / num seconds, exact for 29.97 (30000/1001)
    rate: crate::time::Rate,
    frames: u64,
}

unsafe extern "C-unwind" fn on_encoded(
    refcon: *mut c_void,
    frame: *mut c_void,
    status: i32,
    _flags: VTEncodeInfoFlags,
    sample: *mut CMSampleBuffer,
) {
    // SAFETY: refcon is the boxed Callbacks, which outlives the session (finish and drop invalidate it first)
    let encoded = unsafe { &*(refcon as *const Callbacks) };
    let Ok(mut e) = encoded.state.lock() else {
        return;
    };
    // the frame's refcon is its ring index
    if let Some(b) = e.busy.get_mut(frame as usize) {
        *b = false;
    }
    if status != 0 {
        e.error.get_or_insert(format!(
            "VideoToolbox could not encode a frame (OSStatus {status})"
        ));
    } else if let Some(sample) = NonNull::new(sample) {
        // SAFETY: a valid sample buffer, retained for as long as we keep it
        e.samples.push_back(unsafe { CFRetained::retain(sample) });
    }
    // A failed or dropped frame also releases its buffer.
    drop(e);
    encoded.available.notify_one();
}

fn set(session: &VTCompressionSession, key: &CFString, value: &CFType) -> Result<(), String> {
    // SAFETY: a compression session is a VTSession; each value is of the type its key documents
    let status = unsafe { VTSessionSetProperty(session.as_ref(), key, Some(value)) };
    if status != 0 {
        return Err(format!("VideoToolbox refused {key} (OSStatus {status})"));
    }
    Ok(())
}

impl VideoToolbox {
    pub fn open(
        device: &wgpu::Device,
        s: &Settings,
        usage: wgpu::TextureUsages,
    ) -> Result<Self, String> {
        let encoded = Box::new(Callbacks::default());
        let layout = s.layout()?;
        let codec = match s.codec {
            Codec::H264 => kCMVideoCodecType_H264,
            Codec::Hevc => kCMVideoCodecType_HEVC,
            Codec::ProRes => kCMVideoCodecType_AppleProRes422HQ,
            Codec::Vp9 => return Err("VideoToolbox has no VP9 encoder".into()),
        };
        // SAFETY: Core Foundation and VideoToolbox statics are immutable; every pointer handed over is valid for the call
        let session = unsafe {
            // H.264 and HEVC on the media engine or not at all; ProRes on its engine where the chip has one, else in
            // software (Apple's own, as fast as the engine on most films)
            let spec = CFDictionary::<CFString, CFType>::from_slices(
                &[if s.codec == Codec::ProRes {
                    kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder
                } else {
                    kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder
                }],
                &[CFBoolean::new(true).as_ref()],
            );
            let attrs = apple_surface::shareable_attributes(
                pixel_format(layout)?,
                s.width as usize,
                s.height as usize,
            );
            let mut out: *mut VTCompressionSession = std::ptr::null_mut();
            let status = VTCompressionSession::create(
                None,
                s.width as i32,
                s.height as i32,
                codec,
                Some(spec.as_opaque()),
                Some(attrs.as_opaque()),
                None,
                Some(on_encoded),
                &*encoded as *const Callbacks as *mut c_void,
                NonNull::from(&mut out),
            );
            if status != 0 {
                return Err(format!(
                    "VideoToolbox has no hardware {:?} encoder for {}×{} (OSStatus {status})",
                    s.codec, s.width, s.height
                ));
            }
            CFRetained::from_raw(NonNull::new(out).ok_or("VideoToolbox gave no session")?)
        };

        // SAFETY: as above
        unsafe {
            set(
                &session,
                kVTCompressionPropertyKey_RealTime,
                CFBoolean::new(false),
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_ExpectedFrameRate,
                &CFNumber::new_f64(s.fps),
            )?;
            let [primaries, transfer, matrix] = tags(s.colour);
            set(
                &session,
                kVTCompressionPropertyKey_ColorPrimaries,
                primaries,
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_TransferFunction,
                transfer,
            )?;
            set(&session, kVTCompressionPropertyKey_YCbCrMatrix, matrix)?;
            if s.colour == Output::Pq {
                set(
                    &session,
                    kVTCompressionPropertyKey_MasteringDisplayColorVolume,
                    &CFData::from_bytes(&mastering_display()),
                )?;
                // MaxCLL and MaxFALL as a placeholder the film's measured ones replace once it is written
                // (super::light::stamp)
                set(
                    &session,
                    kVTCompressionPropertyKey_ContentLightLevelInfo,
                    &CFData::from_bytes(&super::light::UNMEASURED),
                )?;
            }
            if s.colour == Output::Hlg {
                // left to itself, VideoToolbox adds Dolby Vision 8.4 (an RPU it derives from the frames, and a dvcC
                // box) to HLG HEVC, which a Dolby Vision display would show by Apple's mapping rather than as HLG
                set(
                    &session,
                    kVTCompressionPropertyKey_HDRMetadataInsertionMode,
                    kVTHDRMetadataInsertionMode_None,
                )?;
            }
        }
        // ProRes is intra-only at its profile's own rate: no profile level, reordering, keyframes or quality to set
        if s.codec != Codec::ProRes {
            Self::long_gop(&session, s, layout)?;
        }

        let ring = (0..RING)
            .map(|_| {
                let (pb, textures) = apple_surface::pixel_buffer_for(
                    device,
                    s.width as usize,
                    s.height as usize,
                    pixel_format(layout)?,
                    usage,
                )
                .ok_or("no IOSurface-backed pixel buffer on this device (is wgpu on Metal?)")?;
                let [primaries, transfer, matrix] = tags(s.colour);
                // SAFETY: the keys and values are Core Video's own constants
                unsafe {
                    for (k, v) in [
                        (kCVImageBufferColorPrimariesKey, primaries),
                        (kCVImageBufferTransferFunctionKey, transfer),
                        (kCVImageBufferYCbCrMatrixKey, matrix),
                    ] {
                        pb.set_attachment(k, v, CVAttachmentMode::ShouldPropagate);
                    }
                }
                Ok((pb, textures))
            })
            .collect::<Result<Vec<_>, String>>()?;

        // AVAssetWriter will not write over a file
        let _ = std::fs::remove_file(&s.path);
        let path =
            std::path::absolute(&s.path).map_err(|e| format!("{}: {e}", s.path.display()))?;
        // SAFETY: a file URL and AVFoundation's own file type constants
        let writer = unsafe {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            let kind = if s.codec == Codec::ProRes {
                AVFileTypeQuickTimeMovie.ok_or("no QuickTime")?
            } else {
                AVFileTypeMPEG4.ok_or("no MPEG-4")?
            };
            AVAssetWriter::assetWriterWithURL_fileType_error(&url, kind)
                .map_err(|e| format!("AVAssetWriter: {}", e.localizedDescription()))?
        };

        Ok(Self {
            s: s.clone(),
            session,
            encoded,
            ring,
            lent: None,
            writer,
            input: None,
            sound: s
                .sound
                .as_deref()
                .map(|p| Sound::open(p, s.audio_kbps))
                .transpose()?,
            rate: crate::time::Rate::from_f64(s.fps),
            frames: 0,
        })
    }

    /// H.264's and HEVC's settings: profile, reordering, keyframes, rate.
    fn long_gop(
        session: &VTCompressionSession,
        s: &Settings,
        layout: Layout,
    ) -> Result<(), String> {
        // SAFETY: VideoToolbox's constants are immutable statics; each value is of the type its key documents
        unsafe {
            set(
                session,
                kVTCompressionPropertyKey_ProfileLevel,
                match (s.codec, layout) {
                    (Codec::Hevc, Layout::P010) => kVTProfileLevel_HEVC_Main10_AutoLevel,
                    (Codec::Hevc, _) => kVTProfileLevel_HEVC_Main_AutoLevel,
                    _ => kVTProfileLevel_H264_High_AutoLevel,
                },
            )?;
            set(
                session,
                kVTCompressionPropertyKey_AllowFrameReordering,
                CFBoolean::new(true),
            )?;
            if s.codec == Codec::Hevc && s.prioritize_speed {
                // Use the key by name so older systems need no macOS 11 / iOS 14 symbol.
                let key = CFString::from_static_str("PrioritizeEncodingSpeedOverQuality");
                if let Err(e) = set(session, &key, CFBoolean::new(true)) {
                    eprintln!("moga-gpu: {e}. Continuing with the default HEVC speed.");
                }
            }
            let g = ((s.fps * s.keyframe).round() as i64).max(1);
            set(
                session,
                kVTCompressionPropertyKey_MaxKeyFrameInterval,
                &CFNumber::new_i64(g),
            )?;
            set(
                session,
                kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration,
                &CFNumber::new_f64(s.keyframe),
            )?;
            match s.rate {
                Rate::Crf(c) => set(
                    session,
                    kVTCompressionPropertyKey_Quality,
                    &CFNumber::new_f32(quality_for_crf(c)),
                )?,
                Rate::Quality(q) => set(
                    session,
                    kVTCompressionPropertyKey_Quality,
                    &CFNumber::new_f32(q),
                )?,
                Rate::Bitrate(k) => set(
                    session,
                    kVTCompressionPropertyKey_AverageBitRate,
                    &CFNumber::new_i64(k as i64 * 1000),
                )?,
            }
        }
        Ok(())
    }

    /// Appends what the encoder has finished to the file, starting the file at the first sample (whose format the
    /// writer passes through).
    fn drain(&mut self) -> Result<(), String> {
        loop {
            let sample = {
                let mut e = self.encoded.lock()?;
                if let Some(err) = e.error.take() {
                    return Err(err);
                }
                e.samples.pop_front()
            };
            let Some(sample) = sample else { return Ok(()) };
            // SAFETY: AVFoundation calls on objects we own, from one thread
            unsafe {
                if self.input.is_none() {
                    let format = sample.format_description();
                    let input = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings_sourceFormatHint(
                        AVMediaTypeVideo.ok_or("no video media type")?,
                        None,
                        format.as_deref(),
                    );
                    input.setExpectsMediaDataInRealTime(false);
                    // the rate's own time scale (30000 at 29.97), or the writer rounds every frame to 1/600 s
                    input.setMediaTimeScale(self.rate.num as i32);
                    self.writer.setMovieTimeScale(self.rate.num as i32);
                    if !self.writer.canAddInput(&input) {
                        return Err("AVAssetWriter cannot take this video track".into());
                    }
                    self.writer.addInput(&input);
                    // a QuickTime movie's timecode track, tied to the picture (an MP4's is added in finish)
                    let tc = if self.movie() {
                        let (tc, sample) = timecode(self.rate)?;
                        if !self.writer.canAddInput(&tc) {
                            return Err("AVAssetWriter cannot take a timecode track".into());
                        }
                        self.writer.addInput(&tc);
                        let association = AVTrackAssociationTypeTimecode;
                        if !input.canAddTrackAssociationWithTrackOfInput_type(&tc, association) {
                            return Err(
                                "AVAssetWriter cannot tie the timecode to the picture".into()
                            );
                        }
                        input.addTrackAssociationWithTrackOfInput_type(&tc, association);
                        Some((tc, sample))
                    } else {
                        None
                    };
                    if let Some(sound) = &self.sound {
                        if !self.writer.canAddInput(&sound.input) {
                            return Err("AVAssetWriter cannot take this sound".into());
                        }
                        self.writer.addInput(&sound.input);
                    }
                    if !self.writer.startWriting() {
                        return Err(self.writer_error("start"));
                    }
                    self.writer.startSessionAtSourceTime(kCMTimeZero);
                    // the one timecode sample, at once, so the writer never waits on this track to interleave
                    if let Some((tc, sample)) = tc {
                        if !tc.appendSampleBuffer(&sample) {
                            return Err(self.writer_error("write the timecode"));
                        }
                        tc.markAsFinished();
                    }
                    self.input = Some(input);
                }
                let at = sample.presentation_time_stamp().seconds();
                // the sound up to a second past this frame first: the writer interleaves by time, and waits for it
                if let Some(sound) = &mut self.sound {
                    sound.feed(at + 1.0)?;
                }
                let input = self.input.as_ref().unwrap();
                let since = Instant::now();
                while !input.isReadyForMoreMediaData() {
                    if since.elapsed() > Duration::from_secs(10) {
                        return Err("AVAssetWriter stopped taking frames".into());
                    }
                    if let Some(sound) = &mut self.sound {
                        sound.feed(f64::INFINITY)?;
                    }
                    std::thread::sleep(Duration::from_micros(500));
                }
                if !input.appendSampleBuffer(&sample) {
                    return Err(self.writer_error("append a frame"));
                }
            }
        }
    }

    /// Whether the file is a QuickTime movie (ProRes), not an MP4.
    fn movie(&self) -> bool {
        self.s.codec == Codec::ProRes
    }

    fn writer_error(&self, what: &str) -> String {
        // SAFETY: reading the writer's error
        let e = unsafe { self.writer.error() };
        format!(
            "AVAssetWriter could not {what}: {}",
            e.map(|e| e.localizedDescription().to_string())
                .unwrap_or_else(|| "no reason given".into())
        )
    }
}

impl Backend for VideoToolbox {
    fn name(&self) -> String {
        format!(
            "VideoToolbox {} (hardware)",
            match self.s.codec {
                Codec::H264 => "H.264",
                Codec::Hevc if self.s.layout() == Ok(Layout::P010) => "HEVC Main 10",
                Codec::Hevc => "HEVC",
                Codec::ProRes => "ProRes 422 HQ",
                Codec::Vp9 => "VP9",
            }
        )
    }

    fn planes(&mut self) -> Result<Planes, String> {
        let i = self.encoded.free(Duration::from_secs(10))?;
        self.lent = Some(i);
        let t = &self.ring[i].1;
        Ok(Planes {
            y: t[0].create_view(&Default::default()),
            uv: Some(t[1].create_view(&Default::default())),
        })
    }

    fn submit(&mut self, n: u64) -> Result<(), String> {
        let i = self.lent.take().ok_or("submit without planes")?;
        let pb = &self.ring[i].0;
        self.encoded.lock()?.busy[i] = true;
        // SAFETY: the GPU finished writing the buffer (Encoder::drain waited); VideoToolbox retains it while encoding
        let status = unsafe {
            self.session.encode_frame(
                pb,
                CMTime::new(n as i64 * self.rate.den as i64, self.rate.num as i32),
                CMTime::new(self.rate.den as i64, self.rate.num as i32),
                None,
                i as *mut c_void,
                std::ptr::null_mut(),
            )
        };
        if status != 0 {
            self.encoded.lock()?.busy[i] = false;
            return Err(format!(
                "VideoToolbox refused frame {n} (OSStatus {status})"
            ));
        }
        self.frames += 1;
        self.drain()
    }

    fn finish(mut self: Box<Self>) -> Result<Summary, String> {
        // SAFETY: flushing and closing what we opened
        unsafe {
            let status = self.session.complete_frames(kCMTimeInvalid);
            if status != 0 {
                return Err(format!("VideoToolbox could not finish (OSStatus {status})"));
            }
            self.drain()?;
            let input = self.input.as_ref().ok_or("no frame was encoded")?;
            input.markAsFinished();
            // the film ends with its last frame, the sound with it
            let end = CMTime::new(
                self.frames as i64 * self.rate.den as i64,
                self.rate.num as i32,
            );
            if let Some(sound) = &mut self.sound {
                sound.feed(end.seconds())?;
                if !sound.done {
                    sound.input.markAsFinished();
                }
            }
            self.writer.endSessionAtSourceTime(end);
            let (tx, rx) = std::sync::mpsc::channel();
            let done = block2::RcBlock::new(move || {
                let _ = tx.send(());
            });
            self.writer.finishWritingWithCompletionHandler(&done);
            rx.recv_timeout(Duration::from_secs(60))
                .map_err(|_| "AVAssetWriter did not finish the file in 60 s")?;
            if self.writer.status() != AVAssetWriterStatus::Completed {
                return Err(self.writer_error("finish the file"));
            }
        }
        if !self.movie() {
            super::timecode::add(&self.s.path, self.rate, self.frames)?;
        }
        let bytes = std::fs::metadata(&self.s.path)
            .map(|m| m.len())
            .unwrap_or(0);
        Ok(Summary {
            encoder: self.name(),
            frames: self.frames,
            bytes,
        })
    }
}

impl Drop for VideoToolbox {
    fn drop(&mut self) {
        // no callback may run once `encoded` is freed
        // SAFETY: invalidating our own session
        unsafe { self.session.invalidate() };
    }
}

/// The film's sound: a reader putting out its first audio track as PCM, and the writer's input encoding it to AAC.
struct Sound {
    reader: Retained<AVAssetReader>,
    output: Retained<AVAssetReaderTrackOutput>,
    input: Retained<AVAssetWriterInput>,
    /// a sample read but not yet appended (the writer was not ready, or it starts past where feeding stopped)
    next: Option<Retained<CMSampleBuffer>>,
    /// no more sound to read
    done: bool,
}

/// An AVFoundation settings dictionary. The AVFAudio keys' values are their own names (`AVFormatIDKey` is
/// @"AVFormatIDKey"), so they are spelled out here rather than linking AVFAudio for four strings.
fn settings(pairs: &[(&str, Retained<NSNumber>)]) -> Retained<NSDictionary<NSString, AnyObject>> {
    let keys: Vec<Retained<NSString>> = pairs.iter().map(|(k, _)| NSString::from_str(k)).collect();
    let keys: Vec<&NSString> = keys.iter().map(|k| &**k).collect();
    let values: Vec<&AnyObject> = pairs.iter().map(|(_, v)| &***v as &AnyObject).collect();
    NSDictionary::from_slices(&keys, &values)
}

/// 'lpcm' and 'aac ' (Core Audio's kAudioFormatLinearPCM, kAudioFormatMPEG4AAC).
const LINEAR_PCM: u32 = u32::from_be_bytes(*b"lpcm");
const AAC: u32 = u32::from_be_bytes(*b"aac ");

impl Sound {
    fn open(path: &std::path::Path, kbps: u32) -> Result<Self, String> {
        let path = std::path::absolute(path).map_err(|e| format!("{}: {e}", path.display()))?;
        // SAFETY: AVFoundation calls on objects made here, from one thread
        unsafe {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            let asset = AVURLAsset::URLAssetWithURL_options(&url, None);
            #[allow(deprecated)]
            let tracks = asset.tracksWithMediaType(AVMediaTypeAudio.ok_or("no audio media type")?);
            let track = tracks
                .firstObject()
                .ok_or_else(|| format!("{} has no sound", path.display()))?;
            let reader = AVAssetReader::assetReaderWithAsset_error(&asset)
                .map_err(|e| format!("AVAssetReader: {}", e.localizedDescription()))?;
            let pcm = settings(&[("AVFormatIDKey", NSNumber::new_u32(LINEAR_PCM))]);
            let output = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
                &track,
                Some(&pcm),
            );
            output.setAlwaysCopiesSampleData(false);
            reader.addOutput(&output);
            if !reader.startReading() {
                return Err(format!(
                    "AVAssetReader could not read {}: {}",
                    path.display(),
                    reader
                        .error()
                        .map(|e| e.localizedDescription().to_string())
                        .unwrap_or_default()
                ));
            }
            // AAC at the mix's own rate, stereo, at the export's bitrate
            let aac = settings(&[
                ("AVFormatIDKey", NSNumber::new_u32(AAC)),
                ("AVSampleRateKey", NSNumber::new_f64(48_000.0)),
                ("AVNumberOfChannelsKey", NSNumber::new_u32(2)),
                (
                    "AVEncoderBitRateKey",
                    NSNumber::new_u32(kbps.saturating_mul(1000)),
                ),
            ]);
            let input = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
                AVMediaTypeAudio.ok_or("no audio media type")?,
                Some(&aac),
            );
            input.setExpectsMediaDataInRealTime(false);
            Ok(Self {
                reader,
                output,
                input,
                next: None,
                done: false,
            })
        }
    }

    /// Appends the sound that starts before `until` seconds, as far as the writer takes it now.
    fn feed(&mut self, until: f64) -> Result<(), String> {
        // SAFETY: AVFoundation calls on objects we own, from one thread
        unsafe {
            loop {
                if self.next.is_none() {
                    if self.done {
                        return Ok(());
                    }
                    match self.output.copyNextSampleBuffer() {
                        Some(b) => self.next = Some(b),
                        None => {
                            self.done = true;
                            // a sound shorter than the film ends early, or the writer would wait for more to interleave
                            self.input.markAsFinished();
                            if self.reader.status() == AVAssetReaderStatus::Failed {
                                return Err(format!(
                                    "AVAssetReader stopped reading the sound: {}",
                                    self.reader
                                        .error()
                                        .map(|e| e.localizedDescription().to_string())
                                        .unwrap_or_default()
                                ));
                            }
                            return Ok(());
                        }
                    }
                }
                let b = self.next.as_ref().unwrap();
                if b.presentation_time_stamp().seconds() >= until
                    || !self.input.isReadyForMoreMediaData()
                {
                    return Ok(());
                }
                if !self.input.appendSampleBuffer(b) {
                    return Err("AVAssetWriter could not append the sound".into());
                }
                self.next = None;
            }
        }
    }
}

impl Drop for Sound {
    fn drop(&mut self) {
        // SAFETY: cancelling our own reader
        unsafe { self.reader.cancelReading() };
    }
}

#[cfg(all(test, target_os = "macos"))]
pub(super) mod tests {
    use super::super::{Codec, Encoder, Prefer, Settings, open};

    #[test]
    fn metal_wakes_the_export_thread_without_polling() {
        let instance = wgpu::Instance::default();
        let (adapter, device, queue) =
            pollster::block_on(crate::gpu::device(&instance, None)).unwrap();
        if adapter.get_info().backend != wgpu::Backend::Metal {
            return;
        }
        let (marker, done) = super::completion_marker(&device).unwrap();
        let commands = device.create_command_encoder(&Default::default());
        queue.submit([commands.finish(), marker]);
        done.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
    }

    #[test]
    fn a_full_ring_needs_a_callback_and_a_failed_frame_reports_its_error() {
        use super::{Callbacks, RING, VTEncodeInfoFlags, on_encoded};
        use std::time::Duration;

        let callbacks = Box::new(Callbacks::default());
        let complete = |slot: usize, status| {
            // SAFETY: the callback state outlives this call. No sample for a dropped or failed frame.
            unsafe {
                on_encoded(
                    std::ptr::from_ref(&*callbacks).cast_mut().cast(),
                    slot as *mut _,
                    status,
                    VTEncodeInfoFlags::FrameDropped,
                    std::ptr::null_mut(),
                );
            }
        };
        callbacks.lock().unwrap().busy.fill(true);
        assert!(callbacks.free(Duration::ZERO).is_err());

        // The callback can beat the wait, including slot zero (a null frame refcon).
        complete(0, 0);
        assert_eq!(callbacks.free(Duration::ZERO).unwrap(), 0);
        callbacks.lock().unwrap().busy[0] = true;
        complete(RING - 1, -42);
        assert!(callbacks.free(Duration::ZERO).unwrap_err().contains("-42"));
        assert_eq!(callbacks.free(Duration::ZERO).unwrap(), RING - 1);
    }

    /// Each frame is brighter than its predecessor, so reuse or reordering shows up on decode.
    fn export(codec: Codec, fps: f64, frames: u64, path: &std::path::Path, prioritize_speed: bool) {
        let instance = wgpu::Instance::default();
        let (adapter, device, queue) =
            pollster::block_on(crate::gpu::device(&instance, None)).unwrap();
        let (w, h) = (256, 144);
        let frame = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: crate::gpu::WORK,
            usage: wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let mut s = Settings::new(path, w, h, fps);
        s.codec = codec;
        assert!(!s.prioritize_speed);
        s.prioritize_speed = prioritize_speed;
        let backend = open(&adapter, &device, &queue, &s, Prefer::Hardware).unwrap();
        let mut encoder = Encoder::new(&device, backend, &s);
        for n in 0..frames {
            // Monotone half-float greys from 0.125 upwards, opaque.
            let g = 0x3000u16 + n as u16 * 0x100;
            let pixels = vec![[g, g, g, 0x3c00]; (w * h) as usize];
            queue.write_texture(
                frame.as_image_copy(),
                bytemuck::cast_slice(&pixels),
                wgpu::TexelCopyBufferLayout {
                    bytes_per_row: Some(w * 8),
                    ..Default::default()
                },
                frame.size(),
            );
            encoder.frame(&device, &queue, &frame, n).unwrap();
            assert_eq!(encoder.times.len(), n as usize);
            assert_eq!(encoder.pending.as_ref().map(|p| p.n), Some(n));
        }
        // Exercise both the CLI's explicit drain for timing and finish alone on a single frame.
        if frames > 1 {
            encoder.drain(&device, &queue).unwrap();
            assert!(encoder.pending.is_none());
            assert_eq!(encoder.times.len(), frames as usize);
        }
        eprintln!(
            "{codec:?} IOSurface compute: {}",
            encoder.convert.compute.get().is_some()
        );
        assert_eq!(encoder.finish(&device, &queue).unwrap().0.frames, frames);
    }

    /// The file's timecode streams, as ffprobe reads them: (codec tag, timecode).
    pub(in crate::encode) fn timecodes(path: &std::path::Path) -> Vec<(String, String)> {
        let out = std::process::Command::new(
            std::env::var("FFPROBE").unwrap_or_else(|_| "ffprobe".into()),
        )
        .args(["-v", "error", "-of", "json", "-show_streams"])
        .arg(path)
        .output()
        .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        let json: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
        json["streams"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|s| s["codec_type"] == "data")
            .map(|s| {
                (
                    s["codec_tag_string"].as_str().unwrap_or_default().into(),
                    s["tags"]["timecode"].as_str().unwrap_or_default().into(),
                )
            })
            .collect()
    }

    #[test]
    fn an_export_carries_a_timecode_track_from_zero_drop_frame_at_ntsc_rates() {
        let dir = std::env::temp_dir().join(format!("moga-timecode-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (codec, ext, prioritize_speed) in [
            (Codec::H264, "mp4", false),
            (Codec::Hevc, "mp4", false),
            (Codec::Hevc, "mp4", true),
            (Codec::ProRes, "mov", false),
        ] {
            for (fps, want, frames) in [
                (29.97, "00:00:00;00", 10),
                (30.0, "00:00:00:00", 10),
                (30.0, "00:00:00:00", 1),
            ] {
                let path = dir.join(format!("{fps}-{frames}.{ext}"));
                export(codec, fps, frames, &path, prioritize_speed);
                assert_eq!(
                    timecodes(&path),
                    [("tmcd".to_string(), want.to_string())],
                    "{codec:?} at {fps}"
                );
                // Decode one luma value per frame. The longer films exceed the ring's capacity.
                let decode = std::process::Command::new("ffmpeg")
                    .args(["-v", "error", "-i"])
                    .arg(&path)
                    .args([
                        "-vf",
                        "scale=1:1",
                        "-pix_fmt",
                        "gray",
                        "-fps_mode",
                        "passthrough",
                        "-f",
                        "rawvideo",
                        "-",
                    ])
                    .output()
                    .unwrap();
                assert!(
                    decode.status.success() && decode.stderr.is_empty(),
                    "{}",
                    String::from_utf8_lossy(&decode.stderr)
                );
                assert_eq!(decode.stdout.len(), frames as usize);
                assert!(decode.stdout.windows(2).all(|pair| pair[0] < pair[1]));
            }
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
