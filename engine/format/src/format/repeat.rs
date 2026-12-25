//! A copy's children share one clock and turn together about their grid point.
use super::*;

fn push(matrix: [f64; 6], opacity: f64) -> Item {
    Item::Push {
        matrix,
        opacity,
        clip: None,
        corners: None,
        grade: None,
        blend: Default::default(),
        blend_space: None,
        mask: None,
        streak: None,
        blur: 0.0,
        warp: None,
        filter: None,
        displace: None,
    }
}

impl Node {
    pub(super) fn repeat(&self, place: Place, t: At, cx: &Cx, items: &mut Vec<Item>) {
        items.push(push(
            crate::placed(&place, 0., 0.).as_coeffs(),
            place.opacity,
        ));
        let count = self.num("count", t, 1.0).round().clamp(0.0, 100_000.0) as usize;
        let cols = (self.num("columns", t, count as f64).round() as usize).clamp(1, count.max(1));
        let rows = count.div_ceil(cols);
        let gx = self.num("gap", t, 100.0);
        let gy = self.num("gapY", t, gx);
        let stagger = self.num("stagger", t, 0.0).max(0.0);
        let rate = (stagger > 0.).then(|| Rate::from_f64(t.fps));
        let start = self.window_start().unwrap_or(0.0);
        let rotate = self.num("rotateEach", t, 0.0);
        let scale = self.num("scaleEach", t, 1.0);
        let opacity = self.num("opacityEach", t, 1.0).clamp(0.0, 1.0);
        // Sample per-copy transforms on the Repeat clock, before staggering its children.
        let opening = match t.exposure {
            Some(motion::Exposure::Local { seconds, previous }) => {
                let before = At {
                    t: t.t - seconds,
                    ..t
                };
                Some((
                    seconds,
                    previous,
                    self.num("rotateEach", before, 0.),
                    self.num("scaleEach", before, 1.),
                ))
            }
            _ => None,
        };
        let transform = rotate != 0.0
            || scale != 1.0
            || opacity != 1.0
            || opening.is_some_and(|(_, _, r, k)| r != 0. || k != 1.);
        let expose = t.exposure.is_some()
            || self
                .children
                .iter()
                .any(|ch| ch.kind == Kind::Instances || ch.prop("motionBlur").is_some());
        for n in 0..count {
            let i = n as f64;
            // The compiler already shifted the children's keys and expressions by the Repeat's start.
            let mut at = At {
                i,
                unit: [i, count as f64],
                dx: ((n % cols) as f64 - (cols as f64 - 1.0) / 2.0) * gx,
                dy: ((n / cols) as f64 - (rows as f64 - 1.0) / 2.0) * gy,
                cam: None,
                ..t
            };
            if let Some(rate) = rate {
                // Round the delay, never the playhead. Frame boundaries such as 1/11 s
                // can fall between ticks. Preserve their exact time for shifted().
                let tick = ticks(i * stagger);
                let frame = rate.seconds(rate.nearest_frame(tick));
                let delay = if ticks(frame) == tick {
                    frame
                } else {
                    tick as f64 / TICKS as f64
                };
                at.t = shifted(t.t, -delay, t.fps);
                if at.t < start {
                    break;
                }
            }
            // Keep plain grids flat, even when thousands of copies share a path.
            let wrap = transform && n != 0;
            if wrap {
                let k = scale.powi(n as i32);
                let alpha = opacity.powi(n as i32);
                if k == 0.0 || !k.is_finite() || alpha == 0.0 {
                    break;
                }
                let matrix = |degrees: f64, scale: f64| {
                    let (s, c) = (degrees * i).to_radians().sin_cos();
                    kurbo::Affine::new([c * scale, s * scale, -s * scale, c * scale, at.dx, at.dy])
                };
                let now = matrix(rotate, k);
                if let Some((seconds, previous, r, scale)) = opening {
                    // Express the shutter-open transform in this copy's current coordinates.
                    let previous = now.inverse() * previous * matrix(r, scale.powi(n as i32));
                    at.exposure = previous
                        .is_finite()
                        .then_some(motion::Exposure::Local { seconds, previous });
                }
                items.push(push(now.as_coeffs(), alpha));
                at.dx = 0.0;
                at.dy = 0.0;
            }
            if expose {
                contents(&self.children, at, false, cx, items, None, false);
            } else {
                for ch in &self.children {
                    if ch.drawn(at) {
                        ch.paint(at, cx, items);
                    }
                }
            }
            if wrap {
                items.push(Item::Pop);
            }
        }
        items.push(Item::Pop);
    }
}

#[cfg(test)]
mod tests {
    use super::super::compile_parts as compile;
    use super::*;

