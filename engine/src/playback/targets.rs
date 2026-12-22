use super::*;

#[test]
fn display_prediction_crosses_the_same_boundary_three_times() {
    // 30 fps. Target, first sample and its playback time in microseconds.
    // The last two estimate the card position without buffer smoothing.
    let mut p = Playback::new();
    p.set_playing(true);
    p.now(Duration::from_micros(6316624 + 13248), 80., None);
    for (target, pos, heard, expected) in [
        (42518839, 42501509, 42515087, 1275),
        (42553582, 42522842, 42536415, 1276),
        (42546633, 42533509, 42547078, 1276),
        (42553582, 42533509, 42547078, 1276),
        (42581377, 42565509, 42579083, 1277),
    ] {
        let clock = Duration::from_micros(6316624 + target);
        p.follow(clock, (pos + target - heard) as f64 / 1e6);
        assert_eq!((p.now(clock, 80., None).t * 30.).floor() as i64, expected);
    }
}

#[test]
fn new_card_reading_can_correct_backwards() {
    let mut p = Playback::new();
    p.set_playing(true);
    let t = Duration::from_secs;
    p.now(t(5), 80., None);
    assert_eq!(p.now(t(7), 80., None).t, 2.);
    p.follow(t(8), 1.5);
    assert_eq!(p.now(t(8), 80., None).t, 1.5);
    assert_eq!(p.now(t(9), 80., None).t, 2.5);
}

#[test]
fn exact_clock_does_not_count_recovery_twice() {
    let mut p = Playback::new();
    p.aim_pace(0.5);
    p.set_playing(true);
    for (ms, expected) in [
        (100, 0.),
        (140, 0.02),
        (120, 0.02),
        (140, 0.02),
        (160, 0.03),
    ] {
        let n = p.now(
            Duration::from_millis(ms),
            1.,
            Some((0, Rate { num: 30, den: 1 })),
        );
        assert!(n.slowed && (n.t - expected).abs() < 1e-9);
    }
}

#[derive(Clone, Copy, Debug)]
enum Op {
    Tick,
    Repeat,
    Earlier,
    Pause,
    Seek,
    Restart,
    Card,
    End,
    Slow,
    Loop,
    Real,
}

#[test]
fn seeded_target_sequences() {
    use Op::*;
    const OPS: [Op; 11] = [
        Tick, Repeat, Earlier, Pause, Seek, Restart, Card, End, Slow, Loop, Real,
    ];
    for seed in [2232u64, 1911, 45] {
        let mut state = seed;
        let mut seen = [0; OPS.len()];
        let mut p = Playback::new();
        let mut looping = false;
        let mut slow = false;
        let mut clock = 10000u64;
        let mut film = 0.;
        let mut high = None;
        for step in 0..10000 {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
            let index = (state >> 32) as usize % OPS.len();
            seen[index] += 1;
            let op = OPS[index];
            match op {
                Tick | Card => clock += 17,
                Repeat => {}
                Earlier => clock = clock.saturating_sub(7),
                Pause => {
                    p.seek(film);
                    p.set_playing(false);
                    high = None;
                }
                Seek => {
                    p.seek(0.125);
                    high = None;
                }
                Restart => {
                    p.restart();
                    high = None;
                }
                End => clock += 1001,
                Slow | Loop | Real => {
                    looping = matches!(op, Loop);
                    slow = matches!(op, Slow);
                    p = if looping {
                        Playback::looping()
                    } else {
                        Playback::new()
                    };
                    if slow {
                        p.aim_pace(0.5);
                    }
                    high = None;
                }
            }
            let playing = !matches!(op, Pause);
            if p.set_playing(playing) {
                high = None;
            }
            let t = Duration::from_millis(clock);
            let correct = matches!(op, Card) && !slow && !looping && high.is_some();
            let card = p.from() + 0.125;
            if correct {
                p.follow(t, card);
            }
            let exact = (slow && high.is_some())
                .then_some(((film * 30.).floor() as i64, Rate { num: 30, den: 1 }));
            let from = p.from();
            let n = p.now(t, 1., exact);
            let expected = match high {
                None => from,
                Some(h) if clock <= h => film,
                Some(_) if correct => card,
                Some(h) if !slow => {
                    let next = film + (clock - h) as f64 / 1000.;
                    if looping && (next - next.round()).abs() < 1e-8 {
                        0.
                    } else if looping {
                        next.fract()
                    } else {
                        next
                    }
                }
                Some(_) => {
                    assert!(n.t >= film && n.t <= film + 2. / 30.);
                    n.t
                }
            };
            assert!(
                (n.t - expected).abs() < 1e-8,
                "{seed} {step} {op:?} {n:?} expected {expected}"
            );
            assert_eq!(n.ended, !looping && playing && n.t >= 1.);
            film = if n.ended { 1. } else { n.t };
            high = p.playing().then_some(clock.max(high.unwrap_or(0)));
        }
        assert!(seen.iter().all(|&count| count > 0));
    }
}
