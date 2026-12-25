//! Steady elements: elements that draw the same at every time they are drawn, sampled once (#2228).
//!
//! An element at the top of a composition whose description reads no time (no keys, no expression of `t`, no clip,
//! page, particles or shader, nothing else's place or size) draws the same items at every frame it is drawn in. Its
//! items are sampled the first time and handed out again as one [`Item::Steady`] under a key of its description and
//! of what every frame shares (size, rate, scheme, theme, the faces it is measured with). A painter lays a steady
//! element down as a layer of its own, which a renderer keeps by that key (the layer cache, `engine/src/layer_cache.rs`),
//! so the element is sampled, painted and drawn once for every frame it is drawn in.
//!
//! Which elements are steady is decided from the document alone, never from what is cached, so a frame drawn from
//! kept layers and the same frame drawn afresh (an export) are the same pixels.

use std::any::Any;
use std::collections::HashMap;
use std::sync::Arc;

use super::{Kind, LayerBlend, Node, Param, Value};
use crate::scene::Item;

/// Raise when what a steady key covers changes.
const VERSION: &str = "moga-steady-1";

/// Where the items kept take their memory from. The format crate sizes nothing itself: the engine hands the thread that
/// samples an account over its memory ledger before each frame it paints (`engine/src/layer_cache.rs`); a thread
/// without one keeps nothing and samples every steady element each time it is drawn.
pub trait Account: Send + Sync {
    /// Room for `bytes` more, held while what this returns lives; None when there is none.
    fn take(&self, bytes: u64) -> Option<Box<dyn Any + Send>>;
    /// Whether what is held is past what the account lets it hold, so the oldest must go.
    fn over(&self) -> bool;
}

/// Sets the account this thread keeps steady elements' items in; None keeps none.
pub fn set_account(account: Option<Arc<dyn Account>>) {
    ACCOUNT.with(|a| *a.borrow_mut() = account);
}

/// The items of a steady element kept, when it was last handed out and the room it holds.
type Kept = (Arc<[Item]>, u64, Box<dyn Any + Send>);

/// The items of each steady element sampled so far, by key; and the clock.
type Sampled = (u64, HashMap<u128, Kept>);

thread_local! {
    static ACCOUNT: std::cell::RefCell<Option<Arc<dyn Account>>> = const { std::cell::RefCell::new(None) };
    static SAMPLED: std::cell::RefCell<Sampled> = Default::default();
    /// while a composition's own elements are drawn: what every frame of it shares, in each steady key
    static FRAME: std::cell::Cell<Option<u128>> = const { std::cell::Cell::new(None) };
    /// while the Studio's solo and hide are drawn (`Comp::frame_shown_lay`): the elements soloed and hidden
    static SHOWN: std::cell::RefCell<Option<(Vec<String>, Vec<String>)>> = const { std::cell::RefCell::new(None) };
}

/// Solo and hide being drawn, while this lives: only an element they show whole or leave out whole is steady, as one
/// run of items they keep or drop together.
pub(super) struct Shown;

impl Shown {
    pub(super) fn enter(solo: &[&str], hidden: &[&str]) -> Self {
        let owned = |ids: &[&str]| ids.iter().map(|s| (*s).to_owned()).collect();
        SHOWN.set(Some((owned(solo), owned(hidden))));
        Self
    }

    /// Whether solo and hide are being drawn.
    pub(super) fn now() -> bool {
        SHOWN.with(|s| s.borrow().is_some())
    }

    /// Whether they show all of `node` or none of it: nothing under it hidden, and it soloed whole or nothing under
    /// it soloed.
    pub(super) fn whole(node: &Node) -> bool {
        SHOWN.with(|s| {
            let s = s.borrow();
            let Some((solo, hidden)) = &*s else {
                return true;
            };
            // by a path of ids too, its last one the element's own: one that names another of the id costs only time
            fn may_name(id: &str, n: &Node) -> bool {
                n.track == id
                    || id
                        .strip_suffix(n.id.as_str())
                        .is_some_and(|above| above.is_empty() || above.ends_with('/'))
            }
            fn any(n: &Node, ids: &[String]) -> bool {
                ids.iter().any(|id| may_name(id, n)) || n.children.iter().any(|c| any(c, ids))
            }
            !any(node, hidden)
                && (solo.is_empty()
                    || solo.contains(&node.id)
                    || !node.children.iter().any(|c| any(c, solo)))
        })
    }
}

