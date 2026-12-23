use moga_format::format::{At, Comp, Node, Particle, PathCache, compile, particles};
use moga_format::scene::{Item, Streak};

fn source(emitter: &str, solver: &str) -> String {
    format!(
        r##"export default (
      <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{6}} background="#000">
        <Layer id="f" x={{100}} y={{180}}>
          <Emitter id="e" rate={{60}} seed={{7}} angle={{0}} spread={{0}} speed={{100}} life={{2}} {emitter} />
          <Solver id="s" in={{ref("e")}} {solver} />
          <Rect id="dot" w={{12}} h={{4}} fill="#fff" />
          <Instances id="copies" in={{ref("s")}} of={{ref("dot")}} scale={{2}} shrink />
          <Draw id="draw" in={{[ref("copies")]}} />
          <Output id="out" in={{ref("draw")}} />
        </Layer>
      </Composition>
    );"##
    )
}

fn film(src: &str) -> Comp {
    let out = compile(src);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out.comp.unwrap()
}

fn sample(comp: &Comp, t: f64) -> Vec<Particle> {
    fn solver(nodes: &[Node]) -> Option<&Node> {
        nodes.iter().find_map(|n| {
            if n.id == "s" {
                Some(n)
            } else {
                solver(&n.children)
            }
        })
    }
    particles(
        solver(&comp.nodes).unwrap(),
        At { t, ..At::default() },
        &PathCache::default(),
    )
}

fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-8, "{a} != {b}");
}

#[test]
fn omission_keeps_the_original_seed_but_zero_launches_at_full_speed() {
    let old = sample(&film(&source("", "")), 1.);
    close(old[0].x, 64.50672424087478);
    close(old[1].x, 80.32845303978667 * 59. / 60.);
    assert_eq!(
        old,
        sample(
            &film(&source(
                "lifeVariance={0} sizeVariance={0}",
                "turbulence={0} attractor={{x:1,y:2,strength:0}}"
            )),
            1.
        )
    );
    let straight = sample(&film(&source("speedVariance={0}", "")), 1.);
    for p in straight {
        close(p.x, 100. * p.age);
        assert_eq!((p.y, p.life, p.size), (0., 2., 1.));
    }
}

#[test]
fn independent_birth_ranges_drive_liveness_and_copy_scale() {
    let props = "speedVariance={0.2} lifeVariance={0.5} sizeVariance={0.3}";
    let comp = film(&source(props, ""));
    let ps = sample(&comp, 1.);
    let first = ps[0];
    close(first.x, 91.60537939269982);
    close(first.life, 2.021978912951681);
    close(first.size, 0.9944586180002096);
    assert!(
        comp.frame(1.)
            .items
            .iter()
            .any(|i| matches!(i, Item::Push { matrix, .. }
        if matrix[4] == first.x && matrix[0] == first.size * 2. * (1. - 1. / first.life)))
    );
    let speeds = sample(&film(&source("speedVariance={0.2}", "")), 1.);
    for (p, other) in ps.iter().zip(speeds) {
        assert_eq!(p.x, other.x);
        assert!((80. * p.age..=120. * p.age).contains(&p.x));
        assert!((1.0..=3.0).contains(&p.life) && (0.7..=1.3).contains(&p.size));
    }
    // Birth 1 outlives the base life, even past more than one birth interval.
    let later = sample(&comp, 2.4);
    assert_eq!(later[0].index, 1);
    assert_eq!(later[0].life, ps[1].life);
    assert_eq!(later[0].size, ps[1].size);
    assert!(sample(&comp, 1.99).iter().all(|p| p.index != 5));
    let keyed = source("lifeVariance={t => t < 0.1 ? 0.5 : 0}", "")
        .replace("life={2}", "life={t => t < 0.01 ? 0.5 : t < 0.1 ? 2 : 1}");
    assert_eq!(sample(&film(&keyed), 2.4)[0].index, 1);
}

#[test]
fn enabling_size_or_turbulence_leaves_the_other_draws_alone() {
    let spray = |size: &str, force: &str| {
        let src = source(&format!("lifeVariance={{0.5}} {size}"), force)
            .replace("spread={0}", "spread={20}");
        sample(&film(&src), 1.)
    };
    let plain = spray("", "");
    let varied = spray("sizeVariance={0.8}", "");
    let noisy = spray("sizeVariance={0.8}", "turbulence={100}");
    assert_eq!(plain.len(), varied.len());
    assert_eq!(plain.len(), noisy.len());
    for ((p, s), n) in plain.iter().zip(varied).zip(noisy) {
        assert_eq!((p.index, p.x, p.y, p.life), (s.index, s.x, s.y, s.life));
        assert_eq!(
            (s.index, s.life, s.size, s.born),
            (n.index, n.life, n.size, n.born)
        );
    }
}

