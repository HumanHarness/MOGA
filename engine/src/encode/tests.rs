//! The planes before any codec can hide a second quantisation. Non-aligned dimensions exercise
//! the last workgroup and the padding of both planes.
use super::{Convert, Layout, Output, light::Meter, readback::Readback};
use crate::gpu;
use wgpu::TextureUsages as U;

fn supports_ten_bit(device: &wgpu::Device) -> bool {
    device.features().contains(
        wgpu::Features::TEXTURE_FORMAT_16BIT_NORM
            | wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES,
    )
}

fn can_render(adapter: &wgpu::Adapter, layout: Layout) -> bool {
    let (y, uv) = layout.formats();
    [y, uv].iter().all(|&f| {
        adapter
            .get_texture_format_features(f)
            .allowed_usages
            .contains(U::RENDER_ATTACHMENT)
    })
}

fn working_frame(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    w: u32,
    h: u32,
    texels: &[[u16; 4]],
) -> wgpu::Texture {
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
        format: gpu::WORK,
        usage: U::COPY_DST | U::TEXTURE_BINDING,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    queue.write_texture(
        frame.as_image_copy(),
        bytemuck::cast_slice(texels),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(w * 8),
            rows_per_image: None,
        },
        frame.size(),
    );
    frame
}

fn planes(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    convert: &Convert,
    frame: &wgpu::Texture,
    usage: U,
    meter: Option<&Meter>,
) -> Vec<u8> {
    let mut back = Readback::new(
        device,
        queue,
        convert.planes,
        frame.width(),
        frame.height(),
        usage,
    );
    let mut enc = device.create_command_encoder(&Default::default());
    if meter.is_some() {
        convert.record_with_light(device, &mut enc, frame, &back.planes(), meter);
    } else {
        convert.record(device, &mut enc, frame, &back.planes());
    }
    queue.submit([enc.finish()]);
    back.push(0, |_, _| unreachable!()).unwrap();
    let mut bytes = vec![];
    assert!(
        back.pop(|_, data| {
            bytes.extend_from_slice(data);
            Ok(())
        })
        .unwrap()
    );

    bytes
}

/// The luma plane (8-bit, NV12) `convert` makes of `frame`, its rows one after another.
pub(crate) fn luma_plane(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    convert: &Convert,
    frame: &wgpu::Texture,
) -> Vec<u8> {
    let bytes = planes(device, queue, convert, frame, U::RENDER_ATTACHMENT, None);
    bytes[..(frame.width() * frame.height()) as usize].to_vec()
}

