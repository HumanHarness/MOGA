use moga_gpu::format::{Comp, Output, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

#[path = "../format/src/format/testing.rs"]
mod testing;

/// The film, whose `<Part>`s are files of their own.
fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

fn film(body: &str) -> Comp {
    let output = compile(&format!(
        r##"export default (<Composition id="test" width={{320}} height={{240}} fps={{30}} duration={{4}} background="#000">{body}</Composition>);"##
    ));
    assert_eq!(output.errors(), 0, "{:?}", output.diagnostics);
    output.comp.unwrap()
}

fn centre(comp: &Comp, frame: i64, id: &str) -> [f64; 2] {
    let boxes = comp.boxes(comp.time_of(frame), &[id], None);
    let q = boxes[0].quad;
    [(q[0][0] + q[2][0]) / 2., (q[0][1] + q[2][1]) / 2.]
}

const CARDS: &str = r##"
<Column id="cards" x={160} y={120} gap={8} transition={{duration:0.4, ease:"inOut"}}>
    <Rect id="a" w={80} h={40} fill="#f00"/>
    <Part id="b" start={1} duration={1} w={80} h={40}>
        <Rect id="card" x={40} y={20} w={80} h={40} fill="#fff"/>
    </Part>
    <Rect id="c" w={80} h={40} fill="#0ff"/>
</Column>"##;

#[test]
fn insertion_and_removal_keep_their_frames_and_seek_to_the_same_pixels() {
    let comp = film(CARDS);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |n| {
        let frame = comp.frame_lay(comp.time_of(n), &mut painter);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let frames: Vec<_> = (29..=72).map(&mut draw).collect();
    for (n, y) in [
        (29, 144),
        (30, 144),
        (36, 156),
        (42, 168),
        (59, 168),
        (60, 168),
        (66, 156),
        (72, 144),
    ] {
        let pixels = draw(n);
        assert_eq!(centre(&comp, n, "c"), [160., y as f64]);
        let pixel = |row: usize| &pixels[(row * 320 + 160) * 4..][..4];
        assert_eq!(pixel(y + 19), [0, 255, 255, 255]);
        assert_eq!(pixel(y + 20), [0, 0, 0, 255]);
        assert_eq!(pixel(120) == [255, 255, 255, 255], (30..60).contains(&n));
    }
    for n in [65, 29, 72, 30, 33, 42, 60, 36, 31, 36] {
        assert!(draw(n) == frames[(n - 29) as usize], "frame {n}");
    }
}

#[test]
fn interruption_starts_at_the_moving_position_and_publishes_only_the_current_layout() {
    let comp = film(
        r##"
    <Rect id="under" x={t=>160+size("c").x} y={t=>size("row").w} w={2} h={2} fill="#fff"/>
    <Row id="row" x={160} y={120} transition={{duration:0.4,ease:"linear"}}>
        <Rect id="a" w={40} h={40} fill="#f00"/>
        <Rect id="b" w={48} h={40} start={1} duration={0.2} fill="#fff"/>
        <Rect id="c" w={40} h={40} fill="#0ff"/>
    </Row>
    <Rect id="over" x={t=>160+size("c").x} y={t=>size("row").w} w={2} h={2} fill="#fff"/>"##,
    );
    for (n, x, w) in [
        (36, 192., 104.),
        (30, 180., 80.),
        (33, 186., 92.),
        (42, 186., 92.),
        (48, 180., 80.),
    ] {
        assert_eq!(centre(&comp, n, "c"), [x, 120.]);
        for id in ["under", "over"] {
            assert_eq!(centre(&comp, n, id), [x, w]);
        }
    }
}

#[test]
fn only_the_step_moves_on_the_layout_curve() {
    let source = r##"<Row id="r" x={160} transition={{duration:0.4}}>
        <Rect id="a" w={[{at:0,value:40},{at:1,value:88,ease:"hold"}]} h={40} fill="#fff"/>
        <Rect id="growing" w={[{at:0,value:0},{at:2,value:120}]} h={40} fill="#fff"/>
        <Rect id="c" w={20} h={20} fill="#0ff"/>
    </Row>"##;
    for width in [
        r#"[{at:0,value:40},{at:1,value:88,ease:"hold"}]"#,
        "t=>t<1?40:88",
    ] {
        let comp = film(&source.replace(r#"[{at:0,value:40},{at:1,value:88,ease:"hold"}]"#, width));
        for (n, x) in [(29, 209.), (30, 210.), (36, 228.), (42, 246.)] {
            assert_eq!(centre(&comp, n, "c")[0], x);
        }
    }
    let instant = film(&source.replace("transition={{duration:0.4}}", ""));
    assert_eq!(centre(&instant, 30, "c")[0], 234.);
}

#[test]
fn a_continuous_size_keeps_its_own_ease_even_at_a_key() {
    let body = r##"<Row id="r" x={160} gap={20}>
        <Rect id="a" w={[{at:0,value:0},{at:1,value:120,ease:"out"},{at:2,value:30,ease:"inOut"}]} h={40} fill="#fff"/>
        <Rect id="c" w={20} h={20} fill="#0ff"/>
    </Row>"##;
    let instant = film(body);
    let moving = film(&body.replace("gap", r#"transition={{duration:0.3,ease:"inOut"}} gap"#));
    for n in 0..90 {
        assert_eq!(centre(&moving, n, "c"), centre(&instant, n, "c"));
    }
}

#[test]
fn spring_and_condition_follow_the_same_clock_even_on_a_late_seek() {
    let comp = film(
        r##"<Row id="r" x={160} transition={{spring:{bounce:0.5,duration:0.4}}}>
        <Rect id="a" w={80} h={40} when={t=>t>=3600} fill="#fff"/>
        <Rect id="c" w={20} h={20} fill="#0ff"/>
    </Row>"##,
    );
    assert_eq!(centre(&comp, 108000, "c")[0], 160.);
    assert!(centre(&comp, 108007, "c")[0] > 200.);
    assert_eq!(centre(&comp, 108090, "c")[0], 200.);
}

#[test]
fn invalid_transitions_are_diagnosed() {
    for value in [
        "true",
        r#""fast""#,
        "{}",
        "{duration:-1}",
        r#"{duration:1,ease:"typo"}"#,
        "{spring:{bounce:2}}",
        r#"{duration:1,ease:"linear",spring:{}}"#,
        "{duration:1,extra:2}",
    ] {
        let result = compile(&format!(
            r#"export default (<Composition id="test" width={{320}} height={{240}}><Row id="r" transition={{{value}}}/></Composition>);"#
        ));
        assert!(result.errors() > 0, "{value}");
    }
}

#[test]
fn a_nested_row_publishes_the_rendered_extent_on_the_ntsc_grid() {
    let src = r##"export default (
        <Composition id="ntsc" width={320} height={240} fps={29.97} duration={4}>
            <Column id="outer" transition={{duration:0.2}}>
                <Row id="inner" x={160} transition={{duration:0.4}}>
                    <Rect id="first" w={40} h={20} fill="#f00"/>
                    <Rect id="middle" w={48} h={20} start={1} fill="#fff"/>
                    <Rect id="last" w={40} h={20} fill="#0ff"/>
                </Row>
            </Column>
            <Rect id="follow" x={t=>160+size("last").x} y={t=>size("inner").w} w={4} h={4} fill="#fff"/>
        </Composition>
    );"##;
    let result = compile(src);
    assert_eq!(result.errors(), 0, "{:?}", result.diagnostics);
    let comp = result.comp.unwrap();
    for (n, x, w) in [
        (29, 180., 80.),
        (30, 180., 80.),
        (36, 192., 104.),
        (42, 204., 128.),
    ] {
        assert_eq!(centre(&comp, n, "last")[0], x);
        assert_eq!(centre(&comp, n, "follow"), [x, w]);
    }
}

#[test]
fn a_revealing_word_keeps_its_measured_width_during_an_insertion() {
    let row = r##"<Row id="words" x={160} w={320}>
        <Text id="word" text="middle" font="Fixture Face" size={32} color="#0f0"
            reveal={[{at:0,value:0},{at:2,value:1}]}/>
        <Rect id="next" w={20} h={20} fill="#0ff"/>
    </Row>"##;
    let original = film(row);
    let moving = row.replace("<Row ", r#"<Row transition={{duration:0.4}} "#);
    let reveal = film(&moving);
    let inserted = film(&moving.replace(
        r#"<Rect id="next""#,
        r##"<Rect id="added" start={1} w={48} h={20} fill="#fff"/><Rect id="next""##,
    ));
    assert!(centre(&original, 60, "next")[0] > centre(&original, 0, "next")[0]);
    for n in (0..=60).chain([42, 30, 38, 32, 59, 1]) {
        let x = centre(&original, n, "next")[0];
        assert_eq!(centre(&reveal, n, "next")[0], x);
        let shift = (n - 30).clamp(0, 12) as f64 * 4.;
        assert!((centre(&inserted, n, "next")[0] - x - shift).abs() < 1e-6);
    }
}

fn check_frame_window(fps: f64, duration: &str) {
    let src = format!(
        r##"export default (
        <Composition id="frames" width={{320}} height={{240}} fps={{{fps}}} duration={{4}}>
            <Row id="row" x={{160}} transition={{{{duration:{duration}}}}}>
                <Rect id="middle" w={{48}} h={{20}} start="1f" duration="5f" fill="#fff"/>
                <Rect id="last" w={{40}} h={{20}} fill="#0ff"/>
            </Row>
        </Composition>);"##
    );
    let result = compile(&src);
    assert_eq!(result.errors(), 0, "{:?}", result.diagnostics);
    let comp = result.comp.unwrap();
    for (n, x) in [
        (6, 184.),
        (1, 160.),
        (2, 172.),
        (3, 184.),
        (7, 172.),
        (8, 160.),
    ] {
        assert_eq!(centre(&comp, n, "last")[0], x, "{fps} fps, frame {n}");
    }
}

#[test]
fn removal_uses_the_same_end_as_the_child_window() {
    check_frame_window(30., "0.06666666666666667");
}

#[test]
fn progress_counts_frames_even_at_fractional_tick_boundaries() {
    check_frame_window(11., "0.18181818181818182");
}

#[test]
fn transition_duration_accepts_a_frame_count() {
    for rate in [11., 23.976, 29., 29.97, 30., 59.94] {
        check_frame_window(rate, r#""2f""#);
    }
}
