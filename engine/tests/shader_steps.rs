//! A filter drawn in steps (docs/decisions/nodes.md, `<Step>`), drawn on the GPU.
use std::collections::HashMap;

use moga_gpu::format::compile_files;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

const SIZE: usize = 200;

fn renderer() -> Renderer {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    Renderer::new(device, queue)
}

/// A 40 px square in the middle of a 200 px film, through the filters `effects`, the last named `out`.
fn film(
    background: &str,
    layer: &str,
    square: &str,
    effects: &str,
    out: &str,
) -> moga_gpu::format::Comp {
    let bloom = include_str!("../library/shaders/bloom.tsx");
    let main = format!(
        r##"import Bloom from './bloom.tsx';
export default (
  <Composition id="film" width={{200}} height={{200}} fps={{30}} duration={{2}} {background}>
    <Layer id="l" x={{100}} y={{100}} {layer}>
      {square}
      <Draw id="draw" in={{[ref("r")]}} />
      {effects}
      <Output id="o" in={{ref("{out}")}} />
    </Layer>
  </Composition>
);"##
    );
    let files = HashMap::from([("bloom.tsx", bloom), ("main.tsx", main.as_str())]);
    let out = compile_files("main.tsx", &|p: &str| files.get(p).map(|s| s.to_string()));
    assert!(out.diagnostics.is_empty(), "{:#?}", out.diagnostics);
    out.comp.unwrap()
}

const SQUARE: &str = r##"<Rect id="r" w={40} h={40} fill="#ffffff" />"##;

fn draw(gpu: &mut Renderer, comp: &moga_gpu::format::Comp, t: f64) -> Vec<[u8; 4]> {
    let mut painter = Painter::new(false);
    let frame = comp.frame(t);
    pollster::block_on(protocol::read(&mut painter, gpu, &frame, None))
        .unwrap()
        .2
        .chunks(4)
        .map(|p| [p[0], p[1], p[2], p[3]])
        .collect()
}

fn at(px: &[[u8; 4]], x: usize, y: usize) -> [u8; 4] {
    px[y * SIZE + x]
}

#[test]
fn a_legacy_filter_without_uin_does_not_decode_its_midtones() {
    let mut gpu = renderer();
    let mut pixel = |mode: &str| {
        let effect = format!(
            r#"<Shader id="s" in={{ref("draw")}} {mode} frag="void main() {{ gl_FragColor = vec4(0.5, 0.25, 0.0, 1.0); }}" />"#
        );
        let comp = film("", "", SQUARE, &effect, "s");
        at(&draw(&mut gpu, &comp, 0.0), 100, 100)
    };
    let legacy = pixel("");
    let linear = pixel("linear");
    for (a, b) in legacy.into_iter().zip(linear) {
        assert!(a.abs_diff(b) <= 1, "{legacy:?} vs {linear:?}");
    }
}

#[test]
fn a_fixed_picture_reports_its_exact_size() {
    let effect = kept(1.0, 1.0, "")
        .replace("resolution={1}", "w={17} h={9}")
        .replace(
            " * uGain;",
            " * uGain * float(uRes.x == 17.0 && uRes.y == 9.0);",
        );
    let comp = film("", "", SQUARE, &effect, "s");
    assert!(at(&draw(&mut renderer(), &comp, 0.0), 100, 100)[0] > 245);
}

