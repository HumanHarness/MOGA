use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

fn film(body: &str) -> String {
    format!(
        r##"export default (<Composition id="r" width={{240}} height={{160}} fps={{30}} duration={{1}} background="#000">{body}</Composition>);"##
    )
}

#[test]
fn taper_requires_literal_fields_in_range() {
    for fields in [
        "startLength:-1",
        "endLength:-0.1",
        "startWidth:101",
        "endWidth:-1",
        "startEase:-101",
        "endEase:101",
        "lengthUnits:'px'",
        "width:0",
        "startWidth:'20'",
        "startLength:1e999",
        "startWidth:0,startWidth:1",
    ] {
        let src = film(&format!(
            r##"<Path id="p" d="M0 0H20" stroke="#fff" taper={{{{{fields}}}}} />"##
        ));
        let out = compile(&src);
        assert!(
            out.diagnostics
                .iter()
                .any(|d| d.code == "bad-taper" && d.param.as_deref() == Some("taper")),
            "{fields}: {:?}",
            out.diagnostics
        );
    }
}

#[test]
fn tapered_strokes_follow_trim_and_keep_separate_outlines_for_shared_paths() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |body: &str| {
        let out = compile(&film(body));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(0.);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2
    };
    let plain = r##"<Path id="pen" d="M20 20 Q20 20 220 20" stroke="#fff" strokeWidth={20} />"##;
    let uniform = draw(plain);
    for fields in [
        "",
        "startLength:100",
        "endLength:50,endWidth:100",
        "startWidth:0,startLength:0",
    ] {
        let same = draw(&plain.replace("/>", &format!("taper={{{{{fields}}}}} />")));
        assert!(same == uniform, "{fields}");
    }
    let gradient = draw(
        r##"<Path id="p" d="M20 20H220" stroke="linear-gradient(90deg, red, blue)"
             strokeWidth={20} taper={{startLength:50,startWidth:0}} />"##,
    );
    let rgb = |x: usize, y: usize| &gradient[(y * 240 + x) * 4..][..3];
    assert!(rgb(40, 20)[0] > rgb(40, 20)[2]);
    assert!(rgb(200, 20)[2] > rgb(200, 20)[0]);
    assert_eq!(rgb(40, 26), [0; 3]);

    let pixels = draw(
        r##"
        <Path id="pen" d="M20 20 Q20 20 220 20" stroke="#fff" strokeWidth={20} taper={{startLength:50,startWidth:0,endLength:25,endWidth:50}} />
        <Trim id="trim" start={0.25} end={0.75} stroke="#fff" strokeWidth={20} lineCap="butt" dash={[12,8]} taper={{lengthUnits:"pixels",startLength:40,startWidth:0}}>
          <Path id="part" d="M20 60H220" />
        </Trim>
        <Rect id="uniform" x={50} y={120} w={60} h={40} stroke="#fff" strokeWidth={16} />
        <Rect id="sharp" x={130} y={120} w={60} h={40} stroke="#fff" strokeWidth={16} taper={{startLength:25,startWidth:0,endLength:25,endWidth:0}} />
        <Rect id="wide" x={210} y={120} w={60} h={40} stroke="#fff" strokeWidth={16} taper={{startLength:25,startWidth:80,endLength:25,endWidth:80}} />
    "##,
    );
    let lit = |x: usize, y: usize| pixels[(y * 240 + x) * 4] > 128;
    assert!(!lit(21, 24) && lit(70, 23) && !lit(70, 27) && lit(120, 28));
    assert!(lit(218, 24) && !lit(218, 27) && lit(223, 20));
    // Trim starts at x=70. The second dash starts at half width after 12 px of ink and 8 px of gap.
    assert!(!lit(74, 64) && !lit(86, 60));
    assert!(lit(92, 64) && !lit(92, 67) && lit(111, 68));
    assert!(lit(24, 94) && !lit(104, 94) && lit(184, 94));
}

#[test]
fn picking_follows_the_animated_width_of_each_visible_contour() {
    let src = film(
        r##"<Path id="pen" d="M20 40H220M20 100H120" stroke="#fff"
        strokeWidth={t => 20 + 40 * t} taper={{startLength:100,startWidth:0}} />"##,
    );
    let comp = compile(&src).comp.unwrap();
    let hit = |t, x, y| !comp.hit(t, x, y, &[], &[], None).is_empty();
    assert!(!hit(0., 30., 44.));
    assert!(!hit(0., 70., 44.));
    assert!(hit(0., 70., 104.));
    assert!(hit(0.5, 70., 44.));
}

#[test]
fn shared_paths_keep_their_taper_caps_and_dash_phase() {
    let out = compile(&film(
        r##"
      <Path id="thin" x={20} y={20} points={[[0,0],[200,0]]} stroke="#fff" strokeWidth={20} lineCap="butt" dash={[30,20]} taper={{startLength:100,startWidth:0}}/>
      <Path id="wide" x={20} y={60} points={[[0,0],[200,0]]} stroke="#fff" strokeWidth={20} lineCap="butt" dash={[30,20]} taper={{startLength:100,startWidth:80}}/>
      <Path id="square" x={20} y={100} points={[[0,0],[200,0]]} stroke="#fff" strokeWidth={20} lineCap="square" dash={[30,20]} taper={{startLength:100,startWidth:80}}/>
      <Path id="moving" x={20} y={140} points={[[0,0],[200,0]]} stroke="#fff" strokeWidth={20} lineCap="butt" dash={[30,20]} dashOffset={t=>t*50} taper={{startLength:100,startWidth:0}}/>
    "##,
    ));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let comp = out.comp.unwrap();
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    for (t, moved) in [(0., false), (0.5, true)] {
        let frame = comp.frame(t);
        let paths: Vec<_> = frame
            .items
            .iter()
            .filter_map(|it| match it {
                moga_gpu::scene::Item::Geometry { path, .. } => Some(path),
                _ => None,
            })
            .collect();
        assert_eq!(paths.len(), 4);
        assert!(paths.iter().all(|p| std::sync::Arc::ptr_eq(p, paths[0])));
        let pixels = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
            .unwrap()
            .2;
        let lit = |x: usize, y: usize| pixels[(y * 240 + x) * 4] > 128;
        assert!(!lit(30, 26) && lit(30, 66));
        assert!(!lit(15, 60) && lit(15, 105));
        assert!(!lit(60, 20) && !lit(80, 26) && lit(180, 26));
        assert_eq!(lit(160, 140), moved);
        assert_eq!(lit(180, 140), !moved);
    }
}

#[test]
fn tapered_dashes_share_the_expansion_limit() {
    let out = compile(&film(
        r##"<Path id="p" d="M0 0H80" stroke="#fff" dash={[1e-30,1e-30]} taper={{startLength:25,startWidth:0}} />"##,
    ));
    let (prims, _) = Painter::new(false).paint(&out.comp.unwrap().frame(0.));
    assert!(prims.missing.iter().any(|m| m.contains("dashed stroke")));
}