#[test]
fn working_to_planes_quantises_once_and_averages_encoded_colours() {
    let (adapter, device, queue) = pollster::block_on(gpu::device(None)).unwrap();
    let (w, h) = (18, 6);
    // Half floats, premultiplied. The grey (linear 1/256) lands between two 8-bit sRGB
    // codes. The other row has a half-covered red and a blue, to distinguish 4:2:2 from 4:2:0.
    let one = 0x3c00u16;
    let half = 0x3800;
    let grey = 0x1c00;
    let top = [[grey, grey, grey, one], [0, 0, 0, 0]];
    let bottom = [[half, 0, 0, half], [0, 0, one, one]];
    let texels: Vec<_> = (0..h)
        .flat_map(|y| {
            let row = if y % 2 == 0 { top } else { bottom };
            row.into_iter().cycle().take(w as usize)
        })
        .collect();
    let frame = working_frame(&device, &queue, w, h, &texels);

    for layout in [Layout::Nv12, Layout::P010, Layout::P210] {
        if layout.bits() == 10 && !supports_ten_bit(&device) {
            continue;
        }
        let convert = Convert::new(
            &device,
            Output::Srgb,
            &crate::colour::Working::BT709,
            layout,
            false,
        );
        let read = |usage| {
            let bytes = planes(&device, &queue, &convert, &frame, usage, None);
            if layout.bits() == 8 {
                bytes.into_iter().map(u16::from).collect::<Vec<_>>()
            } else {
                bytes
                    .chunks_exact(2)
                    .map(|p| {
                        let word = u16::from_le_bytes([p[0], p[1]]);
                        assert_eq!(word & 63, 0);
                        word >> 6
                    })
                    .collect()
            }
        };
        let usage = layout.plane_usage(&adapter, &device);
        let codes = read(usage);
        assert_eq!(codes, read(usage), "dither changed between frames");
        if usage == U::STORAGE_BINDING && can_render(&adapter, layout) {
            let fragments = read(U::RENDER_ATTACHMENT);
            assert_eq!(fragments.len(), codes.len());
            assert!(codes.iter().zip(fragments).all(|(a, b)| a.abs_diff(b) <= 1));
        }

        let (y, uv) = codes.split_at((w * h) as usize);
        let (_, ch) = layout.chroma(w, h);
        assert_eq!(uv.len(), (w * ch) as usize);
        let check = |got: u16, want: f64| {
            let want = want * if layout.bits() == 10 { 4.0 } else { 1.0 };
            // Half a code for rounding, 0.4 for noise, and a little for shader arithmetic.
            assert!(
                (got as f64 - want).abs() < 0.92,
                "{layout:?}: got {got}, want {want}"
            );
        };
        let grey = crate::colour::srgb_encode(1.0 / 256.0);
        let pair_y = 0.2126 * 0.25 + 0.0722 * 0.5;
        for (i, &sample) in y.iter().enumerate() {
            let index = (i / w as usize % 2) * 2 + i % 2;
            check(
                sample,
                16.0 + 219.0 * [grey, 0.0, 0.2126 * 0.5, 0.0722][index],
            );
        }
        for (i, pair) in uv.chunks_exact(2).enumerate() {
            // The grey pair has no chroma. The coloured pair contributes half as much in 4:2:0.
            let share = if layout == Layout::P210 {
                (i / (w as usize / 2) % 2) as f64
            } else {
                0.5
            };
            check(
                pair[0],
                128.0 + share * 112.0 * (0.5 - pair_y) / (1.0 - 0.0722),
            );
            check(
                pair[1],
                128.0 + share * 112.0 * (0.25 - pair_y) / (1.0 - 0.2126),
            );
        }
    }
}

#[test]
fn pq_planes_and_light_match_the_separate_meter_across_frames() {
    let (adapter, device, queue) = pollster::block_on(gpu::device(None)).unwrap();
    if !supports_ten_bit(&device) {
        return;
    }

    let (w, h) = (18, 6);
    // Linear red alternating with transparent black. The only highlight (8 × 203 cd/m²)
    // is the last pixel of the partial workgroup. The next frame is reference white.
    let one = 0x3c00;
    let mut mixed = [[one, 0, 0, one], [0; 4]].repeat((w * h / 2) as usize);
    *mixed.last_mut().unwrap() = [0x4800, 0x4800, 0x4800, one];
    let frames = [
        working_frame(&device, &queue, w, h, &mixed),
        working_frame(&device, &queue, w, h, &vec![[one; 4]; (w * h) as usize]),
    ];
    for layout in [Layout::P010, Layout::P210] {
        if layout.plane_usage(&adapter, &device) != U::STORAGE_BINDING
            || !can_render(&adapter, layout)
        {
            continue;
        }
        let convert = Convert::new(
            &device,
            Output::Pq,
            &crate::colour::Working::BT709,
            layout,
            false,
        );
        let fused = Meter::new(&device);
        let separate = Meter::new(&device);
        for (i, frame) in frames.iter().enumerate() {
            let read = |usage, meter| planes(&device, &queue, &convert, frame, usage, meter);
            let bytes = read(U::STORAGE_BINDING, Some(&fused));
            assert_eq!(
                bytes,
                read(U::STORAGE_BINDING, None),
                "{layout:?} frame {i}"
            );
            read(U::RENDER_ATTACHMENT, Some(&separate));
            let levels = fused.light(&device, &queue).unwrap();
            assert_eq!(
                levels,
                separate.light(&device, &queue).unwrap(),
                "{layout:?} frame {i}"
            );
            assert!(levels.max_cll.abs_diff(1624) <= 10, "{levels:?}");
            // 54 red pixels (203 × 0.6274 cd/m² each in BT.2020) and one highlight give
            // a mean near 79. The peak persists, but the sum must clear before frame two.
            let mean = if i == 0 { 79 } else { 203 };
            assert!(levels.max_fall.abs_diff(mean) <= 2, "{levels:?}");
        }
    }
}

