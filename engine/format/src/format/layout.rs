//! Row and Column layout, including frame-local transitions across discrete changes.
use super::*;

impl Compiler<'_, '_> {
    pub(super) fn transition(
        &mut self,
        x: &Expression,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let bad = |c: &mut Self, why: &str| {
            c.error(
                "bad-transition",
                why,
                x.span(),
                Some(el),
                Some(spec.name),
                None,
            );
            None
        };
        let Expression::ObjectExpression(obj) = x else {
            return bad(
                self,
                "write transition={{duration: 0.3, ease: \"inOut\"}} or transition={{spring: {bounce: 0.2, duration: 0.5}}}",
            );
        };
        let (mut duration, mut curve) = (None, None);
        for field in &obj.properties {
            let Some(field) = field.as_property() else {
                return bad(self, "write the fields of transition directly");
            };
            let name = key_name(&field.key);
            let v = unparen(&field.value);
            let field_path = format!("{path}/{name}");
            match name.as_str() {
                "duration" if duration.is_none() => {
                    duration = time(v, self.rate);
                    if !duration.is_some_and(|d| d > 0.0 && d <= 60.0) {
                        return bad(
                            self,
                            "write transition duration in seconds or whole frames, above 0 and at most 60 seconds",
                        );
                    }
                    self.record_literal(v.span(), field_path);
                }
                "ease" if curve.is_none() => curve = Some(self.ease(v, el, spec, &field_path)?),
                "spring" if curve.is_none() => {
                    curve = Some(self.spring(v, el, spec, &field_path)?)
                }
                _ => return bad(self, "transition takes one duration and one ease or spring"),
            }
        }
        let ease = curve.unwrap_or(Ease::Linear);
        let duration = match (&ease, duration) {
            (Ease::Bezier, _) => return bad(self, "write a transition bezier as [x1, y1, x2, y2]"),
            (_, Some(d)) => d,
            (Ease::Spring { k, z }, None) => crate::eval::ease::settle_time(*k, *z, 1e-3),
            _ => return bad(self, "a transition needs a duration or a spring"),
        };
        Some(Param::Fixed(Value::Transition {
            duration,
            ease: Arc::new(ease),
        }))
    }
}

struct Slot<'a> {
    child: &'a Node,
    offset: [f64; 2],
    centre: [f64; 2],
    size: [f64; 2],
}

impl Slot<'_> {
    // A sized group is placed by its top left. Layout and size() both track its centre.
    fn position(&self) -> [f64; 2] {
        [
            self.offset[0] + self.centre[0],
            self.offset[1] + self.centre[1],
        ]
    }
}

struct Layout<'a> {
    slots: Vec<Slot<'a>>,
    size: [f64; 2],
}

// A layout probe must not publish old measurements, even through a nested row or a size() expression.
// Nested transitions are continuous inputs to the outer layout. Sample their targets only during probes.
thread_local! {
    static PROBING_LAYOUT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

struct Probe(HashMap<Arc<str>, [f64; 4]>);

impl Drop for Probe {
    fn drop(&mut self) {
        LAID.set(std::mem::take(&mut self.0));
        PROBING_LAYOUT.set(false);
    }
}

impl Layout<'_> {
    /// Work backwards over changes. A move interrupted at progress p carries (1-p) of its
    /// displacement into the next move. Applying just those displacements to today's layout
    /// leaves continuous values (even a sibling growing during insertion) on their own curves.
    fn transition(&mut self, node: &Node, t: At, cx: &Cx, duration: f64, curve: &Ease) {
        let rate = Rate::from_f64(t.fps);
        let span = rate.nearest_frame(ticks(duration)).max(1);
        let now = frame_index(rate, t.t);
        let mut events = vec![];
        node.layout_events(t, rate, now, span, &mut events);
        let start = node.window_start().unwrap_or(0.0).max(0.0);
        events.retain(|at| *at > start && *at <= t.t);
        if events.is_empty() {
            return;
        }
        events.sort_unstable_by(f64::total_cmp);
        events.dedup();
        let _probe = Probe(LAID.take());
        PROBING_LAYOUT.set(true);
        let sample = |time| {
            LAID.with(|m| m.borrow_mut().clear());
            node.layout(At { t: time, ..t }, cx)
        };
        let mut weight = 1.0;
        let mut end = now;
        let mut surviving = vec![true; self.slots.len()];
        for change in events.into_iter().rev() {
            let f = rate.frame_at(ticks(change));
            let frame = if rate.seconds(f) < change { f + 1 } else { f };
            if frame > now {
                continue;
            }
            if end - frame >= span {
                break;
            }
            // Evaluate both sides of the *same* instant. Using the previous frame here
            // would also ease a full frame of any continuous move in the layout.
            let before = sample(change.next_down());
            let after = sample(change);
            let old: HashMap<_, _> = before.slots.iter().map(|s| (&s.child.id, s)).collect();
            let new: HashMap<_, _> = after.slots.iter().map(|s| (&s.child.id, s)).collect();
            if before.size == after.size
                && old.len() == new.len()
                && after.slots.iter().all(|s| {
                    old.get(&s.child.id)
                        .is_some_and(|o| o.position() == s.position())
                })
            {
                continue;
            }
            weight *= 1.0 - ease(curve, (end - frame) as f64 / span as f64).unwrap();
            end = frame;
            for axis in 0..2 {
                self.size[axis] += (before.size[axis] - after.size[axis]) * weight;
            }
            for (slot, alive) in self.slots.iter_mut().zip(&mut surviving) {
                if !*alive {
                    continue;
                }
                let (Some(a), Some(b)) = (old.get(&slot.child.id), new.get(&slot.child.id)) else {
                    *alive = false;
                    continue;
                };
                for axis in 0..2 {
                    slot.offset[axis] += (a.position()[axis] - b.position()[axis]) * weight;
                }
            }
        }
        self.size = self.size.map(|v| v.max(0.0));
    }
}

