//! OpenColorIO conversions run on the GPU (`ocio.wgsl`) land where the CPU's do (moga-format `ocio::Program`): every
//! conversion of the fixture (engine/fixture/ocio/mini-v1, the one held to OpenColorIO 2.6.0 in moga-format's
//! tests) over its reference colours and a sweep of values below 0, in range and above white.

use super::*;
use crate::ocio::{Bundle, Config, Program};

fn fixture() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixture/ocio/mini-v1")
}

/// Every conversion between two spaces of the fixture that MOGA evaluates, with the processor's program.
fn programs() -> Vec<(String, Program)> {
    let b = Bundle::read(&fixture().join("config.ocio")).unwrap();
    let config = Config::load(&b).unwrap();
    let names: Vec<String> = config
        .inspect()
        .spaces
        .into_iter()
        .filter(|s| s.usable)
        .map(|s| s.name)
        .collect();
    let mut out = vec![];
    for from in &names {
        for to in &names {
            if let Ok(p) = config.processor(from, to)
                && !p.is_identity()
            {
                out.push((format!("{from} → {to}"), p.program()));
            }
        }
    }
    out
}

/// Colours run through programs on the GPU: each `(rgb, start)`.
fn run(gpu: &mut Renderer, colours: &[([f32; 3], u32)]) -> Vec<[f32; 3]> {
    let device = &gpu.device;
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("ocio test"),
        source: wgpu::ShaderSource::Wgsl(
            [
                "@group(0) @binding(5) var colour_programs: texture_2d<f32>;\n",
                include_str!("../ocio.wgsl"),
                "@group(0) @binding(0) var<storage, read> input: array<vec4<f32>>;\n\
                 @group(0) @binding(1) var<storage, read_write> output: array<vec4<f32>>;\n\
                 @compute @workgroup_size(64)\n\
                 fn main(@builtin(global_invocation_id) id: vec3<u32>) {\n\
                   if (id.x >= arrayLength(&input)) { return; }\n\
                   let c = input[id.x];\n\
                   output[id.x] = vec4(ocio_run(c.rgb, bitcast<u32>(c.w)), 1.0);\n\
                 }\n",
            ]
            .concat()
            .into(),
        ),
    });
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("ocio test"),
        layout: None,
        module: &module,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    });
    let input: Vec<u8> = colours
        .iter()
        .flat_map(|(c, s)| [c[0].to_bits(), c[1].to_bits(), c[2].to_bits(), *s])
        .flat_map(u32::to_le_bytes)
        .collect();
    let size = input.len() as u64;
    use wgpu::util::DeviceExt;
    let inputs = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: None,
        contents: &input,
        usage: wgpu::BufferUsages::STORAGE,
    });
    let outputs = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let read = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: inputs.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: outputs.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::TextureView(&gpu.programs.view),
            },
        ],
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    {
        let mut pass = encoder.begin_compute_pass(&Default::default());
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &group, &[]);
        pass.dispatch_workgroups((colours.len() as u32).div_ceil(64), 1, 1);
    }
    encoder.copy_buffer_to_buffer(&outputs, 0, &read, 0, size);
    gpu.queue.submit([encoder.finish()]);
    read.slice(..)
        .map_async(wgpu::MapMode::Read, |r| r.unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    let bytes = read.slice(..).get_mapped_range().unwrap().to_vec();
    read.unmap();
    bytes
        .as_chunks::<16>()
        .0
        .iter()
        .map(|t| {
            std::array::from_fn(|i| f32::from_le_bytes(t[i * 4..i * 4 + 4].try_into().unwrap()))
        })
        .collect()
}

