use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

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
      <Noise id="map" w={640} h={900} size={400} octaves={1} color="rgb" />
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
            &format!(r#"<Group id="g" scale={{2}}>{}</Group>"#, noise("")),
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
