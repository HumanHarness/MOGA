//! VideoToolbox's hardware encoder (H.264, HEVC) into an MP4 written by AVAssetWriter, on macOS and iOS.
//!
//! The engine draws each frame's NV12 planes straight into an IOSurface-backed `CVPixelBuffer` (crate::apple_surface),
//! which goes to `VTCompressionSessionEncodeFrame` as it is: the frame never reaches the CPU. Encoded samples come back
//! on VideoToolbox's thread and are appended to the file on ours, in decode order, as AVAssetWriter wants them.
//!
//! The film's sound, mixed beforehand, is read by an AVAssetReader as PCM and encoded to AAC by the writer, interleaved
//! with the picture: sound up to a second past each frame goes in before it, as the writer interleaves tracks by time.

use std::collections::VecDeque;
use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_av_foundation::{
    AVAssetReader, AVAssetReaderStatus, AVAssetReaderTrackOutput, AVAssetWriter,
    AVAssetWriterInput, AVAssetWriterStatus, AVFileTypeMPEG4, AVMediaTypeAudio, AVMediaTypeVideo,
    AVURLAsset,
};
use objc2_core_foundation::{CFBoolean, CFDictionary, CFNumber, CFRetained, CFString, CFType};
use objc2_core_media::{
    CMSampleBuffer, CMTime, kCMTimeInvalid, kCMTimeZero, kCMVideoCodecType_H264,
    kCMVideoCodecType_HEVC,
};
use objc2_core_video::{
    CVAttachmentMode, CVPixelBuffer, kCVImageBufferColorPrimaries_ITU_R_709_2,
    kCVImageBufferColorPrimariesKey, kCVImageBufferTransferFunction_ITU_R_709_2,
    kCVImageBufferTransferFunctionKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2,
    kCVImageBufferYCbCrMatrixKey, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};
use objc2_video_toolbox::{
    VTCompressionSession, VTEncodeInfoFlags, VTSessionSetProperty,
    kVTCompressionPropertyKey_AllowFrameReordering, kVTCompressionPropertyKey_AverageBitRate,
    kVTCompressionPropertyKey_ColorPrimaries, kVTCompressionPropertyKey_ExpectedFrameRate,
    kVTCompressionPropertyKey_MaxKeyFrameInterval,
    kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, kVTCompressionPropertyKey_ProfileLevel,
    kVTCompressionPropertyKey_Quality, kVTCompressionPropertyKey_RealTime,
    kVTCompressionPropertyKey_TransferFunction, kVTCompressionPropertyKey_YCbCrMatrix,
    kVTProfileLevel_H264_High_AutoLevel, kVTProfileLevel_HEVC_Main_AutoLevel,
    kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder,
};

use super::{Backend, Codec, Planes, Rate, Settings, Summary};
use crate::apple_surface;