#[test]
fn attraction_accelerates_under_drag_and_follows_the_displaced_position() {
    let point = "attractor={{x:10000,y:0,strength:120}}";
    let still = |solver: &str| film(&source("", solver).replace("speed={100}", "speed={0}"));
    for t in [0., 0.004, 0.501, 1.] {
        close(sample(&still(point), t)[0].x, 60. * t * t);
        close(
            sample(&still(&format!("{point} drag={{1}}")), t)[0].x,
            120. * (t - 1. + (-t).exp()),
        );
    }
    let origin = "attractor={{x:0,y:0,strength:120}}";
    assert_eq!(sample(&still(origin), 1.)[0].x, 0.);
    // Whole-step wind moves the particle off the target. The pull must now oppose the wind.
    let p = sample(&still(&format!("{origin} wind={{240}}")), 1.)[0];
    assert!(p.x > 60. && p.x < 62., "{p:?}");
    let crossing = sample(&still("attractor={{x:15,y:0,strength:120}}"), 1.)[0];
    close(crossing.x, 30.);
    let long = source("", point)
        .replace("speed={100}", "speed={0}")
        .replace("life={2}", "life={3600}")
        .replace("rate={60}", "rate={0.001}")
        .replace("x:10000", "x:1e12");
    close(sample(&film(&long), 3000.)[0].x, 540000000.);
}

#[test]
fn seeded_turbulence_replays_on_partial_steps_in_any_order() {
    let src = source("speedVariance={0.5} lifeVariance={0.4} sizeVariance={0.6}",
        "turbulence={180} attractor={{x:60,y:-30,strength:90}} gravity={60} drag={0.4} wind={t => t < 0.5 ? 40 : 0}")
        .replace("spread={0}", "spread={20}").replace("rate={60}", "rate={73}");
    let comp = film(&src);
    let times = [0., 0.004, 0.119, 0.8, 1.25, 2.3, 4.001];
    let ordered = times.map(|t| sample(&comp, t));
    let cold = film(&src);
    for i in [6, 5, 4, 3, 2, 1, 0, 5, 2, 4, 6, 1] {
        assert_eq!(sample(&cold, times[i]), ordered[i]);
    }
    let noise = source("speedVariance={0}", "turbulence={180}");
    let p = sample(&film(&noise), 1.)[0];
    assert_ne!(p.x, 100.);
    assert_ne!(p.y, 0.);
    assert_ne!(
        p.y,
        sample(&film(&noise.replace("seed={7}", "seed={8}")), 1.)[0].y
    );
}

#[test]
fn malformed_forces_and_ranges_are_diagnosed() {
    for value in [
        "{x:1,y:2}",
        "{x:1,y:2,strength:1,z:2}",
        "{x:1,x:2,y:2,strength:1}",
        "{x:1,y:2,strength:1e400}",
        "2",
    ] {
        let out = compile(&source("", &format!("attractor={{{value}}}")));
        assert!(out.errors() > 0, "{value}");
    }
    for prop in [
        "lifeVariance={1.1}",
        "speedVariance={-0.1}",
        "sizeVariance={1.2}",
    ] {
        assert!(compile(&source(prop, "")).errors() > 0);
    }
}

