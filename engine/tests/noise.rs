use moga_gpu::format::{Output, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

#[path = "../format/src/format/testing.rs"]
mod testing;

/// The film, whose `<Part>`s are files of their own.
fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

fn film(body: &str, w: u32, h: u32) -> String {
    format!(
        r##"export default (
  <Composition id="r" width={{{w}}} height={{{h}}} fps={{30}} duration={{2}} background="#000">
    {body}
  </Composition>
);"##
    )
}

struct Gpu(Renderer, Painter);

impl Gpu {
    fn new() -> Self {
        let instance =
            wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
        let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
        Self(Renderer::new(device, queue), Painter::new(false))
    }

    fn draw(&mut self, source: &str, t: f64) -> Vec<u8> {
        let out = compile(source);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(t);
        pollster::block_on(protocol::read(&mut self.1, &mut self.0, &frame, None))
            .unwrap()
            .2
    }
}

fn channel(pixels: &[u8], c: usize) -> Vec<u8> {
    pixels.chunks_exact(4).map(|p| p[c]).collect()
}

#[test]
fn a_noise_says_which_patterns_and_channels_it_has() {
    let bad = compile(&film(
        r#"<Noise id="n" w={64} h={64} type="perlin" />"#,
        64,
        64,
    ));
    let d = bad
        .diagnostics
        .iter()
        .find(|d| d.code == "bad-value")
        .unwrap();
    assert!(
        d.message.contains("fractal, turbulent, cells or grain"),
        "{}",
        d.message
    );
    let bad = compile(&film(
        r#"<Noise id="n" w={64} h={64} color="rgba" />"#,
        64,
        64,
    ));
    assert!(bad.diagnostics.iter().any(|d| d.code == "bad-value"));
}

/// Each pattern fills its box, is the same frame whichever is drawn first, moves only as it is told to (a fractal
/// with no `speed` holds; a grain boils every 1/rate s), and `color="rgb"` gives three different channels.
#[test]
fn noise_is_a_pure_function_of_time_and_seed() {
    let mut g = Gpu::new();
    for kind in ["fractal", "turbulent", "cells", "grain"] {
        let src = film(
            &format!(
                r#"<Noise id="n" x={{32}} y={{32}} w={{64}} h={{64}} type="{kind}" size={{8}} />"#
            ),
            64,
            64,
        );
        let later = g.draw(&src, 1.0);
        let first = g.draw(&src, 0.0);
        assert_eq!(
            g.draw(&src, 1.0),
            later,
            "{kind}: the same frame in any order"
        );
        let red = channel(&first, 0);
        let (lo, hi) = (red.iter().min().unwrap(), red.iter().max().unwrap());
        assert!(
            hi - lo > 40,
            "{kind}: a pattern, not a flat box ({lo}..{hi})"
        );
        assert_eq!(channel(&first, 1), red, "{kind}: mono");
        assert_eq!(first == later, kind != "grain", "{kind}: held or boiling");
    }
    let rgb = g.draw(
        &film(
            r#"<Noise id="n" x={32} y={32} w={64} h={64} color="rgb" size={8} />"#,
            64,
            64,
        ),
        0.0,
    );
    assert_ne!(channel(&rgb, 0), channel(&rgb, 1));
    assert_ne!(channel(&rgb, 1), channel(&rgb, 2));
    let moving = film(
        r#"<Noise id="n" x={32} y={32} w={64} h={64} size={8} speed={1} />"#,
        64,
        64,
    );
    assert_ne!(g.draw(&moving, 0.0), g.draw(&moving, 0.5));
    let other = film(
        r#"<Noise id="n" x={32} y={32} w={64} h={64} size={8} seed={3} />"#,
        64,
        64,
    );
    let base = film(
        r#"<Noise id="n" x={32} y={32} w={64} h={64} size={8} />"#,
        64,
        64,
    );
    assert_ne!(g.draw(&other, 0.0), g.draw(&base, 0.0));
}

