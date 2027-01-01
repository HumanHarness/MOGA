//! A compiled composition as the read operations see it, with no frame drawn: its format, and each element by id with
//! its kind, its own start and length where written as numbers, and its children; with the compiler's diagnostics.
//! What MCP, the CLI and the Studio read of a TSX composition (`timeline`, `inspect`, `lint`) before anything is
//! painted (docs/decisions/web.md#tsx).

use serde::Serialize;

use crate::format::{Comp, Diagnostic, Node, Output, Param, Value, shifted};

#[derive(Debug, Serialize)]
pub struct Element {
    pub id: String,
    pub kind: String,
    /// An extra draw made by Glow or Shadow, never an authored group.
    #[serde(rename = "effectPass", skip_serializing_if = "std::ops::Not::not")]
    pub effect_pass: bool,
    /// The group Glow, Shadow or Displace puts the picture it takes in: not authored, though what it holds is.
    #[serde(rename = "effectPicture", skip_serializing_if = "std::ops::Not::not")]
    pub effect_picture: bool,
    /// seconds from its parent's start, when written as a number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<f64>,
    /// seconds, when written as a number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Element>,
    /// the file of the composition it places (`<Intro id="intro" />`), which a double click on the frame opens
    #[serde(skip_serializing_if = "Option::is_none")]
    pub composition: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Composition {
    pub id: String,
    pub width: f64,
    pub height: f64,
    pub fps: f64,
    pub duration: f64,
    pub elements: Vec<Element>,
    /// what it plays, on the film's clock ([`crate::sounds`])
    #[serde(flatten)]
    pub track: crate::sounds::Track,
}

#[derive(Debug, Serialize)]
pub struct Summary<'a> {
    /// none when the file did not compile (the diagnostics say why)
    pub composition: Option<Composition>,
    pub diagnostics: &'a [Diagnostic],
    /// the words a person reads, as written (`crate::format::Words`)
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    pub words: &'a [crate::format::Words],
    /// the files its elements name, as they name them: whether they are there is the host's to say
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<Named>,
    /// the font each text names: whether the project has it is the host's to say
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fonts: Vec<Named>,
}

/// A file an element draws or plays, or a font it is set in, as its attribute names it.
#[derive(Debug, Serialize)]
pub struct Named {
    pub element: String,
    pub attr: &'static str,
    pub name: String,
}

