//! What an edit changed in what a composition draws, as film frames: the frame cache carries every frame outside
//! them over to the composition as it stands, so an edit to one element draws again only where that element is
//! drawn (docs/decisions/media.md#frame-cache).
//!
//! A [`Fingerprint`] is taken of the composition once an edit: a hash of what applies to every frame (its size, rate,
//! colours, component inputs, solo), and for each element at the top of the composition a hash of its description,
//! the frames it is drawn in and the names it mentions. Two fingerprints compared ([`Fingerprint::changed`]) give
//! the frames of every element whose description differs, before and after, with those of every element that names
//! one of them (a matte, a reference, a particle field drawn by another element) until no more do. An element draws
//! and affects others only from its `start` for its `duration` (`Node::drawn`); anything that cannot be bounded so
//! (an element with no window or a keyed one, a camera, a change to what applies to every frame, elements put in
//! another order) changes every frame. The frames are widened by one on each side for a frame's rounding and a
//! motion blur's shutter.

use std::fmt::Write;

use crate::format::{Comp, Kind, Node, Param, Value};

/// Raise when what a fingerprint covers changes, so no fingerprint from before matches one taken after.
const VERSION: &str = "moga-changed-1";

/// A composition's fingerprint ([`Fingerprint::of`]).
#[derive(Clone, Debug, Default)]
pub struct Fingerprint {
    /// what applies to every frame
    whole: u128,
    /// the frame rate, to turn an element's window into film frames
    fps: f64,
    elements: Vec<Element>,
    identity: u128,
}

/// An element at the top of a composition, as a fingerprint takes it.
#[derive(Clone, Debug)]
struct Element {
    id: String,
    /// its description, the elements under it and the one it follows included
    hash: u128,
    /// the seconds it is drawn in, from and up to; None when they cannot be bounded
    window: Option<(f64, f64)>,
    /// the ids of it and every element under it
    ids: Vec<String>,
    /// every name its description mentions (each quoted string, hashed), sorted
    mentions: Vec<u64>,
    /// hidden by the Studio
    hidden: bool,
}

/// The film frames an edit changed ([`Fingerprint::changed`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Frames {
    All,
    /// inclusive ranges, sorted and apart
    Some(Vec<(i64, i64)>),
}

impl Frames {
    /// Whether film frame `film` may draw differently.
    pub fn contains(&self, film: i64) -> bool {
        match self {
            Frames::All => true,
            Frames::Some(ranges) => ranges.iter().any(|&(a, b)| a <= film && film <= b),
        }
    }
}

struct To<'a>(&'a mut xxhash_rust::xxh3::Xxh3Default);

impl Write for To<'_> {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        self.0.update(s.as_bytes());
        Ok(())
    }
}

impl Fingerprint {
    /// The fingerprint of `comp` with what `solo` and `hidden` leave out. It reads the composition's description (its
    /// `Debug`, the maps in order of their keys and the caches it fills as it draws left out) once.
    pub fn of(comp: &Comp, solo: &[String], hidden: &[String]) -> Self {
        let mut h = xxhash_rust::xxh3::Xxh3Default::new();
        let mut to = To(&mut h);
        let _ = write!(
            to,
            "{VERSION}\0{}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}",
            env!("CARGO_PKG_VERSION"),
            [comp.width, comp.height, comp.fps, comp.duration],
            (comp.rate.num, comp.rate.den),
            comp.scheme,
            comp.theme,
            comp.background,
            comp.blend_space,
            solo,
            comp.id,
        );
        let mut inputs: Vec<_> = comp.instance_inputs.iter().collect();
        inputs.sort_by(|a, b| a.0.cmp(b.0));
        for (id, props) in inputs {
            let mut props: Vec<_> = props.iter().collect();
            props.sort_by(|a, b| a.0.cmp(b.0));
            let _ = write!(to, "\0{id}{props:?}");
        }
        let mut nested: Vec<_> = comp.nested.iter().collect();
        nested.sort();
        let _ = write!(to, "\0{nested:?}");
        let whole = h.digest128();
        let elements: Vec<Element> = comp.nodes.iter().map(|n| element(n, hidden)).collect();
        let mut h = xxhash_rust::xxh3::Xxh3Default::new();
        h.update(&whole.to_le_bytes());
        for e in &elements {
            h.update(&e.hash.to_le_bytes());
            h.update(&[e.hidden as u8]);
        }
        Self {
            whole,
            fps: comp.fps,
            elements,
            identity: h.digest128(),
        }
    }