/// A smooth noise moving a line by up to 300 px: drawn into half floats, the map moves neighbouring columns by less than a
/// pixel more or less, where 8 bits stepped them by 300 · 2 / 255 ≈ 2.4 px and combed the lines.
#[test]
fn a_noise_displacement_is_smooth_at_a_large_reach() {
    let mut g = Gpu::new();
    let pixels = g.draw(
        &film(
            r##"<Layer id="l" x={320} y={450}>
      <Noise id="map" w={640} h={900} size={600} octaves={1} color="rgb" />
      <Rect id="line" w={640} h={4} fill="#fff" />
      <Draw id="draw" in={[ref("line")]} />
      <Displace id="move" in={ref("draw")} map={ref("map")} x={0} y={300} />
      <Output id="out" in={ref("move")} />
    </Layer>"##,
            640,
            900,
        ),
        0.0,
    );
    // the line's centre in each column, from the brightness of its topmost run (where the map folds the line back on
    // itself, a loop lies under it)
    let centre = |x: usize| {
        let (mut sum, mut weight) = (0.0, 0.0);
        for y in 0..900 {
            let v = pixels[(y * 640 + x) * 4] as f64;
            if v == 0.0 && weight > 0.0 {
                break;
            }
            sum += v * y as f64;
            weight += v;
        }
        (weight > 0.0).then(|| sum / weight)
    };
    let centres: Vec<f64> = (0..640).filter_map(centre).collect();
    assert!(centres.len() > 600, "the line is drawn across");
    let step = centres
        .windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f64::max);
    assert!(step < 1.5, "neighbouring columns differ by {step:.2} px");
}

