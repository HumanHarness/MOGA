//! A track matte (docs/decisions/tsx-expressions.md#layers-and-nodes): `matte={ref("logo")}` shows a layer only where
//! another layer of its container is drawn, after its own effects and transform, in the container's space. It is drawn
//! as a masked group is: the source's picture again, then the layer. The source stays a layer of its own, drawn where
//! it stands unless it is `off`, and mattes all the same while it is.
use super::*;

/// How a layer reads its matte's picture (`matteMode`).
const MODE: &str = "matteMode";

/// A group that only folds rows (or a track): no place, time or picture of its own, so what is in it is in its
/// container. A `<Layer>` or a component placed is one layer, whatever it says of itself.
fn folder(n: &Node) -> bool {
    n.kind == Kind::Group
        && !n.whole
        && n.props
            .keys()
            .all(|k| SWITCHES.contains(k) || matches!(*k, "volume" | "sync"))
}

/// Whether it puts a picture of its own into its container, which a matte can read or be laid on.
fn pictured(n: &Node) -> bool {
    !n.adjusts()
        && !folder(n)
        && !matches!(
            n.kind,
            Kind::Camera | Kind::Null | Kind::Audio | Kind::SoundEffect
        )
}

fn word<'a>(n: &'a Node, name: &str) -> Option<&'a str> {
    match n.props.get(name) {
        Some(Param::Fixed(Value::Str(s))) => Some(s),
        _ => None,
    }
}

/// The source as a matte draws it: though it is `off`, but nothing in it that is, and never heard.
fn picture(source: &Node) -> Node {
    let mut n = source.clone();
    n.props.remove("off");
    n.effect_pass = true;
    switch(std::slice::from_mut(&mut n), false, false, true);
    n
}

/// The layer in a pair `laid` made.
fn paired(n: &Node) -> Option<&Node> {
    match &n.children[..] {
        [source, layer]
            if n.effect_picture && source.effect_pass && n.props.contains_key("mask") =>
        {
            Some(layer)
        }
        _ => None,
    }
}

impl Node {
    /// The layer in a pair `laid` made, which stands at that layer's depth; any other element is itself.
    pub(super) fn matted(&self) -> &Node {
        paired(self).map_or(self, Node::matted)
    }
}

/// An element of a container, with the folders it is in there, outermost first (each by its place in the walk). Ids
/// are unique only in a folder.
struct Layer<'n> {
    node: &'n Node,
    folders: Vec<usize>,
}

impl Layer<'_> {
    /// Which of `layers` `id` names from here: the one that shares the most folders with this, first in order.
    fn nearest(&self, id: &str, layers: &[Layer]) -> Option<usize> {
        let shared = |l: &Layer| {
            let both = self.folders.iter().zip(&l.folders);
            both.take_while(|(a, b)| a == b).count()
        };
        let named = layers.iter().enumerate().filter(|(_, l)| l.node.id == id);
        named
            .min_by_key(|(_, l)| std::cmp::Reverse(shared(l)))
            .map(|(k, _)| k)
    }
}