    /// Equal for two compositions that draw every frame alike, compiled apart or not (an undo compiles the source
    /// again), and different whenever a value, a key, an element or its order differs.
    pub fn identity(&self) -> u128 {
        self.identity
    }

    /// The film frames that may draw differently in this composition than in `before`.
    pub fn changed(&self, before: &Fingerprint) -> Frames {
        if self.identity == before.identity {
            return Frames::Some(Vec::new());
        }
        if self.whole != before.whole || self.fps != before.fps || self.fps <= 0.0 {
            return Frames::All;
        }
        let unique = |es: &[Element]| {
            let mut ids: Vec<&str> = es.iter().map(|e| e.id.as_str()).collect();
            ids.sort_unstable();
            ids.windows(2).all(|w| w[0] != w[1])
        };
        if !unique(&self.elements) || !unique(&before.elements) {
            return Frames::All;
        }
        let find = |es: &[Element], id: &str| es.iter().position(|e| e.id == id);
        // the elements in both, in the same order in both: else what is drawn over what may have changed anywhere
        let kept_now: Vec<&str> = self
            .elements
            .iter()
            .filter(|e| find(&before.elements, &e.id).is_some())
            .map(|e| e.id.as_str())
            .collect();
        let kept_then: Vec<&str> = before
            .elements
            .iter()
            .filter(|e| find(&self.elements, &e.id).is_some())
            .map(|e| e.id.as_str())
            .collect();
        if kept_now != kept_then {
            return Frames::All;
        }
        // changed: by index into self.elements and before.elements
        let mut now = vec![false; self.elements.len()];
        let mut then = vec![false; before.elements.len()];
        for (i, e) in self.elements.iter().enumerate() {
            match find(&before.elements, &e.id) {
                Some(j) => {
                    let b = &before.elements[j];
                    if b.hash != e.hash || b.hidden != e.hidden {
                        now[i] = true;
                        then[j] = true;
                    }
                }
                None => now[i] = true,
            }
        }
        for (j, b) in before.elements.iter().enumerate() {
            if find(&self.elements, &b.id).is_none() {
                then[j] = true;
            }
        }
        // whatever names a changed element, or one under it, draws differently too: until no more do
        loop {
            let named: Vec<u64> = self
                .elements
                .iter()
                .zip(&now)
                .chain(before.elements.iter().zip(&then))
                .filter(|(_, c)| **c)
                .flat_map(|(e, _)| e.ids.iter().map(|id| quoted(id)))
                .collect();
            let names = |e: &Element| named.iter().any(|n| e.mentions.binary_search(n).is_ok());
            let mut more = false;
            for (i, e) in self.elements.iter().enumerate() {
                if !now[i] && names(e) {
                    now[i] = true;
                    more = true;
                    if let Some(j) = find(&before.elements, &e.id) {
                        then[j] = true;
                    }
                }
            }
            for (j, b) in before.elements.iter().enumerate() {
                if !then[j] && names(b) {
                    then[j] = true;
                    more = true;
                    if let Some(i) = find(&self.elements, &b.id) {
                        now[i] = true;
                    }
                }
            }
            if !more {
                break;
            }
        }
        let mut ranges = Vec::new();
        for (e, _) in self
            .elements
            .iter()
            .zip(&now)
            .chain(before.elements.iter().zip(&then))
            .filter(|(_, c)| **c)
        {
            let Some((from, until)) = e.window else {
                return Frames::All;
            };
            let first = (from * self.fps).floor() - 1.0;
            let last = (until * self.fps).ceil() + 1.0;
            ranges.push((
                first.max(i64::MIN as f64) as i64,
                last.min(i64::MAX as f64) as i64,
            ));
        }
        ranges.sort_unstable();
        let mut apart: Vec<(i64, i64)> = Vec::with_capacity(ranges.len());
        for (a, b) in ranges {
            match apart.last_mut() {
                Some(last) if a <= last.1.saturating_add(1) => last.1 = last.1.max(b),
                _ => apart.push((a, b)),
            }
        }
        Frames::Some(apart)
    }
}