/// An encoder that keeps the planes it is given: read back frame by frame, or a few frames late as ffmpeg's are.
struct Kept {
    planes: Readback,
    late: bool,
    frames: std::rc::Rc<std::cell::RefCell<Vec<(u64, Vec<u8>)>>>,
}

impl super::Backend for Kept {
    fn name(&self) -> String {
        "kept".into()
    }
    fn planes(&mut self) -> Result<super::Planes, String> {
        Ok(self.planes.planes())
    }
    fn submit(&mut self, n: u64) -> Result<(), String> {
        let frames = &self.frames;
        let keep = |n, bytes: &[u8]| {
            frames.borrow_mut().push((n, bytes.to_vec()));
            Ok(())
        };
        self.planes.push(n, keep)?;
        if self.late { Ok(()) } else { self.settle() }
    }
    fn waits_for_planes(&self) -> bool {
        !self.late
    }
    fn taken(&self) -> u64 {
        self.frames.borrow().len() as u64
    }
    fn settle(&mut self) -> Result<(), String> {
        let frames = &self.frames;
        while self.planes.pop(|n, bytes| {
            frames.borrow_mut().push((n, bytes.to_vec()));
            Ok(())
        })? {}
        Ok(())
    }
    fn go_back(&mut self, stopped: u64) {
        self.planes.go_back(stopped);
    }
    fn finish(self: Box<Self>) -> Result<super::Summary, String> {
        unreachable!("the test reads what it kept")
    }
}

/// `count` frames of a film encoded in two parts, `disturb` called before the frame it is given is drawn (true: another
/// picture is drawn in its place). Answers the planes the encoder took, by frame, and how many times a frame was drawn.
fn encoded_with(
    late: bool,
    count: usize,
    mut disturb: impl FnMut(&gpu::Renderer, usize) -> bool,
) -> (Result<(), String>, Vec<(u64, Vec<u8>)>, usize) {
    let out = crate::parts::compile(
        r##"export default (<Composition id="c" width={256} height={144} fps={30} duration={1} background="#204060">
  <Layer id="still" x={60} y={60} blur={4}><Rect id="s" w={60} h={40} fill="#0f0" /><Draw id="draw" in={[ref("s")]} /><Output id="o" in={ref("draw")} /></Layer>
  <Rect id="a" x={[{ at: 0, value: 20 }, { at: 1, value: 220 }]} y={90} w={40} h={40} fill="#f80" />
</Composition>);"##,
    );
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let film = out.comp.unwrap();
    let (_, device, queue) = pollster::block_on(gpu::device(None)).unwrap();
    let mut gpu = gpu::Renderer::new(device.clone(), queue.clone());
    let mut painter = crate::Painter::new(false);
    let frames = std::rc::Rc::<std::cell::RefCell<Vec<_>>>::default();
    let settings = super::Settings::new("unused", 256, 144, 30.0);
    let mut drawn = 0;
    let mut from = 0;
    while from < count {
        let backend = Kept {
            planes: Readback::new(
                &device,
                &queue,
                Layout::Nv12,
                256,
                144,
                U::RENDER_ATTACHMENT,
            ),
            late,
            frames: frames.clone(),
        };
        let mut encoder = super::Encoder::new(&device, Box::new(backend), &settings);
        let part = encoder.stretch(&mut gpu, from, |encoder, gpu, i| {
            drawn += 1;
            let wrong = disturb(gpu, i);
            let t = if wrong { 0.9 } else { i as f64 / 30.0 };
            let prims = painter.paint(&film.frame(t)).0;
            let working = gpu.draw_working(&prims);
            assert_eq!(gpu.refused_frame(), None);
            encoder.frame(&gpu.device, &gpu.queue, &working, i as u64)?;
            Ok(i + 1 == count / 2 || i + 1 == count)
        });
        match part {
            Ok(to) => from = to,
            Err(e) => return (Err(e), frames.take(), drawn),
        }
    }
    (Ok(()), frames.take(), drawn)
}

