//! What an edit changed in what a composition draws, as film frames: the frame cache carries every frame outside
//! them over to the composition as it stands, so an edit to one element draws again only where that element is
//! drawn (docs/decisions/media.md#frame-cache).
//!
//! A [`Fingerprint`] is taken of the composition once an edit: a hash of what applies to every frame (its size, rate,
//! colours, component inputs, solo), and for each element at the top of the composition a hash of its description,
//! the frames it is drawn in and the names it mentions. Two fingerprints compared ([`Fingerprint::changed`]) give
//! the frames of every element whose description differs, before and after, with those of every element that names
//! one of them (a matte, a reference, a particle field drawn by another element) until no more do. An element draws
//! and affects others only from its `start` for its `duration` (`Node::drawn`); a camera, a trim, a change to what
//! applies to every frame or elements put in another order change every frame. An element whose own keyed values
//! alone changed draws differently only over the segments that read a key that differs (`eval::keys::sample`):
//! moving one key of an element drawn the whole film draws again from the key before it to the key after it. The
//! frames are widened by three on each side for a frame's rounding and a motion blur's shutter.
//!
//! A clip or picture replaced under its name leaves every description as it was. So a fingerprint takes the versions of
//! the files too ([`Files`]), each with the elements that name it: a file replaced is an edit to those, and put back, an
//! undo of it.

use std::collections::BTreeMap;
use std::fmt::Write;

use crate::format::{Comp, Ease, Kind, Node, Param, Value};

/// Film frames either side of a changed stretch that may still draw differently: one for a frame's rounding and two
/// for a motion blur's shutter, open up to 720° (`motionBlur`, `shutter`).
const MARGIN: f64 = 3.0;

/// Keys either side of the ones an edit added or took away that the values between may still read: a segment reads
/// the key it leaves and the one it arrives at, and an automatic handle reads the keys either side of its own.
const KEYS_AROUND: usize = 2;

/// Raise when what a fingerprint covers changes, so no fingerprint from before matches one taken after.
const VERSION: &str = "moga-changed-8";

/// The clips and pictures a composition names ([`files_named`]), each with its version: any text that differs once the
/// file does.
pub type Files = BTreeMap<String, String>;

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
    /// what is left of it beside its own values (its kind, the elements under it, the one it follows), hashed;
    /// None for an element whose values can reach past their keys (particles, pages, shaders, a camera)
    rest: Option<u128>,
    /// its own values by name, hashed, with their keys for a keyed value
    values: Vec<(&'static str, u128, Option<Vec<KeyPrint>>)>,
}

impl Element {
    /// It shows the file `name`, at `version`: another version may draw differently wherever it is drawn, whatever its
    /// keys are.
    fn shows(&mut self, name: &str, version: &str) {
        let with = |hash: u128| {
            let mut h = xxhash_rust::xxh3::Xxh3Default::new();
            h.update(&hash.to_le_bytes());
            let _ = write!(To(&mut h), "{name}\0{version}");
            h.digest128()
        };
        self.hash = with(self.hash);
        self.rest = self.rest.map(with);
    }
}