fn element(n: &Node, hidden: &[String]) -> Element {
    let text = format!("{n:?}");
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    h.update(VERSION.as_bytes());
    h.update(text.as_bytes());
    let mut ids = Vec::new();
    under(n, &mut ids);
    let mut mentions: Vec<u64> = strings(&text).map(xxhash_rust::xxh3::xxh3_64).collect();
    mentions.sort_unstable();
    mentions.dedup();
    let hidden = ids.iter().any(|id| hidden.contains(id));
    Element {
        id: n.id.clone(),
        hash: h.digest128(),
        window: window(n),
        ids,
        mentions,
        hidden,
    }
}

/// The ids of `n` and everything under it.
fn under(n: &Node, ids: &mut Vec<String>) {
    ids.push(n.id.clone());
    for c in &n.children {
        under(c, ids);
    }
}

/// A name as a description mentions it: quoted, as `Debug` writes a string, hashed.
fn quoted(id: &str) -> u64 {
    xxhash_rust::xxh3::xxh3_64(format!("{id:?}").as_bytes())
}

/// Each quoted string in a `Debug` text, quotes included and escapes left as written.
fn strings(text: &str) -> impl Iterator<Item = &[u8]> {
    let b = text.as_bytes();
    let mut i = 0;
    std::iter::from_fn(move || {
        while i < b.len() && b[i] != b'"' {
            i += 1;
        }
        if i >= b.len() {
            return None;
        }
        let start = i;
        i += 1;
        while i < b.len() && b[i] != b'"' {
            i += if b[i] == b'\\' { 2 } else { 1 };
        }
        i = (i + 1).min(b.len());
        Some(&b[start..i])
    })
}

/// The seconds an element at the top of a composition is drawn in, as `Node::drawn` bounds them: from a fixed
/// `start` (0 when keyed, or for a group or camera with none) for a fixed `duration` (or on), never for one with
/// neither, a keyed `duration`, a trim (whose `start` is a share of its path) or a camera (which moves every
/// element drawn under it).
fn window(n: &Node) -> Option<(f64, f64)> {
    if matches!(n.kind, Kind::Trim | Kind::Camera) {
        return None;
    }
    let start = match (n.props.get("start"), n.props.get("duration")) {
        (None, None) if n.kind != Kind::Group => return None,
        (Some(Param::Fixed(Value::Num(s))), _) => *s,
        _ => 0.0,
    };
    let until = match n.props.get("duration") {
        None => f64::INFINITY,
        Some(Param::Fixed(Value::Num(d))) => start + d,
        Some(_) => return None,
    };
    Some((start, until))
}

#[cfg(test)]
mod tests {
    use super::{Fingerprint, Frames};

