//! The same exposure covers placement, camera motion and a copy's local flight.
use moga_gpu::format::{Output, compile_files};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::scene::{Frame, Item};
use moga_gpu::{Painter, protocol};

#[path = "../format/src/format/testing.rs"]
mod testing;

/// The film, whose `<Part>`s are files of their own.
fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

fn frame(body: &str, t: f64) -> Frame {
    let out = compile(&format!(
        r##"export default (
      <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{3}} background="#000">
        {body}
      </Composition>);"##
    ));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap().frame(t)
}

fn bar(camera: &str, props: &str) -> Frame {
    frame(
        &format!(
            r##"{camera}
      <Rect id="bar" x={{320}} y={{180}} w={{320}} h={{14}} fill="#fff" {props} />"##
        ),
        1.,
    )
}

fn flight(lens: &str, pan: i32, wind: i32, props: &str) -> Frame {
    // Wind gives the first particle x=60 and vx=1200 at frame 3. Scale doubles
    // that velocity and the layer adds 600, so a 3000 px/s pan tracks it.
    frame(
        &format!(
            r##"
      <Camera id="cam" {lens} x={{t=>320+{pan}*(t-0.1)}} y={{180}} shutter={{180}} />
      <Layer id="layer" x={{t=>200+600*(t-0.1)}} y={{180}} scale={{2}}>
        <Emitter id="e" rate={{1}} speed={{0}} life={{2}} />
        <Solver id="s" in={{ref("e")}} wind={{{wind}}} />
        <Rect id="dot" w={{3}} h={{6}} fill="#fff" />
        <Instances id="drops" in={{ref("s")}} of={{ref("dot")}} {props} />
        <Draw id="draw" in={{[ref("drops")]}} />
        <Output id="out" in={{ref("draw")}} />
      </Layer>"##
        ),
        0.1,
    )
}

#[test]
fn one_projected_trail_or_none_when_camera_tracks_the_particle() {
    let trails = |f: Frame| {
        f.items
            .into_iter()
            .filter(|item| {
                matches!(
                    item,
                    Item::Push {
                        streak: Some(_),
                        ..
                    }
                )
            })
            .count()
    };
    let repeated = frame(
        r##"
        <Repeat id="pair" count={2} gap={80}>
          <Instances id="copies" motionBlur={180}>
            <Emitter id="e" rate={1} speed={600} life={2} />
            <Rect id="dot" w={4} h={4} fill="#fff" />
          </Instances>
        </Repeat>"##,
        0.1,
    );
    assert_eq!(trails(repeated), 2);
    for lens in ["", "lens={800}"] {
        assert_eq!(trails(flight(lens, 0, 12000, "")), 1);
        assert_eq!(trails(flight(lens, 3000, 12000, "")), 0);
        assert_eq!(trails(flight(lens, 3000, 12000, "motionBlur={360}")), 0);
        assert_eq!(trails(flight(lens, 0, 12000, "motionBlurOff")), 0);
        assert_eq!(trails(flight(lens, 600, 0, "")), 0);
        assert_eq!(trails(flight(lens, 1800, 0, "")), 1);
    }
}

