use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

const W: usize = 640;
const H: usize = 480;

/// A large path (many segments, many rows) is drawn in bands of rows, each pixel reading only the segments that can
/// cross its row: every row still covers exactly its chord of the shape, turned or not, whatever band it falls in.
#[test]
fn a_large_path_covers_each_row_as_its_outline_says() {
    let (cx, cy, r) = (320.0, 240.0, 200.0);
    let sides = 720;
    let d: String = (0..sides)
        .map(|i| {
            let a = std::f64::consts::TAU * i as f64 / sides as f64;
            format!(
                "{}{:.4} {:.4} ",
                if i == 0 { "M" } else { "L" },
                r * a.cos(),
                r * a.sin()
            )
        })
        .collect::<String>()
        + "Z";
    for rotate in [0.0, 33.0] {
        let src = format!(
            r##"export default (<Composition id="c" width={{{W}}} height={{{H}}} fps={{30}} duration={{1}} background="#000">
  <Path id="p" d="{d}" x={{{cx}}} y={{{cy}}} fill="#fff" rotate={{{rotate}}} />
</Composition>);"##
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
        // linear-light coverage of each pixel, summed along each row
        let lin = |v: u8| {
            let c = v as f64 / 255.0;
            if c <= 0.04045 {
                c / 12.92
            } else {
                ((c + 0.055) / 1.055).powf(2.4)
            }
        };
        for y in 0..H {
            let got: f64 = (0..W).map(|x| lin(rgba[(y * W + x) * 4])).sum();
            // the circle's area within the row: its chord averaged over the row's height (a 720-gon is within
            // 0.002 px of the circle)
            let chord = |yy: f64| {
                let dy = (yy - cy).abs();
                if dy < r {
                    2.0 * (r * r - dy * dy).sqrt()
                } else {
                    0.0
                }
            };
            let want = (0..64)
                .map(|k| chord(y as f64 + (k as f64 + 0.5) / 64.0))
                .sum::<f64>()
                / 64.0;
            assert!(
                (got - want).abs() < 1.0,
                "turned {rotate}°, row {y}: covers {got:.2} px, the chord is {want:.2}"
            );
        }
    }
}