#[test]
fn alignment_trails_and_life_scale_use_the_forced_particle() {
    let src = source("sizeVariance={0.3}", "attractor={{x:0,y:10000,strength:120}}")
        .replace("speed={100}", "speed={0}")
        .replace("shrink", r#"shrink align="velocity" scaleOverLife={[{at:0,value:1},{at:1,value:3}]} motionBlur={180}"#);
    let c = film(&src);
    let p = sample(&c, 1.)[0];
    close(p.vy, 120.);
    close(p.vx, 0.);
    let frame = c.frame(1.);
    let (matrix, streak) = frame
        .items
        .iter()
        .find_map(|item| match item {
            Item::Push {
                matrix,
                streak: Some(v),
                ..
            } => Some((matrix, v)),
            _ => None,
        })
        .unwrap();
    close(matrix[0], 0.);
    close(matrix[1], 2. * p.size);
    let Streak::Move([dx, dy]) = *streak else {
        panic!("expected a translation")
    };
    close(dx, 0.);
    close(dy, 2.);
}

#[test]
fn varied_life_extends_the_candidate_window_and_warns_only_for_living_births() {
    let spray = source("lifeVariance={0.5}", "").replace("rate={60}", "rate={40000}");
    let c = film(&spray);
    let limits = |n| c.particle_limits(std::iter::once(n));
    // The first birth with seed 7 lives just over two seconds, less than 2.5.
    assert!(sample(&c, 2.01).iter().any(|p| p.index == 0));
    assert!(limits(75).iter().all(|(_, s)| !s.contains("truncated")));
    // At three seconds the oldest dropped births are dead, but some later ones live.
    assert!(limits(90).iter().any(|(_, s)| s.contains("truncated")));
    let plain = film(&spray.replace("lifeVariance={0.5}", "lifeVariance={0}"));
    assert!(plain.particle_limits(0..180).is_empty());
}

/// Particles at `t` worked out on a thread that has drawn nothing: a seek with no kept flights.
fn cold(src: &str, t: f64) -> Vec<Particle> {
    let src = src.to_owned();
    std::thread::spawn(move || sample(&film(&src), t))
        .join()
        .unwrap()
}

#[test]
fn playing_through_resumes_each_flight_and_matches_a_cold_seek_bit_for_bit() {
    let forces = [
        "turbulence={180}",
        "turbulence={180} drag={0.4} gravity={60}",
        "turbulence={[{at:0,value:0},{at:1,value:240},{at:3,value:30}]} drag={0.4}",
        "turbulence={t => 120 + 60 * Math.sin(t * 3)}",
        "turbulence={180} attractor={{x:60,y:-30,strength:90}} wind={t => t < 0.5 ? 40 : -20}",
    ];
    for force in forces {
        let src = source("speedVariance={0.5} lifeVariance={0.4}", force)
            .replace("spread={0}", "spread={20}")
            .replace("rate={60}", "rate={73}");
        let comp = film(&src);
        // forward at 30 fps, then back, then a jump ahead
        let mut times: Vec<f64> = (0..90).map(|f| f as f64 / 30.).collect();
        times.extend([2.1, 1.4, 0.3, 2.9, 2.95]);
        for t in times {
            assert_eq!(sample(&comp, t), cold(&src, t), "{force} at {t}");
        }
    }
}

#[test]
fn a_keyed_turbulence_bends_a_flight_only_from_when_it_changes() {
    let src = |turbulence: &str| {
        source("", &format!("turbulence={turbulence}")).replace("rate={60}", "rate={0.5}")
    };
    // nothing until 1 s, then strong: the first particle's first second flies straight
    let late = src("{[{at:0,value:0},{at:1,value:0},{at:\"31f\",value:300}]}");
    let straight = sample(
        &film(&source("", "").replace("rate={60}", "rate={0.5}")),
        0.9,
    )[0];
    assert_eq!(cold(&late, 0.9)[0], straight);
    // at 1.5 s it has been pushed, but only by what it felt after 1 s: the same as a flight that
    // only met the turbulence once the key was reached
    let at = cold(&late, 1.5)[0];
    assert_ne!((at.x, at.y), (100. + 150., 0.));
    let steady = cold(&src("{300}"), 1.5)[0];
    assert_ne!((at.x, at.y), (steady.x, steady.y));
}

/// Drawn at 2.5 s, then at 1.5 s, then with `turbulence` changed after 1.5 s and drawn at 2.5 s again: every flight
/// comes out as a cold seek of the changed film integrates it. The flights born after 1.5 s were kept from the
/// first drawing, against the old keys; going back must not leave them to be resumed once the keys change.
#[test]
fn a_key_changed_after_a_seek_back_bends_every_flight_as_a_cold_seek_does() {
    for extra in [
        "",
        "wind={t => t < 0.5 ? 40 : -20}",
        "attractor={{x:60,y:-30,strength:90}}",
    ] {
        let src = |late: f64| {
            source(
                "speedVariance={0.5} lifeVariance={0.4}",
                &format!(
                    "turbulence={{[{{at:0,value:120}},{{at:1.5,value:120}},{{at:3,value:{late}}}]}} {extra}"
                ),
            )
            .replace("spread={0}", "spread={20}")
            // living past 2.5 s, so the oldest flight is the same one at 1.5 s and at 2.5 s
            .replace("life={2}", "life={4}")
        };
        let (before, after) = (src(120.), src(400.));
        let warm = std::thread::spawn(move || {
            let comp = film(&before);
            sample(&comp, 2.5);
            sample(&comp, 1.5);
            sample(&film(&after), 2.5)
        })
        .join()
        .unwrap();
        assert_eq!(warm, cold(&src(400.), 2.5), "{extra}");
    }
}
