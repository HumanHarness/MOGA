//! Check the same window as the sampler, without building particles, paths or copies.
use super::{At, Comp, Compiler, Kind, Node, PARTICLES, Param, Severity, Span, Value};

pub(super) struct Window {
    pub rate: f64,
    oldest: usize,
    newest: usize,
}

impl Window {
    pub fn new(emitter: &Node, t: At) -> Option<Self> {
        let start = At { t: 0.0, ..t };
        let rate = emitter.num("rate", start, 10.0);
        if rate <= 0.0 || t.t < 0.0 {
            return None;
        }
        let longest = emitter
            .num("life", t, 2.0)
            .max(emitter.num("life", start, 2.0));
        Some(Self {
            rate,
            oldest: ((t.t - longest) * rate).floor().max(0.0) as usize,
            newest: (t.t * rate).floor() as usize,
        })
    }

    pub fn candidates(&self) -> std::ops::RangeInclusive<usize> {
        self.oldest.max(self.newest.saturating_sub(PARTICLES - 1))..=self.newest
    }

    fn limit(&self, emitter: &Node, t: At) -> Option<Limit> {
        // The search starts at floor((t - life) * rate), which can include an
        // expired birth. Check both sides of the cut in birth intervals so that
        // subtracting two rounded seconds cannot turn a whole lifetime into a hit.
        let living = |back| {
            let Some(n) = self.newest.checked_sub(back).filter(|&n| n >= self.oldest) else {
                return false;
            };
            let born = n as f64 / self.rate;
            let life = emitter.num("life", At { t: born, ..t }, 2.0);
            t.t * self.rate - (n as f64) < life * self.rate
        };
        // With a decreasing life, the oldest birth can outlive the one beside the cut.
        let span = self.newest.saturating_sub(self.oldest);
        if living(PARTICLES) || (span > PARTICLES && living(span)) {
            Some(Limit::Truncated)
        } else if living(PARTICLES - 1) {
            Some(Limit::Full)
        } else {
            None
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Limit {
    Full,
    Truncated,
}

fn visit<'a>(nodes: &'a [Node], path: &mut Vec<&'a Node>, check: &mut impl FnMut(&Node, &[&Node])) {
    for n in nodes {
        if n.kind == Kind::Emitter {
            check(n, path);
        } else if !n.children.is_empty() {
            path.push(n);
            visit(&n.children, path, check);
            path.pop();
        }
    }
}

impl Comp {
    /// One warning per emitter over the requested frames. Prefer an actual cut over
    /// a full window, including when several Instances share the same emitter.
    pub fn particle_limits(
        &self,
        frames: impl Iterator<Item = i64> + Clone,
    ) -> Vec<(String, String)> {
        let mut warnings = std::collections::BTreeMap::new();
        visit(&self.nodes, &mut vec![], &mut |emitter, path| {
            let fixed = |key, default| match emitter.prop(key) {
                None => Some(default),
                Some(Param::Fixed(Value::Num(v))) => Some(*v),
                _ => None,
            };
            if let (Some(rate), Some(life)) = (fixed("rate", 10.), fixed("life", 2.))
                && rate * life <= (PARTICLES - 1) as f64
            {
                return;
            }
            if warnings
                .get(&emitter.id)
                .is_some_and(|&(limit, _)| limit == Limit::Truncated)
            {
                return;
            }
            for frame in frames.clone() {
                let mut at = At {
                    t: self.time_of(frame),
                    fps: self.fps,
                    ..At::default()
                };
                let visible = path.iter().all(|parent| {
                    if !parent.drawn(at) {
                        return false;
                    }
                    if parent.kind == Kind::Group {
                        at = parent.group_time(at);
                    }
                    true
                });
                if visible
                    && let Some(limit) = Window::new(emitter, at).and_then(|w| w.limit(emitter, at))
                {
                    let found = warnings.entry(emitter.id.clone()).or_insert((limit, frame));
                    if limit == Limit::Truncated {
                        *found = (limit, frame);
                        break;
                    }
                }
            }
        });
        warnings.into_iter().map(|(id, (limit, frame))| {
            let action = match limit {
                Limit::Full => "At capacity with no truncation. Above it, candidates are discarded oldest first.",
                Limit::Truncated => "The emitter truncated the candidates, discarding the oldest first.",
            };
            let message = format!("<Emitter> `{id}` reached the 10,000 particle candidate limit at frame {frame}. {action}");
            (id, message)
        }).collect()
    }
}

impl Compiler<'_, '_> {
    pub(super) fn check_particle_limits(&mut self) {
        let Some(comp) = &self.out.comp else { return };
        // Bound lint work on long films to one minute at 60 fps, including both ends.
        let total = comp.frames();
        let samples = total.min(3600);
        let frames = (0..samples).map(|i| i * (total - 1) / (samples - 1).max(1));
        for (id, message) in comp.particle_limits(frames) {
            let span = self.emitters.get(&id).copied().unwrap_or(Span::new(0, 0));
            let mut d = self.diag(Severity::Warning, "particle-limit", message, span);
            d.element = Some(id);
            d.suggestion = Some("Reduce the emitter's rate or shorten life.".into());
            self.out.diagnostics.push(d);
        }
    }
}
