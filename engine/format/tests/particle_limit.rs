use moga_format::format::{At, Node, Output, PathCache, compile, particles};

fn film(rate: usize, life: &str, layer: &str) -> Output {
    let out = compile(&format!(
        r##"export default (
          <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{6}}>
            <Layer id="f" {layer}>
              <Emitter id="e" rate={{{rate}}} life={{{life}}} seed={{7}} speed={{100}} angle={{-30}} />
              <Solver id="s" in={{ref("e")}} gravity={{60}} />
              <Rect id="dot" w={{12}} h={{4}} fill="#fff" />
              <Instances id="copies" in={{ref("s")}} of={{ref("dot")}} />
              <Instances id="again" in={{ref("e")}} of={{ref("dot")}} />
              <Draw id="draw" in={{[ref("copies"), ref("again")]}} />
              <Output id="out" in={{ref("draw")}} />
            </Layer>
          </Composition>
        );"##
    ));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out
}

fn living(out: &Output, t: f64) -> (usize, usize) {
    let solver: &Node = &out.comp.as_ref().unwrap().nodes[0].children[0].children[0];
    let ps = particles(solver, At { t, ..At::default() }, &PathCache::default());
    (ps.len(), ps[0].index)
}

#[test]
fn capacity_is_not_truncation_even_after_the_first_birth_expires() {
    for life in ["1", "t => t < 6 ? 1 : 2"] {
        let below = film(99999, life, "");
        assert_eq!(living(&below, 1.), (99999, 1));
        assert!(below.diagnostics.is_empty(), "{:?}", below.diagnostics);

        let full = film(100000, life, "");
        assert_eq!(living(&full, 1.), (100000, 1));
        let [d] = full.diagnostics.as_slice() else {
            panic!("{:?}", full.diagnostics)
        };
        assert_eq!(d.code, "particle-limit");
        assert_eq!(d.element.as_deref(), Some("e"));
        assert_eq!(d.line, 4);
        assert!(d.message.contains("no truncation"), "{}", d.message);
    }
}

#[test]
fn one_warning_per_emitter_even_with_two_consumers() {
    for life in ["5", "t => 5 - t / 10"] {
        let out = film(40000, life, "");
        assert_eq!(living(&out, 2.5), (100000, 1));
        assert_eq!(living(&out, 4.), (100000, 60001));
        let [d] = out.diagnostics.as_slice() else {
            panic!("{:?}", out.diagnostics)
        };
        assert_eq!(d.code, "particle-limit");
        assert_eq!(d.element.as_deref(), Some("e"));
        assert!(
            d.message.contains("100,000")
                && d.message.contains("truncated")
                && d.message.contains("oldest first")
        );
        assert_eq!(d.severity, moga_format::format::Severity::Warning);
        assert!(d.suggestion.is_some());
    }
}

#[test]
fn the_last_drawn_frame_and_layer_clock_bound_the_check() {
    assert!(film(40000, "5", "duration={2.5}").diagnostics.is_empty());
    assert!(film(40000, "5", "start={4}").diagnostics.is_empty());
    assert_eq!(film(40000, "5", "start={4} speed={2}").diagnostics.len(), 1);
}

#[test]
fn frame_selection_tracks_birth_lifetimes_and_clears_after_expiry() {
    let out = film(40000, "t => t < 1 ? 3 : 0.5", "");
    let limits = |frame| {
        out.comp
            .as_ref()
            .unwrap()
            .particle_limits(std::iter::once(frame))
    };
    assert!(limits(74).is_empty());
    assert!(limits(75)[0].1.contains("truncated"));
    assert_eq!(living(&out, 4.), (20000, 140001));
    assert!(limits(120).is_empty());
    assert!(limits(75)[0].1.contains("truncated"));
}

#[test]
fn a_long_lived_early_birth_is_discarded_even_when_later_births_have_expired() {
    let out = film(40000, "t => t < 0.1 ? 4 : 0.5", "");
    let warnings = out.comp.unwrap().particle_limits(std::iter::once(90));
    assert!(warnings[0].1.contains("truncated"));
}

#[test]
fn a_birth_inside_the_discarded_interval_can_outlive_both_ends() {
    // At local 3 s, births 0 and 20000 have expired, but birth 8000 is alive and discarded.
    for (layer, frame) in [("", 90), ("start={1}", 120)] {
        let out = film(40000, "t => t < 0.1 ? 3 : t < 0.4 ? 4 : 0.25", layer);
        let warnings = out.comp.unwrap().particle_limits(std::iter::once(frame));
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].1.contains("truncated"));
    }
}

#[test]
fn an_unchecked_interval_is_only_a_possible_loss_and_a_proven_cut_takes_priority() {
    let out = film(40000, "t => t < 0.0001 ? 5.5 : 0.25", "");
    let comp = out.comp.unwrap();
    // At 5.5 s, birth 0 has expired and the discarded interval exceeds the probe budget.
    let warnings = comp.particle_limits(std::iter::once(165));
    assert_eq!(warnings.len(), 1);
    assert!(warnings[0].1.contains("may have"));
    assert!(!warnings[0].1.contains("truncated"));
    let both = comp.particle_limits([165, 90].into_iter());
    assert_eq!(both.len(), 1);
    assert!(both[0].1.contains("truncated") && both[0].1.contains("frame 90"));
}

