//! Check the same window as the sampler, without building particles, paths or copies.
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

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
    Varying(Steps),
}

/// N at each step from step `from` on.
pub(super) struct Steps {
    from: usize,
    sums: Arc<Vec<f64>>,
    /// The second in which the first birth a frame counts came, when that was before `from`: a slow rate's, whose
    /// particle may still be there where `life` fell since.
    early: Option<(usize, Vec<f64>)>,
}

/// Steps a second over which a changing rate is summed: finer than any frame rate, so a birth lands within a
/// millisecond of where the exact integral puts it.
const STEPS: f64 = 960.;
/// The steps of one second.
const SECOND: usize = STEPS as usize;
/// The most the tables of every emitter hold together, in bytes. A copy's table grows by 7.7 KB for each second of
/// film; past this, a table lets go of the steps before those its particles were born in and keeps N at each whole
/// second instead, a thousandth of it, from which any stretch is summed again. The sums are the same to the bit, so
/// what a table holds changes no picture.
// sched: exempt a table that cannot grow is made small, so nobody waits for this room
const HELD: usize = 64 << 20;
/// What the tables hold now, in bytes.
static HOLDING: AtomicUsize = AtomicUsize::new(0);

/// An emitter's running total N as far as it was asked for, kept on it (`Memo`).
#[derive(Default)]
pub(super) struct Table {
    /// N at each step from step `from` on.
    from: usize,
    sums: Arc<Vec<f64>>,
    /// N at each whole second from 0 on, once the table let steps go.
    seconds: Vec<f64>,
    /// The bytes of `HOLDING` that are this table's.
    counted: usize,
}

impl Drop for Table {
    fn drop(&mut self) {
        HOLDING.fetch_sub(self.counted, Ordering::Relaxed);
    }
}

/// Goes on with a running total whose first entry is step `from`, to step `last`.
fn sum_on(sums: &mut Vec<f64>, from: usize, last: usize, rate: impl Fn(usize) -> f64) {
    let mut k = from + sums.len();
    if k > last {
        return;
    }
    // a second at a time: played on, it grows by a step or two for each frame
    if from + sums.capacity() <= last {
        sums.reserve_exact((last + 1 - k).max(SECOND));
    }
    let (mut n, mut before) = (sums[sums.len() - 1], rate(k - 1));
    while k <= last {
        let now = rate(k);
        n += (before + now) / (2.0 * STEPS);
        sums.push(n);
        before = now;
        k += 1;
    }
}

impl Table {
    /// N from time `first` to step `last`, with all tables together inside `held` bytes.
    fn steps(
        &mut self,
        first: f64,
        last: usize,
        held: usize,
        rate: impl Fn(usize) -> f64,
    ) -> Steps {
        if self.seconds.is_empty() {
            // whole tables have half the room, so that the stretches in use of the others find some
            let more = (last + 1).saturating_sub(self.sums.len()) * size_of::<f64>();
            if more == 0 || HOLDING.load(Ordering::Relaxed) + more <= held / 2 {
                let sums = Arc::make_mut(&mut self.sums);
                if sums.is_empty() {
                    sums.push(0.0);
                }
                sum_on(sums, 0, last, &rate);
                self.count();
                return Steps::from_start(self.sums.clone());
            }
            self.seconds = match self.sums.is_empty() {
                true => vec![0.0],
                false => self.sums.iter().copied().step_by(SECOND).collect(),
            };
        }
        let second = first as usize;
        while self.seconds.len() <= second {
            let at = (self.seconds.len() - 1) * SECOND;
            let n = (at + SECOND)
                .checked_sub(self.from)
                .and_then(|k| self.sums.get(k).copied());
            let n = n.unwrap_or_else(|| self.within(at / SECOND, at + SECOND, &rate)[SECOND]);
            self.seconds.push(n);
        }
        // the steps at hand go on where they reach this stretch, without those before it; else it is summed again
        let from = second * SECOND;
        let past = from.checked_sub(self.from).filter(|&k| k < self.sums.len());
        self.sums = Arc::new(match past {
            Some(0) => std::mem::take(Arc::make_mut(&mut self.sums)),
            Some(past) => self.sums[past..].to_vec(),
            None => vec![self.seconds[second]],
        });
        self.from = from;
        sum_on(Arc::make_mut(&mut self.sums), from, last, &rate);
        let mut steps = Steps {
            from,
            sums: self.sums.clone(),
            early: None,
        };
        let oldest = steps.count(first).floor();
        if self.seconds[second] > oldest {
            // N is 0 at the start, so some second begins at or below any count
            let second = self
                .seconds
                .partition_point(|&n| n <= oldest)
                .saturating_sub(1);
            let from = second * SECOND;
            steps.early = Some((from, self.within(second, from + SECOND, &rate)));
        }
        self.count();
        // long lives in many copies: not even these steps fit
        if HOLDING.load(Ordering::Relaxed) > held {
            self.sums = Arc::default();
            self.count();
        }
        steps
    }

