//! The same Solver output on a direct seek, in sequence, or after editing an input.
use moga_gpu::format::{At, Comp, Node, Particle, PathCache, compile, particles};
use moga_gpu::scene::Item;
use moga_gpu::time::{Rate, TICKS};

const FOUNTAIN: &str = include_str!("../fixture/source/particles.tsx");

fn scene(wind: &str) -> Comp {
    let src = FOUNTAIN.replace("gravity={420} drag={0.6}", wind);
    let out = compile(&src);
    assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn solver(nodes: &[Node]) -> Option<&Node> {
    nodes.iter().find_map(|n| {
        if n.id == "fall" {
            Some(n)
        } else {
            solver(&n.children)
        }
    })
}

fn sample(comp: &Comp, t: f64) -> Vec<Particle> {
    particles(
        solver(&comp.nodes).unwrap(),
        At { t, ..At::default() },
        &PathCache::default(),
    )
}

#[test]
fn one_step_persists_but_misses_later_births() {
    let calm = scene("");
    let gust = scene("wind={t => t < 0.008 ? 14400 : 0}");
    let position = |t| sample(&gust, t)[0].x - sample(&calm, t)[0].x;
    assert_eq!(position(0.0), 0.0);
    assert_eq!(position((TICKS / 120 - 1) as f64 / TICKS as f64), 0.0);
    assert!((position(1. / 120.) - 0.5).abs() < 1e-10);
    assert!((position(1.0) - 119.5).abs() < 1e-9);
    assert_eq!(sample(&gust, 1.)[1..], sample(&calm, 1.)[1..]);
    assert_eq!(sample(&gust, 3.), sample(&calm, 3.));
    let pushes = |comp: &Comp| {
        comp.frame(1.)
            .items
            .into_iter()
            .filter_map(|i| match i {
                Item::Push { matrix, .. } => Some(matrix[4]),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    assert!(
        pushes(&gust)
            .iter()
            .zip(pushes(&calm))
            .any(|(x, y)| (x - y - 119.5).abs() < 1e-9)
    );
}

#[test]
fn a_gust_under_drag_matches_the_integral_and_survives_random_seeks() {
    let comp = scene("wind={t => t < 0.5 ? 0 : t < 0.75 ? 1200 : 0} drag={0.6}");
    let calm = scene("drag={0.6}");
    let carry = |k: f64, t: f64| (1.0 - (-k * t).exp()) / k;
    let out = sample(&comp, 1.25);
    for (p, rest) in out.iter().zip(sample(&calm, 1.25)) {
        let active = (0.75 - (p.index as f64 / 60.).max(0.5)).max(0.);
        let speed = 1200. * carry(0.6, active);
        let expected = (1200. * active - speed) / 0.6 + speed * carry(0.6, 0.5);
        assert!((p.x - rest.x - expected).abs() < 1e-9);
        assert!((p.vx - rest.vx - speed * (-0.6_f64 * 0.5).exp()).abs() < 1e-9);
        assert_eq!(p.vy, rest.vy);
        assert_eq!(p.y, rest.y);
    }
    let other = scene("wind={3}");
    let rate = Rate::new(30000, 1001);
    let frames: Vec<_> = (0..131).map(|i| sample(&comp, rate.seconds(i))).collect();
    for i in (0..131).rev().chain((0..131).map(|i| (i * 47) % 131)) {
        assert_eq!(frames[i], sample(&comp, rate.seconds(i as i64)));
        sample(&other, 1.); // A different drag resets the checkpoints on this thread.
        assert_eq!(frames[i], sample(&comp, rate.seconds(i as i64)));
    }
    assert_eq!(
        sample(&comp, Rate::new(24, 1).seconds(30)),
        sample(&comp, Rate::new(60, 1).seconds(75))
    );
}

#[test]
fn a_birth_between_steps_and_a_repeated_solver_keep_their_own_inputs() {
    let src = FOUNTAIN
        .replace("rate={60}", "rate={80}")
        .replace("gravity={420} drag={0.6}", "wind={(t,i) => i * 14400}");
    let comp = compile(&src).comp.unwrap();
    let wind = solver(&comp.nodes).unwrap();
    // Birth 1 at step 1.5. At step 3 it has felt only step 2.
    let x = |i| {
        particles(
            wind,
            At {
                t: 3.0 / 120.0,
                i,
                ..At::default()
            },
            &PathCache::default(),
        )[1]
        .x
    };
    let calm = x(0.);
    assert!((x(1.) - calm - 0.5).abs() < 1e-10);
    assert!((x(-1.) - calm + 0.5).abs() < 1e-10);
    assert_eq!(x(0.), calm);
}

#[test]
fn input_edits_and_long_flights_survive_replay() {
    let a = scene("wind={[{at: 0, value: 25}, {at: 1, value: 50, ease: 'hold'}]}");
    let b = scene("wind={[{at: 0, value: 25}, {at: 1, value: -50, ease: 'hold'}]}");
    let original = sample(&a, 2.);
    assert_eq!(sample(&a, 1.), sample(&b, 1.));
    let edited = sample(&b, 1.5);
    assert_eq!(sample(&a, 2.), original);
    assert_eq!(sample(&b, 1.5), edited);
    assert_ne!(sample(&b, 2.), original);
    assert_eq!(sample(&a, 2.), original);
    let long = FOUNTAIN
        .replace("gravity={420}", "wind={100}")
        .replace("life={2.4}", "life={90}");
    let comp = compile(&long).comp.unwrap();
    let late = sample(&comp, 12.);
    sample(&a, 2.);
    assert_eq!(sample(&comp, 12.), late);
}

#[test]
fn drag_damps_birth_velocity_and_gravity_accumulates_over_age() {
    let comp = scene("gravity={420} drag={0.6}");
    let born = sample(&comp, 0.)[0];
    let later = sample(&comp, 1.25)[0];
    let decay = (-0.6_f64 * later.age).exp();
    assert!((later.vx - born.vx * decay).abs() < 1e-9);
    assert!((later.vy - born.vy * decay - 420. * (1. - decay) / 0.6).abs() < 1e-9);
}
