//! The camera on Windows: Media Foundation's video capture source, read by a source reader that converts its frames
//! to 32-bit RGB (BGRA in memory), each copied up to the view's texture. The source, the reader and the read loop live
//! on a thread of their own (a COM apartment of their own), which ends when the capture is dropped.
//!
//! A camera's id is its symbolic link, as Media Foundation names it. The list is said at each start (Windows has no
//! notification here as macOS has; a camera plugged in shows in the list the next time the camera starts).

use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

use windows::{
    Win32::{
        Foundation::E_ACCESSDENIED,
        Media::MediaFoundation::{
            IMF2DBuffer, IMFActivate, IMFAttributes, IMFMediaSource, IMFMediaType, IMFSample,
            IMFSourceReader, MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME,
            MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID,
            MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, MF_MT_FRAME_SIZE,
            MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING,
            MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED,
            MF_SOURCE_READERF_ENDOFSTREAM, MF_SOURCE_READERF_ERROR, MF_VERSION, MFCreateAttributes,
            MFCreateMediaType, MFCreateSourceReaderFromMediaSource, MFEnumDeviceSources,
            MFMediaType_Video, MFSTARTUP_FULL, MFStartup, MFVideoFormat_RGB32,
        },
        System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoTaskMemFree},
    },
    core::GUID,
};

use super::{Device, Picture, Slot};

/// Never made on Windows: its frames are copied up ([`Picture::Pixels`]).
pub(crate) enum Shared {}

impl Shared {
    pub(crate) fn size(&self) -> (u32, u32) {
        match *self {}
    }

    pub(crate) fn texture(
        &self,
        _device: &nsh_gpu::wgpu::Device,
    ) -> Option<nsh_gpu::wgpu::Texture> {
        match *self {}
    }
}

/// The camera running: its thread stops reading, and lets the camera go, when this is dropped.
pub(crate) struct Capture {
    stop: Arc<AtomicBool>,
}

impl Capture {
    pub(crate) fn start(device: Option<String>, slot: Arc<Slot>) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = stop.clone();
        std::thread::spawn(move || {
            // SAFETY: COM and Media Foundation are started on this thread before any call, and every object made
            // below stays on it
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                if MFStartup(MF_VERSION, MFSTARTUP_FULL).is_err() {
                    return slot.fail("Error");
                }
                if let Err(name) = run(device, &slot, &stopped) {
                    slot.fail(name);
                }
            }
        });
        Capture { stop }
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        // the read loop sees it at its next frame (a frame's time at most) and lets the camera go
        self.stop.store(true, Ordering::Release);
    }
}

/// The video capture sources there are.
unsafe fn sources() -> windows::core::Result<Vec<IMFActivate>> {
    unsafe {
        let mut attributes: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attributes, 1)?;
        let attributes = attributes.expect("made above");
        attributes.SetGUID(
            &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,
            &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID,
        )?;
        let (mut list, mut count) = (std::ptr::null_mut::<Option<IMFActivate>>(), 0u32);
        MFEnumDeviceSources(&attributes, &mut list, &mut count)?;
        let mut out = vec![];
        if !list.is_null() {
            for i in 0..count as usize {
                if let Some(a) = (*list.add(i)).take() {
                    out.push(a);
                }
            }
            CoTaskMemFree(Some(list as *const _));
        }
        Ok(out)
    }
}

unsafe fn text(a: &IMFActivate, key: &GUID) -> String {
    unsafe {
        let Ok(n) = a.GetStringLength(key) else {
            return String::new();
        };
        let mut buf = vec![0u16; n as usize + 1];
        if a.GetString(key, &mut buf, None).is_err() {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..n as usize])
    }
}

unsafe fn run(asked: Option<String>, slot: &Slot, stop: &AtomicBool) -> Result<(), &'static str> {
    unsafe {
        let sources = sources().map_err(|_| "Error")?;
        let named: Vec<(String, IMFActivate)> = sources
            .into_iter()
            .map(|a| {
                (
                    text(&a, &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK),
                    a,
                )
            })
            .collect();
        let devices: Vec<Device> = named
            .iter()
            .map(|(id, a)| Device {
                id: id.clone(),
                label: text(a, &MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME),
            })
            .collect();
        slot.list(&devices);
        let (id, activate) = match &asked {
            Some(want) => named.iter().find(|(id, _)| id == want),
            None => named.first(),
        }
        .ok_or("NotFoundError")?;
        // Windows' privacy settings (Camera › let desktop apps use it) refuse here
        let source: IMFMediaSource = activate.ActivateObject().map_err(|e| {
            if e.code() == E_ACCESSDENIED {
                "NotAllowedError"
            } else {
                "Error"
            }
        })?;
        let result = read(&source, id, slot, stop);
        let _ = source.Shutdown();
        result
    }
}

