//! The effects of a `<Video>` or an `<Image>` (docs/decisions/nodes.md, "A picture's effects"): written in the element,
//! which keeps its tag, so its source, its time, its cut and its sound are read as without them. Compiled, they are
//! the element's children, in the order they run; drawn, the element is a layer that holds its picture.

use super::*;

/// What places a `<Video>` or an `<Image>` with effects and says how it shows: its layer's, not its picture's
/// (`Node::layered`).
const LAYER_PROPS: [&str; 26] = [
    "x",
    "y",
    "z",
    "position",
    "motionPath",
    "motionProgress",
    "rotate",
    "rotateX",
    "rotateY",
    "originZ",
    "scale",
    "scaleX",
    "scaleY",
    "scaleZ",
    "opacity",
    "blend",
    "blur",
    "motionBlur",
    "motionBlurOff",
    "matte",
    "matteMode",
    "parent",
    "threeD",
    "fixed",
    "front",
    "when",
];

/// Whether an `<Image>` holds anything: its effects, and notes, read by people and agents and never drawn.
pub(super) fn holds(el: &JSXElement) -> bool {
    el.children
        .iter()
        .any(|c| matches!(c, JSXChild::Element(_)))
}

impl Compiler<'_, '_> {
    /// Whether an element is given a picture: by its `in`, or by its place among a `<Video>`'s or an `<Image>`'s effects.
    pub(super) fn takes_picture(&self, el: &JSXElement) -> bool {
        has_attr(el, "in") || self.in_order.contains(&el.span.start)
    }

    /// Marks what a `<Video>` or an `<Image>` holds beside notes and its sound's effects as effects of its picture. Whether
    /// it holds any.
    pub(super) fn in_order(&mut self, el: &JSXElement) -> bool {
        let before = self.in_order.len();
        self.in_order
            .extend(el.children.iter().filter_map(|c| match c {
                JSXChild::Element(e) => {
                    let tag = tag_name(e);
                    let other = matches!(tag.as_str(), "Note" | "Section")
                        || crate::sound_effects::kind(&tag).is_some();
                    (!other).then_some(e.span.start)
                }
                _ => None,
            }));
        self.in_order.len() > before
    }

    /// The effects a `<Video>` or an `<Image>` draws its picture through: written in it, they run in the order written, the
    /// first on the layer's own picture. Nothing in the file names one of them, so an effect added, moved or taken away
    /// by one person never leaves another's without a picture, nor the layer without one.
    pub(super) fn picture_effects(
        &mut self,
        el: &JSXElement,
        tag: &str,
        layer: &str,
        nodes: &[Node],
    ) -> Vec<Node> {
        let wires = std::mem::take(&mut self.wires);
        let effects = std::mem::take(&mut self.effects);
        let ids: Vec<&str> = nodes.iter().map(|n| n.id.as_str()).collect();
        self.unresolved(layer, nodes, &ids);
        for w in &wires {
            self.error(
                "node-stage",
                &format!(
                    "<{tag}> `{layer}` runs its effects in the order written: <{}> `{}` has nothing to name",
                    if w.output { "Output" } else { "Draw" },
                    w.id
                ),
                w.span,
                Some(layer),
                None,
                Some("take it out".into()),
            );
        }
        for n in nodes {
            let effect = effects.iter().any(|e| e.id == n.id);
            if !effect && n.kind != Kind::SoundEffect {
                self.error(
                    "node-type",
                    &format!(
                        "<{tag}> `{layer}` holds only effects of its own; `{}` is not one",
                        n.id
                    ),
                    el.opening_element.span,
                    Some(layer),
                    None,
                    Some("put it beside this layer, in the composition".into()),
                );
            }
        }
        for e in effects.iter().filter(|e| !e.map.is_empty()) {
            self.error(
                "node-type",
                &format!(
                    "`{}` is moved by a node of its layer, and <{tag}> `{layer}` holds none",
                    e.id
                ),
                e.span,
                Some(layer),
                Some("map"),
                Some("a <Displace> is an effect of a <Layer>, which holds its map".into()),
            );
        }
        nodes
            .iter()
            .filter(|n| effects.iter().any(|e| e.id == n.id))
            .cloned()
            .collect()
    }
}