fn renderer() -> Renderer {
    let instance = wgpu::Instance::default();
    let (adapter, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
    eprintln!("adapter: {}", adapter.get_info().name);
    Renderer::new(device, queue)
}

/// How far apart two results are: relative to the colour's largest channel, absolute below 1. A matrix mixes the
/// channels, so a channel that is the difference of two large ones (a Log code far past white decoded, then
/// turned into another gamut) carries their rounding: its error is relative to them, not to itself.
fn off(a: [f32; 3], b: [f32; 3]) -> f32 {
    let scale = a.iter().fold(1.0f32, |m, v| m.max(v.abs()));
    (0..3)
        .map(|i| {
            if a[i] == b[i] {
                0.0
            } else {
                (a[i] - b[i]).abs() / scale
            }
        })
        .fold(0.0, f32::max)
}

/// Values below 0, through the range and past white, on each channel: the reference's kinds of colour.
fn sweep() -> Vec<[f32; 3]> {
    let steps = [
        -0.25, 0.0, 0.002, 0.018, 0.09, 0.18, 0.35, 0.5, 0.71, 0.9, 1.0, 2.5, 16.0,
    ];
    let mut out = vec![];
    for &r in &steps {
        for &g in &steps {
            for &b in &steps {
                out.push([r, g, b]);
            }
        }
    }
    out
}

/// How close the GPU must land to the CPU: its logarithms, exponentials and powers are within a few ULP in the WGSL
/// spec, not correctly rounded, and the error grows with the steps a conversion takes. Measured: 257 thousand
/// colours within 2.2e-5 (Mesa's llvmpipe, the CI's adapter); the margin is for a GPU's own approximations.
const TOLERANCE: f32 = 2e-4;

#[test]
fn every_conversion_of_the_fixture_lands_on_the_gpu_where_it_does_on_the_cpu() {
    let mut gpu = renderer();
    let programs = programs();
    assert!(programs.len() >= 20, "{}", programs.len());
    let colours = sweep();
    let mut asked = vec![];
    let mut want = vec![];
    for (name, p) in &programs {
        let start = gpu.colour_program(p);
        for c in &colours {
            asked.push((*c, start));
            want.push((name.as_str(), *c, p.apply_rgb(*c)));
        }
    }
    let got = run(&mut gpu, &asked);
    let mut worst = (0.0f32, "");
    let mut compared = 0;
    for ((name, c, cpu), gpu) in want.iter().zip(&got) {
        // a value the CPU cannot hold (an overflow) is not compared
        if cpu.iter().any(|v| !v.is_finite()) {
            continue;
        }
        // `off` takes the largest of three differences with f32::max, which passes over a NaN
        assert!(
            gpu.iter().all(|v| v.is_finite()),
            "{name} of {c:?}: CPU {cpu:?}, GPU {gpu:?}"
        );
        compared += 1;
        let d = off(*cpu, *gpu);
        assert!(
            d <= TOLERANCE,
            "{name} of {c:?}: CPU {cpu:?}, GPU {gpu:?} ({d:e})"
        );
        if d > worst.0 {
            worst = (d, name);
        }
    }
    eprintln!(
        "{compared} of {} colours within {:e} of the CPU (worst: {}; the rest overflow on the CPU)",
        got.len(),
        worst.0,
        worst.1
    );
}

/// Every built-in transform MOGA has (moga-format's builtin.rs, held to OpenColorIO in engine/fixture/ocio/
/// builtins.json), forward and inverse, with the built-in curves and fixed functions only they use.
fn builtin_programs() -> Vec<(String, Program)> {
    let r: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(
            std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixture/ocio/builtins.json"),
        )
        .unwrap(),
    )
    .unwrap();
    let mut out = vec![];
    for row in r["styles"].as_array().unwrap() {
        let (style, direction) = (
            row["style"].as_str().unwrap(),
            row["direction"].as_str().unwrap(),
        );
        let config = Config::load(&Bundle {
            config: format!(
                "ocio_profile_version: 2.6\nroles:\n  aces_interchange: a\ncolorspaces:\n  - !<ColorSpace>\n    name: a\n  - !<ColorSpace>\n    name: b\n    from_scene_reference: !<BuiltinTransform> {{style: {style}}}\n"
            ),
            ..Bundle::default()
        })
        .unwrap();
        let (from, to) = if direction == "forward" {
            ("a", "b")
        } else {
            ("b", "a")
        };
        out.push((
            format!("{style} ({direction})"),
            config.processor(from, to).unwrap().program(),
        ));
    }
    out
}

