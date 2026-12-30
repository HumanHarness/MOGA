// A picture whose GPU work macOS stopped does not stay in the preview (#3172).
use super::give_back::{Rig, account, frames};
use super::*;
use moga_gpu::gpu::{TRIES, pretend_stopped};

/// Draws as it is woken until nothing has woken it for longer than a rest; how many frames were drawn, not found kept.
fn settle(rig: &mut Rig, mut drew: impl FnMut(&Rig)) -> u64 {
    let (from, end) = (rig.misses(), Instant::now() + Duration::from_secs(60));
    let mut last = Instant::now();
    while last.elapsed() < Duration::from_millis(900) {
        assert!(Instant::now() < end, "it never came to rest");
        if rig.draw_if_woken() {
            last = Instant::now();
            drew(rig);
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    rig.misses() - from
}

#[test]
fn a_resting_preview_draws_again_what_was_stopped() {
    let _account = account();
    let mut rig = Rig::new(64, 1);
    settle(&mut rig, |_| {});
    assert_eq!(frames(&rig.stage), 30);
    // the frame it rests on, drawn just before: nothing but its own ticker wakes the view
    rig.stage.set_prop("t", Some(&json!(0.5)));
    rig.draw();
    pretend_stopped(&rig.queue);
    let drawn = settle(&mut rig, |_| {});
    assert_eq!(drawn, 1, "the frame on the screen");
    assert_eq!(frames(&rig.stage), 1, "a frame of before was kept");
    assert_eq!(rig.errors, 0);
    // asked for another, it fills again
    rig.stage.set_prop("request", Some(&json!(1)));
    rig.draw();
    settle(&mut rig, |_| {});
    assert_eq!(frames(&rig.stage), 30);
}

#[test]
fn a_frame_always_stopped_is_told_and_not_drawn_without_end() {
    let _account = account();
    let mut rig = Rig::new(64, 1);
    let drawn = settle(&mut rig, |rig| {
        if rig.errors == 0 {
            pretend_stopped(&rig.queue);
        }
    });
    // one stopped while the last one's work still ran is no try of its own
    let tries = u64::from(TRIES);
    assert!((tries..3 * tries).contains(&drawn), "{drawn} draws");
    assert_eq!((frames(&rig.stage), rig.errors), (0, 1));
    // the Studio asks again: another try
    rig.stage.set_prop("request", Some(&json!(1)));
    rig.draw();
    settle(&mut rig, |_| {});
    assert_eq!((frames(&rig.stage), rig.errors), (30, 1));
}

/// macOS itself stops work in front of the frame a paused preview draws, and the picture ends whole.
#[cfg(target_os = "macos")]
#[test]
fn a_picture_macos_stopped_is_drawn_again() {
    let _account = account();
    let bar = r##"<Rect id="r" x={16} y={16} w={32} h={32} fill="#ffffff"/>"##;
    let mut rig = Rig::showing(32, 1, bar);
    settle(&mut rig, |_| {});
    let before = moga_gpu::gpu::stopped(&rig.queue);
    rig.stage.set_prop("request", Some(&json!(1)));
    open(&rig.stage.shelf).frames.as_mut().unwrap().clear();
    moga_gpu::gpu::hang(&rig.device, &rig.queue);
    let mut shown = rig.drawn();
    let end = Instant::now() + Duration::from_secs(20);
    let (mut draws, mut last) = (1, Instant::now());
    // until some was stopped, and nothing has woken the view for longer than a rest since
    while moga_gpu::gpu::stopped(&rig.queue) == before
        || last.elapsed() < Duration::from_millis(900)
    {
        assert!(Instant::now() < end, "it never came to rest");
        if rig.take_wake() {
            shown = rig.drawn();
            draws += 1;
            last = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    let stopped = moga_gpu::gpu::stopped(&rig.queue) - before;
    eprintln!("{stopped} command buffers stopped, {draws} draws");
    assert_eq!(rig.pixel(&shown, 16, 16), [255; 3]);
    assert!(rig.misses() >= 2, "it was not drawn again");
    assert_eq!(rig.errors, 0);
}
