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
    let instance = wgpu::Instance::default();
    let (adapter, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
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
    let instance = wgpu::Instance::default();
    let (adapter, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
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
