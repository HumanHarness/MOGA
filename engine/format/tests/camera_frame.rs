use moga_format::{
    format::{Comp, Output, compile_files},
    scene::Item,
};

#[path = "../src/format/testing.rs"]
mod testing;

fn compile(source: &str) -> Output {
    testing::through(source, compile_files)
}

fn composition(body: &str) -> Comp {
    let src = format!(
        r#"export default (<Composition id="r" width={{1920}} height={{1080}} fps={{30}} duration={{3}}>{body}</Composition>);"#
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn quad(body: &str, t: f64) -> [[f64; 2]; 4] {
    // where the square is written: in the composition, or in a part of it
    let ids = [
        "square",
        "box/square",
        "view/square",
        "outer/box/view/square",
    ];
    composition(body).boxes(t, &ids, None)[0].quad
}

#[test]
fn a_flat_camera_inside_an_unsized_group_centres_on_the_clipped_frame() {
    let body = r##"<Part id="box" x={100} y={100} w={400} h={300} clip>
        <Rect id="paper" x={200} y={150} w={400} h={300} fill="#333" />
        <Group id="view">
            <Camera id="cam" x={200} y={150} />
            <Rect id="square" x={200} y={150} w={80} h={80} fill="#f00" />
        </Group>
    </Part>"##;
    assert_eq!(
        quad(body, 0.),
        [[260., 210.], [340., 210.], [340., 290.], [260., 290.]]
    );
    assert!(composition(body).frame(0.).items.iter().any(|i| matches!(
        i,
        Item::Push {
            clip: Some([400., 300.]),
            ..
        }
    )));
    let moved = body.replace(r#"id="cam" x={200}"#, r#"id="cam" zoom={2} x={180}"#);
    assert_eq!(quad(&moved, 0.)[0], [260., 170.]);
    let fixed = moved.replace(r#"id="square""#, r#"id="square" fixed"#);
    assert_eq!(quad(&fixed, 0.)[0], [260., 210.]);
}

#[test]
fn a_perspective_camera_uses_the_nearest_complete_frame_even_without_clip() {
    let body = r##"<Part id="outer" w={800} h={700}>
        <Part id="box" x={100} y={100} w={t => 400 + t * 40} h={300}>
            <Part id="view" w={50}>
                <Camera id="cam" x={200} y={150} lens={600} />
                <Rect id="square" x={240} y={150} z={-600} w={80} h={80} fill="#f00" />
            </Part>
        </Part>
    </Part>"##;
    assert_eq!(quad(body, 1.)[0], [320., 230.]);
    assert_eq!(quad(body, 0.)[0], [300., 230.]);
}

#[test]
fn a_turned_camera_centres_its_target_on_both_flat_and_tilted_planes() {
    for turn in ["", "rotateX={30}"] {
        let body = format!(
            r##"<Part id="box" x={{100}} y={{100}} w={{400}} h={{300}}>
            <Camera id="cam" x={{0}} y={{150}} lens={{600}} target={{[200,150,0]}} />
            <Rect id="square" x={{200}} y={{150}} {turn} w={{80}} h={{80}} fill="#f00" />
        </Part>"##
        );
        let [a, b, c, d] = quad(&body, 0.);
        // Both diagonals still run through the projected centre under perspective.
        for ([x, y], [u, v]) in [(a, c), (b, d)] {
            assert!(
                ((x - 300.) * (v - 250.) - (u - 300.) * (y - 250.)).abs() < 1e-7,
                "{a:?} {b:?} {c:?} {d:?}"
            );
        }
    }
}

#[test]
fn only_a_camera_inside_a_sized_group_takes_its_frame() {
    let camera = r#"<Camera id="cam" x={200} y={150} lens={600} />"#;
    let square = r##"<Rect id="square" x={200} y={150} w={80} h={80} fill="#f00" />"##;
    for body in [
        format!("{camera}{square}"),
        format!(r#"<Group id="view">{camera}{square}</Group>"#),
        format!(r#"{camera}<Part id="view" w={{400}} h={{300}}>{square}</Part>"#),
    ] {
        assert_eq!(quad(&body, 0.)[0], [920., 500.]);
    }
}

#[test]
fn a_virtual_lens_keeps_the_nested_frame_and_pivot_when_a_camera_ends() {
    // A 50 mm lens on a 36 mm gate spans 500 px for the 360 px frame.
    let body = r##"<Part id="box" x={100} y={100} w={360} h={300}>
        <Group id="view">
            <Camera id="cam" x={180} y={150} z={500} lens={500} duration={1} />
            <Rect id="square" threeD x={205} y={150} z={35} w={80} h={80}
                rotateY={34} originZ={-60} fill="#f00" />
        </Group>
    </Part>"##;
    let live = quad(body, 0.);
    assert_eq!(quad(body, 1.), live);
    assert_ne!(quad(&body.replace("originZ={-60}", ""), 1.), live);
}

#[test]
fn camera_zoom_uses_the_eased_ratio_on_the_cameras_clock() {
    let zoom = r#"zoom={[{at:0,value:1},{at:"60f",value:4}]}"#;
    for lens in ["", "lens={600}"] {
        let body = format!(
            r##"<Part id="holder" start={{0.25}} w={{400}} h={{300}}>
            <Camera id="cam" start="15f" x={{200}} y={{150}} {lens} {zoom}/>
            <Rect id="subject" x={{200}} y={{150}} w={{100}} h={{60}} fill="#fff"/>
        </Part>"##
        );
        let c = composition(&body);
        for (t, expected) in [(1.75, 2.), (0.75, 1.), (2.75, 4.)] {
            let q = c.boxes(t, &["holder/subject"], None)[0].quad;
            assert_eq!(q[1][0] - q[0][0], 100. * expected);
            assert_eq!(c.value_at("holder/cam", "zoom", t), Some(expected.into()));
        }
    }
    for ease in ["linear", "in", "hold", "smooth", "bezier"] {
        let keys = format!(r#"[{{at:0,value:4}},{{at:2,value:1,ease:"{ease}"}}]"#);
        let c = composition(&format!(
            r#"<Camera id="cam" zoom={{{keys}}} roll={{{keys}}}/>"#
        ));
        for t in [0., 0.5, 1., 1.5, 2.] {
            let read = |k| c.value_at("cam", k, t).unwrap().as_f64().unwrap();
            let u = (4. - read("roll")) / 3.;
            assert!((read("zoom") - 4. * 0.25_f64.powf(u)).abs() < 1e-10);
        }
    }
    let c =
        composition(r#"<Camera id="cam" zoom={[{at:0,value:4},{at:1,value:0},{at:2,value:8}]}/>"#);
    for (t, expected) in [(0.5, 2.), (1., 0.), (1.5, 4.)] {
        assert_eq!(c.value_at("cam", "zoom", t), Some(expected.into()));
    }
}

#[test]
fn zoom_expressions_and_live_keys_use_the_same_ratio() {
    let c = composition(
        r#"
        <Null id="point" x={t => 3 + t}/>
        <Camera id="live" zoom={[{at:0,value:1},{at:2,value:positionOf("point").x}]}/>
        <Camera id="expr" zoom={{keys:[{at:0,value:1},{at:2,value:4}],expr:(value,t) => valueAt(t)}}/>
    "#,
    );
    for id in ["live", "expr"] {
        assert_eq!(c.value_at(id, "zoom", 1.), Some(2.0.into()));
    }
}

#[test]
fn focus_tracks_the_subject_along_the_cameras_view_axis() {
    let c = composition(
        r##"
        <Camera id="cam" start={0.5} lens={400} target={[300,0,0]} aperture={30}
            focusOn={ref("subject")} zoom={[{at:0,value:1},{at:2,value:4}]}/>
        <Rect id="subject" start={0.25} x={t => 100*t} y={40} z={t => -50*t} w={20} h={20} fill="#fff"/>
        <Camera id="cut" start={1} lens={700}/>"##,
    );
    // Forward is (0.6, 0, -0.8). The subject's clock starts before the camera's.
    for frame in [45, 15, 75] {
        let t = c.time_of(frame);
        let distance = 320. + 100. * (t - 0.25);
        let local = &serde_json::to_value(c.cameras(frame)).unwrap()["cameras"][0]["local"];
        assert!((local["focusDistance"].as_f64().unwrap() - distance).abs() < 1e-9);
        assert_eq!(local["zoom"], c.value_at("cam", "zoom", t).unwrap());
        assert_eq!(
            local["focusDistance"],
            c.value_at("cam", "focusDistance", t).unwrap()
        );
    }
}

#[test]
fn bad_focus_references_are_diagnosed_at_compile_time() {
    for (attrs, code) in [
        (r#"focusOn={ref("gone")}"#, "unknown-ref"),
        (r#"focusOn={ref("cam")}"#, "measure-cycle"),
        (
            r#"focusOn={ref("b")}/><Camera id="b" focusOn={ref("cam")}"#,
            "measure-cycle",
        ),
        (
            r#"focusOn={ref("s")} focusDistance={0}"#,
            "camera-focus-conflict",
        ),
    ] {
        let src = format!(
            r#"export default (<Composition id="r" width={{400}} height={{300}} fps={{30}} duration={{3}}>
            <Camera id="cam" {attrs}/><Null id="s"/>
        </Composition>);"#
        );
        let out = compile(&src);
        assert!(
            out.diagnostics
                .iter()
                .any(|d| d.code == code && d.param.as_deref() == Some("focusOn")),
            "{:?}",
            out.diagnostics
        );
    }
}

#[test]
fn zoom_loops_keep_ratios_after_a_delayed_start() {
    for (mode, end) in [("cycle", 1.), ("pingpong", 4.)] {
        let c = composition(&format!(
            r#"<Camera id="cam" start="3f" zoom={{{{keys:[{{at:"0f",value:1}},{{at:"12f",value:4}}],loop:"{mode}"}}}}/>"#
        ));
        for (frame, zoom) in [(39, end), (9, 2.), (15, 4.), (21, 2.), (3, 1.), (27, 1.)] {
            let value = c
                .value_at("cam", "zoom", c.time_of(frame))
                .unwrap()
                .as_f64()
                .unwrap();
            assert!(
                (value - zoom).abs() < 1e-10,
                "{mode} frame {frame}: {value}"
            );
        }
    }
}
