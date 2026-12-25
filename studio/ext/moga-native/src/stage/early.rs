//! The preview's renderer made while the project is still on its way (#2788): a view one point wide (`moga/stage-early`)
//! that the window shows from the moment a project will open. NSH opens the window's device with its first GPU view, and
//! the preview's own is mounted only once `moga serve` has started and the project is read, which would leave the device
//! and the renderer's shaders to come after all that. The preview takes what was made here ([`take`]), finished or not.

use super::*;
use std::cell::RefCell;

/// The renderer being made, or made, until a stage takes it.
struct Kept {
    device: wgpu::Device,
    format: wgpu::TextureFormat,
    making: Making,
    /// the view that took it, woken once it is made
    taker: Arc<Mutex<Option<GpuWaker>>>,
}

thread_local! {
    /// The window's, on its render thread: NSH draws every view of a window there, and drops them there.
    static KEPT: RefCell<Option<Kept>> = const { RefCell::new(None) };
}

/// The renderer started ahead for `device` and `format`, if one was. `waker` is woken once it is made.
pub(super) fn take(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    waker: Option<GpuWaker>,
) -> Option<Making> {
    let kept = KEPT.take()?;
    // a view of another format, or a device made anew since: of no use to it, nor to any after it
    if kept.format != format || kept.device != *device {
        return None;
    }
    *kept.taker.lock().unwrap_or_else(|e| e.into_inner()) = waker;
    Some(kept.making)
}

/// The `moga/stage-early` renderer. It draws nothing.
#[derive(Default)]
pub struct Early {
    device: Option<(wgpu::Device, wgpu::Queue)>,
    /// a project is on its way (`coming`), and no renderer was started for it yet
    owed: bool,
}

impl GpuRenderer for Early {
    fn prepare(&mut self, cx: &GpuContext<'_>) {
        self.device = Some((cx.device().clone(), cx.queue().clone()));
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        if name == "coming" {
            self.owed = value.and_then(JsonValue::as_bool).unwrap_or(false);
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        clear(frame);
        let Some((device, queue)) = &self.device else {
            return;
        };
        if std::mem::take(&mut self.owed) {
            start(device, queue, frame.format());
        }
    }
}

impl Drop for Early {
    fn drop(&mut self) {
        KEPT.take();
    }
}

fn start(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat) {
    // one that no stage took (a project that opened on a sound) still waits for the next
    if KEPT.with_borrow(|k| {
        k.as_ref()
            .is_some_and(|k| k.format == format && k.device == *device)
    }) {
        return;
    }
    let taker = Arc::<Mutex<Option<GpuWaker>>>::default();
    let wakes = taker.clone();
    let making = Making::start(device.clone(), queue.clone(), format, move || {
        if let Some(waker) = &*wakes.lock().unwrap_or_else(|e| e.into_inner()) {
            waker.wake();
        }
    });
    KEPT.set(Some(Kept {
        device: device.clone(),
        format,
        making,
        taker,
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Bgra8Unorm;

    /// The preview gets the renderer started ahead for its device and format once, and is woken when it is made.
    #[test]
    fn a_stage_takes_the_renderer_started_ahead() {
        let (_, device, queue) =
            pollster::block_on(moga_gpu::gpu::device(&wgpu::Instance::default(), None)).unwrap();
        let waker = || GpuWaker::new(|| {});
        start(&device, &queue, FORMAT);
        // started once, however often a project is said to come
        start(&device, &queue, FORMAT);

        let (woken, wakes) = channel();
        let taker = GpuWaker::new(move || {
            let _ = woken.send(());
        });
        let mut making = take(&device, FORMAT, Some(taker)).expect("the one started");
        let made = match making.take() {
            Some(made) => made,
            None => {
                wakes.recv_timeout(Duration::from_secs(120)).unwrap();
                making.take().expect("made once it wakes its view")
            }
        };
        assert!(made.is_ok());
        assert!(take(&device, FORMAT, Some(waker())).is_none());

        start(&device, &queue, FORMAT);
        let other = wgpu::TextureFormat::Rgba8Unorm;
        assert!(take(&device, other, Some(waker())).is_none());

        // the window closes with one that no stage took
        start(&device, &queue, FORMAT);
        drop(Early::default());
        assert!(take(&device, FORMAT, Some(waker())).is_none());
    }
}
