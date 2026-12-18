use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

/// `n` overlapping translucent shapes, each written as `shape(i)`, drawn: the frame's bytes and its render passes.
fn draw(n: usize, shape: impl Fn(usize) -> String) -> (Vec<u8>, usize) {
    let body: String = (0..n).map(shape).collect();
    let src = format!(
        r##"export default (<Composition id="c" width={{160}} height={{96}} fps={{30}} duration={{1}} background="#203040">{body}</Composition>);"##
    );
    let out = compile(&src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    gpu.observe(true);
    let mut painter = Painter::new(false);
    let frame = out.comp.unwrap().frame(0.);
    let rgba = pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
        .unwrap()
        .2;
    (rgba, gpu.observation().unwrap().passes)
}

/// A group whose only effect is its opacity, around one shape (as each particle an `<Instances>` fades is), is drawn
/// as that shape at that opacity: the same pixels as the layer, without a pass and a whole-target load and store
/// each. Ten thousand particles were twenty thousand passes.
#[test]
fn a_lone_shape_at_an_opacity_needs_no_layer() {
    let at = |i: usize| (20 + (i * 7) % 120, 20 + (i * 13) % 56);
    for (kind, extra) in [
        ("Rect", r##"radius={4} stroke="#fff" strokeWidth={3}"##),
        ("Ellipse", r##"stroke="#fc0" strokeWidth={2}"##),
    ] {
        let grouped = draw(40, |i| {
            let (x, y) = at(i);
            format!(
                r##"<Group id="g{i}" x={{{x}}} y={{{y}}} opacity={{0.4}}><{kind} id="s{i}" w={{30}} h={{20}} fill="#e05030" {extra} /></Group>"##
            )
        });
        let own = draw(40, |i| {
            let (x, y) = at(i);
            format!(
                r##"<{kind} id="s{i}" x={{{x}}} y={{{y}}} w={{30}} h={{20}} fill="#e05030" opacity={{0.4}} {extra} />"##
            )
        });
        assert!(grouped.1 <= 2, "{kind}: {} passes", grouped.1);
        let worst = grouped
            .0
            .iter()
            .zip(&own.0)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        assert!(worst <= 1, "{kind}: off by {worst}");
    }
    // two shapes in the group still overlap inside one layer, as a group's opacity does
    let (_, passes) = draw(3, |i| {
        format!(
            r##"<Group id="g{i}" opacity={{0.5}}><Rect id="a{i}" x={{40}} y={{40}} w={{30}} h={{30}} fill="#fff" /><Rect id="b{i}" x={{50}} y={{50}} w={{30}} h={{30}} fill="#fff" /></Group>"##
        )
    });
    assert!(passes > 3, "{passes} passes");
}
