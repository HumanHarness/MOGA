use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

const W: usize = 480;
const H: usize = 240;

/// A white bar `bar` px wide and the frame's height, at the frame's middle, blurred by σ = `radius`: the middle row.
fn blurred_row(bar: f64, radius: f64) -> Vec<f64> {
    let src = format!(
        r##"export default (
  <Composition id="c" width={{{W}}} height={{{H}}} fps={{30}} duration={{1}} background="#000">
    <Layer id="l">
      <Rect id="bar" x={{{x}}} y={{{y}}} w={{{bar}}} h={{{h}}} fill="#fff" />
      <Draw id="draw" in={{[ref("bar")]}} />
      <Blur id="b" in={{ref("draw")}} radius={{{radius}}} />
      <Output id="out" in={{ref("b")}} />
    </Layer>
  </Composition>
);"##,
        x = W / 2,
        y = H / 2,
        h = H * 4,
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let rgba = pollster::block_on(protocol::read(
        &mut painter,
        &mut gpu,
        &out.comp.unwrap().frame(0.),
        None,
    ))
    .unwrap()
    .2;
    let row = H / 2;
    (0..W).map(|x| linear(rgba[(row * W + x) * 4])).collect()
}

fn linear(v: u8) -> f64 {
    let c = v as f64 / 255.0;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// The bar from `a` to `b` (px) blurred by a Gaussian of σ, at pixel centre x: what the blur should give, in linear
/// light (the frame blends in linear light).
fn exact(x: usize, a: f64, b: f64, sigma: f64) -> f64 {
    let cdf = |v: f64| 0.5 * (1.0 + erf(v / (sigma * std::f64::consts::SQRT_2)));
    let c = x as f64 + 0.5;
    cdf(b - c) - cdf(a - c)
}

// Abramowitz and Stegun 7.1.26: within 1.5e-7
fn erf(x: f64) -> f64 {
    let t = 1.0 / (1.0 + 0.3275911 * x.abs());
    let y = 1.0
        - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
            + 0.254829592)
            * t
            * (-x * x).exp();
    y.copysign(x)
}

/// A wide blur, drawn on a small copy, is the Gaussian it says: a bar's edges fall off as the exact curve does.
#[test]
fn a_wide_blur_is_the_gaussian_it_names() {
    for (bar, sigma) in [(60.0, 12.0), (60.0, 30.0), (2.0, 40.0)] {
        let row = blurred_row(bar, sigma);
        let (a, b) = (W as f64 / 2.0 - bar / 2.0, W as f64 / 2.0 + bar / 2.0);
        // away from the frame's edges, which extend the last pixel
        let worst = (100..W - 100)
            .map(|x| (row[x] - exact(x, a, b, sigma)).abs())
            .fold(0.0, f64::max);
        let peak = exact(W / 2, a, b, sigma);
        // within 2 % of the peak: 8-bit steps in the dark tail are larger than that in linear light
        assert!(
            worst <= 0.02 * peak.max(0.05) + 0.004,
            "σ {sigma}, bar {bar}: off by {worst:.4} (peak {peak:.4})"
        );
    }
}

/// A colour far wider than the frame, blurred wide: every pixel keeps the colour, the last rows and columns too. The
/// small copy's last texel stands partly past the frame when its side is not a multiple of the scale; drawn only
/// within the layer's own bounds it was never filled, and the blur spread its emptiness over the bottom and right.
#[test]
fn a_wide_blur_keeps_an_even_colour_to_the_frames_edges() {
    for (w, h, radius) in [(1920, 1080, 80), (1080, 1350, 150)] {
        let src = format!(
            r##"export default (
  <Composition id="c" width={{{w}}} height={{{h}}} fps={{30}} duration={{1}} background="#000">
    <Layer id="l">
      <Rect id="fill" x={{{x}}} y={{{y}}} w={{{fw}}} h={{{fh}}} fill="#3080c0" />
      <Draw id="draw" in={{[ref("fill")]}} />
      <Blur id="b" in={{ref("draw")}} radius={{{radius}}} />
      <Output id="out" in={{ref("b")}} />
    </Layer>
  </Composition>
);"##,
            x = w / 2,
            y = h / 2,
            fw = w * 4,
            fh = h * 4,
        );
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let instance =
            wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
        let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        let mut painter = Painter::new(false);
        let rgba = pollster::block_on(protocol::read(
            &mut painter,
            &mut gpu,
            &out.comp.unwrap().frame(0.),
            None,
        ))
        .unwrap()
        .2;
        let want = [0x30u8, 0x80, 0xc0];
        let worst = rgba
            .chunks(4)
            .enumerate()
            .map(|(i, p)| {
                (
                    want.iter()
                        .zip(p)
                        .map(|(a, b)| a.abs_diff(*b))
                        .max()
                        .unwrap(),
                    i,
                )
            })
            .max()
            .unwrap();
        assert!(
            worst.0 <= 1,
            "{w}×{h} at σ {radius}: off by {} at ({}, {})",
            worst.0,
            worst.1 % w,
            worst.1 / w
        );
    }
}
