use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

/// Four 8 px wide stripes of grey (display values 0–255), graded by `grade` (its props), as the frame's bytes.
fn graded(greys: [u8; 4], grade: &str) -> Vec<[u8; 4]> {
    let stripes: String = greys
        .iter()
        .enumerate()
        .map(|(i, g)| {
            format!(
                r##"<Rect id="s{i}" x={{{}}} y={{4}} w={{8}} h={{8}} fill="#{g:02x}{g:02x}{g:02x}" />"##,
                i * 8 + 4
            )
        })
        .collect();
    let grade = if grade.is_empty() {
        String::new()
    } else {
        format!(r#"<Grade id="g" {grade} />"#)
    };
    let src = format!(
        r##"export default (<Composition id="film" width={{32}} height={{8}} background="#000">{stripes}{grade}</Composition>);"##
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let frame = out.comp.unwrap().frame(0.);
    let bytes = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
        .unwrap()
        .2;
    // the middle of each stripe
    (0..4)
        .map(|i| {
            let at = (4 * 32 + i * 8 + 4) * 4;
            [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]
        })
        .collect()
}

fn near(got: [u8; 4], want: [u8; 3], by: u8) -> bool {
    (0..3).all(|k| got[k].abs_diff(want[k]) <= by)
}

#[test]
fn neutral_levels_change_nothing() {
    let greys = [0x00, 0x40, 0x99, 0xff];
    assert_eq!(
        graded(
            greys,
            r#"inputBlack={0} inputWhite={1} gamma={1} outputBlack={0} outputWhite={1}"#
        ),
        graded(greys, "")
    );
}

#[test]
fn levels_stretch_the_input_range_to_the_output_range() {
    // 0.2 to 0.6 in becomes 0 to 1: 0.4 (0x66) is half way
    let got = graded(
        [0x33, 0x66, 0x99, 0xcc],
        r#"inputBlack={0.2} inputWhite={0.6}"#,
    );
    assert!(near(got[0], [0, 0, 0], 1), "{got:?}");
    assert!(near(got[1], [128, 128, 128], 1), "{got:?}");
    assert!(near(got[2], [255, 255, 255], 0), "{got:?}");
    // gamma 2 raises the middle to 0.5^(1/2); the output range lifts black and lowers white
    let got = graded(
        [0x00, 0x80, 0xff, 0xff],
        r#"gamma={2} outputBlack={0.2} outputWhite={0.8}"#,
    );
    let mid = (0.2 + 0.6 * (128f64 / 255.0).sqrt()) * 255.0;
    assert!(near(got[0], [51, 51, 51], 1), "{got:?}");
    assert!(near(got[1], [mid.round() as u8; 3], 1), "{got:?} {mid}");
    assert!(near(got[2], [204, 204, 204], 1), "{got:?}");
}

#[test]
fn the_curve_passes_through_its_points() {
    let got = graded(
        [0x00, 0x80, 0x40, 0xff],
        r#"curve={[[0, 0], [0.5, 0.8], [1, 1]]}"#,
    );
    assert!(near(got[0], [0, 0, 0], 0), "{got:?}");
    assert!(near(got[1], [204, 204, 204], 2), "{got:?}");
    // between points it rises without overshooting the straight lines' ends
    assert!(got[2][0] > 0x40 && got[2][0] < 204, "{got:?}");
    assert!(near(got[3], [255, 255, 255], 0), "{got:?}");
}

#[test]
fn a_threshold_leaves_only_black_and_white() {
    let got = graded([0x20, 0x70, 0x90, 0xe0], r#"threshold={0.5}"#);
    assert_eq!(
        got.iter().map(|p| p[..3].to_vec()).collect::<Vec<_>>(),
        [[0, 0, 0], [0, 0, 0], [255, 255, 255], [255, 255, 255]].map(|p| p.to_vec())
    );
}

#[test]
fn a_gradient_map_colours_the_picture_by_its_luma() {
    let map = r##"gradientMap="linear-gradient(#000, #ff0000 50%, #fff)""##;
    let got = graded([0x00, 0x80, 0x40, 0xff], map);
    assert!(near(got[0], [0, 0, 0], 0), "{got:?}");
    assert!(near(got[1], [255, 2, 2], 3), "{got:?}");
    // a quarter of the way: half way from black to red, mixed in display values as CSS mixes the stops
    assert!(near(got[2], [128, 0, 0], 2), "{got:?}");
    assert!(near(got[3], [255, 255, 255], 0), "{got:?}");
    // after a threshold: two colours
    let duo = graded(
        [0x20, 0x70, 0x90, 0xe0],
        r##"threshold={0.5} gradientMap="linear-gradient(#102030, #f0c080)""##,
    );
    assert!(
        near(duo[0], [0x10, 0x20, 0x30], 0) && near(duo[1], [0x10, 0x20, 0x30], 0),
        "{duo:?}"
    );
    assert!(
        near(duo[2], [0xf0, 0xc0, 0x80], 0) && near(duo[3], [0xf0, 0xc0, 0x80], 0),
        "{duo:?}"
    );
}

#[test]
fn bad_tone_props_are_errors() {
    for bad in [
        r#"<Grade id="g" gamma={0} />"#,
        r#"<Grade id="g" curve={[[0, 0, 0, 1]]} />"#,
        r#"<Grade id="g" gradientMap="linear-gradient(nope)" />"#,
    ] {
        let src = format!(
            r#"export default (<Composition id="film" width={{8}} height={{8}}>{bad}</Composition>);"#
        );
        assert!(compile(&src).errors() > 0, "{bad}");
    }
}

#[test]
fn tone_props_take_keys() {
    let src = r##"export default (<Composition id="film" width={8} height={8} fps={10} duration={2}>
  <Rect id="r" x={4} y={4} w={8} h={8} fill="#808080" />
  <Grade id="g" threshold={[{at: 0, value: 0.2}, {at: 1, value: 0.8}]}
    gradientMap={[{at: 0, value: "linear-gradient(#000, #f00)"}, {at: 1, value: "linear-gradient(#000, #00f)"}]} />
</Composition>);"##;
    let out = compile(src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let comp = out.comp.unwrap();
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut at = |t: f64| {
        let bytes =
            pollster::block_on(protocol::read(&mut painter, &mut gpu, &comp.frame(t), None))
                .unwrap()
                .2;
        let i = (4 * 8 + 4) * 4;
        [bytes[i], bytes[i + 1], bytes[i + 2]]
    };
    // mid grey is past a threshold of 0.2 (the map's end, red) and short of 0.8 (its start, black)
    assert_eq!(at(0.), [255, 0, 0]);
    assert_eq!(at(1.), [0, 0, 0]);
}

/// A film's one colour, at the middle of the frame and in its corner: `inside` drawn on a ground.
fn shown(ground: &str, inside: &str) -> [[u8; 4]; 2] {
    let src = format!(
        r##"export default (<Composition id="film" width={{32}} height={{8}} background="{ground}">{inside}</Composition>);"##
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let frame = out.comp.unwrap().frame(0.);
    let bytes = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
        .unwrap()
        .2;
    [(4 * 32 + 16) * 4, 0].map(|at| [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

#[test]
fn an_adjustment_grades_the_ground_as_it_grades_a_shape_that_fills_the_frame() {
    let fill = r##"<Rect id="fill" x={16} y={4} w={32} h={8} fill="#204060" />"##;
    for adjustments in [
        r#"<Grade id="g" exposure={1} saturation={0.5} />"#,
        // the first adjustment changes the ground, the second what the first made of it
        r#"<Grade id="g" exposure={1} /><Grade id="h" saturation={0} />"#,
        r#"<Camera id="c" x={20} y={4} zoom={0.5} /><Grade id="g" exposure={1} />"#,
    ] {
        let filled = shown("#000", &format!("{fill}{}", adjustments));
        let ground = shown("#204060", adjustments);
        assert_eq!(ground[0], filled[0], "{adjustments}");
        // to a dither's step
        let [r, g, b, _] = ground[0];
        assert!(
            near(ground[1], [r, g, b], 1),
            "the whole frame: {adjustments}"
        );
        assert_ne!(ground[0], [0x20, 0x40, 0x60, 0xff], "{adjustments}");
    }
    // one that changes nothing leaves it, and one over nothing at all draws nothing
    assert_eq!(
        shown("#204060", r#"<Grade id="g" />"#)[0],
        [0x20, 0x40, 0x60, 0xff]
    );
    assert_eq!(
        shown("transparent", r#"<Grade id="g" exposure={1} />"#)[0],
        [0; 4]
    );
    // a ground that lets what is under it through is laid down once
    let half = shown("#20406080", r#"<Grade id="g" saturation={0} />"#)[0];
    assert!(half[3].abs_diff(0x80) <= 1, "{half:?}");
}
