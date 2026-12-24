use super::*;
use crate::frame_cache::{FrameCache, Place};
use crate::memory::Ledger;

fn renderer() -> Renderer {
    let instance = wgpu::Instance::default();
    let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
    Renderer::new(device, queue)
}

fn pair(w: u32, h: u32) -> Prims {
    let layer = |id: &str, x: u32, fill: &str| {
        format!(
            r#"<Layer id="{id}" x={{{x}}} y={{32}}>
              <Rect id="{id}r" w={{24}} h={{24}} fill="{fill}" />
              <Draw id="{id}d" in={{[ref("{id}r")]}} />
              <Shader id="{id}s" in={{ref("{id}d")}} uA={{ref("{id}a")}} frag="uniform sampler2D uA; void main() {{ gl_FragColor = texture2D(uA, gl_FragCoord.xy / uRes); }}">
                <Step id="{id}a" w={{{w}}} h={{{h}}} frag="uniform sampler2D uIn; void main() {{ gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes) * float(uRes.x == {w}.0 && uRes.y == {h}.0); }}" />
              </Shader>
              <Output id="{id}o" in={{ref("{id}s")}} />
            </Layer>"#
        )
    };
    let out = crate::format::compile(&format!(
        r#"export default (<Composition id="film" width={{64}} height={{64}} fps={{30}} duration={{2}}>{}{}</Composition>);"#,
        layer("left", 16, "#ff0000"),
        layer("right", 48, "#0000ff")
    ));
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    crate::Painter::new(false)
        .paint(&out.comp.unwrap().frame(0.))
        .0
}

fn check_pair(pixels: &[u8]) {
    let center = |x: usize| {
        let i = (32 * 64 + x) * 4;
        &pixels[i..i + 4]
    };
    assert_eq!(center(16), &[255, 0, 0, 255]);
    assert_eq!(center(48), &[0, 0, 255, 255]);
}

#[test]
fn successive_filters_share_one_picture_but_keep_their_own_colours() {
    let mut gpu = renderer();
    let small = (0, 64, 64);
    let wide = (0, 128, 64);
    check_pair(&tests::read_square(&mut gpu, &pair(17, 9), 64));
    assert_eq!(gpu.steps.len(), 1);
    let first = gpu.steps[&small].0.clone();
    check_pair(&tests::read_square(&mut gpu, &pair(63, 63), 64));
    assert_eq!(gpu.steps.len(), 1);
    assert_eq!(gpu.steps[&small].0, first);
    check_pair(&tests::read_square(&mut gpu, &pair(65, 63), 64));
    assert_eq!(gpu.steps.len(), 2);
    assert_ne!(gpu.steps[&wide].0, first);
    check_pair(&tests::read_square(&mut gpu, &pair(17, 9), 64));
    assert!(gpu.steps.contains_key(&small));
}

#[test]
fn only_two_draws_without_steps_retire_the_picture() {
    let mut gpu = renderer();
    let target = gpu.target(64, 64);
    let view = target.create_view(&Default::default());
    let mut cache = FrameCache::new(std::sync::Arc::new(Ledger::new(1 << 20)));
    let place = Place { at: 1, film: 0 };
    cache.draw(&mut gpu, 1, Some(place), &pair(17, 9), true, &view);
    let frame = gpu.frame;
    assert!(cache.show_place(&mut gpu, place, &view));
    assert!(cache.show(&mut gpu, 1, Some(Place { at: 2, film: 59 }), &view));
    assert_eq!(gpu.frame, frame);
    let plain = Prims {
        width: 64,
        height: 64,
        ..Default::default()
    };
    gpu.draw(&plain, &view);
    assert_eq!(gpu.steps.len(), 1);
    gpu.draw(&plain, &view);
    assert!(gpu.steps.is_empty());
}

#[test]
fn removing_the_view_after_submit_preserves_the_last_draw() {
    let mut gpu = renderer();
    let target = gpu.target(64, 64);
    gpu.draw_target(&pair(17, 9), &target.create_view(&Default::default()));
    assert_eq!(gpu.steps.len(), 1);
    let device = gpu.device.clone();
    let queue = gpu.queue.clone();
    drop(gpu);
    let mut enc = device.create_command_encoder(&Default::default());
    let copy = crate::protocol::Copy::new(&device, &mut enc, &[(&target, 4)]);
    queue.submit([enc.finish()]);
    check_pair(&pollster::block_on(copy.take(&device, &queue)).unwrap());
}