/// Locate a switch between two frame samples. A third value inside the interval
/// means the value was moving, so leave it on its own curve.
fn step_between(mut left: f64, mut right: f64, value: impl Fn(f64) -> f64) -> Option<f64> {
    let (a, b) = (value(left), value(right));
    if a == b {
        return None;
    }
    for _ in 0..64 {
        let mid = left.midpoint(right);
        if mid == left || mid == right {
            return Some(right);
        }
        let v = value(mid);
        if v == a {
            left = mid;
        } else if v == b {
            right = mid;
        } else {
            return None;
        }
    }
    None
}

impl Node {
    /// Visit authored discontinuities, never the frames from the beginning of the composition.
    fn layout_events(&self, t: At, rate: Rate, now: i64, span: i64, out: &mut Vec<f64>) {
        for c in &self.children {
            if c.kind != Kind::Trim
                && let Some(start) = c.window_start()
            {
                out.push(start);
                if let Some(Param::Fixed(Value::Num(d))) = c.prop("duration") {
                    out.push(shifted(start, *d, t.fps));
                }
            }
            let same_clock = c.kind == Kind::Group
                && c.prop("w").is_none()
                && c.prop("h").is_none()
                && c.same_speed()
                && c.prop("offset").is_none()
                && c.prop("fps").is_none()
                && c.window_start().unwrap_or(0.) == 0.;
            if same_clock
                || (c.prop("transition").is_none() && matches!(c.kind, Kind::Row | Kind::Column))
            {
                c.layout_events(t, rate, now, span, out);
            }
        }
        for n in std::iter::once(self).chain(&self.children) {
            for (&name, param) in &n.props {
                if !std::ptr::eq(n, self) && n.prop("transition").is_some() && name != "when" {
                    continue;
                }
                if !matches!(
                    name,
                    "w" | "h"
                        | "gap"
                        | "when"
                        | "text"
                        | "reveal"
                        | "font"
                        | "size"
                        | "weight"
                        | "letterSpacing"
                        | "lineHeight"
                        | "radius"
                        | "d"
                ) && !name.starts_with("padding")
                {
                    continue;
                }
                match param {
                    Param::Keys(keys) => out.extend(
                        keys.iter()
                            .skip(1)
                            .filter(|k| k.ease == Ease::Hold)
                            .map(|k| k.at),
                    ),
                    Param::Steps(keys) => out.extend(keys.iter().skip(1).map(|k| k.0)),
                    Param::Expr(p) if p.uses_t && !p.reads_layout => {
                        // A condition has no authored time. Look back only through the move and
                        // its predecessor. A step holds either side, unlike a continuous expression.
                        let value = |s| {
                            let v = p.run_unit(s, t.i, t.unit);
                            if name == "when" {
                                f64::from(truthy(v))
                            } else {
                                v
                            }
                        };
                        for f in (now - 2 * span + 1).max(1)..=now {
                            if let Some(at) =
                                step_between(rate.seconds(f - 1), rate.seconds(f), value)
                            {
                                out.push(at);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    pub(super) fn laid<'a>(&'a self, t: At, cx: &Cx) -> (Vec<(&'a Node, [f64; 2])>, [f64; 2]) {
        let mut layout = self.layout(t, cx);
        if let Some(Param::Fixed(Value::Transition { duration, ease })) = self.prop("transition")
            && !PROBING_LAYOUT.get()
        {
            layout.transition(self, t, cx, *duration, ease);
        }
        let slots = layout
            .slots
            .into_iter()
            .map(|s| {
                lay(&s.child.id, Some(s.position()), s.size);
                (s.child, s.offset)
            })
            .collect();
        lay(&self.id, None, layout.size);
        (slots, layout.size)
    }

    /// A row's or column's children where they are laid (the offset each is placed by, from the row's centre), and
    /// the row's own size.
    fn layout(&self, t: At, cx: &Cx) -> Layout<'_> {
        let t = At {
            dx: 0.0,
            dy: 0.0,
            ..t
        };
        let main = if self.kind == Kind::Column { 1 } else { 0 };
        let cross = 1 - main;
        // each side's padding: its own (paddingLeft …) over its axis's (paddingX, paddingY) over `padding`
        let pad = self.num("padding", t, 0.0);
        let side = |own: &str, axis: &str| {
            let k = if self.props.contains_key(own) {
                own
            } else {
                axis
            };
            self.prop(k).map_or(pad, |_| self.num(k, t, 0.0))
        };
        // before (left, top) and after (right, bottom) on each axis
        let lead = [
            side("paddingLeft", "paddingX"),
            side("paddingTop", "paddingY"),
        ];
        let trail = [
            side("paddingRight", "paddingX"),
            side("paddingBottom", "paddingY"),
        ];
        let pads = [lead[0] + trail[0], lead[1] + trail[1]];
        let gap = self.num("gap", t, 0.0);
        let kids: Vec<(&Node, [f64; 2], [f64; 2])> = self
            .children
            .iter()
            .filter(|c| {
                !matches!(
                    c.kind,
                    Kind::Camera
                        | Kind::Null
                        | Kind::Audio
                        | Kind::Grade
                        | Kind::Blur
                        | Kind::Glow
                        | Kind::Shadow
                        | Kind::Displace
                ) && !c.adjusts()
                    && c.drawn(t)
            })
            .map(|c| {
                let (size, centre) = c.extent(t, cx);
                (c, size, centre)
            })
            .collect();
        // each gap before a child shrinks with it as it shrinks below the gap, so one growing from nothing parts its
        // neighbours smoothly (Caddis's collapsing gutters)
        let mut gaps: Vec<f64> = kids
            .iter()
            .enumerate()
            .map(|(i, (_, size, _))| {
                if i == 0 || gap == 0.0 {
                    0.0
                } else {
                    gap * (size[main] / gap.abs()).clamp(0.0, 1.0)
                }
            })
            .collect();
        let content = kids.iter().map(|k| k.1[main]).sum::<f64>() + gaps.iter().sum::<f64>();
        let fixed = |axis: usize| {
            let k = if axis == 0 { "w" } else { "h" };
            self.props.contains_key(k).then(|| self.num(k, t, 0.0))
        };
        let thick = kids.iter().map(|k| k.1[cross]).fold(0.0, f64::max);
        let mut size = [0.0; 2];
        size[main] = fixed(main).unwrap_or(content + pads[main]);
        size[cross] = fixed(cross).unwrap_or(thick + pads[cross]);
        // left and top are the start, right and bottom the end (a component passes its side on: `align={side}`)
        let at = |k: &str, d: &str| match self.str(k).as_deref().unwrap_or(d) {
            "start" | "left" | "top" => 0.0,
            "end" | "right" | "bottom" => 1.0,
            _ => 0.5,
        };
        let (mut justify, align) = (at("justify", "start"), at("align", "center"));
        // between: the room left over parts the children evenly, the first at the start and the last at the end
        let free = size[main] - pads[main] - content;
        if self.str("justify").as_deref() == Some("between") && kids.len() > 1 && free > 0.0 {
            let share = free / (kids.len() - 1) as f64;
            gaps.iter_mut().skip(1).for_each(|g| *g += share);
            justify = 0.0;
        }
        let mut pos = -size[main] / 2.0 + lead[main] + free * justify;
        let slots = kids
            .iter()
            .zip(&gaps)
            .map(|((c, sz, centre), g)| {
                pos += g;
                let mut o = [0.0; 2];
                o[main] = pos + sz[main] / 2.0 - centre[main];
                o[cross] = -size[cross] / 2.0
                    + lead[cross]
                    + (size[cross] - pads[cross] - sz[cross]) * align
                    + sz[cross] / 2.0
                    - centre[cross];
                pos += sz[main];
                Slot {
                    child: c,
                    offset: o,
                    centre: *centre,
                    size: *sz,
                }
            })
            .collect();
        Layout { slots, size }
    }
}