#[test]
fn a_step_and_its_filter_sample_a_picture_supplied_by_the_host() {
    use moga_gpu::media::{Layout, Media, Picture};
    let effect = r#"<Shader id="s" in={ref("draw")} uA={ref("a")} uFile="media/test.png" frag="uniform sampler2D uFile; uniform sampler2D uA; void main() { vec2 uv = gl_FragCoord.xy / uRes; gl_FragColor = texture2D(uA, uv) * texture2D(uFile, uv); }">
      <Step id="a" w={17} h={9} uFile="media/test.png" frag="uniform sampler2D uFile; uniform sampler2D uIn; void main() { vec2 uv = gl_FragCoord.xy / uRes; gl_FragColor = texture2D(uIn, uv) * texture2D(uFile, uv); }" />
    </Shader>"#;
    let frame = film("", "", SQUARE, effect, "s").frame(0.);
    let mut painter = Painter::new(false);
    struct Host;
    impl moga_gpu::media::Backend for Host {
        fn name(&self) -> &'static str {
            "host"
        }
        fn fed(&self) -> bool {
            true
        }
        fn open_clip(
            &self,
            _: &std::path::Path,
            _: Option<moga_gpu::colour::Source>,
        ) -> Result<Box<dyn moga_gpu::media::Decoder>, moga_gpu::media::Error> {
            unreachable!()
        }
    }
    painter.media = Some(Media::new(Box::new(Host), "."));
    painter.paint(&frame);
    let media = painter.media.as_mut().unwrap();
    let wants = media.wants();
    assert_eq!(wants.len(), 1);
    assert!(wants[0].open && wants[0].src == "media/test.png");
    media.insert(
        "media/test.png",
        -1,
        Picture::new(1, 1, Layout::Rgba8, vec![255, 0, 0, 255], 0),
    );
    let mut gpu = renderer();
    let pixels = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
        .unwrap()
        .2;
    let center = (100 * SIZE + 100) * 4;
    assert_eq!(&pixels[center..center + 4], &[255, 0, 0, 255]);

    let dir = std::env::temp_dir().join(format!("moga-shader-picture-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    std::fs::create_dir(dir.join("media")).unwrap();
    let file = dir.join("media/test.png");
    image::RgbaImage::from_pixel(1, 1, image::Rgba([255, 0, 0, 255]))
        .save(&file)
        .unwrap();
    let mut native = Painter::new(false);
    native.media = Some(Media::new(moga_gpu::media::native(), &dir));
    let decoded = pollster::block_on(protocol::read(&mut native, &mut gpu, &frame, None));
    std::fs::remove_file(file).unwrap();
    std::fs::remove_dir(dir.join("media")).unwrap();
    std::fs::remove_dir(dir).unwrap();
    assert_eq!(decoded.unwrap().2, pixels);
}

/// Two steps and a filter that shows what they kept: the layer's picture times `gain`, then divided by it again.
fn kept(gain: f64, resolution: f64, linear: &str) -> String {
    format!(
        r#"<Shader id="s" in={{ref("draw")}} {linear} uB={{ref("b")}} uGain={{{gain}}} frag="uniform sampler2D uB; uniform float uGain; void main() {{ gl_FragColor = texture2D(uB, gl_FragCoord.xy / uRes) / uGain; }}">
        <Step id="a" resolution={{{resolution}}} uGain={{{gain}}} frag="uniform sampler2D uIn; uniform float uGain; void main() {{ gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes) * uGain; }}" />
        <Step id="b" resolution={{{resolution}}} uA={{ref("a")}} frag="uniform sampler2D uA; void main() {{ gl_FragColor = texture2D(uA, gl_FragCoord.xy / uRes); }}" />
      </Shader>"#
    )
}

#[test]
fn a_step_keeps_what_it_wrote_past_one_and_where_it_wrote_it() {
    let mut gpu = renderer();
    // a gradient both ways, so a picture upside down, moved or rounded to 8 bits is seen
    let square =
        r##"<Rect id="r" w={120} h={80} fill="linear-gradient(30deg, #102040, #f0c080)" />"##;
    let plain = draw(
        &mut gpu,
        &film(r##"background="#000""##, "", square, "", "draw"),
        0.0,
    );
    for linear in ["", "linear"] {
        for gain in [1.0, 40.0, 0.02] {
            let stepped = draw(
                &mut gpu,
                &film(
                    r##"background="#000""##,
                    "",
                    square,
                    &kept(gain, 1.0, linear),
                    "s",
                ),
                0.0,
            );
            let worst = plain
                .iter()
                .zip(&stepped)
                .flat_map(|(a, b)| (0..4).map(move |k| a[k].abs_diff(b[k])))
                .max()
                .unwrap();
            assert!(worst <= 1, "{linear} × {gain}: {worst}");
        }
    }
    // at half the size it is softer, and still in its place
    let half = draw(
        &mut gpu,
        &film(
            r##"background="#000""##,
            "",
            square,
            &kept(1.0, 0.5, "linear"),
            "s",
        ),
        0.0,
    );
    for (x, y) in [(60, 80), (100, 100), (140, 120)] {
        let (a, b) = (at(&plain, x, y), at(&half, x, y));
        assert!(
            (0..3).all(|k| a[k].abs_diff(b[k]) <= 3),
            "{x} {y}: {a:?} {b:?}"
        );
    }
}

#[test]
fn bloom_reaches_past_the_picture_as_far_as_it_says() {
    let mut gpu = renderer();
    let lit = |radius: f64| {
        film(
            r##"background="#000""##,
            "",
            SQUARE,
            &format!(r#"<Bloom id="b" in={{ref("draw")}} radius={{{radius}}} intensity={{2}} />"#),
            "b",
        )
    };
    let px = draw(&mut gpu, &lit(40.0), 0.0);
    // the square ends at 80: lit outside it, less with distance, and dark past the radius
    let [near, far, past] = [74, 60, 36].map(|x| at(&px, x, 100)[0]);
    assert!(near > 60 && far > 4 && near > far, "{near} {far}");
    assert_eq!(past, 0);
    // even all round
    for (a, b) in [
        ((74, 100), (125, 100)),
        ((100, 74), (100, 125)),
        ((74, 100), (100, 74)),
    ] {
        assert!(
            at(&px, a.0, a.1)[0].abs_diff(at(&px, b.0, b.1)[0]) <= 2,
            "{a:?} {b:?}"
        );
    }
    // none at no radius outside it
    assert_eq!(at(&draw(&mut gpu, &lit(0.0), 0.0), 74, 100)[0], 0);
}

#[test]
fn a_size_in_px_looks_the_same_however_large_the_layer_is_drawn() {
    let mut gpu = renderer();
    let of = |layer: &str, square: &str, radius: f64| {
        film(
            r##"background="#000""##,
            layer,
            square,
            &format!(r#"<Bloom id="b" in={{ref("draw")}} radius={{{radius}}} />"#),
            "b",
        )
    };
    let whole = draw(&mut gpu, &of("", SQUARE, 40.0), 0.0);
    // twice the drawing at half the scale
    let double = r##"<Rect id="r" w={80} h={80} fill="#ffffff" />"##;
    let halved = draw(&mut gpu, &of("scale={0.5}", double, 80.0), 0.0);
    for x in 40..100 {
        let (a, b) = (at(&whole, x, 100)[0], at(&halved, x, 100)[0]);
        assert!(a.abs_diff(b) <= 2, "{x}: {a} {b}");
    }
}

#[test]
fn bloom_over_nothing_is_light_that_thins_out() {
    let mut gpu = renderer();
    let px = draw(
        &mut gpu,
        &film(
            "",
            "",
            SQUARE,
            r##"<Bloom id="b" in={ref("draw")} radius={40} tint="#ff8040" />"##,
            "b",
        ),
        0.0,
    );
    let mut before = 255;
    for x in (40..80).rev() {
        let [r, g, b, a] = at(&px, x, 100);
        // premultiplied: never brighter than its cover, its colour kept, thinner outward
        assert!(
            r <= a && g <= r && b <= g && a <= before,
            "{x}: {:?}",
            [r, g, b, a]
        );
        before = a;
    }
    assert!(at(&px, 74, 100)[3] > 20);
}

#[test]
fn a_frame_is_the_same_in_any_order_and_beside_another_of_its_kind() {
    let comp = film(
        r##"background="#000""##,
        "",
        SQUARE,
        r#"<Bloom id="b" in={ref("draw")} radius={[{ at: 0, value: 10 }, { at: 2, value: 90 }]} />
      <Bloom id="c" in={ref("b")} radius={(t) => 5 + 20 * t} intensity={0.5} />"#,
        "c",
    );
    let times = [0.0, 0.5, 1.0, 1.5];
    let cold: Vec<_> = times
        .iter()
        .map(|&t| draw(&mut renderer(), &comp, t))
        .collect();
    let mut gpu = renderer();
    for i in [3, 0, 2, 1, 1, 3] {
        assert!(draw(&mut gpu, &comp, times[i]) == cold[i], "{}", times[i]);
    }
}

#[test]
fn a_film_drawn_smaller_looks_the_same() {
    let comp = film(
        r##"background="#000""##,
        "",
        SQUARE,
        r#"<Bloom id="b" in={ref("draw")} radius={48} intensity={2} />"#,
        "b",
    );
    let mut gpu = renderer();
    let mut luma = |size: Option<(u32, u32)>| {
        let (w, _, bytes) = pollster::block_on(protocol::planes(
            &mut Painter::new(false),
            &mut gpu,
            &mut None,
            &comp.frame(0.0),
            size,
        ))
        .unwrap();
        (w as usize, bytes)
    };
    let (w, whole) = luma(None);
    let (h, half) = luma(Some((100, 100)));
    assert_eq!((w, h), (200, 100));
    // through the middle, off the square's own edge (80 to 120), where half the pixels cannot hold it. A step at a
    // quarter of half the size has pixels 8 px of the film wide, so the light's thin end is a little wider
    let worst = (10..38)
        .chain(62..90)
        .map(|x| {
            let full = (whole[100 * w + 2 * x] as i32 + whole[100 * w + 2 * x + 1] as i32) / 2;
            (full - half[50 * h + x] as i32).abs()
        })
        .max()
        .unwrap();
    assert!(worst <= 5, "{worst}");
}
