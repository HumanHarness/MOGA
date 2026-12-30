// What a preview keeps on the GPU goes back without a draw, and its filling goes on once the budget grows.
use super::*;
use moga_gpu::memory::{Class, Ledger, device::Device};
use nsh_gpu::GpuFrameParts;
use std::sync::atomic::{AtomicBool, Ordering};

pub(super) const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

pub(super) struct Rig {
    pub(super) device: wgpu::Device,
    pub(super) queue: wgpu::Queue,
    pub(super) stage: Stage,
    size: u32,
    woken: Arc<AtomicBool>,
    /// the errors it told the Studio
    pub(super) errors: usize,
}

impl Rig {
    pub(super) fn new(size: u32, seconds: i64) -> Self {
        Self::showing(
            size,
            seconds,
            r#"<Rect id="r" w={(t) => 8 + 8 * t} h={24} fill="red"/>"#,
        )
    }

    pub(super) fn showing(size: u32, seconds: i64, layers: &str) -> Self {
        let (_, device, queue) = pollster::block_on(moga_gpu::gpu::device(None)).unwrap();
        let mut stage = Stage::new();
        // the first draw is the host's
        let woken = Arc::new(AtomicBool::new(true));
        let waker = woken.clone();
        stage.prepare(
            &GpuContext::new(&device, &queue)
                .with_waker(GpuWaker::new(move || waker.store(true, Ordering::SeqCst))),
        );
        let mut session = Session::new(false);
        session.comp = format::compile(&format!(
            r##"export default <Composition id="film" width={{{size}}} height={{{size}}} fps={{30}} duration={{{seconds}}}>{layers}</Composition>;"##
        ))
        .comp;
        stage.shown = Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: 30, den: 1 },
            tracks: false,
        });
        stage.edited();
        // every second played slow: the resting preview fills them
        for frame in 0..30 * seconds {
            stage.heavy.played(frame, 30., true);
        }
        Self {
            device,
            queue,
            stage,
            size,
            woken,
            errors: 0,
        }
    }

    /// Draws once if the view was woken, as the host does; whether it was.
    pub(super) fn draw_if_woken(&mut self) -> bool {
        let woken = self.take_wake();
        if woken {
            self.draw();
        }
        woken
    }

    /// Whether the view was woken since asked last.
    pub(super) fn take_wake(&self) -> bool {
        self.woken.swap(false, Ordering::SeqCst)
    }

    /// Lets the host draw what it is woken for until `done`.
    fn host(&mut self, what: &str, mut done: impl FnMut(&Stage) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(15);
        while !done(&self.stage) {
            assert!(Instant::now() < deadline, "{what}");
            self.draw_if_woken();
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// The view has another size from its next draw on.
    pub(super) fn resize(&mut self, size: u32) {
        self.size = size;
    }

    pub(super) fn draw(&mut self) {
        self.drawn();
    }

    /// Draws once, answering what was drawn into.
    pub(super) fn drawn(&mut self) -> wgpu::Texture {
        self.asked(false).expect("nothing to keep")
    }

    /// Draws once, answering what was drawn into; None when the view kept what it shows, which it can when `keepable`.
    pub(super) fn asked(&mut self, keepable: bool) -> Option<wgpu::Texture> {
        let size = wgpu::Extent3d {
            width: self.size,
            height: self.size,
            depth_or_array_layers: 1,
        };
        let target = self.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            texture_binding_view_dimension: None,
            view_formats: &[],
        });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let mut events = vec![];
        let view = target.create_view(&Default::default());
        let mut parts = GpuFrameParts::new(
            &self.device,
            &self.queue,
            &view,
            FORMAT,
            (self.size, self.size),
            1.,
            Duration::ZERO,
            &mut encoder,
            &mut events,
        );
        if keepable {
            parts = parts.keepable();
        }
        let mut frame = GpuFrame::new(parts);
        self.stage.render(&mut frame);
        let kept = frame.kept();
        self.errors += events.iter().filter(|e| &*e.name == "error").count();
        if kept {
            return None;
        }
        self.queue.submit([encoder.finish()]);
        Some(target)
    }

    /// The colour of a pixel of `drawn`.
    pub(super) fn pixel(&self, drawn: &wgpu::Texture, x: u32, y: u32) -> [u8; 3] {
        assert_eq!(FORMAT.block_copy_size(None), Some(4));
        let (device, queue) = (&self.device, &self.queue);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 4,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                origin: wgpu::Origin3d { x, y, z: 0 },
                ..drawn.as_image_copy()
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: Default::default(),
            },
            wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([encoder.finish()]);
        buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let bytes = buffer.slice(..).get_mapped_range().unwrap();
        [bytes[0], bytes[1], bytes[2]]
    }

    /// How many frames were drawn, not found kept, since it was made.
    pub(super) fn misses(&self) -> u64 {
        let shelf = open(&self.stage.shelf);
        shelf.frames.as_ref().map_or(0, |c| c.stats().misses)
    }

    /// Draws a resting preview until `done`, as its waker does.
    fn rest(&mut self, what: &str, mut done: impl FnMut(&Stage) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(15);
        while !done(&self.stage) {
            assert!(Instant::now() < deadline, "{what}");
            self.draw();
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

pub(super) fn frames(stage: &Stage) -> usize {
    open(&stage.shelf)
        .frames
        .as_ref()
        .map_or(0, |c| c.stats().frames)
}

/// Both share the process's ledger with every test that draws a stage.
pub(super) fn account() -> std::sync::MutexGuard<'static, ()> {
    static ACCOUNT: Mutex<()> = Mutex::new(());
    ACCOUNT.lock().unwrap_or_else(|e| e.into_inner())
}

#[test]
fn a_preview_filled_up_goes_on_filling_once_its_budget_grows() {
    let _account = account();
    let ledger = Ledger::shared();
    let mut rig = Rig::new(64, 2);
    // four frames of 16 KiB, an eighth kept free
    ledger.set_budget(5 * 64 * 64 * 4);
    rig.rest("it never filled up", |s| s.filled_up);
    let full = frames(&rig.stage);
    assert!((1..=4).contains(&full), "{full} frames");
    // a smaller budget meanwhile, then the same again: room it did not have
    ledger.set_budget(3 * 64 * 64 * 4);
    rig.rest("it never shed", |s| frames(s) < full);
    std::thread::sleep(Duration::from_millis(1200));
    ledger.set_budget(5 * 64 * 64 * 4);
    rig.rest("it stayed at the smaller budget", |s| frames(s) == full);
    rig.rest("it never filled up again", |s| {
        s.filled_up && s.ticker.as_ref().unwrap().full()
    });
    ledger.set_budget(40 * 64 * 64 * 4);
    // nothing draws a full preview at rest: its ticker sees the growth and wakes the view
    let grew = Instant::now();
    while rig.stage.ticker.as_ref().unwrap().full() {
        assert!(
            grew.elapsed() < Duration::from_secs(5),
            "nobody saw the budget grow"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    rig.rest("it stopped filling for good", |s| frames(s) > 20);
    ledger.set_budget(moga_gpu::memory::DEFAULT_BUDGET);
}

/// Giving back lets the frame shown last go first, the one the preview rests on. Nothing but its waker draws it here.
#[test]
fn a_preview_that_gave_back_the_frame_it_rests_on_fills_again_by_itself() {
    let _account = account();
    const FRAME: u64 = 64 * 64 * 4;
    let ledger = Ledger::shared();
    let mut rig = Rig::new(64, 2);
    ledger.set_budget(80 * FRAME);
    rig.host("it never filled", |s| frames(s) >= 20);
    assert!(!rig.stage.filled_up);
    let rests_on = |s: &Stage| {
        let place = place_of(0, Sizes::whole((64, 64)), s.placed, s.seen_from);
        open(&s.shelf).frames.as_ref().unwrap().holds_place(place)
    };
    assert!(rests_on(&rig.stage));
    // another process asks: what is past the budget goes, and the view is woken
    ledger.set_budget(8 * FRAME);
    let word = Arc::new(());
    let done = Arc::downgrade(&word);
    let shed = rig.stage.shed.clone().unwrap();
    shed(Some(word));
    let quiet = Instant::now() + Duration::from_millis(1500);
    rig.host("", |_| Instant::now() > quiet);
    assert!(!rests_on(&rig.stage) && frames(&rig.stage) <= 7);
    shed(None);
    assert_eq!(done.strong_count(), 0, "it never said the GPU was done");
    ledger.set_budget(80 * FRAME);
    rig.host("it stopped filling for good", |s| frames(s) == 60);
    assert!(rests_on(&rig.stage));
    ledger.set_budget(moga_gpu::memory::DEFAULT_BUDGET);
}

#[test]
#[cfg(unix)]
fn a_preview_nobody_draws_gives_back_what_another_process_waits_for() {
    let _account = account();
    // sched: exempt a unit
    const MIB: u64 = 1 << 20;
    let home = std::env::temp_dir().join(format!("moga-hidden-{}", std::process::id()));
    let memory = home.join("memory");
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&memory).unwrap();
    let ledger = Ledger::shared();
    let mut rig = Rig::new(1280, 2);
    // the budget is an account of 2.5 GiB; what plays holds most of it, and the frames what is left
    let pool = 2560 * MIB;
    let account = Device::start(ledger.clone(), &home, pool, "window");
    let mut playing = vec![];
    rig.rest("the account never grew", |_| {
        if playing.len() < 25 && ledger.used() + 64 * MIB <= ledger.budget() {
            playing.push(ledger.charge(Class::Ahead, 64 * MIB));
        }
        playing.len() == 25
    });
    rig.rest("the cache never filled", |s| {
        frames(s) == 60 && granted(&memory) == pool / MIB
    });
    let held = frames(&rig.stage);
    // out of sight from here on: NSH draws nothing of it
    let want = memory.join(format!("{}.want", std::os::unix::process::parent_id()));
    let asked = Instant::now();
    std::fs::write(&want, []).unwrap();
    while granted(&memory) > pool / MIB - 640 && asked.elapsed() < Duration::from_secs(5) {
        std::thread::sleep(Duration::from_millis(10));
    }
    let took = asked.elapsed();
    assert!(
        frames(&rig.stage) < held && took < Duration::from_secs(2),
        "{} of {held} frames and {} MiB granted after {took:?}",
        frames(&rig.stage),
        granted(&memory)
    );
    println!("gave back in {took:?}");
    drop(playing);
    drop(account);
    drop(rig);
    ledger.set_budget(moga_gpu::memory::DEFAULT_BUDGET);
    std::fs::remove_dir_all(home).unwrap();
}

/// A 4K preview beside real processes: they ask for memory and are timed. Drawn when it
/// is woken, and not at all while `hidden` is there; until `stop` is. Says every ten seconds how often it was.
/// `MOGA_HOME=<empty> POOL_GIB=4 cargo test --release --lib a_full_4k_preview -- --ignored --nocapture`
#[test]
#[ignore = "needs gigabytes of video memory and another process"]
fn a_full_4k_preview_beside_other_processes() {
    let home = std::path::PathBuf::from(std::env::var("MOGA_HOME").unwrap());
    let pool = std::env::var("POOL_GIB").unwrap().parse::<u64>().unwrap() << 30;
    // as many pixels as 3840x2160: a film of 32 MiB frames that no 8 GB machine holds whole
    let mut rig = Rig::new(2880, 6);
    let account = Device::start(Ledger::shared(), &home, pool, "window");
    let (mut draws, mut said) = (0, Instant::now());
    while !home.join("stop").exists() {
        if !home.join("hidden").exists() {
            draws += u32::from(rig.draw_if_woken());
        }
        if said.elapsed() > Duration::from_secs(10) {
            println!("{draws} draws, {} frames kept", frames(&rig.stage));
            (draws, said) = (0, Instant::now());
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    println!("{} frames at the end", frames(&rig.stage));
    drop(account);
}

fn granted(memory: &std::path::Path) -> u64 {
    std::fs::read_dir(memory)
        .unwrap()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            name.strip_suffix(".claim")?
                .split('.')
                .nth(1)?
                .parse::<u64>()
                .ok()
        })
        .sum()
}
