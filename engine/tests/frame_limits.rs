use moga_gpu::format::compile;
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::{Painter, protocol};

/// A frame holding more shapes than one storage binding of the device takes (about 700,000 at the usual 128 MiB)
/// is not drawn: reading it back fails with a message that says so, where the device would have refused the frame.
/// The device here takes 1 MiB a binding, so a few thousand shapes are past it.
#[test]
fn a_frame_past_what_the_gpu_holds_fails_with_why() {
    let src = |count: usize| {
        format!(
            r##"export default (<Composition id="c" width={{320}} height={{180}} fps={{30}} duration={{1}} background="#000">
  <Repeat id="r" count={{{count}}} gap={{0}}><Rect id="dot" w={{2}} h={{2}} fill="#fff" /></Repeat>
</Composition>);"##
        )
    };
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let (adapter, _, _) = pollster::block_on(gpu::device(&instance, None)).unwrap();
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_limits: wgpu::Limits {
            max_storage_buffer_binding_size: 1 << 20,
            ..wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits())
        },
        ..Default::default()
    }))
    .unwrap();
    let mut gpu = Renderer::new(device, queue);
    let mut painter = Painter::new(false);
    let mut read = |count: usize| {
        let out = compile(&src(count));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(0.);
        pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None))
    };
    assert!(read(200).is_ok());
    let why = read(20_000).unwrap_err();
    assert!(
        why.contains("20000 shapes") && why.contains("more than the GPU holds"),
        "{why}"
    );
    // the next frame that fits draws again
    assert!(read(200).is_ok());
}
