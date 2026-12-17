//! The camera on macOS: an `AVCaptureSession` from the camera to an `AVCaptureVideoDataOutput` that hands each frame,
//! an IOSurface-backed BGRA pixel buffer, to the view's [`Slot`] as it is. The view samples that buffer where it is
//! (moga-gpu's `apple_surface`), so no frame is copied on its way to the screen.
//!
//! Opening a camera blocks (the permission prompt, `startRunning`), so it is done on a thread of its own, and stopping
//! too. The cameras are listed again when one is plugged in or out; the one shown being unplugged, or the session
//! failing, ends it (`EndedError`).

use std::{
    ptr::NonNull,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use block2::RcBlock;
use dispatch2::{DispatchQueue, DispatchQueueAttr, DispatchRetained};
use objc2::{
    AllocAnyThread, DefinedClass, define_class, msg_send,
    rc::Retained,
    runtime::{AnyObject, Bool, NSObjectProtocol, ProtocolObject},
};
use objc2_av_foundation::{
    AVAuthorizationStatus, AVCaptureConnection, AVCaptureDevice, AVCaptureDeviceInput,
    AVCaptureDeviceWasConnectedNotification, AVCaptureDeviceWasDisconnectedNotification,
    AVCaptureOutput, AVCaptureSession, AVCaptureSessionRuntimeErrorNotification,
    AVCaptureVideoDataOutput, AVCaptureVideoDataOutputSampleBufferDelegate, AVMediaTypeVideo,
};
use objc2_core_foundation::{CFDictionary, CFNumber, CFRetained, CFString, CFType};
use objc2_core_media::CMSampleBuffer;
use objc2_core_video::{
    CVPixelBuffer, CVPixelBufferGetHeight, CVPixelBufferGetWidth,
    kCVPixelBufferIOSurfacePropertiesKey, kCVPixelBufferPixelFormatTypeKey,
    kCVPixelFormatType_32BGRA,
};
use objc2_foundation::{NSDictionary, NSNotification, NSNotificationCenter, NSObject, NSString};

use super::{Device, Picture, Slot};

/// AVFoundation's "this app may not use the camera" (`AVErrorApplicationIsNotAuthorizedToUseDevice`).
const NOT_AUTHORIZED: isize = -11852;

/// A camera frame the view samples where it is.
pub(crate) struct Shared(CFRetained<CVPixelBuffer>);

// SAFETY: a CVPixelBuffer is reference counted with atomic retains and releases, and its pixels are only read (by the
// GPU) once the camera has written them; it moves between the capture queue and the render thread, never shared.
unsafe impl Send for Shared {}

impl Shared {
    pub(crate) fn size(&self) -> (u32, u32) {
        (
            CVPixelBufferGetWidth(&self.0) as u32,
            CVPixelBufferGetHeight(&self.0) as u32,
        )
    }

    pub(crate) fn texture(&self, device: &nsh_gpu::wgpu::Device) -> Option<nsh_gpu::wgpu::Texture> {
        moga_gpu::apple_surface::texture_from_pixel_buffer(device, &self.0, 0)
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and `Sink` does not implement `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "MOGACameraSink"]
    #[ivars = Arc<Slot>]
    struct Sink;

    unsafe impl NSObjectProtocol for Sink {}

    unsafe impl AVCaptureVideoDataOutputSampleBufferDelegate for Sink {
        #[unsafe(method(captureOutput:didOutputSampleBuffer:fromConnection:))]
        fn did_output(&self, _output: &AVCaptureOutput, sample: &CMSampleBuffer, _connection: &AVCaptureConnection) {
            // SAFETY: the sample buffer is valid for the call; its image buffer is retained for as long as it is kept
            if let Some(pixels) = unsafe { sample.image_buffer() } {
                self.ivars().put(Picture::Shared(Shared(pixels)));
            }
        }
    }
);

impl Sink {
    fn new(slot: Arc<Slot>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(slot);
        // SAFETY: NSObject's init
        unsafe { msg_send![super(this), init] }
    }
}

/// A running session and what feeds and watches it.
struct Session {
    session: Retained<AVCaptureSession>,
    observers: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>>,
    _sink: Retained<Sink>,
    _queue: DispatchRetained<DispatchQueue>,
}

// SAFETY: AVCaptureSession is used from any thread (Apple runs it off the main thread, `startRunning` blocks); the
// observers are only removed, and the sink and queue only kept alive.
unsafe impl Send for Session {}

impl Session {
    fn stop(self) {
        let center = NSNotificationCenter::defaultCenter();
        for o in &self.observers {
            // SAFETY: each observer was added to this center
            unsafe { center.removeObserver(o.as_ref()) };
        }
        // SAFETY: the session is running or stopped; stopping twice does nothing
        unsafe { self.session.stopRunning() };
    }
}

/// The camera running: it stops when dropped.
pub(crate) struct Capture {
    session: Arc<Mutex<Option<Session>>>,
    stopped: Arc<AtomicBool>,
}

impl Capture {
    pub(crate) fn start(device: Option<String>, slot: Arc<Slot>) -> Self {
        let session = Arc::new(Mutex::new(None));
        let stopped = Arc::new(AtomicBool::new(false));
        let (into, stop) = (session.clone(), stopped.clone());
        std::thread::spawn(move || {
            let opened = match open(device, &slot) {
                Ok(s) => s,
                Err(name) => return slot.fail(name),
            };
            let mut into = into.lock().unwrap_or_else(|e| e.into_inner());
            if stop.load(Ordering::Acquire) {
                drop(into);
                opened.stop();
            } else {
                *into = Some(opened);
            }
        });
        Capture { session, stopped }
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Release);
        if let Some(s) = self
            .session
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            // stopRunning blocks until the camera is off: not on the render thread
            std::thread::spawn(move || s.stop());
        }
    }
}

fn video() -> &'static NSString {
    // SAFETY: an immutable AVFoundation constant, always present on macOS 10.7 and later
    unsafe { AVMediaTypeVideo }.expect("AVMediaTypeVideo")
}

#[allow(deprecated)] // devicesWithMediaType: every camera, external and Continuity ones too, with no list of types
fn devices() -> Vec<Device> {
    // SAFETY: plain AVFoundation queries
    unsafe { AVCaptureDevice::devicesWithMediaType(video()) }
        .iter()
        .map(|d| Device {
            id: unsafe { d.uniqueID() }.to_string(),
            label: unsafe { d.localizedName() }.to_string(),
        })
        .collect()
}

/// Whether the person lets MOGA use the camera, asking them the first time.
fn allowed() -> bool {
    // SAFETY: plain AVFoundation calls; the block outlives the request (AVFoundation copies it)
    unsafe {
        match AVCaptureDevice::authorizationStatusForMediaType(video()) {
            AVAuthorizationStatus::Authorized => true,
            AVAuthorizationStatus::NotDetermined => {
                let (tx, rx) = std::sync::mpsc::channel();
                let answer = RcBlock::new(move |granted: Bool| {
                    let _ = tx.send(granted.as_bool());
                });
                AVCaptureDevice::requestAccessForMediaType_completionHandler(video(), &answer);
                rx.recv().unwrap_or(false)
            }
            _ => false,
        }
    }
}

/// The output's settings: BGRA frames in IOSurfaces, so the GPU can sample them where they are.
fn bgra_settings() -> CFRetained<CFDictionary<CFString, CFType>> {
    let none = CFDictionary::<CFString, CFType>::empty();
    let format = CFNumber::new_i64(kCVPixelFormatType_32BGRA as i64);
    // SAFETY: Core Video's keys are immutable statics
    let keys: [&CFString; 2] = unsafe {
        [
            kCVPixelBufferPixelFormatTypeKey,
            kCVPixelBufferIOSurfacePropertiesKey,
        ]
    };
    CFDictionary::from_slices(&keys, &[format.as_ref(), none.as_ref()])
}

fn open(asked: Option<String>, slot: &Arc<Slot>) -> Result<Session, &'static str> {
    if !allowed() {
        return Err("NotAllowedError");
    }
    slot.list(&devices());
    // SAFETY: the AVFoundation calls below follow its documented use: a session configured, then started, off the
    // main thread; the sink outlives the session (kept in `Session`)
    unsafe {
        let device = match &asked {
            Some(id) => AVCaptureDevice::deviceWithUniqueID(&NSString::from_str(id)),
            None => AVCaptureDevice::defaultDeviceWithMediaType(video()),
        }
        .ok_or("NotFoundError")?;
        let input = AVCaptureDeviceInput::deviceInputWithDevice_error(&device).map_err(|e| {
            if e.code() == NOT_AUTHORIZED {
                "NotAllowedError"
            } else {
                "Error"
            }
        })?;
        let session = AVCaptureSession::new();
        if !session.canAddInput(&input) {
            return Err("Error");
        }
        session.addInput(&input);
        let output = AVCaptureVideoDataOutput::new();
        let settings = bgra_settings();
        // SAFETY: a CFDictionary of CFString keys is toll-free bridged to an NSDictionary of NSString keys
        let settings =
            &*(CFRetained::as_ptr(&settings).as_ptr() as *const NSDictionary<NSString, AnyObject>);
        output.setVideoSettings(Some(settings));
        output.setAlwaysDiscardsLateVideoFrames(true);
        let sink = Sink::new(slot.clone());
        let queue = DispatchQueue::new("app.moga.camera", DispatchQueueAttr::SERIAL);
        output.setSampleBufferDelegate_queue(Some(ProtocolObject::from_ref(&*sink)), Some(&queue));
        if !session.canAddOutput(&output) {
            return Err("Error");
        }
        session.addOutput(&output);
        slot.opened(device.uniqueID().to_string());

        let center = NSNotificationCenter::defaultCenter();
        let id = device.uniqueID().to_string();
        let mut observers = vec![];
        let watch = |name: &NSString,
                     object: Option<&AnyObject>,
                     f: RcBlock<dyn Fn(NonNull<NSNotification>)>| {
            center.addObserverForName_object_queue_usingBlock(Some(name), object, None, &f)
        };
        // a camera plugged in or out: the list again; the one shown unplugged: it ended
        let s = slot.clone();
        observers.push(watch(
            AVCaptureDeviceWasConnectedNotification,
            None,
            RcBlock::new(move |_| s.list(&devices())),
        ));
        let s = slot.clone();
        observers.push(watch(
            AVCaptureDeviceWasDisconnectedNotification,
            None,
            RcBlock::new(move |n: NonNull<NSNotification>| {
                s.list(&devices());
                let gone = n
                    .as_ref()
                    .object()
                    .and_then(|o| o.downcast::<AVCaptureDevice>().ok());
                if gone.is_some_and(|d| d.uniqueID().to_string() == id) {
                    s.fail("EndedError");
                }
            }),
        ));
        let s = slot.clone();
        observers.push(watch(
            AVCaptureSessionRuntimeErrorNotification,
            Some(&session),
            RcBlock::new(move |_| s.fail("EndedError")),
        ));
        session.startRunning();
        Ok(Session {
            session,
            observers,
            _sink: sink,
            _queue: queue,
        })
    }
}
