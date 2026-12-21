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
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(moga_gpu::gpu::device(&instance, None)).unwrap();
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
    let mut stage = Stage::new();
    stage.prepare(&GpuContext::new(&device, &queue));
    let mut session = Session::new(false);
    session.comp=format::compile(r##"export default <Composition id="film" width={64} height={64} fps={30} duration={2}><Rect id="r" w={24} h={24} fill="red"/></Composition>;"##).comp;
    let handed = std::rc::Rc::downgrade(&session.handed);
    stage.shown = Some(Loaded {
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
    let cache = stage
        .cache
        .insert(FrameCache::new(moga_gpu::memory::Ledger::shared()));
    stage.disk.attach(cache, || store, "first");
    stage.stamp = "first".into();
    stage.edited();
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
    pending.recv_timeout(Duration::from_secs(10)).unwrap();
    assert_eq!(handed.strong_count(), 2);
    stage.set_prop("load", None);
    assert!(handed.upgrade().is_none() && stage.cache.is_none());
    for _ in 0..3 {
        let cache = stage
            .cache
            .insert(FrameCache::new(moga_gpu::memory::Ledger::shared()));
        stage
            .disk
            .attach(cache, || panic!("second worker pair"), "next");
        stage.set_prop("load", None);
    }
    release.send(()).unwrap();
    assert!(result.recv_timeout(Duration::from_secs(2)).unwrap());
    let deadline = Instant::now() + Duration::from_secs(2);
    let cache = stage
        .cache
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
    assert!(weak.upgrade().is_none());
}