/// Whichever frames the system stops, the encoder is given each frame once, in order, as a film never disturbed has it.
#[test]
fn frames_the_system_stopped_are_drawn_again() {
    for late in [false, true] {
        let (done, whole, drawn) = encoded_with(late, 12, |_, _| false);
        done.unwrap();
        assert_eq!((whole.len(), drawn), (12, 12));
        assert!(whole.windows(2).all(|w| w[0].1 != w[1].1));
        // the first of a part, two in a row, the last of a part, the film's last, each stopped twice
        let mut left = [0, 3, 4, 5, 11].map(|i| (i, 2)).to_vec();
        let (done, again, drawn) = encoded_with(late, 12, |_, i| {
            let hit = left.iter_mut().find(|(at, times)| *at == i && *times > 0);
            hit.is_some_and(|(_, times)| {
                *times -= 1;
                gpu::PRETENDED.set(gpu::PRETENDED.get() + 1);
                true
            })
        });
        done.unwrap();
        assert!(drawn > 12);
        assert!(again == whole, "late: {late}");
        gpu::PRETENDED.set(0);
    }
}

/// A frame stopped every time ends the export, and none of its pictures is encoded.
#[test]
fn a_frame_always_stopped_ends_the_export() {
    for late in [false, true] {
        let (done, taken, _) = encoded_with(late, 8, |_, i| {
            let stop = i == 2;
            gpu::PRETENDED.set(gpu::PRETENDED.get() + u64::from(stop));
            stop
        });
        assert_eq!(done.unwrap_err(), gpu::STOPPED);
        assert!(taken.iter().map(|f| f.0).eq(0..2), "late: {late}");
        gpu::PRETENDED.set(0);
    }
}

/// macOS itself stops a command buffer that waits for what never comes, in the middle of an export.
#[cfg(target_os = "macos")]
#[test]
fn work_macos_stops_is_drawn_again() {
    use objc2_metal::{MTLCommandBuffer, MTLDevice, MTLEvent};
    use wgpu::hal::api::Metal;
    let hang = |gpu: &gpu::Renderer| {
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        // SAFETY: the event is of the encoder's own device, which the command buffer keeps
        unsafe {
            let event = (gpu.device.as_hal::<Metal>().unwrap())
                .raw_device()
                .newSharedEvent()
                .unwrap();
            enc.as_hal_mut::<Metal, _, _>(|hal| {
                let raw = hal.unwrap().raw_command_buffer().unwrap();
                let event: &objc2::runtime::ProtocolObject<dyn MTLEvent> = event.as_ref();
                raw.encodeWaitForEvent_value(event, 1);
            });
            // unretained references: kept past the end of the test's work
            std::mem::forget(event);
        }
        gpu.queue.submit([enc.finish()]);
    };
    for late in [false, true] {
        let (done, whole, _) = encoded_with(late, 12, |_, _| false);
        done.unwrap();
        let (mut hung, mut stopped) = (false, 0);
        let (done, again, drawn) = encoded_with(late, 12, |gpu, i| {
            stopped = gpu::stopped(&gpu.queue);
            if i == 7 && !std::mem::replace(&mut hung, true) {
                hang(gpu);
            }
            false
        });
        done.unwrap();
        eprintln!("late: {late}: {stopped} command buffers stopped, {drawn} frames drawn for 12");
        assert!(stopped > 0 && drawn > 12);
        assert!(again == whole, "late: {late}");
    }
}
