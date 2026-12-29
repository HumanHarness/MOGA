//! How a frame's drawing is divided into submissions. Windows resets the graphics driver when one submission keeps the
//! GPU for about 2 s, which loses the device and every frame on it (#2467), and until a submission ends nothing else is
//! sure to be drawn. A frame can be any number of passes and shapes, so a submission takes only so much of it. The
//! passes run in the same order, and the parts of a pass that is cut go on from what the ones before drew, so the
//! pixels are the same however the frame is divided.
use super::{Kind, Pass};

/// How much one submission holds. An ordinary frame is well within it and stays one submission.
#[derive(Clone, Copy, Debug)]
pub(super) struct Load {
    pub passes: usize,
    /// values its shaders read: pixels drawn, times what each reads for one ([`SHAPE`], a blur's taps, a path's segments)
    pub reads: u64,
}

impl Load {
    pub const NONE: Self = Self {
        passes: 0,
        reads: 0,
    };
    /// 128 passes take about 5 ms on an RTX 3090 (#2415: 40,000 in 1.4 s), and 2^30 reads a few tenths of a second on
    /// an integrated GPU, so a GPU many times slower than either is still far from 2 s. The passes are also what each
    /// of wgpu's command pools comes to hold ([`Flight`]).
    pub const MOST: Self = Self {
        passes: 128,
        reads: 1 << 30,
    };
}

/// What a pixel of a box, picture or layer reads, near enough.
pub(super) const SHAPE: u64 = 4;
/// What a pixel of an author's shader is taken to read: it cannot be known, and a heavy one loops.
pub(super) const SHADER: u64 = 64;

/// The passes the GPU has been handed and may not have drawn yet, submission by submission.
///
/// wgpu records a submission in a pool of its own, each pass in two command buffers, and uses pools again but never
/// makes one smaller. NVIDIA's driver holds about 31 KB of main memory for each buffer a pool ever had. With frames of
/// 6,500 passes, five of them waiting, that came to 1.1 GB, and one frame may have any number (#3026). So the pools
/// are kept few and small: drawing waits for the oldest submission when there are more than [`Flight::MOST`] passes.
#[derive(Debug)]
pub(super) struct Flight<I = wgpu::SubmissionIndex> {
    waiting: std::collections::VecDeque<(I, usize)>,
    passes: usize,
}

impl<I> Default for Flight<I> {
    fn default() -> Self {
        Self {
            waiting: Default::default(),
            passes: 0,
        }
    }
}

impl<I> Flight<I> {
    /// Eight of the largest submissions ([`Load::MOST`]), about 35 ms of an RTX 3090: it does not run out of work while
    /// the next is recorded, and what waits holds 64 MB of command buffers.
    const MOST: usize = 1024;

    /// Counts a submission of `passes`, and has `done` wait for the oldest ones until what is left is within
    /// [`Flight::MOST`] or this one alone.
    fn add(&mut self, index: I, passes: usize, mut done: impl FnMut(I)) {
        self.waiting.push_back((index, passes));
        self.passes += passes;
        while self.passes > Self::MOST && self.waiting.len() > 1 {
            let Some((oldest, passes)) = self.waiting.pop_front() else {
                break;
            };
            done(oldest);
            self.passes -= passes;
        }
    }
}

impl Flight {
    /// Submits `enc`, on which `passes` are recorded. A device lost while this waits is found by the caller's next
    /// question to it ([`super::taken`], [`super::wait`]).
    pub fn submit(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: wgpu::CommandEncoder,
        passes: usize,
    ) -> Option<wgpu::SubmissionIndex> {
        let index = queue.submit([enc.finish()]);
        // a browser gives none, and cannot be waited for
        if let Some(index) = index.clone() {
            self.add(index, passes, |oldest| {
                let _ = super::poll(
                    device,
                    wgpu::PollType::Wait {
                        submission_index: Some(oldest),
                        timeout: None,
                    },
                );
            });
        }
        index
    }
}

