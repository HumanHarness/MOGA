// The preview's picked resolution (docs/decisions/frame-supply.md#quality).
use super::give_back::{Rig, account};
use super::*;
use moga_gpu::frame_cache::CacheStats;

fn stats(stage: &Stage) -> CacheStats {
    open(&stage.shelf).frames.as_ref().unwrap().stats()
}

/// Paused, another resolution is drawn at once with its share of the pixels; going back finds the frame drawn before.
#[test]
fn another_resolution_is_drawn_while_paused_and_the_first_is_kept() {
    let _account = account();
    let mut rig = Rig::new(64, 1);
    // nothing filled: only the frame shown is counted
    rig.stage.heavy = Default::default();
    rig.draw();
    let full = stats(&rig.stage);
    assert_eq!((full.frames, full.misses), (1, 1));
    rig.stage.set_prop("resolution", Some(&json!(0.5)));
    rig.draw();
    let half = stats(&rig.stage);
    assert_eq!((half.frames, half.misses), (2, 2));
    assert_eq!(half.bytes - full.bytes, full.bytes / 4);
    rig.stage.set_prop("resolution", Some(&json!(1)));
    rig.draw();
    let back = stats(&rig.stage);
    assert_eq!((back.frames, back.misses), (2, 2));
}

/// Motion blur turned off while paused draws the frame again, and turned on finds the one drawn before.
#[test]
fn motion_blur_off_is_another_frame() {
    let _account = account();
    let mut rig = Rig::showing(
        64,
        1,
        r#"<Rect id="r" x={(t) => 20 + 300 * t} w={8} h={24} motionBlur={360} fill="red"/>"#,
    );
    rig.stage.heavy = Default::default();
    rig.draw();
    for (still, frames) in [(true, 2), (false, 2), (true, 2)] {
        rig.stage.set_prop("still", Some(&json!(still)));
        rig.draw();
        let now = stats(&rig.stage);
        assert_eq!((now.frames, now.misses), (frames, 2), "still: {still}");
    }
}

/// What a frame of a 3840 × 3840 composition costs at each resolution, in a view that shows all its pixels:
/// `cargo test --release --lib -- --ignored --nocapture what_a_resolution_costs`
#[test]
#[ignore = "a measurement"]
fn what_a_resolution_costs() {
    let _account = account();
    let layers: String = (0..40)
        .map(|i| {
            format!(
                r##"<Rect id="r{i}" x={{(t) => {} + 200 * t}} y={{{}}} w={{900}} h={{900}} radius={{80}} blur={{24}} opacity={{0.6}} fill="#{:06x}"/>"##,
                i * 70,
                i * 50,
                0x204060 + i * 0x030507,
            )
        })
        .collect();
    for (name, scale) in [("full", 1.), ("half", 0.5), ("quarter", 0.25)] {
        let mut rig = Rig::showing(3840, 2, &layers);
        rig.stage.heavy = Default::default();
        rig.stage.set_prop("resolution", Some(&json!(scale)));
        let mut took = vec![];
        for frame in 0..40 {
            rig.stage
                .set_prop("t", Some(&json!((f64::from(frame) + 0.5) / 30.)));
            let began = Instant::now();
            rig.draw();
            rig.device
                .poll(wgpu::PollType::wait_indefinitely())
                .unwrap();
            took.push(began.elapsed().as_secs_f64() * 1000.);
        }
        // the first frames make pipelines and textures
        let mut took = took.split_off(10);
        took.sort_by(f64::total_cmp);
        let s = stats(&rig.stage);
        println!(
            "{name}: median {:.1} ms, worst {:.1} ms a frame; {:.1} MB a kept frame",
            took[took.len() / 2],
            took[took.len() - 1],
            s.bytes as f64 / s.frames.max(1) as f64 / 1e6,
        );
    }
}
