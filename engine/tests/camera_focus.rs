use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

#[test]
fn zoom_and_follow_focus_match_the_sharp_subject_at_each_frame() {
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (_, device, queue) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut draw = |attrs: &str, frame| {
        let src = format!(
            r##"export default (
            <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{3}} background="#000">
                <Camera id="cam" x={{320}} y={{180}} lens={{600}} {attrs}/>
                <Rect id="subject" x={{320}} y={{180}} z={{t => 200*(t-1)}} w={{100}} h={{60}} fill="#fff"/>
            </Composition>);"##
        );
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let c = out.comp.unwrap();
        let frame = c.frame_lay(c.time_of(frame), &mut painter);
        let (_, _, pixels) =
            pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None)).unwrap();
        pixels
    };
    for (frame, zoom) in [(0, 1), (30, 2), (60, 4)] {
        let pixels = draw(
            r#"zoom={[{at:0,value:1},{at:2,value:4}]} aperture={40} focusOn={ref("subject")}"#,
            frame,
        );
        assert!(pixels == draw(&format!("zoom={{{zoom}}}"), frame));
        if frame == 30 {
            let row = pixels.chunks_exact(640 * 4).nth(180).unwrap();
            assert_eq!(row.chunks_exact(4).filter(|p| p[0] > 127).count(), 200);
        } else {
            assert!(pixels != draw(&format!("zoom={{{zoom}}} aperture={{40}}"), frame));
        }
    }
}