fn keyed(rate: &str) -> Output {
    let out = compile(&format!(
        r##"export default (
          <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{3}}>
            <Layer id="f">
              <Emitter id="e" rate={{{rate}}} life={{10}} seed={{7}} speed={{100}} />
              <Rect id="dot" w={{4}} h={{4}} fill="#fff" />
              <Instances id="copies" in={{ref("e")}} of={{ref("dot")}} />
              <Draw id="draw" in={{[ref("copies")]}} />
              <Output id="out" in={{ref("draw")}} />
            </Layer>
          </Composition>
        );"##
    ));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    out
}

fn born(out: &Output, t: f64) -> Vec<f64> {
    // the layer's Instances holds the emitter it copies at
    let emitter: &Node = &out.comp.as_ref().unwrap().nodes[0].children[0].children[0];
    particles(emitter, At { t, ..At::default() }, &PathCache::default())
        .iter()
        .map(|p| t - p.age)
        .collect()
}

/// A keyed rate is a count per second that changes: the births by time t are its integral, so a rate rising from 0 to
/// 200 over half a second has born 50 by then and 150 a second in, the first ones late and sparse, the later ones
/// dense, the same whichever frame is asked first.
#[test]
fn a_keyed_rate_gives_birth_as_it_changes() {
    let out = keyed(r#"[{ at: 0, value: 0 }, { at: 0.5, value: 200, ease: "linear" }]"#);
    assert!(born(&out, 0.).is_empty());
    // N(0.25) = 12.5: births 0 to 12
    let early = born(&out, 0.25);
    assert_eq!(early.len(), 13);
    let at_one = born(&out, 1.);
    assert_eq!(at_one.len(), 150);
    // N(t) = 200 t² below 0.5 s: birth n comes at √(n / 200)
    for (n, b) in at_one.iter().enumerate().take(50) {
        let exact = (n as f64 / 200.).sqrt();
        assert!((b - exact).abs() < 2e-3, "birth {n} at {b}, not {exact}");
    }
    // past the ramp, one every 1/200 s
    assert!((at_one[149] - at_one[148] - 0.005).abs() < 1e-6);
    // asked again, after a later time, or fresh: the same births
    assert_eq!(born(&out, 0.25), early);
    let fresh = keyed(r#"[{ at: 0, value: 0 }, { at: 0.5, value: 200, ease: "linear" }]"#);
    assert_eq!(born(&fresh, 1.), at_one);
    assert_eq!(born(&fresh, 0.25), early);
}

/// A rate keyed to one value gives the births a fixed rate gives, and an expression is read over time as keys are.
#[test]
fn a_constant_keyed_rate_matches_a_fixed_one() {
    let fixed = born(&keyed("30"), 2.);
    let keys = born(&keyed("[{ at: 0, value: 30 }, { at: 2, value: 30 }]"), 2.);
    let expr = born(&keyed("(t) => 30"), 2.);
    assert_eq!(fixed.len(), 61);
    // the fixed rate counts the birth on this very frame; a changing one once N passes it
    assert_eq!(keys.len(), 60);
    assert_eq!(expr.len(), 60);
    for (a, b) in fixed.iter().zip(&keys) {
        assert!((a - b).abs() < 1e-9, "{a} {b}");
    }
}

/// A film of one `<Repeat>` of `count` layers, each emitting at `rate`: how many dots it draws at each of `times`, asked
/// in that order.
fn dots(rate: &str, count: usize, times: &[f64]) -> Vec<usize> {
    let out = compile(&format!(
        r##"export default (
          <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{6}}>
            <Repeat id="rep" count={{{count}}} gap={{0}}>
              <Layer id="f">
                <Emitter id="e" rate={{{rate}}} life={{10}} seed={{7}} speed={{100}} angle={{-30}} />
                <Rect id="dot" w={{2}} h={{2}} fill="#fff" />
                <Instances id="copies" in={{ref("e")}} of={{ref("dot")}} />
                <Draw id="draw" in={{[ref("copies")]}} />
                <Output id="out" in={{ref("draw")}} />
              </Layer>
            </Repeat>
          </Composition>
        );"##
    ));
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let comp = out.comp.unwrap();
    times
        .iter()
        .map(|&t| {
            let text = serde_json::to_string(&comp.frame(t).items).unwrap();
            text.matches(r#""kind":"box""#).count()
        })
        .collect()
}

/// Each copy of a `<Repeat>` whose emitter's rate reads its `i` is born at its own rate, whichever time is drawn first:
/// a table of births kept on the element was the first copy's (or the limit check's, at i = 0) in every copy.
#[test]
fn each_copy_of_a_repeat_is_born_at_its_own_rate() {
    let rate = "(t, i) => 10 + i * 40";
    let alone = |r: &str| dots(r, 1, &[2.0, 4.0]);
    let (first, second) = (alone("(t) => 10"), alone("(t) => 50"));
    let want = vec![first[0] + second[0], first[1] + second[1]];
    assert!(first[0] > 0 && second[0] > first[0], "{first:?} {second:?}");
    assert_eq!(dots(rate, 2, &[2.0, 4.0]), want);
    // asked late first, then early: the same
    assert_eq!(dots(rate, 2, &[4.0, 2.0]), vec![want[1], want[0]]);
}