/// `passes` in order, in submissions of at most `most`. A pass past it is cut between two of its instances and goes on
/// in the next submission over what it drew. One instance past it alone gets a submission to itself.
/// `reads` says what instance `i` of a draw into a target reads.
pub(super) fn split(
    passes: Vec<Pass>,
    most: Load,
    reads: impl Fn(usize, &Kind, u32) -> u64,
) -> Vec<Vec<Pass>> {
    let mut done = vec![];
    let mut now = vec![];
    let mut load = Load::NONE;
    for pass in passes {
        if load.passes == most.passes {
            done.push(std::mem::take(&mut now));
            load = Load::NONE;
        }
        load.passes += 1;
        let target = pass.target;
        let mut part = Pass {
            draws: vec![],
            ..pass
        };
        for (kind, range) in pass.draws {
            let mut from = range.start;
            for i in range.clone() {
                let more = reads(target, &kind, i);
                if load.reads > 0 && load.reads + more > most.reads {
                    if i > from {
                        part.draws.push((kind, from..i));
                        from = i;
                    }
                    // a pass with nothing drawn yet moves whole, its clear with it
                    if !part.draws.is_empty() {
                        let rest = Pass {
                            target,
                            clear: None,
                            draws: vec![],
                        };
                        now.push(std::mem::replace(&mut part, rest));
                    }
                    done.push(std::mem::take(&mut now));
                    load = Load {
                        passes: 1,
                        reads: 0,
                    };
                }
                load.reads += more;
            }
            part.draws.push((kind, from..range.end));
        }
        now.push(part);
    }
    done.push(now);
    done
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use crate::{Painter, gpu, gpu::Renderer, protocol, scene::Frame};

    fn renderer() -> Renderer {
        let (_, device, queue) = pollster::block_on(gpu::device(None)).unwrap();
        Renderer::new(device, queue)
    }

    fn frame(source: &str) -> Frame {
        let out = crate::parts::compile(source);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        out.comp.unwrap().frame(0.5)
    }

    fn read(gpu: &mut Renderer, frame: &Frame) -> Result<Vec<u8>, String> {
        let mut painter = Painter::new(false);
        pollster::block_on(protocol::read(&mut painter, gpu, frame, None)).map(|r| r.2)
    }

    /// Every submission is within the budget, unless it is one instance alone, and together they draw every instance
    /// once and in order, clearing each target only where the frame did.
    #[test]
    fn no_submission_is_past_the_budget_and_nothing_is_drawn_twice_or_lost() {
        let pass = |target, clear: bool, range: std::ops::Range<u32>| Pass {
            target,
            clear: clear.then_some([0.; 4]),
            draws: vec![(Kind::Box, range)],
        };
        let cost = |_: usize, _: &Kind, i: u32| if i == 50 { 1000 } else { 1 + u64::from(i % 7) };
        let most = Load {
            passes: 3,
            reads: 40,
        };
        let passes = || {
            vec![
                pass(0, true, 0..45),
                pass(1, true, 45..46),
                pass(0, false, 46..46),
                pass(1, true, 46..47),
                pass(0, false, 47..48),
                pass(1, true, 48..120),
            ]
        };
        let parts = split(passes(), most, cost);
        let mut drawn = vec![];
        let mut clears = 0;
        for part in &parts {
            let instances: Vec<u32> = part
                .iter()
                .flat_map(|p| p.draws.iter().flat_map(|d| d.1.clone()))
                .collect();
            let reads: u64 = instances.iter().map(|&i| cost(0, &Kind::Box, i)).sum();
            assert!(part.len() <= most.passes);
            assert!(reads <= most.reads || instances.len() == 1, "{reads}");
            clears += part.iter().filter(|p| p.clear.is_some()).count();
            drawn.extend(instances);
        }
        assert_eq!(drawn, (0..120).collect::<Vec<_>>());
        assert_eq!(clears, 4);
        assert_eq!(split(passes(), Load::MOST, |_, _, _| 1).len(), 1);
    }

    /// Any run of submissions: what is not waited for stays within the most, unless it is the newest alone, and each
    /// older one is waited for once, in order, and only when there is no room for it.
    #[test]
    fn passes_in_flight_stay_within_the_most() {
        let mut seed = 7u64;
        let mut below = |n: u64| {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 33) % n
        };
        let most = Flight::<usize>::MOST;
        let mut flight = Flight::default();
        let mut sizes: Vec<usize> = vec![];
        let mut done = 0;
        for i in 0..20_000 {
            let passes = match below(10) {
                0 => 0,
                1 => below(3 * most as u64) as usize,
                2..5 => below(8) as usize,
                _ => below(129) as usize,
            };
            sizes.push(passes);
            flight.add(i, passes, |oldest| {
                assert_eq!(oldest, done);
                assert!(sizes[done..].iter().sum::<usize>() > most);
                done += 1;
            });
            let left: usize = sizes[done..].iter().sum();
            assert!(done <= i);
            assert!(left <= most || done == i, "{left} passes after {i}");
        }
        assert!(done > 0);
    }

    /// Shapes, a path, faded groups, blurs, a backdrop blend and a filter with a step come out the same to the bit in one submission
    /// and in one for nearly every instance.
    #[test]
    fn a_frame_is_the_same_however_it_is_divided() {
        let frame = frame(
            r##"export default (<Composition id="c" width={320} height={180} fps={30} duration={1} background="#204060">
  <Repeat id="r" count={12} gap={4}>
    <Part id="g" opacity={0.5}><Rect id="a" w={20} h={30} fill="#f80" /><Ellipse id="b" w={24} h={18} fill="#08f" /></Part>
  </Repeat>
  <Rect id="soft" x={90} y={90} w={80} h={40} fill="#fff" blur={5} />
  <Rect id="wide" x={200} y={90} w={80} h={40} fill="#f0f" blur={20} />
  <Rect id="over" x={160} y={90} w={200} h={60} fill="#777" blend="overlay" />
  <Path id="path" d="M20 160 Q160 80 300 160" stroke="#fff" strokeWidth={6} />
  <Layer id="l" x={60} y={60}>
    <Rect id="s" w={40} h={40} fill="#0f0" />
    <Draw id="draw" in={[ref("s")]} />
    <Shader id="half" in={ref("draw")} uA={ref("step")} frag="uniform sampler2D uA; void main() { gl_FragColor = texture2D(uA, gl_FragCoord.xy / uRes) * 0.5; }">
      <Step id="step" frag="uniform sampler2D uIn; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes); }" />
    </Shader>
    <Output id="o" in={ref("half")} />
  </Layer>
</Composition>);"##,
        );
        let mut gpu = renderer();
        gpu.observe(true);
        let whole = read(&mut gpu, &frame).unwrap();
        assert_eq!(gpu.observation().unwrap().submissions, 1);
        gpu.most = Load {
            passes: 2,
            reads: 1,
        };
        let divided = read(&mut gpu, &frame).unwrap();
        let o = gpu.observation().unwrap();
        assert!(o.submissions > 12, "{}", o.submissions);
        assert!(whole.iter().any(|&v| v != whole[0]));
        assert!(whole == divided);
    }

    /// A lost device is an error to whoever asked for the frame, not a panic: for one like the frame before, one that
    /// needs larger buffers, one with a shader's, and the first a renderer draws.
    #[test]
    fn a_frame_on_a_lost_device_fails_with_why() {
        let film = |inside: &str| {
            frame(&format!(
                r##"export default (<Composition id="c" width={{32}} height={{18}} fps={{30}} duration={{1}} background="#000">{inside}</Composition>);"##
            ))
        };
        let one = film(r##"<Rect id="a" x={16} y={9} w={8} h={8} fill="#fff" />"##);
        let many = film(
            r##"<Repeat id="r" count={500} gap={0}><Rect id="a" w={2} h={2} fill="#fff" /></Repeat>"##,
        );
        let shader = film(
            r##"<Shader id="s" x={16} y={9} w={32} h={18} frag="void main() { gl_FragColor = vec4(1.0); }" />"##,
        );
        let mut gpu = renderer();
        read(&mut gpu, &one).unwrap();
        gpu.device.destroy();
        let mut new = renderer();
        new.device.destroy();
        for frame in [&one, &many, &shader] {
            assert_eq!(read(&mut gpu, frame).unwrap_err(), gpu::LOST);
            assert_eq!(read(&mut new, frame).unwrap_err(), gpu::LOST);
        }
        // what an export asks for, before anything was drawn
        new.draw_working(&Painter::new(false).paint(&one).0);
        assert_eq!(new.refused_frame(), Some(gpu::LOST));
    }

    /// A frame the device refuses for another reason than being lost leaves nothing behind: the next is drawn whole.
    #[test]
    fn a_refused_frame_leaves_nothing_broken_for_the_next() {
        let film = frame(
            r##"export default (<Composition id="c" width={64} height={36} fps={30} duration={1} background="#204060">
  <Shader id="s" x={32} y={18} w={20} h={20} frag="void main() { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }" />
  <Rect id="a" x={16} y={18} w={20} h={20} fill="#fff" blur={3} />
</Composition>);"##,
        );
        let whole = read(&mut renderer(), &film).unwrap();
        let mut gpu = renderer();
        // a buffer too large for any device is what one that could not be made looks like: it says its size and
        // takes nothing
        let max = gpu.device.limits().max_buffer_size;
        let scope = gpu.device.push_error_scope(wgpu::ErrorFilter::Validation);
        gpu.buffers[1] = Some(gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: max + 4,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }));
        assert!(pollster::block_on(scope.pop()).is_some());
        let why = read(&mut gpu, &film).unwrap_err();
        assert!(why.starts_with(gpu::REFUSED), "{why}");
        assert!(read(&mut gpu, &film).unwrap() == whole);
        // nor do the colour programs, which every frame binds
        let scope = gpu.device.push_error_scope(wgpu::ErrorFilter::Validation);
        let broken = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: Default::default(),
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::empty(),
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        gpu.programs.view = broken.create_view(&Default::default());
        assert!(pollster::block_on(scope.pop()).is_some());
        gpu.programs.rebind = true;
        let why = read(&mut gpu, &film).unwrap_err();
        assert!(why.starts_with(gpu::REFUSED), "{why}");
        assert!(read(&mut gpu, &film).unwrap() == whole);
    }

    /// A host stops filling when there is no room, and passes over a frame the GPU refuses: it must tell them apart,
    /// whatever became of the frame before.
    #[test]
    fn a_fill_says_whether_the_gpu_refused_it() {
        use crate::frame_cache::{FrameCache, Place};
        let film = frame(
            r##"export default (<Composition id="c" width={64} height={36} fps={30} duration={1} background="#204060">
  <Rect id="a" x={16} y={18} w={20} h={20} fill="#fff" />
</Composition>);"##,
        );
        let mut gpu = renderer();
        let mut painter = Painter::new(false);
        let (prims, _) = painter.paint(&film);
        let ledger = std::sync::Arc::new(crate::memory::Ledger::new(1));
        let mut cache = FrameCache::new(ledger.clone());
        cache.set_edit(1, |_| true);
        let size = (64, 36, gpu.target(64, 36).format());
        let mut fill = |gpu: &mut Renderer| {
            let kept = cache.fill(gpu, Place { at: 1, film: 1 }, &prims, true, size);
            (kept, gpu.refused_frame().is_some())
        };
        gpu.refused_frame = Some("the frame before".into());
        assert_eq!(fill(&mut gpu), (false, false), "no room");
        ledger.set_budget(1 << 20);
        let max = gpu.device.limits().max_buffer_size;
        let scope = gpu.device.push_error_scope(wgpu::ErrorFilter::Validation);
        gpu.buffers[1] = Some(gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: max + 4,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }));
        assert!(pollster::block_on(scope.pop()).is_some());
        assert_eq!(fill(&mut gpu), (false, true), "refused");
        assert_eq!(fill(&mut gpu), (true, false), "kept");
    }

    /// wgpu panics in a poll that finds the driver gone, which no test here can bring about: the panic is the error.
    #[test]
    fn a_panic_in_a_poll_is_a_lost_device() {
        assert_eq!(
            gpu::no_panic(|| panic!("lost")),
            Err::<(), _>(gpu::LOST.into())
        );
    }
}