impl Compiler<'_, '_> {
    /// Finds the source of each `matte` among the layers of its container, before the switches are read: what is off is
    /// not drawn, and is still a matte. `laid` puts them under their layers.
    pub(super) fn find_mattes(&mut self, nodes: &mut [Node]) {
        fn gather<'n>(nodes: &'n [Node], folders: &[usize], out: &mut Vec<Layer<'n>>) {
            for n in nodes {
                out.push(Layer {
                    node: n,
                    folders: folders.to_vec(),
                });
                if folder(n) {
                    let within = [folders, &[out.len()]].concat();
                    gather(&n.children, &within, out);
                }
            }
        }
        // what a source holds has its own mattes first, and is copied with them
        fn inside(me: &mut Compiler<'_, '_>, nodes: &mut [Node]) {
            for n in nodes {
                // a file placed here was laid out as it was compiled
                if paired(n).is_some() {
                    continue;
                }
                if folder(n) {
                    inside(me, &mut n.children);
                } else {
                    me.find_mattes(&mut n.children);
                }
            }
        }
        inside(self, nodes);
        // each one's source, in the order `gather` and `give` both walk them
        let mut found: Vec<Option<Arc<Node>>> = vec![];
        {
            let mut layers = vec![];
            gather(nodes, &[], &mut layers);
            for (k, at) in layers.iter().enumerate() {
                found.push(
                    word(at.node, "matte")
                        .and_then(|_| self.matte_of(at, &layers, &mut vec![k]))
                        .map(Arc::new),
                );
            }
        }
        fn give(nodes: &mut [Node], found: &mut impl Iterator<Item = Option<Arc<Node>>>) {
            for n in nodes {
                n.matte = found.next().flatten();
                if folder(n) {
                    give(&mut n.children, found);
                }
            }
        }
        give(nodes, &mut found.into_iter());
    }

    /// The picture `at` is matted by, matted in turn by its own; None, said, when there is none to read.
    fn matte_of<'n>(
        &mut self,
        at: &Layer<'n>,
        layers: &[Layer<'n>],
        chain: &mut Vec<usize>,
    ) -> Option<Node> {
        let want = word(at.node, "matte")?;
        let (place, at) = (at, at.node);
        let span = self
            .reference_spans
            .get(&format!("{}/matte", at.id))
            .copied()
            .unwrap_or_default();
        let refuse = |me: &mut Self, code, message: String, suggestion| {
            me.error(
                code,
                &message,
                span,
                Some(&at.id),
                Some("matte"),
                suggestion,
            );
            None
        };
        if !pictured(at) {
            return refuse(
                self,
                "matte-no-picture",
                format!("`{}` draws no picture of its own to matte", at.id),
                Some("put `matte` on the layers it changes".into()),
            );
        }
        let Some(k) = place.nearest(want, layers) else {
            let ids: Vec<&str> = layers.iter().map(|l| l.node.id.as_str()).collect();
            return refuse(
                self,
                "unknown-matte",
                format!("`matte` \"{want}\" is no layer of this container"),
                closest(want, &ids).map(|s| format!("did you mean \"{s}\"?")),
            );
        };
        let source = layers[k].node;
        if let Some(from) = chain.iter().position(|c| *c == k) {
            let mut names: Vec<&str> = chain[from..]
                .iter()
                .map(|c| layers[*c].node.id.as_str())
                .collect();
            names.push(want);
            return refuse(
                self,
                "matte-cycle",
                format!("these layers matte each other round: {}", names.join(" → ")),
                Some("take `matte` off one of them".into()),
            );
        }
        if !pictured(source) {
            return refuse(
                self,
                "matte-no-picture",
                format!("`{want}` draws no picture to matte with"),
                Some("name a layer that draws one: a shape, text, an image or a video".into()),
            );
        }
        let mut drawn = picture(source);
        if source.props.contains_key("matte") {
            chain.push(k);
            drawn.matte = Some(Arc::new(self.matte_of(&layers[k], layers, chain)?));
            chain.pop();
        }
        Some(drawn)
    }
}

