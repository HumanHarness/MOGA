//! Sample the carried eye at composition times. No playback cursor or frame history.
use super::{At, Node, Param, Scope, Value, eye_at};

impl Node {
    pub(super) fn follows_path(&self) -> bool {
        matches!(self.prop("orient"),Some(Param::Fixed(Value::Str(s))) if s == "path")
    }

    pub(super) fn path_direction(&self, siblings: &[Node], at: At, eye: [f64; 3]) -> [f64; 3] {
        let step = 1. / if at.fps > 0. { at.fps } else { 30. };
        let sample = |t| {
            let time = At { t, ..at };
            let _scope = Scope::enter(siblings, time);
            eye_at(self, time)
        };
        let delta = |a: [f64; 3], b: [f64; 3]| {
            let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            d.iter()
                .all(|x| x.is_finite())
                .then_some(d)
                .filter(|v| v.iter().any(|x| x.abs() > 1e-9))
        };
        // The outgoing frame wins at a corner or reversal. At the last key use the incoming frame.
        if let Some(v) = delta(eye, sample(at.t + step)).or_else(|| delta(sample(at.t - step), eye))
        {
            return v;
        }
        // A hold can last hours. Visit authored boundaries, never replay an unbounded number of frames.
        // Keep the incoming heading. Before the first move, look along the first departure.
        let mut cuts = Vec::new();
        let mut node = Some(self);
        while let Some(n) = node {
            for k in [
                "motionProgress",
                "position",
                "x",
                "y",
                "z",
                "lens",
                "rotate",
                "rotateX",
                "rotateY",
                "scale",
                "scaleZ",
            ] {
                if std::ptr::eq(self, n)
                    && !matches!(k, "motionProgress" | "position" | "x" | "y" | "z" | "lens")
                {
                    continue;
                }
                match n.prop(k) {
                    Some(Param::Path(m)) => cuts.extend(m.keys.iter().map(|k| k.at)),
                    Some(Param::Keys(keys)) => cuts.extend(keys.iter().map(|k| k.at)),
                    _ => {}
                }
            }
            node = n.placement_source().map(|source| source.as_ref());
        }
        cuts.sort_unstable_by(f64::total_cmp);
        cuts.dedup();
        let mid = cuts.partition_point(|t| *t <= at.t);
        for &t in cuts[..mid].iter().rev() {
            if let Some(v) = delta(sample(t - step), sample(t)) {
                return v;
            }
        }
        for &t in &cuts[mid..] {
            if let Some(v) = delta(sample(t), sample(t + step)) {
                return v;
            }
        }
        [0., 0., -1.]
    }
}