impl Drop for Shown {
    fn drop(&mut self) {
        SHOWN.set(None);
    }
}

/// What every frame of a composition shares that its elements' items depend on: set while its own elements are drawn
/// ([`Frame::enter`]), so the containers inside them are not.
pub(super) struct Frame(Option<u128>);

impl Frame {
    /// `shared` is None when nothing may be steady (the preview asking where each element is drawn: its runs of items
    /// are read one by one).
    pub(super) fn enter(shared: Option<u128>) -> Self {
        Self(FRAME.replace(shared))
    }

    /// What this frame's steady keys are made with, taken by the outermost container drawn (the composition): the
    /// containers inside it are not steady.
    pub(super) fn take() -> Option<u128> {
        FRAME.take()
    }
}

impl Drop for Frame {
    fn drop(&mut self) {
        FRAME.set(self.0);
    }
}

/// What every frame of a composition shares that an element's items depend on.
pub(super) fn shared(size: [f64; 2], fps: f64, look: impl std::fmt::Debug, measured: u64) -> u128 {
    let text = format!("{VERSION}\0{size:?}\0{fps:?}\0{look:?}\0{measured}");
    xxhash_rust::xxh3::xxh3_128(text.as_bytes())
}

/// An element's steady key in a frame: its own, with what the frame shares.
pub(super) fn mix(own: u128, shared: u128) -> u128 {
    let mut bytes = [0; 32];
    bytes[..16].copy_from_slice(&own.to_le_bytes());
    bytes[16..].copy_from_slice(&shared.to_le_bytes());
    xxhash_rust::xxh3::xxh3_128(&bytes)
}

/// The steady element of `key`, as sampled before.
pub(super) fn found(key: u128) -> Option<Item> {
    SAMPLED.with(|s| {
        let (clock, kept) = &mut *s.borrow_mut();
        *clock += 1;
        kept.get_mut(&key).map(|(items, last, _)| {
            *last = *clock;
            Item::Steady {
                key,
                items: items.clone(),
            }
        })
    })
}

/// The steady element of `key`, sampled now as `items`: kept to be handed out again when the account has room, the
/// longest unused going first to make it.
pub(super) fn keep(key: u128, items: Vec<Item>) -> Item {
    let items: Arc<[Item]> = items.into();
    let account = ACCOUNT.with(|a| a.borrow().clone());
    if let Some(account) = account {
        let bytes = held(&items);
        SAMPLED.with(|s| {
            let (clock, kept) = &mut *s.borrow_mut();
            let mut room = account.take(bytes);
            while room.is_none() && !kept.is_empty() {
                drop_oldest(kept);
                room = account.take(bytes);
            }
            if let Some(room) = room {
                kept.insert(key, (items.clone(), *clock, room));
            }
            // the ledger fills from elsewhere too (layers, frames): give back while past it
            while account.over() && !kept.is_empty() {
                drop_oldest(kept);
            }
        });
    }
    Item::Steady { key, items }
}

fn drop_oldest(kept: &mut HashMap<u128, Kept>) {
    if let Some(&key) = kept
        .iter()
        .min_by_key(|(_, (_, last, _))| *last)
        .map(|(k, _)| k)
    {
        kept.remove(&key);
    }
}