    /// Each composition with each of its numbers made one more in turn: every frame outside those an edit changed
    /// is drawn exactly as before it.
    #[test]
    fn the_frames_an_edit_keeps_draw_as_before() {
        let none: [String; 0] = [];
        let mut narrowed = 0;
        for source in [
            include_str!("../fixture/source/tracks.tsx"),
            include_str!("../fixture/source/field.tsx"),
            include_str!("../fixture/source/cards.tsx"),
            include_str!("../fixture/source/layers.tsx"),
            include_str!("../fixture/source/particles.tsx"),
            include_str!("../fixture/source/media.tsx"),
            include_str!("../fixture/source/expressions.tsx"),
            include_str!("../fixture/source/displace.tsx"),
        ] {
            let Some(a) = crate::format::compile(source).comp else {
                continue;
            };
            let before = Fingerprint::of(&a, &none, &none);
            let frames = (a.duration * a.fps).ceil() as i64;
            let at = |film: i64| film as f64 / a.fps;
            let digits: Vec<usize> = source
                .match_indices(|c: char| c.is_ascii_digit())
                .map(|(i, _)| i)
                .collect();
            for &i in digits.iter().step_by(digits.len() / 40 + 1) {
                let d = source.as_bytes()[i] - b'0';
                let edited = format!("{}{}{}", &source[..i], (d + 1) % 10, &source[i + 1..]);
                let Some(b) = crate::format::compile(&edited).comp else {
                    continue;
                };
                let after = Fingerprint::of(&b, &none, &none);
                let changed = after.changed(&before);
                if let Frames::Some(r) = &changed
                    && !r.is_empty()
                {
                    narrowed += 1;
                }
                for film in (0..frames).filter(|&f| !changed.contains(f)) {
                    assert_eq!(
                        format!("{:?}", a.frame(at(film))),
                        format!("{:?}", b.frame(at(film))),
                        "frame {film} drew differently, outside {changed:?}, after {}",
                        &edited[i.saturating_sub(40)..(i + 40).min(edited.len())],
                    );
                }
            }
        }
        assert!(narrowed > 0, "no edit kept any frame");
    }

    /// An undo compiles the source again: the composition it gives is the one before the edit, identity and all;
    /// drawing it, which fills its caches, changes nothing; a solo or a hide is another identity.
    #[test]
    fn a_composition_compiled_again_is_the_same_until_solo_or_hide() {
        let none: [String; 0] = [];
        for source in [
            include_str!("../fixture/source/field.tsx"),
            include_str!("../fixture/source/cards.tsx"),
            include_str!("../fixture/source/text-on-path.tsx"),
            include_str!("../fixture/source/particles.tsx"),
        ] {
            let a = crate::format::compile(source).comp.unwrap();
            let b = crate::format::compile(source).comp.unwrap();
            let _ = b.frame(0.5);
            let before = Fingerprint::of(&a, &none, &none);
            let again = Fingerprint::of(&b, &none, &none);
            assert_eq!(before.identity(), again.identity());
            assert_eq!(again.changed(&before), Frames::Some(Vec::new()));
            let first = std::slice::from_ref(&a.nodes[0].id);
            assert_ne!(
                Fingerprint::of(&a, first, &none).identity(),
                before.identity()
            );
            assert_ne!(
                Fingerprint::of(&a, &none, first).identity(),
                before.identity()
            );
        }
    }

    /// Hiding an element changes only the frames it is drawn in; a solo, every frame.
    #[test]
    fn hiding_an_element_changes_its_frames_and_a_solo_all() {
        let source = include_str!("../fixture/source/tracks.tsx");
        let a = crate::format::compile(source).comp.unwrap();
        let none: [String; 0] = [];
        let before = Fingerprint::of(&a, &none, &none);
        for n in &a.nodes {
            let id = std::slice::from_ref(&n.id);
            let hidden = Fingerprint::of(&a, &none, id);
            let changed = hidden.changed(&before);
            let frames = (a.duration * a.fps).ceil() as i64;
            for film in (0..frames).filter(|&f| !changed.contains(f)) {
                let t = film as f64 / a.fps;
                assert_eq!(
                    format!("{:?}", a.frame(t)),
                    format!("{:?}", a.frame_shown(t, &[], &[n.id.as_str()], None)),
                    "hiding {} drew frame {film} differently, outside {changed:?}",
                    n.id
                );
            }
            assert_eq!(Fingerprint::of(&a, id, &none).changed(&before), Frames::All);
        }
    }
}