    /// N from the start of `second` to step `last`.
    fn within(&self, second: usize, last: usize, rate: impl Fn(usize) -> f64) -> Vec<f64> {
        let mut sums = vec![self.seconds[second]];
        sum_on(&mut sums, second * SECOND, last, rate);
        sums
    }

    fn count(&mut self) {
        let now = (self.sums.capacity() + self.seconds.capacity()) * size_of::<f64>();
        HOLDING.fetch_add(now, Ordering::Relaxed);
        HOLDING.fetch_sub(self.counted, Ordering::Relaxed);
        self.counted = now;
    }
}

impl Steps {
    fn from_start(sums: Arc<Vec<f64>>) -> Self {
        Self {
            from: 0,
            sums,
            early: None,
        }
    }

    fn count(&self, t: f64) -> f64 {
        let n = &self.sums;
        let at = (t.max(0.0) * STEPS - self.from as f64).clamp(0.0, (n.len() - 1) as f64);
        let k = (at.floor() as usize).min(n.len().saturating_sub(2));
        let f = at - k as f64;
        n[k] + (n.get(k + 1).copied().unwrap_or(n[k]) - n[k]) * f
    }

    fn born(&self, n: usize) -> f64 {
        let n = n as f64;
        let (from, sums) = match &self.early {
            Some((from, sums)) if self.sums[0] > n => (*from, sums),
            _ => (self.from, &*self.sums),
        };
        let k = sums.partition_point(|&c| c <= n);
        if k == 0 {
            return from as f64 / STEPS;
        }
        if k >= sums.len() {
            return (from + sums.len() - 1) as f64 / STEPS;
        }
        let (a, b) = (sums[k - 1], sums[k]);
        ((from + k - 1) as f64 + (n - a) / (b - a)) / STEPS
    }
}

impl Births {
    /// The births a frame at `t` can show: of particles that live `longest` seconds at most, with all tables together
    /// inside `held` bytes.
    fn new(emitter: &Node, t: At, longest: f64, held: usize) -> Self {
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
        let last = (t.t.max(0.0) * STEPS).ceil() as usize + 1;
        let first = (t.t - longest).max(0.0);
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
        Self::Varying(match key {
            Some(key) => {
                let mut kept = emitter.memo.5.lock().unwrap_or_else(|e| e.into_inner());
                kept.entry(key).or_default().steps(first, last, held, rate)
            }
            None => {
                let mut own = vec![0.0];
                sum_on(&mut own, 0, last, rate);
                Steps::from_start(Arc::new(own))
            }
        })
    }

    /// Births by time `t`: N(t).
    fn count(&self, t: f64) -> f64 {
        match self {
            Self::Steady(rate) => t * rate,
            Self::Varying(steps) => steps.count(t),
        }
    }