impl Node {
    /// Whether it is a picture drawn through effects of its own (`Compiler::picture_effects`).
    pub(crate) fn has_picture_effects(&self) -> bool {
        matches!(self.kind, Kind::Image | Kind::Video)
            && self.children.iter().any(|c| c.kind != Kind::SoundEffect)
    }

    /// What it draws when it has effects, in the space of its own box and on its own clock, as a `<Layer>`'s Draw and
    /// effects are: its picture alone, its top left at the origin, then each effect on it (`through`). Where it stands,
    /// how it shows and what it blends with are its layer's, laid on by `draw_layered`.
    fn layered(&self, rate: Rate) -> &[Node] {
        self.memo.6.get_or_init(|| {
            let mut picture = self.clone();
            picture.children.clear();
            (picture.parent, picture.motion_path, picture.matte) = (None, None, None);
            picture
                .props
                .retain(|k, _| !LAYER_PROPS.contains(k) && !SWITCHES.contains(k));
            for k in ["anchorX", "anchorY"] {
                picture.props.insert(k, Param::Fixed(Value::Num(0.0)));
            }
            // on its own clock, from 0: a filter's `uTime` counts from its start, as in a layer
            let start = Start {
                seconds: -self.window_start().unwrap_or(0.0),
                rate,
            };
            let own = |mut n: Node| {
                if start.seconds != 0.0 {
                    n.later(start);
                }
                n
            };
            self.children
                .iter()
                .filter(|c| c.kind != Kind::SoundEffect)
                .fold(vec![own(picture)], |drawn, e| {
                    through(&own(e.clone()), None, drawn)
                })
        })
    }

    /// Draws a picture through its effects: a layer placed as the picture is, holding them.
    pub(super) fn draw_layered(
        &self,
        place: &Place,
        t: At,
        cx: &Cx,
        items: &mut Vec<Item>,
    ) -> [f64; 2] {
        let (w, h) = (self.num("w", t, 100.0), self.num("h", t, 100.0));
        items.push(Item::Push {
            matrix: crate::placed(place, w, h).as_coeffs(),
            opacity: place.opacity,
            clip: None,
            corners: None,
            grade: None,
            blend: self.layer_blend(t),
            blend_space: None,
            mask: None,
            streak: None,
            blur: 0.0,
            warp: None,
            filter: None,
            displace: None,
        });
        let start = self.window_start().unwrap_or(0.0);
        let inner = At {
            t: shifted(t.t, -start, t.fps),
            dx: 0.0,
            dy: 0.0,
            cam: None,
            depth: None,
            ..t
        };
        let marked = MARKS.with(|m| m.borrow().as_ref().map(Vec::len));
        contents(
            self.layered(Rate::from_f64(t.fps)),
            inner,
            false,
            cx,
            items,
            None,
        );
        // one layer: of what it holds, only the copies an effect draws are told apart (`boxes::effect_items`)
        if let Some(from) = marked {
            MARKS.with(|m| {
                if let Some(m) = m.borrow_mut().as_mut() {
                    let held = m.split_off(from);
                    m.extend(held.into_iter().filter(|m| m.effect_pass));
                }
            });
        }
        items.push(Item::Pop);
        place.anchor(w, h)
    }
}

#[cfg(test)]
mod tests {
    use super::super::compile_parts as compile;
    use super::*;