/// How close the GPU must land to the CPU on an ACES 2.0 output transform read backwards. Near the edge of the
/// display's gamut and past its peak (white scaled for a D60 white, light above the display's), the inverse gains
/// up small differences several hundred times: the GPU's `pow`, `log2` and `atan2` a few ULP off become 5e-4 of
/// the scene colour (measured on llvmpipe, at XYZ 16 through the 300-nit cinema transform); forward, every output
/// transform lands within 1e-5.
const ACES2_INVERSE_TOLERANCE: f32 = 2e-3;

#[test]
fn every_built_in_transform_lands_on_the_gpu_where_it_does_on_the_cpu() {
    let mut gpu = renderer();
    // the sweep, and codes and light across what each curve reads, past its ends too
    let mut colours = sweep();
    for v in [
        -70000.0, -1.0, 0.0001, 0.03, 0.25, 0.6, 0.97, 1.4, 4.0, 300.0, 70000.0,
    ] {
        colours.push([v, v * 0.5, v * 0.25]);
    }
    let mut asked = vec![];
    let mut want = vec![];
    for (name, p) in &builtin_programs() {
        let start = gpu.colour_program(p);
        for c in &colours {
            asked.push((*c, start));
            want.push((name.clone(), *c, p.apply_rgb(*c)));
        }
    }
    let got = run(&mut gpu, &asked);
    let mut worst = (0.0f32, String::new());
    let mut compared = 0;
    for ((name, c, cpu), gpu) in want.iter().zip(&got) {
        if cpu.iter().any(|v| !v.is_finite() || v.abs() > 1e30) {
            continue;
        }
        assert!(
            gpu.iter().all(|v| v.is_finite()),
            "{name} of {c:?}: CPU {cpu:?}, GPU {gpu:?}"
        );
        compared += 1;
        let d = off(*cpu, *gpu);
        let allowed = if name.starts_with("ACES-OUTPUT") && name.ends_with("(inverse)") {
            ACES2_INVERSE_TOLERANCE
        } else {
            TOLERANCE
        };
        assert!(
            d <= allowed,
            "{name} of {c:?}: CPU {cpu:?}, GPU {gpu:?} ({d:e})"
        );
        if d > worst.0 {
            worst = (d, name.clone());
        }
    }
    eprintln!(
        "{compared} of {} colours compared, worst {:e} ({})",
        got.len(),
        worst.0,
        worst.1
    );
}

#[test]
fn a_program_is_kept_once_and_others_follow_it() {
    let mut gpu = renderer();
    let programs = programs();
    let (a, b) = (&programs[0].1, &programs[1].1);
    let first = gpu.colour_program(a);
    let second = gpu.colour_program(b);
    assert_eq!(
        gpu.colour_program(a),
        first,
        "the same program is stored once"
    );
    assert_eq!(second, first + a.texels().len() as u32);
    // the engine's matrix after a processor: into the working space
    let then = a
        .clone()
        .then_matrix([[0.5, 0.0, 0.0], [0.0, 2.0, 0.0], [0.0, 0.0, 1.0]]);
    let start = gpu.colour_program(&then);
    let c = [0.3, 0.4, 0.5];
    let got = run(&mut gpu, &[(c, start), (c, first)]);
    let cpu = a.apply_rgb(c);
    assert!(
        off([cpu[0] * 0.5, cpu[1] * 2.0, cpu[2]], got[0]) <= TOLERANCE,
        "{got:?}"
    );
    assert!(off(cpu, got[1]) <= TOLERANCE, "{got:?}");
}