/// Each layer with a matte in a group of the two, once the switches are read: `mask` shows the layer through the
/// source, and the layer's blend is how the pair is laid on what is under it.
pub(super) fn laid(nodes: &mut [Node]) {
    for n in nodes {
        laid(&mut n.children);
        let Some(source) = n.matte.take() else {
            continue;
        };
        let mut source = [Arc::unwrap_or_clone(source)];
        laid(&mut source);
        let [mut source] = source;
        source.effect_pass = true;
        let mut props = Props::default();
        props.insert(
            "mask",
            n.props
                .get(MODE)
                .cloned()
                .unwrap_or_else(|| Param::Fixed(Value::Str("alpha".into()))),
        );
        if let Some(blend) = n.props.remove("blend") {
            props.insert("blend", blend);
        }
        let mut pair = made(format!("{}:matte", n.id), Kind::Group, props, vec![]);
        pair.effect_picture = true;
        let layer = std::mem::replace(n, pair);
        n.children = vec![source, layer];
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
    /// What it draws at t: a mask's start as its mode, `end` where the mask ends, a box as its fill.
    fn drawn(source: &str, t: f64) -> Vec<String> {
        let out = compile(source);
        assert_eq!(out.errors(), 0, "{:?}\n{source}", out.diagnostics);
        let mut depth = vec![];
        out.comp
            .unwrap()
            .frame(t)
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Push { mask, blend, .. } => {
                    depth.push(mask.is_some());
                    let blend = (*blend != LayerBlend::Normal).then(|| format!("{blend:?} "));
                    mask.map(|m| format!("{}{m:?}(", blend.unwrap_or_default()))
                }
                Item::Pop => depth.pop().filter(|m| *m).map(|_| ")".into()),
                Item::MaskEnd => Some("|".into()),
                Item::Box { fill, .. } => fill.clone(),
                _ => None,
            })
            .collect()
    }
    fn codes(source: &str) -> Vec<String> {
        compile(source)
            .diagnostics
            .iter()
            .map(|d| d.code.to_string())
            .collect()
    }
    const RED: &str = "#ff0000";
    const BLUE: &str = "#0000ff";
    fn rect(id: &str, fill: &str, more: &str) -> String {
        format!(
            r##"<Rect id="{id}" w={{100}} h={{80}} x={{200}} y={{150}} fill="{fill}" {more} />"##
        )
    }

    #[test]
    fn a_layer_is_drawn_through_another_which_need_not_be_shown() {
        let of = |a: &str, b: &str| film(&(rect("logo", RED, a) + &rect("photo", BLUE, b)));
        assert_eq!(
            drawn(&of("", r#"matte={ref("logo")}"#), 0.0),
            [RED, "Alpha(", RED, "|", BLUE, ")"]
        );
        assert_eq!(
            drawn(
                &of("off", r#"matte={ref("logo")} matteMode="inverse""#),
                0.0
            ),
            ["Inverse(", RED, "|", BLUE, ")"]
        );
        // what is off in the matte is no part of it
        let logo = format!(
            r#"<Part id="logo" x={{0}} off>{}{}</Part>"#,
            rect("ring", RED, ""),
            rect("guide", "#00ff00", "off")
        );
        assert_eq!(
            drawn(
                &film(&(logo + &rect("photo", BLUE, r#"matte={ref("logo")}"#))),
                0.0
            ),
            ["Alpha(", RED, "|", BLUE, ")"]
        );
        // how the layer is laid on what is under it is the pair's
        assert_eq!(
            drawn(&of("off", r#"matte={ref("logo")} blend="screen""#), 0.0),
            ["Screen Alpha(", RED, "|", BLUE, ")"]
        );
        // the layer's own eye
        assert_eq!(drawn(&of("", r#"matte={ref("logo")} off"#), 0.0), [RED]);
    }

    #[test]
    fn a_matte_outside_its_time_lets_nothing_through() {
        let source = film(
            &(rect("logo", RED, "off start={1} duration={1}")
                + &rect("photo", BLUE, r#"matte={ref("logo")}"#)),
        );
        assert_eq!(drawn(&source, 1.5), ["Alpha(", RED, "|", BLUE, ")"]);
        // the mask is closed, empty: the layer is what it shows, not the mask
        assert_eq!(drawn(&source, 3.0), ["Alpha(", "|", BLUE, ")"]);
    }

    #[test]
    fn a_matte_is_found_through_folders_and_matted_by_its_own() {
        let source = film(&format!(
            r#"<Group id="folder">{}</Group>{}{}"#,
            rect("a", RED, "off"),
            rect("b", "#00ff00", r#"off matte={ref("a")}"#),
            rect("c", BLUE, r#"matte={ref("b")}"#)
        ));
        assert_eq!(
            drawn(&source, 0.0),
            ["Alpha(", "Alpha(", RED, "|", "#00ff00", ")", "|", BLUE, ")"]
        );
    }

    #[test]
    fn a_matte_is_the_nearest_layer_of_its_id() {
        let folder = |id: &str, cut: &str, shown: &str| {
            format!(
                r#"<Group id="{id}">{}{}</Group>"#,
                rect("box", cut, "off"),
                rect("shown", shown, r#"matte={ref("box")}"#)
            )
        };
        let source = film(&(folder("one", RED, BLUE) + &folder("two", "#00ff00", "#123456")));
        assert_eq!(
            drawn(&source, 0.0),
            [
                "Alpha(", RED, "|", BLUE, ")", "Alpha(", "#00ff00", "|", "#123456", ")"
            ]
        );
    }

    #[test]
    fn a_matte_in_a_placed_composition_is_laid_once() {
        let shot =
            film(&(rect("logo", RED, "off") + &rect("photo", BLUE, r#"matte={ref("logo")}"#)))
                .replace(r#"id="film""#, r#"id="shot""#);
        let part = r#"import Shot from "./shot.tsx";
export default () => (<Shot id="s" />);"#;
        let main = format!(
            "import Shot from \"./shot.tsx\";\nimport Part from \"./part.tsx\";\n{}",
            film(r#"<Shot id="a" /><Part id="b" />"#)
        );
        let out = compile_files("main.tsx", &|p| match p {
            "main.tsx" => Some(main.clone()),
            "shot.tsx" => Some(shot.clone()),
            "part.tsx" => Some(part.into()),
            _ => None,
        });
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let items = out.comp.unwrap().frame(0.0).items;
        let ends = items.iter().filter(|i| matches!(i, Item::MaskEnd)).count();
        assert_eq!(ends, 2, "{items:?}");
    }

    #[test]
    fn a_layer_that_says_nothing_of_itself_is_one_matte() {
        let layer = format!(
            r#"<Layer id="both" off>{}{}<Draw id="draw" in={{[ref("a"), ref("b")]}} /><Output id="out" in={{ref("draw")}} /></Layer>"#,
            rect("a", RED, ""),
            rect("b", "#00ff00", "")
        );
        let source = film(&(layer + &rect("c", BLUE, r#"matte={ref("both")}"#)));
        assert_eq!(
            drawn(&source, 0.0),
            ["Alpha(", RED, "#00ff00", "|", BLUE, ")"]
        );
    }

    #[test]
    fn a_matte_is_first_under_a_camera_and_the_layer_keeps_its_depth() {
        let camera = r#"<Camera id="eye" x={200} y={150} lens={400} />"#;
        let pair = |logo: &str, z: &str| {
            let layers = rect("logo", RED, &format!("off z={{{logo}}}"))
                + &rect(
                    "photo",
                    BLUE,
                    &format!(r#"z={{{z}}} matte={{ref("logo")}}"#),
                )
                + &rect("wall", "#00ff00", "z={50}");
            film(&(layers + camera))
        };
        for logo in ["-90", "90"] {
            let behind = drawn(&pair(logo, "0"), 0.0);
            assert_eq!(behind, ["Alpha(", RED, "|", BLUE, ")", "#00ff00"]);
            let before = drawn(&pair(logo, "80"), 0.0);
            assert_eq!(before, ["#00ff00", "Alpha(", RED, "|", BLUE, ")"]);
        }
    }

    #[test]
    fn a_matte_that_cannot_be_read_says_why() {
        let one = |more: &str| film(&(rect("logo", RED, "") + &rect("photo", BLUE, more)));
        assert_eq!(codes(&one(r#"matte={ref("lgo")}"#)), ["unknown-matte"]);
        assert_eq!(codes(&one(r#"matte={ref("photo")}"#)), ["matte-cycle"]);
        let round = rect("a", RED, r#"matte={ref("b")}"#) + &rect("b", BLUE, r#"matte={ref("a")}"#);
        assert_eq!(codes(&film(&round)), ["matte-cycle", "matte-cycle"]);
        let null = format!(
            r#"<Null id="n" />{}"#,
            rect("p", RED, r#"matte={ref("n")}"#)
        );
        assert_eq!(codes(&film(&null)), ["matte-no-picture"]);
        let node = format!(
            r#"{}<Layer id="l">{}<Draw id="d" in={{[ref("s")]}} /><Output in={{ref("d")}} /></Layer>"#,
            rect("logo", RED, ""),
            rect("s", BLUE, r#"matte={ref("logo")}"#)
        );
        assert!(codes(&film(&node)).contains(&"matte-on-node".to_string()));
    }

    /// Random films of layers matted by one another, against the same films with each pair written as a masked group.
    #[test]
    fn mattes_draw_what_masked_groups_written_by_hand_draw() {
        struct Made {
            fill: String,
            time: String,
            blend: &'static str,
            off: bool,
            matte: Option<(usize, &'static str)>,
        }
        fn by_hand(of: &[Made], k: usize, n: &mut usize) -> String {
            *n += 1;
            let (m, id) = (&of[k], format!("r{n}"));
            match m.matte {
                None => rect(&id, &m.fill, &format!("{} {}", m.time, m.blend)),
                Some((source, mode)) => {
                    let through = by_hand(of, source, n);
                    format!(
                        r#"<Part id="g{id}" mask="{mode}" {}>{through}{}</Part>"#,
                        m.blend,
                        rect(&id, &m.fill, &m.time)
                    )
                }
            }
        }
        let mut matted = 0;
        for seed in 0..300u64 {
            let mut state = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
            let mut pick = |n: u64| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                state % n
            };
            let of: Vec<Made> = (0..2 + pick(5) as usize)
                .map(|k| Made {
                    fill: format!("#{:06x}", 0x101010 * (k + 1) as u64 + pick(9)),
                    time: match pick(3) {
                        0 => format!("start={{{}}} duration={{{}}}", pick(3), 1 + pick(2)),
                        _ => String::new(),
                    },
                    blend: ["", "", r#"blend="screen""#, r#"blend="multiply""#][pick(4) as usize],
                    off: pick(3) == 0,
                    matte: (k > 0 && pick(2) == 0).then(|| {
                        let mode = ["alpha", "luma", "inverse"][pick(3) as usize];
                        (pick(k as u64) as usize, mode)
                    }),
                })
                .collect();
            let written: String = of
                .iter()
                .enumerate()
                .map(|(k, m)| {
                    let matte = m.matte.map_or(String::new(), |(source, mode)| {
                        format!(r#"matte={{ref("l{source}")}} matteMode="{mode}""#)
                    });
                    let off = if m.off { "off" } else { "" };
                    rect(
                        &format!("l{k}"),
                        &m.fill,
                        &format!("{} {} {matte} {off}", m.time, m.blend),
                    )
                })
                .collect();
            let mut n = 0;
            let hand: String = (0..of.len())
                .filter(|k| !of[*k].off)
                .map(|k| by_hand(&of, k, &mut n))
                .collect();
            matted += of.iter().filter(|m| !m.off && m.matte.is_some()).count();
            for t in [0.0, 1.0, 2.5, 3.9] {
                // a group written by hand is laid even when its layer is not on screen: an empty pair draws nothing
                assert_eq!(
                    shown(drawn(&film(&written), t)),
                    shown(drawn(&film(&hand), t)),
                    "seed {seed} at {t}\n{written}"
                );
            }
        }
        assert!(matted > 200, "{matted} mattes drawn");
    }

    /// Without the masked layers that show nothing: `mask( … | )`.
    fn shown(items: Vec<String>) -> Vec<String> {
        let mut out: Vec<String> = vec![];
        for i in items {
            if i == ")" && out.last().is_some_and(|l| l == "|") {
                let mut depth = 0;
                while let Some(top) = out.pop() {
                    depth += (top == ")") as i32 - top.ends_with('(') as i32;
                    if depth < 0 {
                        break;
                    }
                }
                continue;
            }
            out.push(i);
        }
        out
    }
}