/// About the memory `items` hold: their size as serialized, which follows what they hold on the heap (paths' points,
/// text, colour stops) as well as the items themselves, at a cost paid only when an element is first sampled.
fn held(items: &[Item]) -> u64 {
    struct Count(u64);
    impl std::io::Write for Count {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0 += buf.len() as u64;
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut count = Count(0);
    let _ = serde_json::to_writer(&mut count, items);
    count.0 + std::mem::size_of_val(items) as u64
}

/// Lets go of every steady element's items (a test that counts samples; a host that wants the memory back).
pub fn forget() {
    SAMPLED.with(|s| s.borrow_mut().1.clear());
}

impl Node {
    /// This element's steady key when it draws the same at every time it is drawn and is worth keeping as a layer of
    /// its own; None otherwise. `named(id)` says whether `id` names an element of the composition other than this one
    /// or one under it. Worked out once for a composition as compiled.
    pub(super) fn steady(&self, named: &dyn Fn(&str) -> bool) -> Option<u128> {
        *self.memo.4.get_or_init(|| {
            (self.timeless(true) && self.worth() && !self.names_another(named)).then(|| {
                let text = format!("{VERSION}\0{self:?}");
                xxhash_rust::xxh3::xxh3_128(text.as_bytes())
            })
        })
    }

    /// Whether it and everything under it reads no time once drawn. `outer`: the element at the top, whose own window
    /// (`start`, `duration`, `when`) only says whether it is drawn, which the composition asks each frame. An element
    /// under it with a time of its own, even one written as plain numbers, appears and goes inside the layer, so the
    /// layer is not the same at every time.
    fn timeless(&self, outer: bool) -> bool {
        // the kinds that draw from time whatever their values say: clips, pages, particles, shaders (`uTime`),
        // cameras; and those that read what is drawn under them or apart from them (a grade with shapes is a
        // backdrop, an adjustment grades what is drawn before it)
        let kind = matches!(
            self.kind,
            Kind::Rect
                | Kind::Ellipse
                | Kind::Polygon
                | Kind::Star
                | Kind::Path
                | Kind::Morph
                | Kind::Union
                | Kind::Intersect
                | Kind::Subtract
                | Kind::Xor
                | Kind::Repeat
                | Kind::Units
                | Kind::Outline
                | Kind::Trim
                | Kind::Image
                | Kind::Text
                | Kind::Group
                | Kind::Row
                | Kind::Column
                | Kind::Blur
                | Kind::Glow
                | Kind::Shadow
                | Kind::Displace
        );
        // laid over what is under it by anything but plain alpha: it reads the frame under it, which a cached layer
        // does not have
        let plain = match self.prop("blend") {
            None => true,
            Some(Param::Fixed(_)) => self.layer_blend(0.0.into()) == LayerBlend::Normal,
            Some(_) => false,
        };
        kind && plain
            // the layer it follows only places it: when that one is drawn changes nothing here
            && self.parent.as_deref().is_none_or(|p| p.timeless(true))
            && self.motion_path.is_none()
            && self.props.iter().all(|(&name, p)| {
                match name {
                    "start" | "duration" => outer,
                    "when" => outer || timeless(p),
                    _ => timeless(p),
                }
            })
            && self.children.iter().all(|c| c.timeless(false))
    }

    /// Whether drawing it costs more than laying down a layer: more than one thing drawn, a text, a blur or a shadow.
    fn worth(&self) -> bool {
        !self.children.is_empty()
            || matches!(self.kind, Kind::Text | Kind::Repeat | Kind::Units)
            || ["blur", "boxShadow", "shadow", "glow"]
                .iter()
                .any(|k| self.props.contains_key(k))
    }

    /// Whether its description names an element that is not it or under it: a matte, a reference, a size or a place
    /// read from another, which may move.
    fn names_another(&self, named: &dyn Fn(&str) -> bool) -> bool {
        let mut own = vec![];
        fn under<'a>(n: &'a Node, out: &mut Vec<&'a str>) {
            out.push(&n.id);
            for c in &n.children {
                under(c, out);
            }
        }
        under(self, &mut own);
        let text = format!("{self:?}");
        quoted(&text).any(|s| !own.contains(&s) && named(s))
    }
}

