use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

const W: usize = 640;
const H: usize = 480;

/// A large path (many segments, many rows) is drawn in bands of rows, each pixel reading only the segments that can
/// cross its row: every row still covers exactly its chord of the shape, turned or not, whatever band it falls in.
#[test]
fn a_large_path_covers_each_row_as_its_outline_says() {
    // a round outline, and a long thin strand of a few segments turned across many rows
    for (sides, rx, ry) in [(720, 200.0, 200.0), (20, 260.0, 30.0)] {
        rows_cover_the_outline(sides, rx, ry);
    }
}

fn rows_cover_the_outline(sides: usize, rx: f64, ry: f64) {
    let (cx, cy) = (320.0, 240.0);
    let corner = |i: usize| {
        let a = std::f64::consts::TAU * i as f64 / sides as f64;
        (rx * a.cos(), ry * a.sin())
    };
    let d: String = (0..sides)
        .map(|i| {
            let (x, y) = corner(i);
            format!("{}{x:.4} {y:.4} ", if i == 0 { "M" } else { "L" })
        })
        .collect::<String>()
        + "Z";
    for rotate in [0.0, 33.0, 60.0] {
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
            // the outline's width at a height, from its corners as drawn (turned about its origin, then placed)
            let (sin, cos) = (rotate as f64).to_radians().sin_cos();
            let at = |i: usize| {
                let (x, y) = corner(i % sides);
                (cx + x * cos - y * sin, cy + x * sin + y * cos)
            };
            let chord = |yy: f64| {
                let mut xs: Vec<f64> = (0..sides)
                    .filter_map(|i| {
                        let ((x0, y0), (x1, y1)) = (at(i), at(i + 1));
                        ((y0 <= yy) != (y1 <= yy)).then(|| x0 + (yy - y0) / (y1 - y0) * (x1 - x0))
                    })
                    .collect();
                xs.sort_by(f64::total_cmp);
                xs.chunks(2)
                    .map(|p| p.get(1).map_or(0., |b| b - p[0]))
                    .sum::<f64>()
            };
            let want = (0..64)
                .map(|k| chord(y as f64 + (k as f64 + 0.5) / 64.0))
                .sum::<f64>()
                / 64.0;
            assert!(
                (got - want).abs() < 1.0,
                "{sides} sides, turned {rotate}°, row {y}: covers {got:.2} px, the chord is {want:.2}"
            );
        }
    }
}