#[test]
fn programs_past_the_first_row_are_read_where_they_were_put() {
    let mut gpu = renderer();
    let programs = programs();
    // enough programs to fill several rows of the texture, so it is made again larger and every program uploaded
    let mut starts = vec![];
    for k in 0..40 {
        let p = programs[k % programs.len()].1.clone().then_matrix([
            [1.0 + k as f64, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.0, 0.0, 1.0],
        ]);
        starts.push((gpu.colour_program(&p), p));
    }
    assert!(gpu.programs.rows > 1, "{} rows", gpu.programs.rows);
    let c = [0.18, 0.5, 0.9];
    let got = run(
        &mut gpu,
        &starts.iter().map(|(s, _)| (c, *s)).collect::<Vec<_>>(),
    );
    for ((_, p), g) in starts.iter().zip(&got) {
        let cpu = p.apply_rgb(c);
        assert!(off(cpu, *g) <= TOLERANCE, "{cpu:?} {g:?}");
    }
}

#[test]
fn aces_13_inverse_near_the_magenta_limit() {
    let mut gpu = renderer();
    let (_, program) = builtin_programs()
        .into_iter()
        .find(|(name, _)| name == "ACES-LMT - ACES 1.3 Reference Gamut Compression (inverse)")
        .unwrap();
    // AP0 → AP1 → inverse compression → AP0 evaluated at 65 decimal digits
    // from the ACES primaries and the exact f32 input. The magenta denominator is about 9.526e-5.
    let rgb = [0.018, 0.002, 0.09];
    let reference = [-8.095855, -49.56684, -0.14207551];
    let cpu = program.apply_rgb(rgb);
    let start = gpu.colour_program(&program);
    let actual = run(&mut gpu, &[(rgb, start)])[0];
    eprintln!("reference {reference:?}, CPU {cpu:?}, GPU {actual:?}");
    for result in [cpu, actual] {
        assert!(result.iter().all(|v| v.is_finite()));
        assert!(off(reference, result) <= TOLERANCE, "{result:?}");
    }
    assert!(off(cpu, actual) <= TOLERANCE);
    // Scaling by powers of two preserves the AP1 channel ratios exactly.
    let inputs: Vec<_> = (-12..=12)
        .map(|e| (rgb.map(|v| v * 2.0_f32.powi(e)), start))
        .collect();
    for ((input, _), pixel) in inputs.iter().zip(run(&mut gpu, &inputs)) {
        let scale = input[2] / rgb[2];
        let expected = reference.map(|v| v * scale);
        let cpu = program.apply_rgb(*input);
        assert!(cpu.iter().chain(&pixel).all(|v| v.is_finite()));
        assert!(
            off(expected, pixel) <= TOLERANCE && off(cpu, pixel) <= TOLERANCE,
            "{input:?} {cpu:?} {pixel:?}"
        );
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let texture = gpu.programs.view.texture().as_core().unwrap();
        let held = std::sync::Arc::downgrade(&texture);
        drop(texture);
        let device = gpu.device.clone();
        drop(gpu);
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        assert!(
            held.upgrade().is_none(),
            "renderer retained the colour program texture"
        );
    }
}