    fn film(body: &str) -> Comp {
        let out = compile(&format!(
            r#"export default (
            <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{5}}>
              {body}
            </Composition>);"#
        ));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        out.comp.unwrap()
    }

    #[test]
    fn copy_turns_about_its_grid_point_with_its_children() {
        let comp = film(
            r##"
            <Repeat id="grid" x={320} y={180} count={3} gap={120}
                rotateEach={45} scaleEach={0.5} opacityEach={0.5} opacity={0.8}>
              <Rect id="left" x={-40} w={48} h={16} fill="#fff" />
              <Rect id="right" x={40} w={48} h={16} fill="#fff" />
            </Repeat>"##,
        );
        let alpha = |x, y| {
            comp.hit(0., x, y, &[], &[], None)
                .first()
                .map(|hit| hit.alpha)
        };
        assert_eq!(alpha(160., 180.), Some(0.8));
        assert_eq!(alpha(240., 180.), Some(0.8));
        // Copy 2 sits at (440,180). Its two centres turn 90° and move to ±10 along y.
        assert_eq!(alpha(440., 170.), Some(0.2));
        assert_eq!(alpha(440., 195.), Some(0.2));
        assert_eq!(alpha(440., 197.), None);
        assert_eq!(alpha(443., 190.), None);
    }

    #[test]
    fn stagger_delays_the_whole_window_and_preserves_copy_indices() {
        let comp = film(
            r##"
            <Part id="g" start={0.5}>
              <Repeat id="r" start={0.25} count={4} gap={0} stagger={0.1}>
                <Rect id="tile" start={0.25} duration={0.5} x={(t,p)=>p.i}
                    y={{ keys:[{at:0,value:0},{at:0.25,value:10}], loop:"cycle" }}
                    w={t=>100+t} h={(t,p)=>p.n} fill="#fff"/>
              </Repeat>
            </Part>"##,
        );
        let tiles = |t| {
            comp.frame(t)
                .items
                .into_iter()
                .filter_map(|it| match it {
                    Item::Box { place, w, h, .. } => Some((place.x, place.y, w, h)),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        let late = tiles(1.55);
        assert_eq!(late.last(), Some(&(3., 10., 100.25, 4.)));
        assert_eq!(tiles(1.5)[0].0, 1.);
        assert_eq!(tiles(1.3)[3], (3., 0., 100., 4.));
        assert_eq!(tiles(1.3 - 1. / 30.).len(), 3);
        assert_eq!(tiles(1.), [(0., 0., 100., 4.)]);
        assert!(tiles(0.99).is_empty());
        assert_eq!(tiles(1.55), late);
        assert!(tiles(1.8).is_empty());
    }

    #[test]
    fn loop_matches_loop_out_at_both_ends_and_on_later_cycles() {
        for (mode, expected) in [
            ("cycle", [2., 2., 6., 10., 4., 2., 2.]),
            ("pingpong", [2., 2., 6., 10., 8., 2., 10.]),
        ] {
            let keys = "keys:[{at:0.25,value:2},{at:0.75,value:10}]";
            let comp = film(&format!(
                r##"<Rect id="r" start={{0.5}} fill="#fff"
              x={{{{ {keys}, loop:"{mode}" }}}}
              y={{{{ {keys}, expr:(value,t)=>loopOut("{mode}") }}}} />"##
            ));
            for (t, v) in [0.5, 0.75, 1., 1.25, 1.375, 1.75, 2.25]
                .into_iter()
                .zip(expected)
                .rev()
            {
                let x = comp.value_at("r", "x", t);
                assert_eq!(x, Some(serde_json::json!(v)), "{mode} at {t}");
                assert_eq!(x, comp.value_at("r", "y", t));
            }
        }
    }

    #[test]
    fn decimal_cycles_land_on_the_first_key_after_the_initial_pass() {
        let comp = film(
            r##"
            <Repeat id="r" count={4} start={0.1} stagger={0.1} gap={0}>
              <Rect id="tile" w={t=>t+10} fill="#fff"
                  y={{ keys:[{at:0,value:0},{at:0.1,value:10}], loop:"cycle" }}/>
            </Repeat>"##,
        );
        let tiles = |frame: i64| {
            comp.frame(frame as f64 / 30.)
                .items
                .into_iter()
                .filter_map(|it| match it {
                    Item::Box { place, w, .. } => Some((place.y, w)),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        assert_eq!(tiles(3), [(0., 10.)]);
        assert_eq!(tiles(11).len(), 3);
        assert_eq!(tiles(12), [(0., 10.3), (0., 10.2), (10., 10.1), (0., 10.)]);
        assert_eq!(tiles(18)[3], (0., 10.2));
        let late = film(
            r##"<Rect id="r" start={1} fill="#fff"
            y={{keys:[{at:0,value:0},{at:0.1,value:10}],loop:"cycle"}} />"##,
        );
        assert_eq!(late.value_at("r", "y", 1.2), Some(serde_json::json!(0.)));
        assert_eq!(late.value_at("r", "y", 1.1), Some(serde_json::json!(10.)));
    }

    #[test]
    fn frame_literals_follow_each_copy_on_the_enclosing_clock() {
        let comp = film(
            r##"
            <Part id="g" start="3f">
              <Repeat id="r" start="6f" count={4} gap={0} stagger={0.1}>
                <Rect id="tile" start="2f" duration="13f" fill="#fff"
                    y={{keys:[{at:"0f",value:0},{at:"6f",value:8,ease:"hold"}],loop:"cycle"}}
                    x={{keys:[{at:"0f",value:0},{at:"6f",value:8}],loop:"pingpong"}}/>
              </Repeat>
            </Part>"##,
        );
        let tiles = |t| {
            comp.frame(t)
                .items
                .into_iter()
                .filter_map(|it| match it {
                    Item::Box { place, .. } => Some((place.x, place.y)),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        // Last copy starts on frame 3 + 6 + 2 + 3 × 3, and ends before frame 33.
        assert_eq!(tiles(comp.time_of(20) - 1. / TICKS as f64).len(), 3);
        assert_eq!(tiles(comp.time_of(20))[3], (0., 0.));
        assert_eq!(tiles(comp.time_of(26)).last(), Some(&(8., 8.)));
        assert_eq!(tiles(comp.time_of(32)), [(0., 0.)]);
        assert!(tiles(comp.time_of(33)).is_empty());
    }

    #[test]
    fn a_zero_delay_respects_child_windows_and_conditions() {
        for transform in ["", "stagger={0} rotateEach={45}"] {
            let comp = film(&format!(
                r##"<Repeat id="grid" count={{3}} {transform}>
                    <Rect id="tile" start="3f" duration="5f" when={{t=>t>=0.1}} fill="#fff"/>
                </Repeat>"##
            ));
            for (frame, expected) in [(8, 0), (2, 0), (6, 3), (5, 0), (7, 3)] {
                let count = comp
                    .frame(comp.time_of(frame))
                    .items
                    .into_iter()
                    .filter(|it| matches!(it, Item::Box { .. }))
                    .count();
                assert_eq!(count, expected, "{transform} frame {frame}");
            }
        }
    }

    #[test]
    fn one_frame_stagger_preserves_the_composition_grid() {
        for fps in (1..=120)
            .map(f64::from)
            .chain([23.976, 29.97, 59.94, 119.88, 12.5, 29.5, 47.952])
        {
            let stagger = Rate::from_f64(fps).seconds(1);
            let out = compile(&format!(
                r##"export default (
                <Composition id="c" width={{640}} height={{360}} fps={{{fps}}} duration="12f">
                  <Repeat id="grid" count={{10}} gap={{0}} stagger={{{stagger}}}>
                    <Rect id="tile" duration="1f" x={{(t,p)=>p.i}} fill="#fff"/>
                  </Repeat>
                </Composition>);"##
            ));
            assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
            let comp = out.comp.unwrap();
            let copies = |t| {
                comp.frame(t)
                    .items
                    .into_iter()
                    .filter_map(|it| match it {
                        Item::Box { place, .. } => Some(place.x),
                        _ => None,
                    })
                    .collect::<Vec<_>>()
            };
            for n in (0..10).rev() {
                let time = comp.time_of(n);
                assert_eq!(copies(time), [n as f64], "{fps} fps, frame {n}");
                if n > 0 {
                    assert_eq!(
                        copies(time - 1. / TICKS as f64),
                        [(n - 1) as f64],
                        "{fps} fps, before frame {n}"
                    );
                }
            }
            assert!(copies(comp.time_of(10)).is_empty());
        }
    }

    #[test]
    fn loop_rejects_ambiguous_or_unsupported_forms() {
        for fields in [
            r#"loop:"continue""#,
            r#"loop:"offset""#,
            r#"loop:"cycle",expr:(value,t)=>value"#,
            r#"loop:"cycle",loop:"pingpong""#,
            "loop:true",
        ] {
            let src = format!(
                r#"export default (<Composition id="c" width={{640}} height={{360}}>
              <Rect id="r" x={{{{keys:[{{at:0,value:1}}],{fields}}}}} />
            </Composition>);"#
            );
            assert!(
                compile(&src)
                    .diagnostics
                    .iter()
                    .any(|d| d.code == "bad-expression"),
                "{fields}"
            );
        }
    }
}