/// A key as a fingerprint takes it.
#[derive(Clone, Debug)]
struct KeyPrint {
    at: f64,
    hash: u128,
    /// the segment arriving at it reads the keys either side of both its ends (automatic handles)
    around: bool,
    /// a spring: past the last key it keeps settling, reading the key before
    spring: bool,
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
    /// The fingerprint of `comp`, its `files` as they are, with what `solo` and `hidden` leave out. It reads the composition's description (its
    /// `Debug`, the maps in order of their keys and the caches it fills as it draws left out) once.
    pub fn of(comp: &Comp, files: &Files, solo: &[String], hidden: &[String]) -> Self {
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
        let mut elements: Vec<Element> = comp.nodes.iter().map(|n| element(n, hidden)).collect();
        for (name, version) in files {
            let named = quoted(name);
            let mut shown = false;
            for e in &mut elements {
                if e.mentions.binary_search(&named).is_ok() {
                    e.shows(name, version);
                    shown = true;
                }
            }
            // named by a component's inputs alone, which any element may read
            if !shown {
                let _ = write!(To(&mut h), "\0{name}\0{version}");
            }
        }
        let whole = h.digest128();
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
        // ids to places in each, looked up once an element (a scan for each took 67 ms for 5000 elements, BEAR-PC)
        let (at_now, at_then) = (index(&self.elements), index(&before.elements));
        if at_now.len() != self.elements.len() || at_then.len() != before.elements.len() {
            return Frames::All;
        }
        // the elements in both, in the same order in both: else what is drawn over what may have changed anywhere
        let kept_now: Vec<&str> = self
            .elements
            .iter()
            .filter(|e| at_then.get(e.id.as_str()).copied().is_some())
            .map(|e| e.id.as_str())
            .collect();
        let kept_then: Vec<&str> = before
            .elements
            .iter()
            .filter(|e| at_now.get(e.id.as_str()).copied().is_some())
            .map(|e| e.id.as_str())
            .collect();
        if kept_now != kept_then {
            return Frames::All;
        }
        // changed: by index into self.elements and before.elements
        let mut now = vec![false; self.elements.len()];
        let mut then = vec![false; before.elements.len()];
        for (i, e) in self.elements.iter().enumerate() {
            match at_then.get(e.id.as_str()).copied() {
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
            if at_now.get(b.id.as_str()).copied().is_none() {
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
                    if let Some(j) = at_then.get(e.id.as_str()).copied() {
                        then[j] = true;
                    }
                }
            }
            for (j, b) in before.elements.iter().enumerate() {
                if !then[j] && names(b) {
                    then[j] = true;
                    more = true;
                    if let Some(i) = at_now.get(b.id.as_str()).copied() {
                        now[i] = true;
                    }
                }
            }
            if !more {
                break;
            }
        }
        // an element changed only in its keyed values changes only around the keys that differ (an element that
        // reads it changed too, over the whole of its own window); any other change, over the whole of its window
        let mut ranges = Vec::new();
        for (e, _) in self
            .elements
            .iter()
            .zip(&now)
            .chain(before.elements.iter().zip(&then))
            .filter(|(_, c)| **c)
        {
            let Some((mut from, mut until)) = e.window else {
                return Frames::All;
            };
            let other = at_now
                .get(e.id.as_str())
                .copied()
                .map(|i| &self.elements[i])
                .zip(
                    at_then
                        .get(e.id.as_str())
                        .copied()
                        .map(|j| &before.elements[j]),
                );
            if let Some((a, b)) = other
                && a.hash != b.hash
                && a.hidden == b.hidden
                && a.window == b.window
                && let Some(around) = keyed_change(a, b)
            {
                from = from.max(around.0);
                until = until.min(around.1);
                if from >= until {
                    continue;
                }
            }
            let first = (from * self.fps).floor() - MARGIN;
            let last = (until * self.fps).ceil() + MARGIN;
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

/// The project files `comp` names for its pictures and clips (each string of its description under `media/`, as its
/// elements and component inputs hold them): the ones whose versions a host tells its fingerprint ([`Files`]), so a
/// file it does not name changing leaves its kept frames. None when a name is written with an escape (a `\` or a quote
/// in it), which this does not read back: the host then stamps its frames with every file.
pub fn files_named(comp: &Comp) -> Option<Vec<String>> {
    let mut inputs: Vec<_> = comp.instance_inputs.iter().collect();
    inputs.sort_by(|a, b| a.0.cmp(b.0));
    let text = format!("{:?}{:?}", comp.nodes, inputs);
    let mut files = Vec::new();
    for s in strings(&text) {
        let s = std::str::from_utf8(s).ok()?;
        let inner = s
            .strip_prefix('"')
            .and_then(|s| s.strip_suffix('"'))
            .unwrap_or(s);
        if !inner.contains("media/") {
            continue;
        }
        if inner.contains('\\') {
            return None;
        }
        files.push(inner.to_owned());
    }
    files.sort();
    files.dedup();
    Some(files)
}

/// Each element's place, by its id.
fn index(es: &[Element]) -> std::collections::HashMap<&str, usize> {
    es.iter()
        .enumerate()
        .map(|(i, e)| (e.id.as_str(), i))
        .collect()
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
    let hash128 = |text: &str| xxhash_rust::xxh3::xxh3_128(text.as_bytes());
    let rest = matches!(
        n.kind,
        Kind::Rect
            | Kind::Ellipse
            | Kind::Polygon
            | Kind::Star
            | Kind::Path
            | Kind::Image
            | Kind::Video
            | Kind::Text
            | Kind::Group
            | Kind::Row
            | Kind::Column
    )
    .then(|| {
        hash128(&format!(
            "{:?}\0{:?}\0{:?}\0{:?}",
            n.kind, n.children, n.parent, n.motion_path
        ))
    });
    let mut values: Vec<_> = n
        .props
        .iter()
        .map(|(&name, p)| {
            let keys = match p {
                Param::Keys(keys) if keys.iter().all(|k| k.live.is_none()) => Some(
                    keys.iter()
                        .map(|k| KeyPrint {
                            at: k.at,
                            hash: hash128(&format!("{k:?}")),
                            around: matches!(k.ease, Ease::Smooth | Ease::Bezier),
                            spring: matches!(k.ease, Ease::Spring { .. }),
                        })
                        .collect(),
                ),
                _ => None,
            };
            (name, hash128(&format!("{p:?}")), keys)
        })
        .collect();
    values.sort_by(|a, b| a.0.cmp(b.0));
    Element {
        id: n.id.clone(),
        hash: h.digest128(),
        window: window(n),
        ids,
        mentions,
        hidden,
        rest,
        values,
    }
}

/// The seconds two versions of an element can draw differently in when they differ only in keyed values, the union
/// over its values of [`keys_changed`]. None when anything else differs, or a value that changed reads time as a
/// whole (`speed` and `time` are integrated from the element's start).
fn keyed_change(a: &Element, b: &Element) -> Option<(f64, f64)> {
    if a.rest.is_none() || a.rest != b.rest || a.values.len() != b.values.len() {
        return None;
    }
    let mut from = f64::INFINITY;
    let mut until = f64::NEG_INFINITY;
    for (x, y) in a.values.iter().zip(&b.values) {
        if x.0 != y.0 {
            return None;
        }
        if x.1 == y.1 {
            continue;
        }
        if matches!(x.0, "speed" | "time") {
            return None;
        }
        let (Some(p), Some(q)) = (&x.2, &y.2) else {
            return None;
        };
        let (start, end) = keys_changed(p, q);
        from = from.min(start);
        until = until.max(end);
    }
    Some((from, until))
}

/// The seconds two key lists of one value can sample differently in (`eval::keys::sample`). Before the first key
/// the value is the first key's; a segment reads the key it leaves and the one it arrives at, and an automatic
/// handle (a smooth or bezier segment) the keys either side of each; past the last key the value is the last key's,
/// or a spring into it still settling. With a key added or taken away, from [`KEYS_AROUND`] keys before the first
/// that differs to as many after the last.
fn keys_changed(p: &[KeyPrint], q: &[KeyPrint]) -> (f64, f64) {
    let (mut from, mut until) = (f64::INFINITY, f64::NEG_INFINITY);
    let mut span = |a: f64, b: f64| {
        from = from.min(a);
        until = until.max(b);
    };
    if p.len() != q.len() || p.is_empty() {
        let same = |i: usize, j: usize| p[i].hash == q[j].hash;
        let n = p.len().min(q.len());
        let prefix = (0..n).take_while(|&i| same(i, i)).count();
        let suffix = (0..n - prefix)
            .take_while(|&k| same(p.len() - 1 - k, q.len() - 1 - k))
            .count();
        let start = if prefix >= KEYS_AROUND {
            p[prefix - KEYS_AROUND].at
        } else {
            f64::NEG_INFINITY
        };
        let end = if suffix >= KEYS_AROUND {
            p[p.len() - suffix + KEYS_AROUND - 1].at
        } else {
            f64::INFINITY
        };
        return (start, end);
    }
    let n = p.len();
    let differs = |i: isize| i >= 0 && (i as usize) < n && p[i as usize].hash != q[i as usize].hash;
    let at = |i: usize| (p[i].at.min(q[i].at), p[i].at.max(q[i].at));
    if differs(0) {
        span(f64::NEG_INFINITY, at(0).1);
    }
    for s in 1..n {
        let i = s as isize;
        let reads = if p[s].around || q[s].around {
            i - 2..=i + 1
        } else {
            i - 1..=i
        };
        if reads.into_iter().any(differs) {
            span(at(s - 1).0, at(s).1);
        }
    }
    let last = n as isize - 1;
    if differs(last) || ((p[n - 1].spring || q[n - 1].spring) && differs(last - 1)) {
        span(at(n - 1).0, f64::INFINITY);
    }
    (from, until)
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
pub(crate) fn strings(text: &str) -> impl Iterator<Item = &[u8]> {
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
/// `start` (0 when keyed or for a group with none; always for any other element with neither `start` nor
/// `duration`) for a fixed `duration` (else on). None for a trim (whose `start` is a share of its path) or a camera
/// (which moves every element drawn under it).
fn window(n: &Node) -> Option<(f64, f64)> {
    if matches!(n.kind, Kind::Trim | Kind::Camera) {
        return None;
    }
    let start = match (n.props.get("start"), n.props.get("duration")) {
        (None, None) if n.kind != Kind::Group => f64::NEG_INFINITY,
        (Some(Param::Fixed(Value::Num(s))), _) => *s,
        _ => 0.0,
    };
    let until = match n.props.get("duration") {
        Some(Param::Fixed(Value::Num(d))) => start + d,
        _ => f64::INFINITY,
    };
    Some((start, until))
}

#[cfg(test)]
mod tests {
    use super::{Files, Fingerprint, Frames};

    /// A film of the fixtures, with the files of its groups.
    fn compiled(source: &str) -> Option<crate::format::Comp> {
        let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/fixture/source/");
        crate::format::compile_files("main.tsx", &|p| match p {
            "main.tsx" => Some(source.to_owned()),
            _ => std::fs::read_to_string(format!("{folder}{p}")).ok(),
        })
        .comp
    }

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
            include_str!("../fixture/source/film.tsx"),
            include_str!("../fixture/source/motion-path.tsx"),
            include_str!("../fixture/source/blur.tsx"),
            include_str!("../fixture/source/morph.tsx"),
            include_str!("../fixture/source/containers.tsx"),
            include_str!("../fixture/source/badges.tsx"),
        ] {
            let Some(a) = compiled(source) else {
                continue;
            };
            let before = Fingerprint::of(&a, &Files::new(), &none, &none);
            let frames = (a.duration * a.fps).ceil() as i64;
            let at = |film: i64| film as f64 / a.fps;
            let digits: Vec<usize> = source
                .match_indices(|c: char| c.is_ascii_digit())
                .map(|(i, _)| i)
                .collect();
            for &i in digits.iter().step_by(digits.len() / 40 + 1) {
                let d = source.as_bytes()[i] - b'0';
                let edited = format!("{}{}{}", &source[..i], (d + 1) % 10, &source[i + 1..]);
                let Some(b) = compiled(&edited) else {
                    continue;
                };
                let after = Fingerprint::of(&b, &Files::new(), &none, &none);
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

    /// A key of an element drawn the whole film moved: only the frames between the keys around it draw again, and
    /// every other frame draws exactly as before. Each key, each ease and each value in turn.
    #[test]
    fn a_key_changes_only_the_frames_around_it() {
        let source = r##"export default (
  <Composition id="keys" width={320} height={180} fps={30} duration={4} background="#ffffff">
    <Rect id="mover" w={40} h={40} fill="#6b4f8a" y={90}
      x={[
        { at: 0, value: 20 },
        { at: 1, value: 80 },
        { at: 2, value: 160, ease: 'out' },
        { at: 3, value: 240, ease: 'inOut' },
        { at: 3.9, value: 300 },
      ]}
      opacity={[{ at: 0.5, value: 1 }, { at: 3.5, value: 0.5 }]} />
    <Ellipse id="still" w={30} h={30} x={160} y={40} fill="#f5a524" start={1} duration={2} />
    <Rect id="blurred" w={20} h={20} y={150} motionBlur={720} start={0.5} duration={3}
      x={[{ at: 0.5, value: 10 }, { at: 1.5, value: 200 }, { at: 2.5, value: 40 }, { at: 3.5, value: 300 }]} />
  </Composition>
);"##;
        let none: [String; 0] = [];
        let a = crate::format::compile(source).comp.unwrap();
        let before = Fingerprint::of(&a, &Files::new(), &none, &none);
        let frames = (a.duration * a.fps).ceil() as i64;
        let mut kept = 0;
        for (from, to) in [
            ("value: 160", "value: 170"),
            ("value: 80", "value: 90"),
            ("value: 20", "value: 25"),
            ("value: 300", "value: 310"),
            ("ease: 'out'", "ease: 'in'"),
            ("at: 2, ", "at: 2.2, "),
            ("value: 0.5", "value: 0.6"),
            ("value: 200", "value: 210"),
            ("start={0.5}", "start={0.6}"),
        ] {
            let edited = source.replacen(from, to, 1);
            let b = crate::format::compile(&edited).comp.unwrap();
            let changed = Fingerprint::of(&b, &Files::new(), &none, &none).changed(&before);
            assert_ne!(changed, Frames::All, "{from} → {to}");
            for film in 0..frames {
                let t = film as f64 / a.fps;
                let same = format!("{:?}", a.frame(t)) == format!("{:?}", b.frame(t));
                if !changed.contains(film) {
                    kept += 1;
                    assert!(
                        same,
                        "{from} → {to}: frame {film} drew differently, outside {changed:?}"
                    );
                }
            }
        }
        // the middle key's value draws again from the key before it to the key after it, no further
        let edited = source.replacen("value: 160", "value: 170", 1);
        let b = crate::format::compile(&edited).comp.unwrap();
        let changed = Fingerprint::of(&b, &Files::new(), &none, &none).changed(&before);
        assert_eq!(changed, Frames::Some(vec![(27, 93)]));
        assert!(kept > frames, "{kept} frames kept over the edits");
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
            let before = Fingerprint::of(&a, &Files::new(), &none, &none);
            let again = Fingerprint::of(&b, &Files::new(), &none, &none);
            assert_eq!(before.identity(), again.identity());
            assert_eq!(again.changed(&before), Frames::Some(Vec::new()));
            let first = std::slice::from_ref(&a.nodes[0].id);
            assert_ne!(
                Fingerprint::of(&a, &Files::new(), first, &none).identity(),
                before.identity()
            );
            assert_ne!(
                Fingerprint::of(&a, &Files::new(), &none, first).identity(),
                before.identity()
            );
        }
    }

    /// A composition names the clips and pictures it draws, and no other file.
    #[test]
    fn a_composition_names_its_clips_and_pictures() {
        let a = crate::format::compile(include_str!("../fixture/source/media.tsx"))
            .comp
            .unwrap();
        let files = super::files_named(&a).unwrap();
        assert!(files.contains(&"media/picture.png".to_owned()), "{files:?}");
        assert!(files.contains(&"media/clip.mp4".to_owned()), "{files:?}");
        assert!(files.iter().all(|f| f.contains("media/")), "{files:?}");
    }

    /// A file replaced changes every frame of the elements that name it, one with keys too, and no other. Put back, it
    /// is the composition as it was.
    #[test]
    fn a_file_replaced_changes_the_frames_that_show_it() {
        let source = r##"export default (
  <Composition id="files" timeline="tracks" width={320} height={180} fps={30} duration={10}>
    <Track id="main">
      <Image id="keyed" src="media/a.png" w={40} h={40} start={1} duration={1}
        x={[{ at: 0.4, value: 20 }, { at: 0.5, value: 80 }]} />
      <Image id="held" src="media/a.png" w={40} h={40} start={4} duration={1} />
      <Image id="other" src="media/b.png" w={40} h={40} start={8} duration={1} />
    </Track>
  </Composition>
);"##;
        let none: [String; 0] = [];
        let comp = crate::format::compile(source).comp.unwrap();
        let of = |a: &str, b: &str| {
            let files = [("media/a.png", a), ("media/b.png", b)];
            let files = files.map(|(name, version)| (name.to_owned(), version.to_owned()));
            Fingerprint::of(&comp, &Files::from(files), &none, &none)
        };
        let before = of("1", "1");
        for (after, shown) in [
            (of("2", "1"), vec![30..60, 120..150]),
            (of("1", "2"), vec![240..270]),
        ] {
            assert_ne!(after.identity(), before.identity());
            let changed = after.changed(&before);
            for film in 0..300 {
                let far = |r: &std::ops::Range<i64>| film < r.start - 5 || film > r.end + 5;
                if shown.iter().any(|r| r.contains(&film)) {
                    assert!(changed.contains(film), "{film} of {shown:?}: {changed:?}");
                } else if shown.iter().all(far) {
                    assert!(!changed.contains(film), "{film} of {shown:?}: {changed:?}");
                }
            }
        }
        assert_eq!(of("1", "1").identity(), before.identity());
    }

    /// A file that no element is seen to name may be shown by any.
    #[test]
    fn a_file_named_by_no_element_changes_every_frame() {
        let none: [String; 0] = [];
        let source = include_str!("../fixture/source/tracks.tsx");
        let comp = crate::format::compile(source).comp.unwrap();
        let of = |version: &str| {
            let files = Files::from([("media/unseen.png".to_owned(), version.to_owned())]);
            Fingerprint::of(&comp, &files, &none, &none)
        };
        assert_eq!(of("2").changed(&of("1")), Frames::All);
    }

    /// Hiding an element changes only the frames it is drawn in; a solo, every frame.
    #[test]
    fn hiding_an_element_changes_its_frames_and_a_solo_all() {
        let source = include_str!("../fixture/source/tracks.tsx");
        let a = crate::format::compile(source).comp.unwrap();
        let none: [String; 0] = [];
        let before = Fingerprint::of(&a, &Files::new(), &none, &none);
        for n in &a.nodes {
            let id = std::slice::from_ref(&n.id);
            let hidden = Fingerprint::of(&a, &Files::new(), &none, id);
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
            assert_eq!(
                Fingerprint::of(&a, &Files::new(), id, &none).changed(&before),
                Frames::All
            );
        }
    }
}
