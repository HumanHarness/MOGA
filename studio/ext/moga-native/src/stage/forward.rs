use super::*;

fn film() -> Stage {
    let mut session = Session::new(false);
    session.comp = format::compile(
        r#"export default <Composition id="film" width={64} height={64} fps={24} duration={90} />;"#,
    )
    .comp;
    assert!(session.comp.is_some());
    let mut stage = Stage {
        shown: Some(Loaded {
            config: false,
            session,
            rate: RateIn { num: 24, den: 1 },
            tracks: true,
        }),
        ..Stage::default()
    };
    stage.set_prop("playing", Some(&json!(true)));
    stage.starting = false;
    stage
}

fn select(stage: &mut Stage, clock: Duration) -> i64 {
    let time = stage.now(clock, &mut vec![]);
    let frame = image_frame(time, 24., None);
    stage.last = Some((frame, Sizes::whole((64, 64)), None, None));
    frame
}

#[test]
fn a_card_correction_at_the_first_frame_boundary_keeps_the_picture() {
    // At 120 Hz two predictions in the same recorded microsecond straddle
    // a buffer update. Equal targets ignore it. A later target follows it.
    for ns in [0, 1, 100, 500, 999] {
        let mut stage = film();
        let us = Duration::from_micros;
        assert_eq!(select(&mut stage, us(23010)), 0);
        let target = us(64677);
        stage.playback.follow(target, 0.0416673);
        assert_eq!(select(&mut stage, target), 1);
        let next = target + Duration::from_nanos(ns);
        // Buffer 2 starts at 23.3673 ms at 55.981 ms. The card follows
        // one sixteenth of the difference from the first buffer's estimate.
        let correction = (0.0233673 - (0.0013673 + 0.055981 - 0.024377)) / 16.;
        let heard = 0.0416673 + correction + (next - target).as_secs_f64();
        stage.playback.follow(next, heard);
        assert_eq!(select(&mut stage, next), 1, "target + {ns} ns");
        let expected = if ns == 0 { 0.0416673 } else { heard };
        assert!((stage.heard - expected).abs() < 1e-8);
        assert_eq!(select(&mut stage, next + us(43000)), 2);
        stage.set_prop("t", Some(&json!(0.)));
        assert_eq!(select(&mut stage, next + us(44000)), 0);
        assert_eq!(select(&mut stage, next + us(95000)), 1);
        stage.set_prop("plays", Some(&json!(2)));
        assert_eq!(select(&mut stage, next + us(96000)), 0);
        assert_eq!(select(&mut stage, next + us(150000)), 1);
        stage.set_prop("playing", Some(&json!(false)));
        stage.set_prop("t", Some(&json!(0.)));
        stage.set_prop("playing", Some(&json!(true)));
        assert_eq!(select(&mut stage, next + us(151000)), 0);
    }
}

#[test]
fn variable_buffer_latency_keeps_forward_frames_and_the_corrected_clock() {
    for mut seed in [2225u32, 2226, 2232] {
        let mut stage = film();
        let mut previous = 0;
        let mut clock = Duration::from_secs(1);
        let mut target = 0.;
        let mut offset = 0.;
        let mut held = 0;
        for i in 0..6000 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let delta = if seed.is_multiple_of(5) {
                100
            } else {
                8_333_333
            };
            clock += Duration::from_nanos(delta);
            target += delta as f64 / 1e9;
            let jitter = (seed >> 16) as f64 / 65535. * 0.036 - 0.018;
            offset += (jitter - offset) / 16.;
            let heard = (target + offset - 0.009).max(0.);
            if i > 0 {
                stage.playback.follow(clock, heard);
            }
            let frame = select(&mut stage, clock);
            assert!((stage.heard - heard).abs() < 1e-8);
            assert!(frame >= previous);
            assert!((frame as f64 / 24. - heard).abs() < 1. / 24. + 1e-6);
            held += usize::from(frame > image_frame(heard, 24., None));
            previous = frame;
        }
        assert!(held > 0);
    }
}

#[test]
fn wrapping_and_reverse_seeks_can_show_earlier_frames() {
    let mut stage = film();
    stage.playback = Playback::looping();
    stage.playback.set_playing(true);
    let t = Duration::from_secs;
    assert_eq!(select(&mut stage, t(0)), 0);
    assert_eq!(select(&mut stage, t(89)), 89 * 24);
    assert_eq!(select(&mut stage, t(90)), 0);
    for frame in (1..=10).rev() {
        stage.set_prop("t", Some(&json!(frame as f64 / 24.)));
        assert_eq!(select(&mut stage, t(91)), frame);
    }
    stage.set_prop("load", None);
    assert!(stage.last.is_none());
}
