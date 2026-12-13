//! A compiled composition as the read operations see it, with no frame drawn: its format, and each element by id with
//! its kind, its own start and length where written as numbers, and its children; with the compiler's diagnostics.
//! What MCP, the CLI and the Studio read of a TSX composition (`timeline`, `inspect`, `lint`) before anything is
//! painted (docs/decisions/web.md#tsx).

use serde::Serialize;

use crate::format::{Comp, Diagnostic, Node, Output, Param, Value};

#[derive(Debug, Serialize)]
pub struct Element {
    pub id: String,
    pub kind: String,
    /// seconds from its parent's start, when written as a number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<f64>,
    /// seconds, when written as a number
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Element>,
}

#[derive(Debug, Serialize)]
pub struct Composition {
    pub id: String,
    pub width: f64,
    pub height: f64,
    pub fps: f64,
    pub duration: f64,
    pub elements: Vec<Element>,
}

#[derive(Debug, Serialize)]
pub struct Summary<'a> {
    /// none when the file did not compile (the diagnostics say why)
    pub composition: Option<Composition>,
    pub diagnostics: &'a [Diagnostic],
}

fn number(n: &Node, k: &str) -> Option<f64> {
    match n.props.get(k) {
        Some(Param::Fixed(Value::Num(v))) => Some(*v),
        _ => None,
    }
}

fn element(n: &Node) -> Element {
    Element {
        id: n.id.clone(),
        kind: format!("{:?}", n.kind),
        start: number(n, "start"),
        duration: number(n, "duration"),
        children: n.children.iter().map(element).collect(),
    }
}

fn composition(c: &Comp) -> Composition {
    Composition {
        id: c.id.clone(),
        width: c.width,
        height: c.height,
        fps: c.fps,
        duration: c.duration,
        elements: c.nodes.iter().map(element).collect(),
    }
}

/// What a compile gives the read operations.
pub fn summary(out: &Output) -> Summary<'_> {
    Summary {
        composition: out.comp.as_ref().map(composition),
        diagnostics: &out.diagnostics,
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
}
