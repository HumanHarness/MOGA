//! The planes before any codec can hide a second quantisation. Non-aligned dimensions exercise
//! the last workgroup and the padding of both planes.
use super::{Convert, Layout, Output, readback::Readback};
use crate::gpu;
use wgpu::TextureUsages as U;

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
    });
    queue.write_texture(
        frame.as_image_copy(),
        bytemuck::cast_slice(&texels),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(w * 8),
            rows_per_image: None,
        },
        frame.size(),
    );

    for layout in [Layout::Nv12, Layout::P010, Layout::P210] {
        if layout.bits() == 10
            && !device.features().contains(
                wgpu::Features::TEXTURE_FORMAT_16BIT_NORM
                    | wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES,
            )
        {
            continue;
        }
        let convert = Convert::new(&device, Output::Srgb, layout);
        let read = |usage| {
            let mut back = Readback::new(&device, &queue, layout, w, h, usage);
            let mut enc = device.create_command_encoder(&Default::default());
            convert.record(&device, &mut enc, &frame, &back.planes());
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
        let (yf, uvf) = layout.formats();
        if usage == U::STORAGE_BINDING
            && [yf, uvf].iter().all(|&f| {
                adapter
                    .get_texture_format_features(f)
                    .allowed_usages
                    .contains(U::RENDER_ATTACHMENT)
            })
        {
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
