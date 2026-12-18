//! Particle expressions, placement and exposure all read the same sample.
use moga_gpu::format::{Comp, compile};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::scene::{Item, Streak};
use moga_gpu::{Painter, protocol};

fn source(forces: &str, copy: &str, instances: &str) -> String {
    format!(
        r##"export default (
    <Composition id="r" width={{240}} height={{160}} fps={{30}} duration={{4}} background="#000">
      <Layer id="f" x={{100}} y={{20}}>
        <Emitter id="e" x={{3}} y={{7}} rate={{1}} speed={{0}} life={{2}} />
        <Solver id="s" in={{ref("e")}} {forces} />
        <Rect id="dot" w={{24}} h={{4}} fill="#fff" {copy} />
        <Instances id="copies" in={{ref("s")}} of={{ref("dot")}} {instances} />
        <Draw id="draw" in={{[ref("copies")]}} />
        <Output id="out" in={{ref("draw")}} />
      </Layer>
    </Composition>);"##
    )
}

fn film(src: &str) -> Comp {
    let out = compile(src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap()
}

#[test]
fn birth_coordinates_seconds_and_final_velocity_reach_the_copy() {
    let src = source(
        "wind={240} gravity={-90}",
        "x={(t,p)=>p.x+p.age} y={(t,p)=>p.y+p.life} rotate={(t,p)=>p.vy} scale={(t,p)=>p.vx}",
        r#"align="velocity" shrink opacityOverLife={[{at:0,value:1},{at:1,value:0}]} scaleOverLife={[{at:0,value:1},{at:0.5,value:3}]}"#,
    );
    let comp = film(&src.replace("<Layer", "<Layer start={0.25}"));
    for t in [0.5, 1.5, 0.5] {
        let frame = comp.frame(t + 0.25);
        let mut copies = 0;
        for pair in frame.items.windows(2) {
            if let [
                Item::Push {
                    matrix, opacity, ..
                },
                Item::Box { place, .. },
            ] = pair
            {
                let age = t - copies as f64;
                assert_eq!((place.x, place.y), (3. + age, 9.));
                assert_eq!(place.rotate, -90. * age);
                assert!((place.scale - 240. * age).abs() < 1e-8);
                assert_eq!(*opacity, 1. - age / 2.);
                let k = (1. + (2. * age).min(2.)) * (1. - age / 2.);
                assert!((matrix[0].hypot(matrix[1]) - k).abs() < 1e-9);
                assert!((matrix[1] / matrix[0] + 90. / 240.).abs() < 1e-9);
                copies += 1;
            }
        }
        assert_eq!(copies, 1 + t as usize, "{:?}", frame.items);
    }
    let empty = film(&src.replace("life={2}", "life={0}"));
    assert!(
        !empty
            .frame(0.)
            .items
            .iter()
            .any(|i| matches!(i, Item::Box { .. }))
    );
    for invalid in [
        r#"align="left""#,
        "scaleOverLife={[{at:1.1,value:2}]}",
        "opacityOverLife={[{at:-1,value:0}]}",
    ] {
        assert!(compile(&source("", "", invalid)).errors() > 0);
    }
}

#[test]
fn one_shutter_for_the_particle_even_under_a_placed_layer() {
    let streaks = |src: &str| {
        film(src)
            .frame(0.5)
            .items
            .into_iter()
            .filter_map(|i| match i {
                Item::Push { streak, .. } => streak,
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    let plain = source("wind={240}", "", "");
    assert!(streaks(&plain).is_empty());
    for lens in ["", "lens={800}"] {
        let src = plain.replace(
            "<Layer",
            &format!(r#"<Camera id="cam" shutter={{180}} {lens}/><Layer"#),
        );
        let with = |props: &str| src.replace("<Instances", &format!("<Instances {props}"));
        for (input, length) in [(&src, 2.), (&with("motionBlur={360}"), 4.)] {
            let v = streaks(input);
            assert_eq!(v.len(), 1);
            let Streak::Move([x, y]) = v[0] else {
                panic!("expected a translation")
            };
            assert!((x - length).abs() < 1e-9 && y == 0.);
        }
        assert!(streaks(&with("motionBlurOff")).is_empty());
        assert!(streaks(&src.replace("<Layer", "<Layer motionBlurOff")).is_empty());
        assert!(streaks(&src.replace("wind={240}", "")).is_empty());
    }
}

#[test]
fn pixels_turn_fade_shrink_and_trail_along_the_velocity() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |src: &str| {
        let frame = film(src).frame(0.1);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let red = |pixels: &[u8], x: usize, y: usize| pixels[(y * 240 + x) * 4];
    let still = source("", "rotate={30}", "");
    assert!(
        draw(&still)
            == draw(&source(
                "",
                "rotate={30}",
                r#"align="velocity" motionBlur={180}"#
            ))
    );
    // At 0.1 s the copy is centred at (103, 87), travelling down at 1200 px/s.
    let src = source("gravity={12000}", "", r#"align="velocity""#);
    let sharp = draw(&src);
    assert!(red(&sharp, 103, 97) > 250 && red(&sharp, 113, 87) == 0);
    let trail = draw(&src.replace("<Instances", "<Instances motionBlur={180}"));
    assert_eq!(red(&sharp, 103, 103), 0);
    assert!((1..255).contains(&red(&trail, 103, 103)));
    assert_eq!(red(&trail, 103, 111), 0);
    let faded = draw(&src.replace("<Instances", "<Instances opacityOverLife={[{at:0,value:1},{at:0.1,value:0}]} scaleOverLife={[{at:0,value:1},{at:0.1,value:0}]}"));
    assert!((1..255).contains(&red(&faded, 103, 87)));
    assert_eq!(red(&faded, 103, 97), 0);
}

#[test]
fn life_keys_stay_normalized_when_instances_or_an_ancestor_starts_late() {
    for (start, outer, end) in [
        ("start={1}", "", ""),
        ("", r#"<Repeat id="wrap" start={1} count={1}>"#, "</Repeat>"),
    ] {
        let src = format!(
            r##"export default (
          <Composition id="r" width={{240}} height={{160}} fps={{30}} duration={{4}}>
            {outer}
            <Instances id="copies" {start}
                opacityOverLife={{[{{at:0,value:1}},{{at:1,value:0}}]}}
                scaleOverLife={{[{{at:0,value:1}},{{at:1,value:3}}]}}>
              <Emitter id="e" rate={{0.25}} speed={{0}} life={{3}} />
              <Rect id="dot" x={{(t,p)=>p.age}} y={{(t,p)=>p.life}} w={{24}} h={{4}} fill="#fff" />
            </Instances>
            {end}
          </Composition>);"##
        );
        let frame = film(&src).frame(1.5);
        assert!(
            frame.items.windows(2).any(|pair| matches!(pair,
                [Item::Push { matrix, opacity, .. }, Item::Box { place, .. }]
                    if place.x / place.y == 0.5 && *opacity == 0.5 && matrix[0] == 2.
            )),
            "{start} {outer}: {:?}",
            frame.items
        );
    }
}
