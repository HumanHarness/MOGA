use moga_format::{
    format::{Comp, compile},
    scene::Item,
};

fn composition(body: &str) -> Comp {
    let src = format!(
        r#"export default (<Composition id="r" width={{1920}} height={{1080}} fps={{30}} duration={{3}}>{body}</Composition>);"#
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn quad(body: &str, t: f64) -> [[f64; 2]; 4] {
    composition(body).boxes(t, &["square"], None)[0].quad
}

#[test]
fn a_flat_camera_inside_an_unsized_group_centres_on_the_clipped_frame() {
    let body = r##"<Group id="box" x={100} y={100} w={400} h={300} clip>
        <Rect id="paper" x={200} y={150} w={400} h={300} fill="#333" />
        <Group id="view">
            <Camera id="cam" x={200} y={150} />
            <Rect id="square" x={200} y={150} w={80} h={80} fill="#f00" />
        </Group>
    </Group>"##;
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
    let body = r##"<Group id="outer" w={800} h={700}>
        <Group id="box" x={100} y={100} w={t => 400 + t * 40} h={300}>
            <Group id="view" w={50}>
                <Camera id="cam" x={200} y={150} lens={600} />
                <Rect id="square" x={240} y={150} z={-600} w={80} h={80} fill="#f00" />
            </Group>
        </Group>
    </Group>"##;
    assert_eq!(quad(body, 1.)[0], [320., 230.]);
    assert_eq!(quad(body, 0.)[0], [300., 230.]);
}

#[test]
fn a_turned_camera_centres_its_target_on_both_flat_and_tilted_planes() {
    for turn in ["", "rotateX={30}"] {
        let body = format!(
            r##"<Group id="box" x={{100}} y={{100}} w={{400}} h={{300}}>
            <Camera id="cam" x={{0}} y={{150}} lens={{600}} target={{[200,150,0]}} />
            <Rect id="square" x={{200}} y={{150}} {turn} w={{80}} h={{80}} fill="#f00" />
        </Group>"##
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
        format!(r#"{camera}<Group id="view" w={{400}} h={{300}}>{square}</Group>"#),
    ] {
        assert_eq!(quad(&body, 0.)[0], [920., 500.]);
    }
}

#[test]
fn a_virtual_lens_keeps_the_nested_frame_and_pivot_when_a_camera_ends() {
    // A 50 mm lens on a 36 mm gate spans 500 px for the 360 px frame.
    let body = r##"<Group id="box" x={100} y={100} w={360} h={300}>
        <Group id="view">
            <Camera id="cam" x={180} y={150} z={500} lens={500} duration={1} />
            <Rect id="square" threeD x={205} y={150} z={35} w={80} h={80}
                rotateY={34} originZ={-60} fill="#f00" />
        </Group>
    </Group>"##;
    let live = quad(body, 0.);
    assert_eq!(quad(body, 1.), live);
    assert_ne!(quad(&body.replace("originZ={-60}", ""), 1.), live);
}