/// Whether a value reads no time: written as itself, or worked out from anything but `t`.
fn timeless(p: &Param) -> bool {
    match p {
        // a transition plays over time
        Param::Fixed(v) => !matches!(v, Value::Transition { .. }),
        Param::Expr(p) => !p.uses_t,
        Param::Pick(p) => !p.0.uses_t,
        Param::PathOf(f) => f.values.iter().all(|p| !p.uses_t),
        Param::Outlines(k) => k.len() == 1,
        // a colour worked out or chosen may read time; colour keys and every other kind of keys do
        Param::ColorIf(_)
        | Param::ColorFn(_)
        | Param::Colors(_)
        | Param::Keys(_)
        | Param::Steps(_)
        | Param::Path(_)
        | Param::Arg(_) => false,
    }
}

/// The strings quoted in a description's `Debug` text, without their quotes.
fn quoted(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        loop {
            let open = rest.find('"')?;
            let after = &rest[open + 1..];
            let mut end = None;
            let mut escaped = false;
            for (i, c) in after.char_indices() {
                match c {
                    '\\' if !escaped => escaped = true,
                    '"' if !escaped => {
                        end = Some(i);
                        break;
                    }
                    _ => escaped = false,
                }
            }
            let end = end?;
            let s = &after[..end];
            rest = &after[end + 1..];
            if !s.is_empty() {
                return Some(s);
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::super::{Comp, Lay, compile_parts as compile};
    use crate::scene::Item;
    use kurbo::BezPath;
    use std::sync::Arc;

    /// Measures every text as one size, as a painter with no faces would.
    struct Flat(u64);

    impl Lay for Flat {
        fn laid(&mut self, _: &Item, _: Option<[usize; 2]>, _: Option<&str>) -> [f64; 4] {
            [100.0, 20.0, 0.0, 0.0]
        }
        fn outline(&mut self, _: &Item, _: Option<&str>) -> BezPath {
            BezPath::new()
        }
        fn measured(&self) -> u64 {
            self.0
        }
    }

    thread_local! {
        /// this test thread's room for kept items (None: no end) and what they hold of it
        static ROOM: std::cell::Cell<(Option<u64>, u64)> = const { std::cell::Cell::new((None, 0)) };
    }

    /// An account with each test thread's own room, so tests that run at once do not share it.
    struct Room;

    struct Held(u64);

    impl Drop for Held {
        fn drop(&mut self) {
            ROOM.with(|r| r.set((r.get().0, r.get().1 - self.0)));
        }
    }

    impl super::Account for Room {
        fn take(&self, bytes: u64) -> Option<Box<dyn std::any::Any + Send>> {
            let (limit, held) = ROOM.with(|r| r.get());
            if limit.is_some_and(|l| held + bytes > l) {
                return None;
            }
            ROOM.with(|r| r.set((limit, held + bytes)));
            Some(Box::new(Held(bytes)))
        }
        fn over(&self) -> bool {
            ROOM.with(|r| r.get().0.is_some_and(|l| r.get().1 > l))
        }
    }

    fn comp(body: &str) -> Comp {
        super::set_account(Some(Arc::new(Room)));
        let src = format!(
            r###"export default (
  <Composition id="c" width={{320}} height={{180}} fps={{30}} duration={{2}} background="#ffffff">
{body}
  </Composition>
);"###
        );
        let out = compile(&src);
        out.comp.unwrap_or_else(|| panic!("{:?}", out.diagnostics))
    }

    /// The steady elements of a frame, by key.
    fn steady(items: &[Item]) -> Vec<(u128, Arc<[Item]>)> {
        items
            .iter()
            .filter_map(|i| match i {
                Item::Steady { key, items } => Some((*key, items.clone())),
                _ => None,
            })
            .collect()
    }

    /// A frame's items with each steady element's in its place.
    fn flat(items: &[Item]) -> String {
        items
            .iter()
            .map(|i| match i {
                Item::Steady { items, .. } => flat(items),
                i => format!("{i:?}"),
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    const STILL: &str = r##"
    <Part id="panel" x={100} y={90} opacity={0.9}>
      <Rect id="a" w={40} h={40} radius={8} fill="#6750a4" />
      <Ellipse id="b" x={50} w={30} h={30} fill="#207664" />
    </Part>
    <Ellipse id="dot" x={(t) => 40 + 100 * t} y={140} w={20} h={20} fill="#e8453c" />"##;

    #[test]
    fn a_steady_element_is_sampled_once_and_handed_out_again() {
        super::forget();
        let c = comp(STILL);
        let mut lay = Flat(0);
        let a = c.frame_lay(0.0, &mut lay);
        let b = c.frame_lay(1.0, &mut lay);
        let (ha, hb) = (steady(&a.items), steady(&b.items));
        // the panel is steady, the moving dot is not
        assert_eq!(ha.len(), 1);
        assert_eq!(ha[0].0, hb[0].0);
        assert!(Arc::ptr_eq(&ha[0].1, &hb[0].1));
        // what it hands out is what sampling it anew draws
        for (t, f) in [(0.0, &a), (1.0, &b)] {
            assert_eq!(flat(&f.items), flat(&c.frame(t).items));
        }
        // another measure is another key
        let other = c.frame_lay(1.0, &mut Flat(1));
        assert_ne!(steady(&other.items)[0].0, ha[0].0);
    }

    #[test]
    fn what_reads_time_or_another_element_is_not_steady() {
        super::forget();
        for body in [
            // keyed
            r##"<Part id="g" opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]}><Rect id="a" w={4} h={4} fill="#000" /><Rect id="b" w={4} h={4} fill="#000" /></Part>"##,
            // an expression of time inside
            r##"<Group id="g"><Rect id="a" x={(t) => t * 10} w={4} h={4} fill="#000" /><Rect id="b" w={4} h={4} fill="#000" /></Group>"##,
            // laid over what is under it by another blend
            r##"<Group id="g"><Rect id="a" w={4} h={4} fill="#000" blend="multiply" /><Rect id="b" w={4} h={4} fill="#000" /></Group>"##,
            // reading another element's size
            r##"<Rect id="box" w={(t) => 10 + t} h={4} fill="#000" />
    <Group id="g"><Rect id="a" w={(t) => size("box").w} h={4} fill="#000" /><Rect id="b" w={4} h={4} fill="#000" /></Group>"##,
        ] {
            let c = comp(body);
            let f = c.frame_lay(0.5, &mut Flat(0));
            assert!(steady(&f.items).is_empty(), "{body}");
        }
        // a single plain shape is not worth a layer of its own
        let c = comp(r##"<Rect id="a" w={4} h={4} fill="#000" />"##);
        assert!(steady(&c.frame_lay(0.5, &mut Flat(0)).items).is_empty());
    }

    /// Layers with times of their own at any depth of a still group, drawn at random moments in one run (as the preview
    /// scrubs and an export walks): each frame is what drawing it afresh gives.
    #[test]
    fn a_layer_with_a_time_of_its_own_in_a_still_group_comes_and_goes() {
        super::forget();
        let mut state = 20_261_224_u32;
        let mut roll = move |n: u32| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 16) % n
        };
        let mut timed = 0;
        for film in 0..40 {
            let mut body = String::new();
            for g in 0..2 {
                body += &format!("<Group id=\"g{g}\"><Group id=\"in{g}\">");
                for k in 0..3 {
                    let window = match roll(3) {
                        0 => String::new(),
                        1 => format!(" start={{{}}}", f64::from(roll(5)) / 4.0),
                        _ => format!(
                            " start={{{}}} duration={{{}}}",
                            f64::from(roll(5)) / 4.0,
                            f64::from(1 + roll(4)) / 4.0
                        ),
                    };
                    timed += usize::from(!window.is_empty());
                    body += &format!(
                        "<Rect id=\"r{g}{k}\"{window} x={{{k}}} w={{4}} h={{4}} fill=\"#000\" />"
                    );
                }
                body += "</Group></Group>";
            }
            let c = comp(&body);
            let mut lay = Flat(0);
            for _ in 0..12 {
                let t = f64::from(roll(60)) / 30.0;
                assert_eq!(
                    flat(&c.frame_lay(t, &mut lay).items),
                    flat(&c.frame(t).items),
                    "film {film} at {t}: {body}"
                );
            }
        }
        assert!(timed > 100);
    }

    #[test]
    fn an_edit_lets_go_of_the_element_it_changed_only() {
        super::forget();
        let two = |colour: &str| {
            comp(&format!(
                r##"<Group id="one"><Rect id="a" w={{4}} h={{4}} fill="#000" /><Rect id="b" w={{4}} h={{4}} fill="#000" /></Group>
    <Group id="two"><Rect id="c" w={{4}} h={{4}} fill="{colour}" /><Rect id="d" w={{4}} h={{4}} fill="#000" /></Group>"##
            ))
        };
        let before = steady(&two("#111").frame_lay(0.0, &mut Flat(0)).items);
        let after = steady(&two("#222").frame_lay(0.0, &mut Flat(0)).items);
        assert_eq!(before[0].0, after[0].0);
        assert_ne!(before[1].0, after[1].0);
    }

    #[test]
    fn solo_and_hide_keep_or_drop_a_steady_element_whole() {
        super::forget();
        let body = r##"<Group id="one"><Rect id="a" w={4} h={4} fill="#100" /><Rect id="b" w={4} h={4} fill="#200" /></Group>
    <Group id="two"><Rect id="c" w={4} h={4} fill="#300" /><Rect id="d" w={4} h={4} fill="#400" /></Group>"##;
        let c = comp(body);
        let mut lay = Flat(0);
        for (solo, hidden) in [
            (vec![], vec!["two"]),
            (vec!["one"], vec![]),
            (vec![], vec!["c"]),
            (vec!["d"], vec![]),
        ] {
            // what is drawn is the same (a group left out whole leaves no empty push behind)
            let drawn = |f: crate::scene::Frame| -> Vec<String> {
                f.flat_items()
                    .into_iter()
                    .filter(|i| !matches!(i, Item::Push { .. } | Item::Pop))
                    .map(|i| format!("{i:?}"))
                    .collect()
            };
            let shown = c.frame_shown_lay(0.0, &solo, &hidden, &mut lay);
            let fresh = c.frame_shown(0.0, &solo, &hidden, None);
            assert_eq!(drawn(shown), drawn(fresh), "{solo:?} {hidden:?}");
        }
        // hiding something inside an element samples it anew; hiding it whole drops its steady run
        assert_eq!(
            steady(&c.frame_shown_lay(0.0, &[], &["c"], &mut lay).items).len(),
            1
        );
        assert_eq!(
            steady(&c.frame_shown_lay(0.0, &[], &["two"], &mut lay).items).len(),
            1
        );
    }

    #[test]
    fn items_are_kept_only_in_the_room_the_account_gives() {
        super::forget();
        let c = comp(STILL);
        let mut lay = Flat(0);
        let a = c.frame_lay(0.0, &mut lay);
        let held = ROOM.with(|r| r.get().1);
        assert!(held > 0);
        // no room for it: sampled again each frame, the same items, and nothing held
        super::forget();
        ROOM.with(|r| r.set((Some(held - 1), 0)));
        let b = c.frame_lay(0.0, &mut lay);
        let again = c.frame_lay(1.0, &mut lay);
        assert!(!Arc::ptr_eq(
            &steady(&b.items)[0].1,
            &steady(&again.items)[0].1
        ));
        assert_eq!(flat(&a.items), flat(&b.items));
        assert_eq!(ROOM.with(|r| r.get().1), 0);
        // room for one: a second element's items push out the first's
        ROOM.with(|r| r.set((Some(held), 0)));
        let one = c.frame_lay(0.0, &mut lay);
        let still = c.frame_lay(1.0, &mut lay);
        assert!(Arc::ptr_eq(
            &steady(&one.items)[0].1,
            &steady(&still.items)[0].1
        ));
        let other = comp(&STILL.replace("#6750a4", "#100000"));
        other.frame_lay(0.0, &mut lay);
        assert!(ROOM.with(|r| r.get().1) <= held);
        let after = c.frame_lay(0.0, &mut lay);
        assert!(!Arc::ptr_eq(
            &steady(&one.items)[0].1,
            &steady(&after.items)[0].1
        ));
        super::forget();
        ROOM.with(|r| r.set((None, 0)));
    }
}
