use super::*;
use nsh_gpu::GpuFrameParts;
use std::sync::Mutex;

struct HeldWrite {
    started: Sender<()>,
    release: Mutex<Receiver<()>>,
    finished: Sender<bool>,
}

impl Store for HeldWrite {
    fn get(&self, _: &str) -> Option<Vec<u8>> {
        None
    }
    fn put(&self, _: &str, bytes: &[u8]) -> bool {
        self.started.send(()).unwrap();
        let ok = !bytes.is_empty()
            && self
                .release
                .lock()
                .unwrap()
                .recv_timeout(Duration::from_secs(5))
                .is_ok();
        self.finished.send(ok).unwrap();
        ok
    }
}

#[test]
fn a_drawn_stage_releases_pages_while_its_accepted_write_finishes() {
    let _account = give_back::account();
    let (_, device, queue) = pollster::block_on(moga_gpu::gpu::device(None)).unwrap();
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d {
            width: 64,
            height: 64,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        texture_binding_view_dimension: None,
        view_formats: &[],
    });
    let view = target.create_view(&Default::default());
    let surface = || {
        let mut core = nsh_core::Core::new(nsh_core::ApproxTextEngine, Default::default());
        let mut registry = nsh_core::prelude::Registry::new();
        register(&mut registry);
        core.set_components(registry);
        core
    };
    let first = surface();
    let last = surface();
    let draw = || {
        let mut stage = Stage::new();
        stage.prepare(&GpuContext::new(&device, &queue));
        let mut session = Session::new(false);
        session.comp=format::compile(r##"export default <Composition id="film" width={64} height={64} fps={30} duration={2}><Rect id="r" w={24} h={24} fill="red"/></Composition>;"##).comp;
        let handed = std::rc::Rc::downgrade(&session.handed);
        stage.shown = Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: 30, den: 1 },
            tracks: false,
        });
        let (started, pending) = channel();
        let (release, gate) = channel();
        let (finished, result) = channel();
        let store = Arc::new(HeldWrite {
            started,
            release: Mutex::new(gate),
            finished,
        });
        let weak = Arc::downgrade(&store);
        let held = stage.shelf.clone();
        let mut shelf = open(&held);
        let cache = shelf
            .frames
            .insert(FrameCache::new(moga_gpu::memory::Ledger::shared()));
        stage.disk.attach(cache, || store, "first");
        drop(shelf);
        stage.stamp = "first".into();
        stage.edited();
        // drawn again as its waker has it, once the reader said the store does not hold the frame
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            let mut encoder = device.create_command_encoder(&Default::default());
            let mut events = vec![];
            stage.render(&mut GpuFrame::new(GpuFrameParts::new(
                &device,
                &queue,
                &view,
                format,
                (64, 64),
                1.,
                Duration::ZERO,
                &mut encoder,
                &mut events,
            )));
            queue.submit([encoder.finish()]);
            if pending.recv_timeout(Duration::from_millis(20)).is_ok() {
                break;
            }
            assert!(Instant::now() < until, "never written");
        }
        assert_eq!(handed.strong_count(), 2);
        (stage, handed, release, result, weak)
    };
    let (mut stage, handed, release, result, weak) = draw();
    let (other, pages, resume, finished, store) = draw();
    stage.set_prop("load", None);
    assert!(handed.upgrade().is_none() && open(&stage.shelf).frames.is_none());
    drop(stage);
    drop(first);
    drop(other);
    assert!(pages.upgrade().is_none());

    // Neither a replacement view nor a new surface may start a pair while either drains.
    let rebuild = || {
        let next = Stage::new();
        let held = next.shelf.clone();
        let mut shelf = open(&held);
        let cache = shelf
            .frames
            .insert(FrameCache::new(moga_gpu::memory::Ledger::shared()));
        next.disk
            .attach(cache, || panic!("overlapping worker pair"), "next");
        next
    };
    let mut seed = 2365u32;
    for _ in 0..96 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let mut next = rebuild();
        if seed >> 31 == 1 {
            next.set_prop("load", None);
        }
    }
    release.send(()).unwrap();
    assert!(result.recv_timeout(Duration::from_secs(2)).unwrap());
    let stage = rebuild();
    resume.send(()).unwrap();
    assert!(finished.recv_timeout(Duration::from_secs(2)).unwrap());
    let deadline = Instant::now() + Duration::from_secs(2);
    let held = stage.shelf.clone();
    let mut shelf = open(&held);
    let cache = shelf
        .frames
        .insert(FrameCache::new(moga_gpu::memory::Ledger::shared()));
    let mut resumed = false;
    while !resumed {
        stage.disk.attach(
            cache,
            || {
                resumed = true;
                baked_store("http://127.0.0.1:1")
            },
            "next",
        );
        assert!(Instant::now() < deadline);
        std::thread::yield_now();
    }
    assert!(weak.upgrade().is_none() && store.upgrade().is_none());
    drop(shelf);
    drop(held);
    let account = Arc::downgrade(&stage.disk);
    drop(stage);
    assert!(account.upgrade().is_some());
    drop(last);
    assert!(account.upgrade().is_none());
}

/// Nothing keeps the device past the stage: NSH lets go of its own once no view is left, and what the device keeps for
/// itself (#2936: on Direct3D 12 the memory of every frame's commands) goes only with the last hold on it.
#[test]
fn a_stage_that_went_holds_no_device() {
    let _account = give_back::account();
    let mut rig = give_back::Rig::new(64, 1);
    let held = Arc::new(());
    let gone = Arc::downgrade(&held);
    rig.device
        .set_device_lost_callback(move |_, _| drop(held.clone()));
    rig.draw();
    assert!(gone.upgrade().is_some());
    drop(rig);
    let deadline = Instant::now() + Duration::from_secs(10);
    while gone.upgrade().is_some() {
        assert!(Instant::now() < deadline, "the device is still held");
        std::thread::sleep(Duration::from_millis(5));
    }
}