    fn film(layers: &str) -> String {
        format!(
            r##"export default (
  <Composition id="film" width={{400}} height={{300}} fps={{30}} duration={{4}}>
{layers}
  </Composition>
);
"##
        )
    }
    fn comp(layers: &str) -> Comp {
        let out = compile(&film(layers));
        assert_eq!(out.errors(), 0, "{:?}\n{layers}", out.diagnostics);
        out.comp.unwrap()
    }
    fn codes(layers: &str) -> Vec<&'static str> {
        let out = compile(&film(layers));
        assert!(out.comp.is_some(), "one layer's error is its own: {layers}");
        out.diagnostics.iter().map(|d| d.code).collect()
    }
    const CLIP: &str = r#"id="clip" src="a.mp4" x={180} y={90} w={160} h={90} anchorX={20} rotate={30} scale={0.5} start={1} duration={2} speed={2} offset={3}"#;
    /// Where a frame's first picture that is not an effect's copy is drawn, on the frame, and the still it shows.
    fn picture(c: &Comp, t: f64) -> (Vec<f64>, String, Option<i64>) {
        let mut at = vec![(kurbo::Affine::IDENTITY, 1.0)];
        let mut last = None;
        for i in &c.frame(t).items {
            let (m, o) = *at.last().unwrap();
            match i {
                Item::Push {
                    matrix, opacity, ..
                } => at.push((m * kurbo::Affine::new(*matrix), o * opacity)),
                Item::Pop => drop(at.pop()),
                Item::Image {
                    place, w, h, src, ..
                }
                | Item::Video {
                    place, w, h, src, ..
                } => {
                    let still = match i {
                        Item::Video { still, .. } => Some(*still),
                        _ => None,
                    };
                    let mut said = (m * crate::placed(place, *w, *h)).as_coeffs().to_vec();
                    said.extend([*w, *h, o * place.opacity]);
                    let said = said.iter().map(|v| (v * 1e6).round() / 1e6).collect();
                    last = Some((said, src.clone(), still));
                }
                _ => {}
            }
        }
        last.expect("a picture")
    }

    #[test]
    fn a_note_in_a_picture_is_read_past() {
        let note = r#"<Note id="n" text="warmer?" />"#;
        for tag in ["Image", "Video"] {
            comp(&format!(
                r#"<{tag} id="p" src="a.png" w={{160}} h={{90}}>{note}</{tag}>"#
            ));
        }
    }
    #[test]
    fn effects_change_neither_where_a_picture_is_nor_what_it_shows() {
        let effects = r#"<Glow id="g" radius={8} /><Shadow id="s" x={40} y={40} />"#;
        let image = r#"id="clip" src="a.png" x={[{ at: 0, value: 40 }, { at: 1, value: 300 }]} y={90} w={160} h={90} opacity={0.5} start={1}"#;
        for (tag, attrs) in [("Video", CLIP), ("Image", image)] {
            let bare = comp(&format!("<{tag} {attrs} />"));
            let with = comp(&format!("<{tag} {attrs}>{effects}</{tag}>"));
            for t in [1.0, 1.5, 2.9] {
                assert_eq!(picture(&bare, t), picture(&with, t), "{tag} at {t}");
                let (a, b) = (
                    bare.boxes(t, &["clip"], None),
                    with.boxes(t, &["clip"], None),
                );
                assert_eq!((a.len(), b.len()), (1, 1));
                for (p, q) in a[0].quad.iter().zip(&b[0].quad) {
                    assert!(
                        (p[0] - q[0]).hypot(p[1] - q[1]) < 1e-6,
                        "{tag} at {t}: {a:?} {b:?}"
                    );
                }
                assert!((a[0].anchor_x - b[0].anchor_x).abs() < 1e-6);
                assert_eq!(a[0].drawn, b[0].drawn);
                let [x, y] = a[0].quad[0];
                let [u, v] = a[0].quad[2];
                let at = [(x + u) / 2.0, (y + v) / 2.0];
                let hit = with.hit(t, at[0], at[1], &[], &[], None);
                assert_eq!(hit.len(), 1);
                assert_eq!(hit[0].ids, ["clip"]);
            }
            assert!(with.frame(0.5).items.is_empty());
        }
    }

    #[test]
    fn the_effects_run_in_the_order_written_on_the_layers_own_clock() {
        let c = comp(
            r#"<Video id="clip" src="a.mp4" w={400} h={300} start={2}>
  <Shader id="wave" frag={`uniform sampler2D uIn; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes.xy) * uT; }`} />
  <Blur id="soft" radius={[{ at: 0, value: 0 }, { at: 1, value: 10 }]} />
  
</Video>"#,
        );
        let items = c.frame(2.5).items;
        let blur = items
            .iter()
            .position(|i| matches!(i, Item::Push { blur, .. } if (*blur - 5.0).abs() < 1e-6));
        let shader = items.iter().position(
            |i| matches!(i, Item::Push { filter: Some(f), .. } if (f.time - 0.5).abs() < 1e-6),
        );
        assert!(blur.unwrap() < shader.unwrap(), "{items:?}");
        assert!(matches!(items[shader.unwrap() + 1], Item::Video { .. }));
        assert_eq!(
            c.value_at("soft", "radius", 2.5).unwrap().as_f64(),
            Some(5.0)
        );
    }

    #[test]
    fn a_held_change_to_an_effect_or_its_layer_is_drawn_at_once() {
        let mut c = comp(
            r#"<Image id="pic" src="a.png" w={100} h={100}><Blur id="soft" radius={2} /></Image>"#,
        );
        let blurs = |c: &Comp| -> Vec<f64> {
            let items = c.frame(0.0).items;
            let blur = |i: &Item| match i {
                Item::Push { blur, .. } if *blur > 0.0 => Some(*blur),
                _ => None,
            };
            items.iter().filter_map(blur).collect()
        };
        assert_eq!(blurs(&c), [2.0]);
        let tuned = c.tune("soft", &[("radius", &7.into())]).unwrap();
        assert_eq!(blurs(&c), [7.0]);
        c.untune(tuned);
        assert_eq!(blurs(&c), [2.0]);
        c.tune("pic", &[("w", &60.into())]).unwrap();
        assert_eq!(picture(&c, 0.0).0[6], 60.0);
    }

    #[test]
    fn a_video_is_heard_through_its_sound_effects_beside_its_pictures() {
        let sounds = r#"<HighPass id="hp" frequency={80} />"#;
        let bare = comp(&format!("<Video {CLIP}>{sounds}</Video>"));
        let with = comp(&format!(r#"<Video {CLIP}><Glow id="g" />{sounds}</Video>"#));
        let heard = |c: &Comp| serde_json::to_string(&crate::sounds::track(c)).unwrap();
        assert!(heard(&bare).contains("highPass"));
        assert_eq!(heard(&bare), heard(&with));
        // a sound's effect draws nothing, so the picture is still its own box
        let quad = |c: &Comp| c.boxes(1.5, &["clip"], None)[0].quad;
        assert_eq!(quad(&bare), quad(&comp(&format!("<Video {CLIP} />"))));
    }

    #[test]
    fn what_stops_a_picture_from_drawing_is_said_and_stops_only_it() {
        let with = |body: &str| {
            codes(&format!(
                r##"<Image id="pic" src="a.png" w={{100}} h={{100}}>{body}</Image><Rect id="r" w={{9}} h={{9}} fill="#fff" />"##
            ))
        };
        let blur = r#"<Blur id="b" radius={2} />"#;
        assert!(with(blur).is_empty());
        for (body, code) in [
            (
                r#"<Blur id="b" in={ref("pic")} radius={2} />"#,
                "node-stage",
            ),
            (
                r#"<Blur id="b" /><Output id="o" in={ref("b")} />"#,
                "node-stage",
            ),
            (
                r#"<Draw id="d" in={[ref("pic")]} /><Blur id="b" />"#,
                "node-stage",
            ),
            (r#"<Rect id="x" w={9} h={9} /><Blur id="b" />"#, "node-type"),
            (r#"<HighPass id="x" /><Blur id="b" />"#, "node-stage"),
            (
                r#"<Blur id="b" /><Displace id="d" map={ref("b")} />"#,
                "node-type",
            ),
        ] {
            assert!(
                with(body).contains(&code),
                "{code}: {:?} {body}",
                with(body)
            );
        }
    }

    #[test]
    fn a_grade_and_a_filter_take_the_picture_above_them() {
        let c = comp(
            r#"<Image id="pic" src="a.png" w={100} h={100}><Grade id="warm" temperature={0.5} /><Shader id="dim" frag={`uniform sampler2D uIn; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes.xy) * 0.5; }`} /></Image>"#,
        );
        let items = c.frame(0.0).items;
        let at = |f: fn(&Item) -> bool| items.iter().position(f).expect("drawn");
        let dim = at(|i| {
            matches!(
                i,
                Item::Push {
                    filter: Some(_),
                    ..
                }
            )
        });
        let warm = at(|i| matches!(i, Item::Push { grade: Some(_), .. }));
        assert!(
            dim < warm && warm < at(|i| matches!(i, Item::Image { .. })),
            "{items:?}"
        );
    }
}