    /// When birth `n` comes: the first moment more than n have been born (n / rate when steady).
    pub fn born(&self, n: usize) -> f64 {
        match self {
            Self::Steady(rate) => n as f64 / rate,
            Self::Varying(steps) => steps.born(n),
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
        let longest = particle_forces::longest(emitter, t);
        let births = Births::new(emitter, t, longest, HELD);
        let born = births.count(t.t);
        let newest = match births {
            Births::Steady(rate) if rate <= 0.0 => return None,
            // born at n / rate: the one born on this very frame counts
            Births::Steady(_) => born.floor(),
            // born once N(t) passes n
            Births::Varying(_) if born <= 0.0 => return None,
            Births::Varying(_) => born.ceil() - 1.0,
        };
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::format::compile;

    /// Films asked at chance, forwards and back, for copies whose rate reads their `i`: with no room, with a little and
    /// with plenty, every birth a frame counts comes at the same moment to the bit, and small tables hold little.
    #[test]
    fn a_table_past_the_total_gives_the_same_births() {
        // a rate that rests a long time, a slow one, and one with a life that falls: a birth outlives the window
        let films = [
            ("(t, i) => (t < 3 ? 40 + i : 0)", "2"),
            ("(t, i) => 0.2 + 0.01 * i", "1.5"),
            (
                "(t, i) => 30 + 20 * sin(t * (1 + i))",
                "(t) => (t > 9 && t < 40 ? 14 : 1)",
            ),
        ];
        let mut seed = 2433u64;
        let mut roll = |n: u64| {
            seed = seed * 16807 % 2147483647;
            seed % n
        };
        for (rate, life) in films {
            let film = || {
                let out = compile(&format!(
                    r##"export default (
                      <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{60}}>
                        <Layer id="f">
                          <Emitter id="e" rate={{{rate}}} life={{{life}}} speed={{100}} />
                          <Rect id="dot" w={{2}} h={{2}} fill="#fff" />
                          <Instances id="copies" in={{ref("e")}} of={{ref("dot")}} />
                          <Draw id="draw" in={{[ref("copies")]}} />
                          <Output id="out" in={{ref("draw")}} />
                        </Layer>
                      </Composition>
                    );"##
                ));
                assert_eq!(out.errors(), 0, "{rate} {life}: {:?}", out.diagnostics);
                out.comp.unwrap()
            };
            let comps = [film(), film(), film()];
            let emitters = comps.each_ref().map(|c| {
                let mut at = None;
                visit(&c.nodes, &mut vec![], &mut |e, _| at = Some(e.clone()));
                at.unwrap()
            });
            for _ in 0..150 {
                let t = At {
                    t: roll(60_000) as f64 / 1000.0,
                    i: roll(4) as f64,
                    ..At::default()
                };
                let longest = particle_forces::longest(&emitters[0], t);
                // the room is shared with the tests beside this one: none, whatever is held now, or plenty
                let some = HOLDING.load(Ordering::Relaxed) + 100_000;
                let rooms = [usize::MAX, 0, some];
                let seen = rooms.iter().zip(&emitters).map(|(&held, e)| {
                    let births = Births::new(e, t, longest, held);
                    let first = births.count(t.t - longest);
                    let last = births.count(t.t);
                    let born: Vec<u64> = (first as usize..last.ceil() as usize)
                        .map(|n| births.born(n).to_bits())
                        .collect();
                    (first.to_bits(), last.to_bits(), born)
                });
                let seen: Vec<_> = seen.collect();
                assert_eq!(seen[0], seen[1], "{rate}, copy {} at {}", t.i, t.t);
                assert_eq!(seen[0], seen[2], "{rate}, copy {} at {}", t.i, t.t);
            }
            let held = emitters.each_ref().map(|e| {
                let kept = e.memo.5.lock().unwrap();
                kept.values().map(|t| t.counted).sum::<usize>()
            });
            assert!(held[1] * 100 < held[0], "{held:?} bytes");
        }
    }
}