fn size(t: &IMFMediaType) -> Option<(u32, u32)> {
    // SAFETY: a media type's attribute read
    let v = unsafe { t.GetUINT64(&MF_MT_FRAME_SIZE) }.ok()?;
    Some(((v >> 32) as u32, v as u32))
}

unsafe fn read(
    source: &IMFMediaSource,
    id: &str,
    slot: &Slot,
    stop: &AtomicBool,
) -> Result<(), &'static str> {
    const STREAM: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
    unsafe {
        let mut attributes: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attributes, 1).map_err(|_| "Error")?;
        let attributes = attributes.expect("made above");
        // the reader's own converter, from whatever the camera gives (NV12, YUY2, MJPG) to RGB32
        attributes
            .SetUINT32(&MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, 1)
            .map_err(|_| "Error")?;
        let reader: IMFSourceReader =
            MFCreateSourceReaderFromMediaSource(source, &attributes).map_err(|_| "Error")?;
        let t = MFCreateMediaType().map_err(|_| "Error")?;
        t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
            .map_err(|_| "Error")?;
        t.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32)
            .map_err(|_| "Error")?;
        reader
            .SetCurrentMediaType(STREAM, None, &t)
            .map_err(|_| "Error")?;
        let mut shape = reader
            .GetCurrentMediaType(STREAM)
            .ok()
            .as_ref()
            .and_then(size)
            .ok_or("Error")?;
        slot.opened(id.to_owned());
        while !stop.load(Ordering::Acquire) {
            let (mut flags, mut sample) = (0u32, None::<IMFSample>);
            if reader
                .ReadSample(STREAM, 0, None, Some(&mut flags), None, Some(&mut sample))
                .is_err()
                || flags & (MF_SOURCE_READERF_ERROR.0 | MF_SOURCE_READERF_ENDOFSTREAM.0) as u32 != 0
            {
                // unplugged, or taken by another app
                return Err("EndedError");
            }
            if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0
                && let Some(s) = reader
                    .GetCurrentMediaType(STREAM)
                    .ok()
                    .as_ref()
                    .and_then(size)
            {
                shape = s;
            }
            let Some(sample) = sample else { continue };
            if let Some(bgra) = pixels(&sample, shape) {
                slot.put(Picture::Pixels {
                    width: shape.0,
                    height: shape.1,
                    bgra,
                });
            }
        }
        Ok(())
    }
}

/// The sample's frame as BGRA rows, top first, opaque.
unsafe fn pixels(sample: &IMFSample, (w, h): (u32, u32)) -> Option<Vec<u8>> {
    let (w, h) = (w as usize, h as usize);
    let mut out = vec![0u8; w * h * 4];
    unsafe {
        let buf = sample.ConvertToContiguousBuffer().ok()?;
        // a 2D buffer says where its top row is and its pitch (negative: stored bottom up)
        if let Ok(b2) = windows::core::Interface::cast::<IMF2DBuffer>(&buf) {
            let (mut scan0, mut pitch) = (std::ptr::null_mut(), 0i32);
            b2.Lock2D(&mut scan0, &mut pitch).ok()?;
            for y in 0..h {
                let row =
                    std::slice::from_raw_parts(scan0.offset(y as isize * pitch as isize), w * 4);
                out[y * w * 4..(y + 1) * w * 4].copy_from_slice(row);
            }
            let _ = b2.Unlock2D();
        } else {
            let (mut ptr, mut len) = (std::ptr::null_mut(), 0u32);
            buf.Lock(&mut ptr, None, Some(&mut len)).ok()?;
            let n = out.len().min(len as usize);
            out[..n].copy_from_slice(std::slice::from_raw_parts(ptr, n));
            let _ = buf.Unlock();
        }
    }
    // RGB32 leaves alpha undefined: the picture is opaque
    for px in out.as_chunks_mut::<4>().0 {
        px[3] = 255;
    }
    Some(out)
}
