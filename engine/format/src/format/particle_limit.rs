//! Check the same window as the sampler, without building particles, paths or copies.
use super::{
    At, Comp, Compiler, Kind, Node, PARTICLES, Param, Severity, Span, Value, particle_forces,
};

pub(super) struct Window {
    pub births: Births,
    pub seed: u64,
    oldest: usize,
    newest: usize,
}

/// When an emitter's particles are born. A steady `rate` gives birth n at n / rate. A keyed or expressed `rate` is a
/// count per second that changes with time: N(t), the births by time t, is its integral from 0, and birth n comes the
/// moment N passes n. The integral is the trapezoid rule over steps of 1/`STEPS` s of the emitter's own time, kept on
/// the emitter so a frame only adds the steps it reaches past the last one asked for; any frame, asked in any order,
/// sees the same births.
pub(super) enum Births {
    Steady(f64),
    Varying(std::sync::Arc<Vec<f64>>),
}

/// Steps a second over which a changing rate is summed: finer than any frame rate, so a birth lands within a
/// millisecond of where the exact integral puts it.
const STEPS: f64 = 960.;

impl Births {
    fn new(emitter: &Node, t: At) -> Self {
        let start = At { t: 0.0, ..t };
        if matches!(emitter.prop("rate"), None | Some(Param::Fixed(_))) {
            return Self::Steady(emitter.num("rate", start, 10.0));
        }
        let rate = |k: usize| {
            emitter
                .num(
                    "rate",
                    At {
                        t: k as f64 / STEPS,
                        ..t
                    },
                    0.0,
                )
                .max(0.0)
        };
        let want = (t.t.max(0.0) * STEPS).ceil() as usize + 1;
        // A rate of the time alone has one table, kept on the element. One that also reads a copy's `i` or a unit's
        // index has one for each copy and unit it is read in, kept by them: one kept on the element would be the
        // first copy's (or the limit check's, read at `i` = 0) in every other, and summing each copy's rate from 0 on
        // every frame grows with the copies times the time (100 copies at 60 s: 415 ms a frame). A rate that reads a
        // parameter or what is laid out (which may change from frame to frame) is summed afresh where it is read.
        let key = match emitter.prop("rate") {
            Some(Param::Expr(p)) if p.reads_only_time() => Some([0; 3]),
            Some(Param::Expr(p)) if p.reads_only_time_and_place() => {
                Some([t.i.to_bits(), t.unit[0].to_bits(), t.unit[1].to_bits()])
            }
            Some(Param::Expr(_)) => None,
            _ => Some([0; 3]),
        };
        let mut own = std::sync::Arc::new(Vec::new());
        let mut kept = key.map(|_| emitter.memo.5.lock().unwrap_or_else(|e| e.into_inner()));
        let table = match (kept.as_deref_mut(), key) {
            (Some(tables), Some(key)) => tables.entry(key).or_default(),
            _ => &mut own,
        };
        if table.len() <= want {
            let grown = std::sync::Arc::make_mut(table);
            if grown.is_empty() {
                grown.push(0.0);
            }
            let mut before = rate(grown.len() - 1);
            while grown.len() <= want {
                let k = grown.len();
                let now = rate(k);
                let sum = grown[k - 1] + (before + now) / (2.0 * STEPS);
                grown.push(sum);
                before = now;
            }
        }
        Self::Varying(table.clone())
    }

    /// Births by time `t`: N(t).
    fn count(&self, t: f64) -> f64 {
        match self {
            Self::Steady(rate) => t * rate,
            Self::Varying(n) => {
                let at = (t.max(0.0) * STEPS).min((n.len() - 1) as f64);
                let k = (at.floor() as usize).min(n.len().saturating_sub(2));
                let f = at - k as f64;
                n[k] + (n.get(k + 1).copied().unwrap_or(n[k]) - n[k]) * f
            }
        }
    }

    /// When birth `n` comes: the first moment more than n have been born (n / rate when steady).
    pub fn born(&self, n: usize) -> f64 {
        match self {
            Self::Steady(rate) => n as f64 / rate,
            Self::Varying(table) => {
                let n = n as f64;
                let k = table.partition_point(|&c| c <= n);
                if k == 0 {
                    return 0.0;
                }
                if k >= table.len() {
                    return (table.len() - 1) as f64 / STEPS;
                }
                let (a, b) = (table[k - 1], table[k]);
                ((k - 1) as f64 + (n - a) / (b - a)) / STEPS
            }
        }
    }