#[test]
fn shutter_pixels_are_sharp_at_rest_and_follow_screen_travel() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |f: Frame| {
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &f, None))
            .unwrap()
            .2
    };
    let red = |pixels: &[u8], x: usize, y: usize| pixels[(640 * y + x) * 4];
    let sharp = draw(bar("", "rotate={t=>720*t}"));
    assert!(draw(bar("", "motionBlur={180}")) == sharp);
    assert!(draw(bar("", "rotate={t=>720*t} motionBlur={180} motionBlurOff")) == sharp);
    let turn = draw(bar("", "rotate={t=>720*t} motionBlur={180}"));
    assert_eq!(red(&turn, 320, 180), 255);
    assert_eq!(red(&turn, 320, 192), 0);
    for x in [175, 465] {
        assert_eq!(red(&sharp, x, 192), 0);
        assert!((1..255).contains(&red(&turn, x, 192)));
        assert!(red(&turn, x, 180) < red(&turn, 320, 180));
    }

    let scale = draw(bar("", "scaleX={t=>1+6*(t-1)} motionBlur={180}"));
    assert_eq!(red(&scale, 320, 180), 255);
    for x in [156, 483] {
        assert_eq!(red(&sharp, x, 180), 0);
        assert!((1..255).contains(&red(&scale, x, 180)));
    }
    for lens in ["", "lens={800}"] {
        let camera = format!(
            r#"<Camera id="cam" {lens} x={{320}} y={{180}} zoom={{t=>1+6*(t-1)}} shutter={{180}} />"#
        );
        let zoom = draw(bar(&camera, ""));
        assert!((1..255).contains(&red(&zoom, 483, 180)));
        assert_eq!(red(&zoom, 320, 180), 255);
        assert!(draw(bar(&camera, "motionBlurOff")) == sharp);
        assert!(draw(bar(&camera, "fixed")) == sharp);
        assert!(draw(bar(&camera.replace("shutter={180}", "shutter={0}"), "")) == sharp);
        assert!(draw(bar(&camera.replace("<Camera", "<Camera motionBlurOff"), "")) == sharp);

        let tracked = draw(flight(lens, 3000, 12000, ""));
        assert!(tracked == draw(flight(lens, 0, 12000, "motionBlurOff")));
        assert_eq!(red(&tracked, 320, 180), 255);
        // 1200 px/s relative motion gives 20 px of travel, 10 px either side.
        let moving = draw(flight(lens, 1800, 12000, ""));
        assert!((1..255).contains(&red(&moving, 329, 180)));
        assert_eq!(red(&moving, 335, 180), 0);
        let still = draw(flight(lens, 1800, 0, ""));
        assert!((1..255).contains(&red(&still, 209, 180)));
    }
    let push = draw(bar(
        r#"<Camera id="cam" x={320} y={180} lens={800} z={t=>800-4800*(t-1)} shutter={180} />"#,
        "",
    ));
    assert_eq!(red(&push, 320, 180), 255);
    assert!((1..255).contains(&red(&push, 483, 180)));

    // 200 local px become 400 on screen. The cap applies after projection.
    let fast = draw(frame(
        r##"<Part id="double" x={320} y={180} scale={2}>
          <Rect id="fast" x={t=>12000*(t-1)} w={2} h={7} fill="#fff" motionBlur={180} />
        </Part>"##,
        1.,
    ));
    assert!(red(&fast, 469, 180) > 0);
    assert_eq!(red(&fast, 474, 180), 0);
}

#[test]
fn a_pan_stays_horizontal_for_rotated_staggered_copies() {
    use moga_gpu::scene::Streak;
    let src = r##"
        <Camera id="cam" x={t=>320+600*(t-0.1)} y={180} shutter={180} />
        <Repeat id="pair" x={320} y={180} count={2} gap={80} rotateEach={90} stagger={0.05}>
          <Instances id="copies">
            <Emitter id="e" rate={1} speed={0} life={2} />
            <Rect id="dot" w={4} h={4} fill="#fff" />
          </Instances>
        </Repeat>"##;
    let moves = |t| {
        frame(src, t)
            .items
            .into_iter()
            .filter_map(|item| match item {
                Item::Push {
                    streak: Some(Streak::Move(delta)),
                    ..
                } => Some(delta),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    let deltas = moves(0.1);
    assert_eq!(deltas.len(), 2);
    // The second copy turns 90 degrees, so local +y is screen -x.
    for ([x, y], [dx, dy]) in deltas.into_iter().zip([[-10., 0.], [0., 10.]]) {
        assert!((x - dx).hypot(y - dy) < 1e-6, "{x}, {y}");
    }
    assert_eq!(moves(0.).len(), 1);
}