/// A noise's `size` is in canvas pixels: the same point of the canvas has the same value whatever its texture's pixels
/// are, drawn at its resolution, half of it, or inside a group scaled twice (as a 2x export or a larger preview draws
/// it). Counted in the texture's pixels, the grain was twice as fine scaled twice, and the preview and the export
/// differed.
#[test]
fn a_noise_is_the_same_at_any_scale_it_is_drawn() {
    let mut g = Gpu::new();
    let noise = |extra: &str| {
        format!(
            r#"<Noise id="n" x={{32}} y={{32}} w={{64}} h={{64}} size={{24}} octaves={{1}} seed={{3}} {extra} />"#
        )
    };
    let one = g.draw(&film(&noise(""), 64, 64), 0.0);
    let half = g.draw(&film(&noise("resolution={0.5}"), 64, 64), 0.0);
    let scaled = g.draw(
        &film(
            &format!(r#"<Part id="g" scale={{2}}>{}</Part>"#, noise("")),
            128,
            128,
        ),
        0.0,
    );
    let mean = |other: &dyn Fn(usize, usize) -> u8| {
        let mut sum = 0u64;
        for y in 2..62 {
            for x in 2..62 {
                sum += u64::from(one[(y * 64 + x) * 4].abs_diff(other(x, y)));
            }
        }
        sum as f64 / (60.0 * 60.0)
    };
    let at_half = mean(&|x, y| half[(y * 64 + x) * 4]);
    let at_twice = mean(&|x, y| scaled[((2 * y + 1) * 128 + 2 * x + 1) * 4]);
    assert!(
        at_half < 4.0,
        "half resolution: off by {at_half:.1} on average"
    );
    assert!(
        at_twice < 4.0,
        "scaled twice: off by {at_twice:.1} on average"
    );
}

/// PCG3D as the shader computes it, on whole numbers, so the same bits come out of every GPU.
fn pcg3d(mut v: [u32; 3]) -> [u32; 3] {
    for x in &mut v {
        *x = x.wrapping_mul(1664525).wrapping_add(1013904223);
    }
    let mix = |v: &mut [u32; 3]| {
        v[0] = v[0].wrapping_add(v[1].wrapping_mul(v[2]));
        v[1] = v[1].wrapping_add(v[2].wrapping_mul(v[0]));
        v[2] = v[2].wrapping_add(v[0].wrapping_mul(v[1]));
    };
    mix(&mut v);
    for x in &mut v {
        *x ^= *x >> 16;
    }
    mix(&mut v);
    v
}

/// The shader's hash of a lattice point and a seed: the first of its three numbers, in [0, 1).
fn hash(c: [i32; 3], seed: i64) -> f64 {
    let s = (seed as u32).wrapping_mul(3);
    let k = [0x9E3779B9u32, 0x85EBCA6B, 0xC2B2AE35];
    let v = pcg3d([0, 1, 2].map(|i| (c[i] as u32) ^ s.wrapping_mul(k[i])));
    f64::from(v[0] >> 8) / 16_777_216.0
}

/// What the output adds at a pixel before it rounds to 8 bits, in codes (colour.wgsl `dither`).
fn dither(x: usize, y: usize) -> f64 {
    let at = (x as f32 * 0.06711056 + y as f32 * 0.00583715).fract();
    f64::from(((52.982_919 * at).fract() - 0.5) * 0.8)
}

/// How far a drawn code may be from the value it is drawn from, the dither counted: half a code of rounding (NVIDIA's
/// rounds 0.56 down), and under 0.2 that the half floats of the noise's texture and the working texture cut off.
const ROUNDING: f64 = 0.8;

/// The hash is whole-number arithmetic: fixed results for a few points and seeds, and a grain of one-pixel cells
/// draws exactly them (a cell and a frame number are whole numbers too, even where `size={1.5}` puts a pixel's
/// centre on a cell's edge).
#[test]
fn a_noise_hashes_whole_numbers_and_draws_what_they_give() {
    assert_eq!(pcg3d([0, 0, 0]), [PCG_0[0], PCG_0[1], PCG_0[2]]);
    assert_eq!(pcg3d([1, 2, 3]), [PCG_123[0], PCG_123[1], PCG_123[2]]);
    for (c, seed, want) in HASHES {
        assert!(
            (hash(c, seed) - want).abs() < 1e-7,
            "{c:?} {seed}: {}",
            hash(c, seed)
        );
    }
    let mut g = Gpu::new();
    for (seed, size, at) in [(0, 1.0, 0.0), (5, 1.0, 0.5), (-3, 1.5, 0.0)] {
        let src = film(
            &format!(
                r#"<Noise id="n" x={{16}} y={{8}} w={{32}} h={{16}} type="grain" size={{{size}}} seed={{{seed}}} rate={{24}} />"#
            ),
            32,
            16,
        );
        let red = channel(&g.draw(&src, at), 0);
        let frame = (at * 24.0 + 1e-6).floor() as i32;
        for (i, &got) in red.iter().enumerate() {
            let (x, y) = ((i % 32) as f64 + 0.5, (i / 32) as f64 + 0.5);
            let cell = [
                (x / size + 1.0 / 4096.0).floor() as i32,
                (y / size + 1.0 / 4096.0).floor() as i32,
                frame,
            ];
            let want = hash(cell, seed) * 255.0 + dither(i % 32, i / 32);
            assert!(
                (f64::from(got) - want).abs() <= ROUNDING,
                "seed {seed} size {size} pixel {i}: {got} against {want:.1}"
            );
        }
    }
}

/// A few pixels of each pattern, as drawn when the hash became whole numbers: a change to any of them changes films.
#[test]
fn each_noise_draws_the_pixels_it_did() {
    let mut g = Gpu::new();
    for (kind, want) in PIXELS {
        let src = film(
            &format!(
                r#"<Noise id="n" x={{32}} y={{32}} w={{64}} h={{64}} type="{kind}" size={{16}} seed={{4}} color="rgb" />"#
            ),
            64,
            64,
        );
        let got = g.draw(&src, 0.5);
        let picked: Vec<[u8; 3]> = SPOTS
            .iter()
            .map(|&(x, y)| {
                let p = (y * 64 + x) * 4;
                [got[p], got[p + 1], got[p + 2]]
            })
            .collect();
        for (g, w) in picked.iter().zip(want) {
            for c in 0..3 {
                assert!(g[c].abs_diff(w[c]) <= 2, "{kind}: {picked:?}");
            }
        }
    }
}

const SPOTS: [(usize, usize); 4] = [(3, 5), (20, 40), (41, 13), (60, 60)];

// worked out apart from the engine (PCG3D by hand, in Python's whole numbers)
const PCG_0: [u32; 3] = [2611992518, 2833812075, 1058359340];
const PCG_123: [u32; 3] = [4204755366, 1223881804, 1500469937];
const HASHES: [([i32; 3], i64, f64); 4] = [
    ([0, 0, 0], 0, 0.6081518530845642),
    ([7, -2, 11], 0, 0.5365868806838989),
    ([7, -2, 11], 5, 0.1992650032043457),
    ([-40, 13, 9972], -3, 0.8951376676559448),
];
const PIXELS: [(&str, [[u8; 3]; 4]); 4] = [
    (
        "fractal",
        [
            [82, 112, 118],
            [107, 155, 132],
            [76, 164, 141],
            [196, 121, 137],
        ],
    ),
    (
        "turbulent",
        [[98, 127, 50], [57, 81, 70], [123, 82, 129], [136, 30, 57]],
    ),
    (
        "cells",
        [
            [148, 58, 109],
            [141, 72, 86],
            [106, 167, 175],
            [62, 180, 140],
        ],
    ),
    (
        "grain",
        [
            [232, 48, 106],
            [100, 166, 41],
            [90, 247, 59],
            [14, 152, 241],
        ],
    ),
];

/// `speed` and `rate` are one value each: the pattern at t is the value times t, so a key would make it jump.
#[test]
fn a_noise_refuses_keys_on_its_speed_and_rate() {
    for attr in ["speed", "rate"] {
        let out = compile(&film(
            &format!(
                r#"<Noise id="n" w={{64}} h={{64}} {attr}={{[{{ at: 0, value: 2 }}, {{ at: 1, value: 4 }}]}} />"#
            ),
            64,
            64,
        ));
        assert!(
            out.diagnostics.iter().any(|d| d.code == "not-keyframeable"),
            "{attr}: {:?}",
            out.diagnostics
        );
    }
}

/// A still pattern (no evolution, no speed) differs between seeds at its lattice points too: at a whole depth
/// gradient noise is 0 at every one, whatever the seed, a regular grid a displacement would show. Drawn at half
/// resolution with `size={1}`, every texel's centre is a lattice point.
#[test]
fn a_still_noise_differs_between_seeds_at_its_lattice_points() {
    let mut g = Gpu::new();
    for kind in ["fractal", "turbulent"] {
        let draw = |g: &mut Gpu, seed: i64| {
            channel(
                &g.draw(
                    &film(
                        &format!(r#"<Noise id="n" x={{16}} y={{16}} w={{32}} h={{32}} type="{kind}" size={{1}} resolution={{0.5}} octaves={{1}} seed={{{seed}}} />"#),
                        32,
                        32,
                    ),
                    0.0,
                ),
                0,
            )
        };
        let (a, b) = (draw(&mut g, 1), draw(&mut g, 2));
        let differ = a.iter().zip(&b).filter(|(x, y)| x != y).count();
        assert!(
            differ > a.len() / 2,
            "{kind}: {differ} of {} pixels differ",
            a.len()
        );
        assert!(a.iter().any(|&v| v != a[0]), "{kind}: a flat picture");
    }
}

/// Seeds past 2^24, which a float would merge with their neighbours, draw pictures of their own.
#[test]
fn large_neighbouring_seeds_draw_different_pictures() {
    let mut g = Gpu::new();
    let draw = |g: &mut Gpu, seed: i64| {
        g.draw(
            &film(&format!(r#"<Noise id="n" x={{16}} y={{16}} w={{32}} h={{32}} type="grain" size={{1}} seed={{{seed}}} />"#), 32, 32),
            0.0,
        )
    };
    let (a, b) = (draw(&mut g, 20261223), draw(&mut g, 20261224));
    assert_ne!(a, b);
    // and each is the hash of its own seed
    let red = channel(&a, 0);
    let want = hash([0, 0, 0], 20261223) * 255.0 + dither(0, 0);
    assert!((f64::from(red[0]) - want).abs() <= ROUNDING);
}

/// Random noises drawn one after another by one renderer: every kind, seed, size, octaves, evolution, speed, rate,
/// contrast, brightness, colour, box and resolution, and a `<Shader>` of the same id between them, whose texture holds
/// 8 bits where a noise's holds half floats. Each frame is the same bytes drawn again in another order, and by a
/// renderer that has drawn nothing else; a mono noise is grey; a grain's pixels are its cells' hashes.
#[test]
fn random_noises_draw_the_same_frame_in_any_order() {
    let mut state = 20261223u32;
    let mut roll = |n: u32| {
        state = state.wrapping_mul(1664525).wrapping_add(1013904223);
        (state >> 8) % n
    };
    struct Case {
        source: String,
        at: f64,
        mono: bool,
        grain: Option<(i64, f64, i32)>,
    }
    let cases: Vec<Case> = (0..60)
        .map(|k| {
            let at = f64::from(roll(60)) / 30.0;
            // even sizes about a whole centre, so the box covers whole pixels
            let (w, h) = (2 * (4 + roll(29)), 2 * (4 + roll(29)));
            if k % 7 == 6 {
                let body = format!(
                    r#"<Shader id="n" x={{32}} y={{32}} w={{{w}}} h={{{h}}} frag="precision highp float; void main() {{ gl_FragColor = vec4(fract(gl_FragCoord.x / 9.0), 0.5, 0.25, 1.0); }}" />"#
                );
                let source = film(&body, 64, 64);
                return Case { source, at, mono: false, grain: None };
            }
            let kind = ["fractal", "turbulent", "cells", "grain"][roll(4) as usize];
            let seed = [0, 1, -1, 7, -40, 16_777_217, 20_261_223, -2_147_483_648][roll(8) as usize];
            let size = [1.0, 1.5, 2.0, 3.0, 16.0, 80.0][roll(6) as usize];
            let rate = [1, 12, 24, 60][roll(4) as usize];
            let mono = roll(2) == 0;
            // a plain square one, whose grain can be told from its hash
            let plain = roll(2) == 0;
            let h = if plain { w } else { h };
            let look = if plain {
                String::new()
            } else {
                format!(
                    "contrast={{{}}} brightness={{{}}} octaves={{{}}} roughness={{{}}} evolution={{{}}} speed={{{}}} resolution={{{}}}",
                    [0.0, 0.5, 3.0, 100.0][roll(4) as usize],
                    [-1.0, -0.2, 0.3, 1.0][roll(4) as usize],
                    1 + roll(10),
                    [0.0, 0.5, 1.0][roll(3) as usize],
                    [-3.0, 0.0, 0.5, 100.0][roll(4) as usize],
                    [-1.0, 0.0, 2.0][roll(3) as usize],
                    [0.05, 0.5, 1.0][roll(3) as usize],
                )
            };
            let colour = if mono { "mono" } else { "rgb" };
            let source = film(
                &format!(
                    r#"<Noise id="n" x={{32}} y={{32}} w={{{w}}} h={{{h}}} type="{kind}" seed={{{seed}}} size={{{size}}} rate={{{rate}}} color="{colour}" {look} />"#
                ),
                64,
                64,
            );
            let frame = (at * f64::from(rate) + 1e-6).floor() as i32;
            let grain = (kind == "grain" && plain).then_some((seed, size, frame));
            Case { source, at, mono, grain }
        })
        .collect();

    let mut g = Gpu::new();
    let first: Vec<Vec<u8>> = cases.iter().map(|c| g.draw(&c.source, c.at)).collect();
    let mut order: Vec<usize> = (0..cases.len()).collect();
    for i in (1..order.len()).rev() {
        order.swap(i, roll(i as u32 + 1) as usize);
    }
    let mut fresh = Gpu::new();
    for &i in &order {
        let c = &cases[i];
        assert!(g.draw(&c.source, c.at) == first[i], "again: {}", c.source);
        assert!(
            fresh.draw(&c.source, c.at) == first[i],
            "fresh: {}",
            c.source
        );
    }
    let mut grains = 0;
    for (c, pixels) in cases.iter().zip(&first) {
        let red = channel(pixels, 0);
        if c.mono {
            assert_eq!(red, channel(pixels, 1), "{}", c.source);
            assert_eq!(red, channel(pixels, 2), "{}", c.source);
        }
        let Some((seed, size, frame)) = c.grain else {
            continue;
        };
        grains += 1;
        // the box's top left: the first column with a pixel of the box (outside it the picture is black)
        let edge = (0..32)
            .find(|&k| red[k * 64..k * 64 + 64].iter().any(|&v| v > 0))
            .unwrap();
        for y in edge..64 - edge {
            for x in edge..64 - edge {
                let cell =
                    |v: usize| (((v - edge) as f64 + 0.5) / size + 1.0 / 4096.0).floor() as i32;
                let want = hash([cell(x), cell(y), frame], seed) * 255.0 + dither(x, y);
                let got = f64::from(red[y * 64 + x]);
                assert!(
                    (got - want).abs() <= ROUNDING,
                    "({x}, {y}): {got} against {want:.1}: {}",
                    c.source
                );
            }
        }
    }
    assert!(grains > 0, "no plain grain was drawn");
}