    /// Whether birth `n`, living `life` seconds, still lives at `t`. A steady rate compares in births, not seconds,
    /// so that subtracting two rounded seconds cannot turn a whole lifetime into a hit.
    fn living(&self, n: usize, t: f64, life: f64) -> bool {
        match self {
            Self::Steady(rate) => t * rate - (n as f64) < life * rate,
            Self::Varying(_) => t - self.born(n) < life,
        }
    }
}

impl Window {
    pub fn new(emitter: &Node, t: At) -> Option<Self> {
        let start = At { t: 0.0, ..t };
        if t.t < 0.0 {
            return None;
        }
        let births = Births::new(emitter, t);
        let born = births.count(t.t);
        let newest = match births {
            Births::Steady(rate) if rate <= 0.0 => return None,
            // born at n / rate: the one born on this very frame counts
            Births::Steady(_) => born.floor(),
            // born once N(t) passes n
            Births::Varying(_) if born <= 0.0 => return None,
            Births::Varying(_) => born.ceil() - 1.0,
        };
        let longest = particle_forces::longest(emitter, t);
        Some(Self {
            seed: emitter.num("seed", start, 0.0).round() as i64 as u64,
            oldest: births.count(t.t - longest).floor().max(0.0) as usize,
            newest: newest as usize,
            births,
        })
    }

    pub fn candidates(&self) -> std::ops::RangeInclusive<usize> {
        self.oldest.max(self.newest.saturating_sub(PARTICLES - 1))..=self.newest
    }

    fn limit(&self, emitter: &Node, t: At, remaining: &mut usize) -> Option<Limit> {
        // The search starts at floor((t - life) * rate), which can include an
        // expired birth. Check both sides of the cut in birth intervals so that
        // subtracting two rounded seconds cannot turn a whole lifetime into a hit.
        let living = |back| {
            let Some(n) = self.newest.checked_sub(back).filter(|&n| n >= self.oldest) else {
                return false;
            };
            let born = self.births.born(n);
            let life = particle_forces::life(emitter, At { t: born, ..t }, self.seed, n);
            self.births.living(n, t.t, life)
        };
        // With a decreasing life, the oldest birth can outlive the one beside the cut.
        let span = self.newest.saturating_sub(self.oldest);
        if living(PARTICLES) || (span > PARTICLES && living(span)) {
            return Some(Limit::Truncated);
        }
        // Lifetimes sampled at birth can leave survivors between two dead ends.
        // Across all frames and consumers, probe at most one extra window per emitter.
        if !matches!(emitter.prop("life"), None | Some(Param::Fixed(_)))
            || !matches!(
                emitter.prop("lifeVariance"),
                None | Some(Param::Fixed(Value::Num(0.)))
            )
        {
            let mut interior = PARTICLES + 1..span;
            let probes = interior.len().min(*remaining);
            *remaining -= probes;
            if interior.by_ref().take(probes).any(living) {
                return Some(Limit::Truncated);
            }
            if !interior.is_empty() {
                return Some(Limit::Possible);
            }
        }
        living(PARTICLES - 1).then_some(Limit::Full)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Limit {
    Full,
    Possible,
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
                && rate * life * (1. + fixed("lifeVariance", 0.).unwrap_or(1.))
                    <= (PARTICLES - 1) as f64
            {
                return;
            }
            let (remaining, warning) = warnings
                .entry(emitter.id.clone())
                .or_insert((PARTICLES, None));
            if matches!(warning, Some((Limit::Truncated, _))) {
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
                    && let Some(limit) =
                        Window::new(emitter, at).and_then(|w| w.limit(emitter, at, remaining))
                {
                    if warning.is_none_or(|(previous, _)| limit > previous) {
                        *warning = Some((limit, frame));
                    }
                    if limit == Limit::Truncated {
                        break;
                    }
                }
            }
        });
        warnings.into_iter().filter_map(|(id, (_, warning))| {
            let (limit, frame) = warning?;
            let action = match limit {
                Limit::Full => "At capacity with no truncation. Above it, candidates are discarded oldest first.",
                Limit::Possible => "Candidates were dropped oldest first. With varying life, some may have still been alive.",
                Limit::Truncated => "The emitter truncated the candidates, discarding the oldest first.",
            };
            let message = format!("<Emitter> `{id}` reached the 100,000 particle candidate limit at frame {frame}. {action}");
            Some((id, message))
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