/// A device that will not build the shader of the project's colour configuration leaves the frames that need it
/// undrawn and says why, as it did when the renderer made that shader itself (#2262); the other frames are drawn.
#[test]
fn a_frame_whose_configuration_the_device_refuses_says_why() {
    let mut gpu = renderer();
    let program = std::sync::Arc::new(programs().remove(0).1);
    let frame = |cst: Option<crate::LayerCst>| Prims {
        width: 8,
        height: 8,
        ops: vec![Op::Picture(PicturePrim {
            log: None,
            cst,
            paint: None,
            stroke_paint: None,
            transform: Affine::IDENTITY,
            size: [8.0, 8.0],
            radius: 0.0,
            border: 0.0,
            fill: [0.0; 4],
            stroke: [0.0; 4],
            opacity: 1.0,
            picture: 0,
            uv: [0.125, 0.0, 0.0, 0.125, 0.0, 0.0],
            dest: [0.0, 0.0, 8.0, 8.0],
        })],
        pictures: vec![std::sync::Arc::new(crate::media::Picture::new(
            8,
            8,
            crate::media::Layout::Rgba8,
            vec![128; 8 * 8 * 4],
            0,
        ))],
        cst_targets: vec![program.clone()],
        ..Default::default()
    };
    let configured = frame(Some(crate::LayerCst {
        source: [0.0; 2],
        target: [-1.0, 0.0],
        target_program: Some(program.key()),
        strength: 1.0,
    }));
    let target = gpu.target(8, 8).create_view(&Default::default());
    gpu.draw_target(&configured, &target);
    assert_eq!(gpu.refused_frame(), None);

    // a shader without the entry stands for one the backend's compiler refuses
    let broken = gpu
        .device
        .create_shader_module(wgpu::ShaderModuleDescriptor {
            label: None,
            source: wgpu::ShaderSource::Wgsl(
                "@vertex fn picture_vs() -> @builtin(position) vec4f { return vec4f(); }".into(),
            ),
        });
    gpu.config_pictures = pipelines::Apart::config(&gpu.device, &broken, &gpu.with_picture);
    gpu.draw_target(&configured, &target);
    let why = gpu.refused_frame().expect("the frame is refused");
    assert!(why.contains("config_picture_fs"), "{why}");
    gpu.draw_target(&frame(None), &target);
    assert_eq!(gpu.refused_frame(), None);
}

/// And one that will not build the shader of the blend modes that read their backdrop, which no frame waits for unless
/// it draws with it (#2401).
#[test]
fn a_frame_whose_blend_mode_the_device_refuses_says_why() {
    let mut gpu = renderer();
    let frame = |blend: crate::scene::LayerBlend| {
        let picture = || {
            Op::Picture(PicturePrim {
                log: None,
                cst: None,
                paint: None,
                stroke_paint: None,
                transform: Affine::IDENTITY,
                size: [8.0, 8.0],
                radius: 0.0,
                border: 0.0,
                fill: [0.0; 4],
                stroke: [0.0; 4],
                opacity: 1.0,
                picture: 0,
                uv: [0.125, 0.0, 0.0, 0.125, 0.0, 0.0],
                dest: [0.0, 0.0, 8.0, 8.0],
            })
        };
        let push = Op::Push {
            opacity: 1.0,
            clip: None,
            grade: None,
            blend,
            blend_space: None,
            mask: None,
            streak: None,
            blur: 0.0,
            warp: None,
            filter: None,
            displace: [0.0; 2],
            cached: None,
        };
        Prims {
            width: 8,
            height: 8,
            ops: vec![picture(), push, picture(), Op::Pop],
            pictures: vec![std::sync::Arc::new(crate::media::Picture::new(
                8,
                8,
                crate::media::Layout::Rgba8,
                vec![128; 8 * 8 * 4],
                0,
            ))],
            ..Default::default()
        }
    };
    let target = gpu.target(8, 8).create_view(&Default::default());
    // the GPU's own blending does this one: a film with no other never has the shader made (#2712)
    gpu.draw_target(&frame(crate::scene::LayerBlend::Screen), &target);
    assert!(!gpu.blend.is_made());
    gpu.draw_target(&frame(crate::scene::LayerBlend::Difference), &target);
    assert_eq!(gpu.refused_frame(), None);
    assert!(gpu.blend.is_made());

    // a shader without the entry stands for one the backend's compiler refuses
    let broken = gpu
        .device
        .create_shader_module(wgpu::ShaderModuleDescriptor {
            label: None,
            source: wgpu::ShaderSource::Wgsl(
                "@vertex fn layer_vs() -> @builtin(position) vec4f { return vec4f(); }".into(),
            ),
        });
    gpu.blend = pipelines::Apart::blend(&gpu.device, &broken, &gpu.with_layer);
    gpu.draw_target(&frame(crate::scene::LayerBlend::Difference), &target);
    let why = gpu.refused_frame().expect("the frame is refused");
    assert!(
        why.contains("the blend modes") && why.contains("blend_fs"),
        "{why}"
    );
    gpu.draw_target(&frame(crate::scene::LayerBlend::Screen), &target);
    assert_eq!(gpu.refused_frame(), None);
}