/// VideoToolbox's `Quality` (0 to 1) for an x264 CRF, so `render`'s final (CRF 18) and draft (26) ask the hardware
/// encoder for about the same fidelity. Measured on an M2 Pro on engine/fixture/source/film.tsx against today's export
/// step (libx264 veryfast): CRF 18 is 48.1 dB, Quality 0.7 48.0 dB; CRF 26 is 45.0 dB at 188 kbps, Quality 0.6 45.9 dB at 271 kbps (0.5 drops to 40.3 dB: the scale is coarse there,
/// so draft spends more bits rather than lose 5 dB) (see
/// docs/decisions/gpu-engine.md, Export). Clamped to what the encoder takes.
pub fn quality_for_crf(crf: f32) -> f32 {
    // linear between the two measured points, final and draft
    const FINAL: (f32, f32) = (18.0, 0.7);
    const DRAFT: (f32, f32) = (26.0, 0.6);
    let q = FINAL.1 + (crf - FINAL.0) * (DRAFT.1 - FINAL.1) / (DRAFT.0 - FINAL.0);
    q.clamp(0.0, 1.0)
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

pub struct VideoToolbox {
    s: Settings,
    session: CFRetained<VTCompressionSession>,
    /// boxed so its address, VideoToolbox's refcon, stays put
    encoded: Box<Mutex<Encoded>>,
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
    // SAFETY: refcon is the boxed Mutex<Encoded>, which outlives the session (finish and drop invalidate it first)
    let encoded = unsafe { &*(refcon as *const Mutex<Encoded>) };
    let Ok(mut e) = encoded.lock() else { return };
    // the frame's refcon is its ring index
    if let Some(b) = e.busy.get_mut(frame as usize) {
        *b = false;
    }
    if status != 0 {
        e.error.get_or_insert(format!(
            "VideoToolbox could not encode a frame (OSStatus {status})"
        ));
        return;
    }
    if let Some(sample) = NonNull::new(sample) {
        // SAFETY: a valid sample buffer, retained for as long as we keep it
        e.samples.push_back(unsafe { CFRetained::retain(sample) });
    }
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
    pub fn open(device: &wgpu::Device, s: &Settings) -> Result<Self, String> {
        let encoded = Box::new(Mutex::new(Encoded::default()));
        let codec = match s.codec {
            Codec::H264 => kCMVideoCodecType_H264,
            Codec::Hevc => kCMVideoCodecType_HEVC,
        };
        // SAFETY: Core Foundation and VideoToolbox statics are immutable; every pointer handed over is valid for the call
        let session = unsafe {
            let spec = CFDictionary::<CFString, CFType>::from_slices(
                &[kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder],
                &[CFBoolean::new(true).as_ref()],
            );
            let attrs = apple_surface::shareable_attributes(
                kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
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
                &*encoded as *const Mutex<Encoded> as *mut c_void,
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
                kVTCompressionPropertyKey_ProfileLevel,
                match s.codec {
                    Codec::H264 => kVTProfileLevel_H264_High_AutoLevel,
                    Codec::Hevc => kVTProfileLevel_HEVC_Main_AutoLevel,
                },
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_AllowFrameReordering,
                CFBoolean::new(true),
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_ExpectedFrameRate,
                &CFNumber::new_f64(s.fps),
            )?;
            let g = ((s.fps * s.keyframe).round() as i64).max(1);
            set(
                &session,
                kVTCompressionPropertyKey_MaxKeyFrameInterval,
                &CFNumber::new_i64(g),
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration,
                &CFNumber::new_f64(s.keyframe),
            )?;
            match s.rate {
                Rate::Crf(c) => set(
                    &session,
                    kVTCompressionPropertyKey_Quality,
                    &CFNumber::new_f32(quality_for_crf(c)),
                )?,
                Rate::Quality(q) => set(
                    &session,
                    kVTCompressionPropertyKey_Quality,
                    &CFNumber::new_f32(q),
                )?,
                Rate::Bitrate(k) => set(
                    &session,
                    kVTCompressionPropertyKey_AverageBitRate,
                    &CFNumber::new_i64(k as i64 * 1000),
                )?,
            }
            set(
                &session,
                kVTCompressionPropertyKey_ColorPrimaries,
                kCVImageBufferColorPrimaries_ITU_R_709_2,
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_TransferFunction,
                kCVImageBufferTransferFunction_ITU_R_709_2,
            )?;
            set(
                &session,
                kVTCompressionPropertyKey_YCbCrMatrix,
                kCVImageBufferYCbCrMatrix_ITU_R_709_2,
            )?;
        }

        let ring = (0..RING)
            .map(|_| {
                let (pb, textures) = apple_surface::pixel_buffer_for(
                    device,
                    s.width as usize,
                    s.height as usize,
                    kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                )
                .ok_or("no IOSurface-backed pixel buffer on this device (is wgpu on Metal?)")?;
                // SAFETY: the keys and values are Core Video's own constants
                unsafe {
                    for (k, v) in [
                        (
                            kCVImageBufferColorPrimariesKey,
                            kCVImageBufferColorPrimaries_ITU_R_709_2,
                        ),
                        (
                            kCVImageBufferTransferFunctionKey,
                            kCVImageBufferTransferFunction_ITU_R_709_2,
                        ),
                        (
                            kCVImageBufferYCbCrMatrixKey,
                            kCVImageBufferYCbCrMatrix_ITU_R_709_2,
                        ),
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
        // SAFETY: a file URL and AVFoundation's own file type constant
        let writer = unsafe {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            AVAssetWriter::assetWriterWithURL_fileType_error(
                &url,
                AVFileTypeMPEG4.ok_or("no MPEG-4")?,
            )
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
            sound: s.sound.as_deref().map(Sound::open).transpose()?,
            rate: crate::time::Rate::from_f64(s.fps),
            frames: 0,
        })
    }

    /// Appends what the encoder has finished to the file, starting the file at the first sample (whose format the
    /// writer passes through).
    fn drain(&mut self) -> Result<(), String> {
        loop {
            let sample = {
                let mut e = self.encoded.lock().map_err(|_| "encoder state poisoned")?;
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
                Codec::Hevc => "HEVC",
            }
        )
    }

    fn planes(&mut self) -> Result<Planes, String> {
        // a buffer the encoder has finished with
        let since = Instant::now();
        let i = loop {
            let free = {
                let e = self.encoded.lock().map_err(|_| "encoder state poisoned")?;
                e.busy.iter().position(|b| !b)
            };
            if let Some(i) = free {
                break i;
            }
            self.drain()?;
            if since.elapsed() > Duration::from_secs(10) {
                return Err("VideoToolbox kept every pixel buffer for 10 s".into());
            }
            std::thread::sleep(Duration::from_micros(500));
        };
        self.lent = Some(i);
        let t = &self.ring[i].1;
        Ok(Planes {
            y: t[0].create_view(&Default::default()),
            uv: t[1].create_view(&Default::default()),
        })
    }

    fn submit(&mut self, n: u64) -> Result<(), String> {
        let i = self.lent.take().ok_or("submit without planes")?;
        let pb = &self.ring[i].0;
        self.encoded
            .lock()
            .map_err(|_| "encoder state poisoned")?
            .busy[i] = true;
        // SAFETY: the GPU finished writing the buffer (Encoder::frame waited); VideoToolbox retains it while encoding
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
            self.encoded
                .lock()
                .map_err(|_| "encoder state poisoned")?
                .busy[i] = false;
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
    fn open(path: &std::path::Path) -> Result<Self, String> {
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
            // AAC at the mix's own rate, stereo, 192 kbps: what `render` writes today (ops/sound-mix.ts)
            let aac = settings(&[
                ("AVFormatIDKey", NSNumber::new_u32(AAC)),
                ("AVSampleRateKey", NSNumber::new_f64(48_000.0)),
                ("AVNumberOfChannelsKey", NSNumber::new_u32(2)),
                ("AVEncoderBitRateKey", NSNumber::new_u32(192_000)),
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
