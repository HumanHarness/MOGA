use moga_gpu::format::compile;
use moga_gpu::frame_cache::{FrameCache, Place, disk};
use moga_gpu::gpu::{self, Renderer};
use moga_gpu::memory::Ledger;
use moga_gpu::{Painter, protocol};
use std::sync::Arc;

/// A renderer on a device that takes 1 MiB a storage binding, where a few thousand shapes are too many.
fn small() -> Renderer {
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
    Renderer::new(device, queue)
}

/// `count` small squares, as one frame.
fn dots(count: usize) -> moga_gpu::scene::Frame {
    let out = compile(&format!(
        r##"export default (<Composition id="c" width={{320}} height={{180}} fps={{30}} duration={{1}} background="#000">
  <Repeat id="r" count={{{count}}} gap={{0}}><Rect id="dot" w={{2}} h={{2}} fill="#fff" /></Repeat>
</Composition>);"##
    ));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap().frame(0.)
}

/// A frame cache keeps no frame the GPU refused: drawn for a view (`draw`) or filled ahead (`fill`), nothing is
/// kept in memory and nothing is written to disk, where it would come back as a good frame on the next open. A frame
/// that fits is kept and written as before.
#[test]
fn a_refused_frame_is_neither_kept_nor_written() {
    let dir = std::env::temp_dir().join(format!("moga-refused-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut gpu = small();
    let mut painter = Painter::new(false);
    let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 30)));
    cache.keep_on_disk(Arc::new(disk::Folder::new(&dir, 1 << 30)), "stamp");
    let target = gpu.target(320, 180);
    let size = (320, 180, target.format());
    let view = target.create_view(&Default::default());
    let mut prims = |count: usize| {
        painter.draws_with(&gpu);
        painter.paint(&dots(count)).0
    };
    let (many, few) = (prims(20_000), prims(200));
    cache.draw(
        &mut gpu,
        1,
        Some(Place { at: 1, film: 1 }),
        &many,
        true,
        &view,
    );
    assert!(gpu.refused_frame().is_some());
    assert!(!cache.fill(&mut gpu, Place { at: 2, film: 2 }, &many, true, size));
    assert_eq!(cache.stats().frames, 0);
    assert!(cache.fill(&mut gpu, Place { at: 3, film: 3 }, &few, true, size));
    assert_eq!(cache.stats().frames, 1);
    drop(cache);
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
    std::fs::remove_dir_all(dir).unwrap();
}

/// A frame holding more shapes than one storage binding of the device takes (about 700,000 at the usual 128 MiB)
/// is not drawn: reading it back fails with a message that says so, where the device would have refused the frame.
/// The device here takes 1 MiB a binding, so a few thousand shapes are past it.
#[test]
fn a_frame_past_what_the_gpu_holds_fails_with_why() {
    let mut gpu = small();
    let mut painter = Painter::new(false);
    let mut read = |count: usize| {
        let frame = dots(count);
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
