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
        let below = film(9999, life, "");
        assert_eq!(living(&below, 1.), (9999, 1));
        assert!(below.diagnostics.is_empty(), "{:?}", below.diagnostics);

        let full = film(10000, life, "");
        assert_eq!(living(&full, 1.), (10000, 1));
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
        let out = film(4000, life, "");
        assert_eq!(living(&out, 2.5), (10000, 1));
        assert_eq!(living(&out, 4.), (10000, 6001));
        let [d] = out.diagnostics.as_slice() else {
            panic!("{:?}", out.diagnostics)
        };
        assert_eq!(d.code, "particle-limit");
        assert_eq!(d.element.as_deref(), Some("e"));
        assert!(
            d.message.contains("10,000")
                && d.message.contains("truncated")
                && d.message.contains("oldest first")
        );
        assert_eq!(d.severity, moga_format::format::Severity::Warning);
        assert!(d.suggestion.is_some());
    }
}

#[test]
fn the_last_drawn_frame_and_layer_clock_bound_the_check() {
    assert!(film(4000, "5", "duration={2.5}").diagnostics.is_empty());
    assert!(film(4000, "5", "start={4}").diagnostics.is_empty());
    assert_eq!(film(4000, "5", "start={4} speed={2}").diagnostics.len(), 1);
}

#[test]
fn frame_selection_tracks_birth_lifetimes_and_clears_after_expiry() {
    let out = film(4000, "t => t < 1 ? 3 : 0.5", "");
    let limits = |frame| {
        out.comp
            .as_ref()
            .unwrap()
            .particle_limits(std::iter::once(frame))
    };
    assert!(limits(74).is_empty());
    assert!(limits(75)[0].1.contains("truncated"));
    assert_eq!(living(&out, 4.), (2000, 14001));
    assert!(limits(120).is_empty());
    assert!(limits(75)[0].1.contains("truncated"));
}

#[test]
fn a_long_lived_early_birth_is_discarded_even_when_later_births_have_expired() {
    let out = film(4000, "t => t < 0.1 ? 4 : 0.5", "");
    let warnings = out.comp.unwrap().particle_limits(std::iter::once(90));
    assert!(warnings[0].1.contains("truncated"));
}