/// What `nodes` and what they hold name in `attrs`.
fn named(nodes: &[Node], attrs: &[&'static str], out: &mut Vec<Named>) {
    for n in nodes {
        for &attr in attrs {
            if let Some(Param::Fixed(Value::Str(name))) = n.props.get(attr) {
                out.push(Named {
                    element: n.id.clone(),
                    attr,
                    name: name.clone(),
                });
            }
        }
        named(&n.children, attrs, out);
    }
}

fn number(n: &Node, k: &str) -> Option<f64> {
    match n.props.get(k) {
        Some(Param::Fixed(Value::Num(v))) => Some(*v),
        _ => None,
    }
}

fn element(n: &Node, c: &Comp) -> Element {
    Element {
        id: n.id.clone(),
        kind: format!("{:?}", n.kind),
        effect_pass: n.effect_pass,
        effect_picture: n.effect_picture,
        start: number(n, "start"),
        duration: number(n, "duration"),
        children: n.children.iter().map(|k| element(k, c)).collect(),
        composition: c.nested.get(&n.id).cloned(),
    }
}

fn composition(c: &Comp) -> Composition {
    Composition {
        id: c.id.clone(),
        width: c.width,
        height: c.height,
        fps: c.fps,
        duration: c.duration,
        elements: c.nodes.iter().map(|n| element(n, c)).collect(),
        track: crate::sounds::track(c),
    }
}

/// One attribute of an element as the compiler read it: what kind of value it is, its value at the time asked
/// (a number, a string or a true or false; none for a kind an editor does not show as one value), and its keyframes
/// (time from the element's start, value) when it has numeric ones.
#[derive(Debug, Serialize)]
pub struct Prop {
    pub name: &'static str,
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub keys: Vec<[f64; 2]>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stops: Vec<(f64, serde_json::Value)>,
}

/// Each attribute the compiler read on element `id`, by name, with its value at composition time `t`; none when
/// there is no such element.
pub fn props(c: &Comp, id: &str, t: f64) -> Option<Vec<Prop>> {
    let (n, _, _) = c.node_at(id, t)?;
    // its keys are read on its container's clock; they are shown from its own start, as written
    let own = match n.props.get("start") {
        Some(Param::Fixed(Value::Num(s))) if n.kind != crate::format::Kind::Trim => *s,
        _ => 0.0,
    };
    let mut out: Vec<Prop> = n
        .props
        .iter()
        .chain(c.instance_inputs.get(&n.id).into_iter().flatten())
        .map(|(name, p)| {
            let kind = match p {
                Param::Fixed(Value::Num(_)) => "number",
                Param::Fixed(Value::Str(_)) => "text",
                Param::Fixed(Value::Bool(_)) => "switch",
                Param::Fixed(Value::Path(..)) => "path",
                Param::Fixed(Value::Points(_)) => "points",
                Param::Fixed(Value::BoxShadow(_)) => "boxShadow",
                Param::Fixed(Value::Dash(_)) => "dash",
                Param::Fixed(Value::Attractor { .. }) => "attractor",
                Param::Fixed(Value::Spring { .. }) => "spring",
                Param::Fixed(Value::Taper(_)) => "taper",
                Param::Fixed(Value::Marks(_)) => "marks",
                Param::Fixed(Value::Pixels(_)) => "pixels",
                Param::Fixed(Value::Share(_)) => "share",
                Param::Fixed(Value::Transition { .. }) => "transition",
                Param::Keys(_) => "keys",
                Param::Path(_) => "motion path",
                Param::Expr(_) => "expression",
                Param::Arg(_) => "argument",
                Param::Colors(_) => "colour keys",
                Param::Steps(k) if matches!(k.first(), Some((_, Value::Bool(_)))) => "switch keys",
                Param::Steps(_) => "text keys",
                Param::PathOf(_) => "path expression",
                Param::Outlines(_) => "outline keys",
                Param::ColorIf(_) => "colour choice",
                Param::ColorFn(_) => "colour expression",
                Param::Pick(_) => "choice expression",
            };
            let keys = match p {
                Param::Keys(k) => k
                    .iter()
                    .map(|k| [shifted(k.at, -own, c.fps), k.value])
                    .collect(),
                _ => vec![],
            };
            Prop {
                name,
                kind,
                value: c.value_at(id, name, t),
                stops: match p {
                    Param::Colors(k) => k
                        .iter()
                        .map(|key| (shifted(key.at, -own, c.fps), key.raw.clone().into()))
                        .collect(),
                    Param::Outlines(k) => k
                        .iter()
                        .map(|k| (shifted(k.at, -own, c.fps), k.raw.clone().into()))
                        .collect(),
                    Param::Steps(k) => k
                        .iter()
                        .filter_map(|(at, v)| {
                            Some((
                                shifted(*at, -own, c.fps),
                                match v {
                                    Value::Bool(b) => (*b).into(),
                                    Value::Str(s) => s.clone().into(),
                                    _ => return None,
                                },
                            ))
                        })
                        .collect(),
                    _ => Vec::new(),
                },
                keys,
            }
        })
        .collect();
    out.sort_by_key(|p| p.name);
    Some(out)
}

/// Every element drawn at `t` (seconds), with where it is drawn ([`crate::boxes::PreviewBox`]), in drawing order. Texts
/// are measured by the compiler's estimate, as no font is loaded here.
pub fn at(c: &Comp, t: f64) -> Vec<crate::boxes::PreviewBox> {
    fn ids<'a>(nodes: &'a [Node], out: &mut Vec<&'a str>) {
        for n in nodes {
            out.push(&n.id);
            ids(&n.children, out);
        }
    }
    let mut all = vec![];
    ids(&c.nodes, &mut all);
    c.boxes(t, &all, None)
}

/// What a compile gives the read operations.
pub fn summary(out: &Output) -> Summary<'_> {
    let (mut files, mut fonts) = (vec![], vec![]);
    if let Some(c) = &out.comp {
        named(&c.nodes, &["src", "lut"], &mut files);
        named(&c.nodes, &["font"], &mut fonts);
    }
    Summary {
        composition: out.comp.as_ref().map(composition),
        diagnostics: &out.diagnostics,
        words: &out.words,
        files,
        fonts,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn layers_compile_to_their_elements() {
        let out = crate::format::compile(include_str!("../../fixture/source/layers.tsx"));
        let s = super::summary(&out);
        let c = s.composition.expect("compiles");
        assert_eq!(
            (c.width, c.height, c.fps, c.duration),
            (1280.0, 720.0, 30.0, 3.0)
        );
        let ids: Vec<&str> = c.elements.iter().map(|e| e.id.as_str()).collect();
        assert!(ids.contains(&"badge"), "{ids:?}");
    }

    #[test]
    fn an_elements_props_are_read_with_their_kind_and_value() {
        let out = crate::format::compile(
            "export default (\n  <Composition id=\"c\" width={100} height={100} fps={10} duration={2}>\n    <Rect id=\"r\" w={[{ at: 0, value: 10 }, { at: 2, value: 30 }]} h={5} fill=\"#fff\" />\n  </Composition>\n);\n",
        );
        let c = out.comp.expect("compiles");
        let p = super::props(&c, "r", 1.0).expect("r is there");
        let w = p.iter().find(|p| p.name == "w").unwrap();
        assert_eq!(w.kind, "keys");
        assert_eq!(w.keys, vec![[0.0, 10.0], [2.0, 30.0]]);
        assert_eq!(w.value, Some(serde_json::json!(20.0)));
        assert_eq!(p.iter().find(|p| p.name == "h").unwrap().kind, "number");
        assert!(super::props(&c, "nope", 0.0).is_none());
    }

    #[test]
    fn an_element_is_drawn_inside_the_frame() {
        let out = crate::format::compile(include_str!("../../fixture/source/layers.tsx"));
        let c = out.comp.expect("compiles");
        let drawn = super::at(&c, 1.0);
        assert!(!drawn.is_empty());
        assert!(drawn.iter().any(|b| b.visible), "{drawn:?}");
    }
    #[test]
    fn node_paths_keep_local_and_imported_ids_and_their_group_clocks() {
        let main = r#"import End from "./end.tsx";
import Wrapper from "./wrapper.tsx";
export default <Composition id="main" width={320} height={180} fps={30} duration={10}>
  <Layer id="left"><Rect id="g" w={11} h={10}/><Draw id="draw" in={[ref("g")]}/><Output id="out" in={ref("draw")}/></Layer>
  <Layer id="right"><Rect id="g" w={22} h={10}/><Draw id="draw" in={[ref("g")]}/><Output id="out" in={ref("draw")}/></Layer>
  <Layer id="empty"><Rect id="other" w={33} h={10}/><Draw id="draw" in={[ref("other")]}/><Output id="out" in={ref("draw")}/></Layer>
  <End id="end" start={1}/>
  <Wrapper id="outer" start={2}/>
</Composition>;"#;
        let wrapper = r#"import End from "./end.tsx";
export default <Composition id="wrapper" width={320} height={180} fps={30} duration={10}>
  <End id="inner" start={1}/>
</Composition>;"#;
        let end = r#"export default <Composition id="end" width={320} height={180} fps={30} duration={10}>
  <Part id="shift" start={1} speed={2}><Rect id="g" w={(t)=>40+t} h={10}/></Part>
</Composition>;"#;
        let out = crate::format::compile_parts_of([
            ("main.tsx", main),
            ("wrapper.tsx", wrapper),
            ("end.tsx", end),
        ]);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let c = out.comp.unwrap();
        for (id, w) in [
            ("g", 11.),
            ("left/g", 11.),
            ("right/g", 22.),
            ("end/shift/g", 46.),
            ("outer/inner/shift/g", 42.),
        ] {
            let expected = Some(serde_json::json!(w));
            assert_eq!(c.value_at(id, "w", 5.), expected, "{id}");
            let props = super::props(&c, id, 5.).unwrap();
            assert_eq!(
                props.iter().find(|p| p.name == "w").unwrap().value,
                expected,
                "{id}"
            );
        }
        for id in ["empty/g", "missing/g", "outer/missing/g", "left/other"] {
            assert!(c.value_at(id, "w", 5.).is_none(), "{id}");
            assert!(super::props(&c, id, 5.).is_none(), "{id}");
        }
    }
}
