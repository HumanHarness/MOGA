//! A draw belongs to a birth, and a force to the trajectory from that birth.
use super::particle_limit::Births;
use super::{
    At, Func, Node, PARTICLES, Param, Particle, Value, call, key_name, key_of, mix64, number,
    path_key, unparen, wind,
};
use kurbo::Vec2;
use oxc_ast::ast::{Expression, ObjectPropertyKind};
use std::collections::HashMap;

pub(super) fn attractor(x: &Expression) -> Option<Value> {
    let Expression::ObjectExpression(obj) = unparen(x) else {
        return None;
    };
    let (mut x, mut y, mut strength) = (None, None, None);
    for field in &obj.properties {
        let ObjectPropertyKind::ObjectProperty(p) = field else {
            return None;
        };
        let slot = match key_name(&p.key).as_str() {
            "x" => &mut x,
            "y" => &mut y,
            "strength" => &mut strength,
            _ => return None,
        };
        if slot.is_some() {
            return None;
        }
        *slot = Some(number(&p.value).filter(|v| v.is_finite())?);
    }
    Some(Value::Attractor {
        x: x?,
        y: y?,
        strength: strength?,
    })
}

// Keep angle, launch speed and path at 0, 1 and 2. Optional draws never advance another stream.
pub(super) fn draw(seed: u64, n: usize, slot: u64) -> f64 {
    mix64(seed.wrapping_mul(0x1000_0001) ^ ((n as u64) << 3 | slot))
}

pub(super) fn factor(e: &Node, key: &str, at: At, seed: u64, n: usize, slot: u64) -> f64 {
    let range = e.num(key, at, 0.).clamp(0., 1.);
    if range == 0. {
        1.
    } else {
        1. + (2. * draw(seed, n, slot) - 1.) * range
    }
}

pub(super) fn life(e: &Node, at: At, seed: u64, n: usize) -> f64 {
    e.num("life", at, 2.) * factor(e, "lifeVariance", at, seed, n, 3)
}

pub(super) fn longest(e: &Node, t: At) -> f64 {
    let start = At { t: 0., ..t };
    let base = e.num("life", t, 2.).max(e.num("life", start, 2.));
    match (e.prop("lifeVariance"), e.prop("life")) {
        (None | Some(Param::Fixed(Value::Num(0.))), _) => base,
        (Some(Param::Fixed(Value::Num(v))), None | Some(Param::Fixed(_))) => base * (1. + v),
        (_, None | Some(Param::Fixed(_))) => base * 2.,
        // Both life and its range may peak between the endpoints. Check the newest
        // candidate window at birth rather than guessing from the current value.
        _ => t.t,
    }
}

pub(super) struct Forces {
    pub target: Option<(Vec2, f64)>,
    turbulence: Amplitude,
    gravity: f64,
    drag: f64,
    seed: u64,
}

/// The turbulence amplitude a step feels. A fixed value is read once; anything that moves is read on the whole
/// 120 Hz step at or before the step's start, from a table over the living particles' flights, so a keyed
/// amplitude bends each flight from the time it was flying, never rewriting what it already flew.
enum Amplitude {
    Off,
    Fixed(f64),
    Ticks { origin: i64, values: Vec<f64> },
}

impl Amplitude {
    fn at(&self, time: f64) -> f64 {
        match self {
            Self::Off => 0.,
            Self::Fixed(v) => *v,
            Self::Ticks { origin, values } => {
                let i = ((time * wind::HZ as f64 + 1e-9).floor() as i64 - origin).max(0) as usize;
                values.get(i).or(values.last()).copied().unwrap_or(0.)
            }
        }
    }
}

impl Forces {
    pub fn new(solver: &Node, gravity: f64, drag: f64, seed: u64) -> Option<Self> {
        let target = match solver.prop("attractor") {
            Some(Param::Fixed(Value::Attractor { x, y, strength })) if *strength != 0. => {
                Some((Vec2::new(*x, *y), *strength))
            }
            _ => None,
        };
        let turbulence = match solver.prop("turbulence") {
            None => Amplitude::Off,
            Some(Param::Fixed(Value::Num(v))) if *v > 0. => Amplitude::Fixed(*v),
            Some(Param::Fixed(_)) => Amplitude::Off,
            // filled in by `apply` once the oldest living birth is known
            Some(_) => Amplitude::Ticks {
                origin: 0,
                values: vec![],
            },
        };
        (target.is_some() || !matches!(turbulence, Amplitude::Off)).then_some(Self {
            target,
            turbulence,
            gravity,
            drag,
            seed,
        })
    }

    /// Bend every living particle's analytical flight by the turbulence and attraction it has felt since birth.
    /// Each flight resumes from the last whole step this drawing thread integrated for it, when nothing it
    /// depends on has changed, so playing forward costs the steps since the last frame rather than the whole
    /// age; the result is bit for bit the one a cold seek integrates from birth.
    pub fn apply(
        mut self,
        solver: &Node,
        t: At,
        particles: &mut [Particle],
        launches: &[Vec2],
        births: &Births,
        wind: &wind::History,
    ) {
        let Some(first) = particles.first() else {
            return;
        };
        // each flight's birth, from the emitter's running total of its rate (a keyed rate is not index / rate)
        let born: Vec<f64> = particles.iter().map(|p| births.born(p.index)).collect();
        if let Amplitude::Ticks { origin, values } = &mut self.turbulence {
            let hz = wind::HZ as f64;
            *origin = (births.born(first.index) * hz + 1e-9).floor() as i64;
            let end = (t.t * hz + 1e-9).floor() as i64;
            *values = (*origin..=end.max(*origin))
                .map(|k| {
                    let v = solver.num(
                        "turbulence",
                        At {
                            t: k as f64 / hz,
                            ..t
                        },
                        0.,
                    );
                    if v.is_finite() { v.max(0.) } else { 0. }
                })
                .collect();
        }
        // copies whose particles differ fly on their own; the others are one flight, whichever copy asks
        let place = reads_place(solver).then(|| [t.i, t.unit[0], t.unit[1]].map(f64::to_bits));
        let key = self.key(&solver.id, place);
        // Take the flights out while integrating, as the wind takes its track. A nested evaluation sees none.
        let mut kept = FLIGHTS.take();
        let mut flights = kept.of.remove(&key).unwrap_or_default();
        kept.bytes -= flights.bytes;
        flights.at = t.t;
        flights.meet(&self.turbulence, wind, first.index);
        let marks: Vec<[u64; 6]> = particles
            .iter()
            .zip(launches)
            .zip(&born)
            .map(|((p, launch), birth)| Flight::mark(p, *launch, *birth))
            .collect();
        let from: Vec<Step> = particles
            .iter()
            .zip(&marks)
            .map(|(p, mark)| flights.resume(p.index, mark))
            .collect();
        let runs = threads().min(particles.len() / SPLIT);
        let whole = self.fly_all(particles, launches, &born, &from, wind, runs);
        for ((p, mark), whole) in particles.iter().zip(marks).zip(whole) {
            flights.keep(p.index, mark, whole);
        }
        // Flights born after the last living one were kept from a later frame, integrated against inputs past the
        // ones just checked (a seek back keeps only the table up to now): a key changed after now would not drop
        // them. Every flight kept from here on has flown no further than now.
        let last = particles.iter().map(|p| p.index).max().unwrap_or(0);
        flights.flights.truncate(last + 1 - flights.base);
        kept.keep(key, flights, HELD);
        FLIGHTS.set(kept);
    }

    /// Fly each particle from its kept step, in parallel where there are threads: on threads of their own, at the
    /// drawing thread's priority because it waits for them. Every flight
    /// is its own, so the split changes no number. Gives each flight's last whole step, in order.
    ///
    /// `runs` is how many threads to split over; 1 flies them all here.
    fn fly_all(
        &self,
        particles: &mut [Particle],
        launches: &[Vec2],
        born: &[f64],
        from: &[Step],
        wind: &wind::History,
        runs: usize,
    ) -> Vec<Step> {
        let fly = |particles: &mut [Particle],
                   launches: &[Vec2],
                   born: &[f64],
                   from: &[Step]|
         -> Vec<Step> {
            let mut whole = Vec::with_capacity(particles.len());
            for (((p, launch), birth), from) in
                particles.iter_mut().zip(launches).zip(born).zip(from)
            {
                let (offset, velocity, step) = self.fly(p, *launch, *birth, wind, *from);
                p.x += offset.x;
                p.y += offset.y;
                p.vx += velocity.x;
                p.vy += velocity.y;
                whole.push(step);
            }
            whole
        };
        if runs < 2 {
            return fly(particles, launches, born, from);
        }
        // Split by the steps left to fly, not by count: the oldest flights have the most of them (all of them on a
        // cold seek), so equal counts would leave the first thread with most of the work.
        let hz = wind::HZ as f64;
        let work: Vec<f64> = particles
            .iter()
            .zip(from)
            .map(|(p, f)| {
                let stride = (p.life * hz / MAX_STEPS as f64).ceil().max(1.);
                (p.age * hz / stride - f64::from(f.done)).max(0.) + 1.
            })
            .collect();
        let share = work.iter().sum::<f64>() / runs as f64;
        let mut cuts = Vec::with_capacity(runs);
        let mut sum = 0.;
        for (i, w) in work.iter().enumerate() {
            sum += w;
            if sum >= share * (cuts.len() + 1) as f64 && cuts.len() + 1 < runs {
                cuts.push(i + 1);
            }
        }
        cuts.push(particles.len());
        // sched: now via cores (the frame waits on these: they are its drawing's own work, at its priority, and
        // end with the frame; #2103 moves them onto the turns every worker kind shares)
        std::thread::scope(|scope| {
            let (mut rest, mut launches, mut born, mut from, mut at) =
                (particles, launches, born, from, 0);
            let mut handles = Vec::with_capacity(cuts.len());
            for cut in cuts {
                let (p, r) = std::mem::take(&mut rest).split_at_mut(cut - at);
                let (l, lr) = launches.split_at(cut - at);
                let (b, br) = born.split_at(cut - at);
                let (f, fr) = from.split_at(cut - at);
                (rest, launches, born, from, at) = (r, lr, br, fr, cut);
                handles.push(scope.spawn(move || fly(p, l, b, f)));
            }
            handles
                .into_iter()
                .flat_map(|h| h.join().expect("a particle flight never panics"))
                .collect()
        })
    }

    fn key(&self, id: &str, place: Option<[u64; 3]>) -> u64 {
        let (tx, ty, ts) = self.target.map_or((0, 0, u64::MAX), |(p, s)| {
            (p.x.to_bits(), p.y.to_bits(), s.to_bits())
        });
        let amplitude = match self.turbulence {
            Amplitude::Off => 0,
            Amplitude::Fixed(v) => v.to_bits(),
            Amplitude::Ticks { .. } => u64::MAX,
        };
        let [i, unit, units] = place.unwrap_or([u64::MAX; 3]);
        key_of(&[
            path_key(id),
            self.seed,
            self.gravity.to_bits(),
            self.drag.to_bits(),
            tx,
            ty,
            ts,
            amplitude,
            i,
            unit,
            units,
        ])
    }

    /// Integrate just the extra displacement and velocity from `from` (whole steps done, offset, velocity). The
    /// analytical trajectory and the shared wind have already been applied at the playhead. Also gives the state
    /// after the last whole step, from which a later frame can resume.
    fn fly(
        &self,
        p: &Particle,
        launch: Vec2,
        birth: f64,
        wind: &wind::History,
        from: Step,
    ) -> (Vec2, Vec2, Step) {
        let (gravity, drag, seed) = (self.gravity, self.drag, self.seed);
        let noise_seed = |slot| draw(seed, p.index, slot) * 4_294_967_296.;
        let seeds = [noise_seed(5), noise_seed(6)];
        let acceleration = |age: f64, amplitude: f64, extra: Vec2| {
            let mut a = Vec2::ZERO;
            if amplitude > 0. {
                let noise = |s| call(Func::Noise, &[age, s]) * amplitude;
                a = Vec2::new(noise(seeds[0]), noise(seeds[1]));
            }
            if let Some((target, strength)) = self.target {
                let motion = wind::Motion::over(drag, age);
                let position = Vec2::new(p.born[0], p.born[1])
                    + launch * motion.carry
                    + extra
                    + Vec2::new(
                        wind.displacement(birth, birth + age, drag),
                        gravity * motion.fall,
                    );
                let delta = target - position;
                let distance = delta.hypot();
                if distance > 0. {
                    a += delta / distance * strength;
                }
            }
            a
        };

        // Pick a whole number of 120 Hz intervals once at birth, so a skip or
        // reverse seek cannot change the size of any earlier step.
        let hz = wind::HZ as f64;
        let stride = (p.life * hz / MAX_STEPS as f64).ceil().max(1.);
        let full = stride / hz;
        // A flight kept from a later frame (a seek back) has steps this one has not reached yet.
        let reached = |done: u32| done == 0 || p.age - (done - 1) as f64 * stride / hz >= full;
        let from = if reached(from.done) {
            from
        } else {
            Step::default()
        };
        let Step {
            done,
            mut offset,
            mut velocity,
        } = from;
        let mut whole = from;
        for step in done as usize..MAX_STEPS {
            let age = step as f64 * stride / hz;
            if age >= p.age {
                break;
            }
            #[cfg(test)]
            STEPS.set(STEPS.get() + 1);
            let h = (p.age - age).min(full);
            let amplitude = self.turbulence.at(birth + age);
            let half = wind::Motion::over(drag, h / 2.);
            let mid =
                offset + velocity * half.carry + acceleration(age, amplitude, offset) * half.fall;
            let a = acceleration(age + h / 2., amplitude, mid);
            let motion = wind::Motion::over(drag, h);
            offset += velocity * motion.carry + a * motion.fall;
            velocity = velocity * motion.decay + a * motion.carry;
            if h == full {
                whole = Step {
                    done: step as u32 + 1,
                    offset,
                    velocity,
                };
            }
        }
        (offset, velocity, whole)
    }
}

/// The fewest particles worth a thread of their own: `apply` splits into runs of at least this many.
const SPLIT: usize = 1024;

/// Threads the flights can split over: one on the web, whose Wasm build has none.
fn threads() -> usize {
    if cfg!(target_arch = "wasm32") {
        1
    } else {
        // sched: now via cores (as many as the computer has, for the frame's own flights above)
        std::thread::available_parallelism().map_or(1, |n| n.get())
    }
}

/// At most this many steps per flight; a life above 10 s takes larger ones.
const MAX_STEPS: usize = 1200;

/// The most the flights a drawing thread keeps hold, in bytes: those of four emitters of as many particles as one may
/// have, or of thousands of small copies.
// sched: exempt an emitter that finds no room flies from birth, so nobody waits for this room
const HELD: usize = 4 * PARTICLES * size_of::<Option<Flight>>();
/// Flights last drawn further than this from the playhead, in seconds, make room for others.
const NEAR: f64 = 1.;

/// Whether an element draws its particles differently in each copy of a `<Repeat>` or unit of a split text: a number
/// or a path of it, or of what is in it, reads the copy's index or the unit.
fn reads_place(node: &Node) -> bool {
    node.props.values().any(|p| match p {
        Param::Expr(p) => p.reads_place(),
        Param::PathOf(f) => f.values.iter().any(super::Program::reads_place),
        Param::Pick(p) => p.0.reads_place(),
        _ => false,
    }) || node.children.iter().any(reads_place)
}

/// A flight after `done` whole steps: its extra displacement and velocity.
#[derive(Clone, Copy, Default)]
struct Step {
    done: u32,
    offset: Vec2,
    velocity: Vec2,
}

/// What a flight's steps depend on beyond its emitter's key, and how far it got.
#[derive(Clone, Copy)]
struct Flight {
    mark: [u64; 6],
    step: Step,
}

impl Flight {
    fn mark(p: &Particle, launch: Vec2, birth: f64) -> [u64; 6] {
        [
            // a key on the rate moves a birth without moving its index
            birth.to_bits(),
            p.born[0].to_bits(),
            p.born[1].to_bits(),
            launch.x.to_bits(),
            launch.y.to_bits(),
            p.life.to_bits(),
        ]
    }
}

/// One emitter's flights on this thread, by birth index from `base`, with the inputs they were integrated
/// against: a keyed turbulence table and the wind history an attractor reads. Any change to an input they
/// share drops them all; a change to one flight's own birth drops just that flight.
#[derive(Default)]
struct Flights {
    /// The time they were last drawn at.
    at: f64,
    /// What they hold, as counted in [`Kept::bytes`].
    bytes: usize,
    turbulence: (i64, Vec<u64>),
    wind: (i64, Vec<u64>),
    base: usize,
    flights: Vec<Option<Flight>>,
}

/// The flights a drawing thread keeps, by [`Forces::key`].
#[derive(Default)]
struct Kept {
    of: HashMap<u64, Flights>,
    bytes: usize,
}

impl Kept {
    /// Keeps `flights` where they fit in `held` bytes. Those last drawn far from their time go first; those near it
    /// stay, and these are not kept: copies are drawn in the same order every frame, so letting the longest unused go
    /// would drop each copy's just before it is drawn again.
    fn keep(&mut self, key: u64, mut flights: Flights, held: usize) {
        flights.bytes = flights.flights.capacity() * size_of::<Option<Flight>>()
            + (flights.turbulence.1.capacity() + flights.wind.1.capacity()) * size_of::<u64>();
        if self.bytes + flights.bytes > held {
            self.of.retain(|_, f| (f.at - flights.at).abs() <= NEAR);
            self.bytes = self.of.values().map(|f| f.bytes).sum();
        }
        if self.bytes + flights.bytes <= held {
            self.bytes += flights.bytes;
            self.of.insert(key, flights);
        }
    }
}

thread_local! {
    static FLIGHTS: std::cell::Cell<Kept> = std::cell::Cell::default();
}

#[cfg(test)]
thread_local! {
    /// Steps integrated on this thread, for tests of how much a frame integrates.
    static STEPS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// Whether two runs of samples agree wherever both have one.
fn agree(a: &(i64, Vec<u64>), b: &(i64, Vec<u64>)) -> bool {
    let start = a.0.max(b.0);
    let end = (a.0 + a.1.len() as i64).min(b.0 + b.1.len() as i64);
    (start..end).all(|k| a.1[(k - a.0) as usize] == b.1[(k - b.0) as usize])
}

impl Flights {
    /// Drops the flights when what they share is no longer what they were flown against, and those born before `base`.
    fn meet(&mut self, turbulence: &Amplitude, wind: &wind::History, base: usize) {
        let turbulence = match turbulence {
            Amplitude::Ticks { origin, values } => {
                (*origin, values.iter().map(|v| v.to_bits()).collect())
            }
            _ => (0, vec![]),
        };
        let wind = wind.samples();
        // The wind history restarts from rest at a new origin, so its samples there differ in the last bits.
        if !agree(&self.turbulence, &turbulence)
            || self.wind.0 != wind.0
            || self.wind.1.is_empty() != wind.1.is_empty()
            || !agree(&self.wind, &wind)
            || base < self.base
        {
            self.flights.clear();
            self.base = base;
        }
        self.turbulence = turbulence;
        self.wind = wind;
        let gone = (base - self.base).min(self.flights.len());
        self.flights.drain(..gone);
        self.base = base;
    }

    /// Where a flight with this birth can resume: its last whole step, or birth.
    fn resume(&self, index: usize, mark: &[u64; 6]) -> Step {
        match self.flights.get(index - self.base) {
            Some(Some(f)) if f.mark == *mark => f.step,
            _ => Step::default(),
        }
    }

    fn keep(&mut self, index: usize, mark: [u64; 6], step: Step) {
        let i = index - self.base;
        if self.flights.len() <= i {
            self.flights.resize(i + 1, None);
        }
        self.flights[i] = Some(Flight { mark, step });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flights_split_over_threads_come_out_bit_for_bit_as_on_one() {
        let forces = Forces {
            target: Some((Vec2::new(300., -40.), 90.)),
            turbulence: Amplitude::Fixed(180.),
            gravity: 60.,
            drag: 0.4,
            seed: 7,
        };
        let spray: Vec<Particle> = (0..3000)
            .map(|n| Particle {
                index: n,
                x: 0.,
                y: 0.,
                born: [n as f64 % 17., 0.],
                vx: 0.,
                vy: 0.,
                size: 1.,
                age: 8. - n as f64 / 400.,
                life: 9.,
            })
            .collect();
        let launches: Vec<Vec2> = (0..3000)
            .map(|n| Vec2::new(n as f64 % 50., -100.))
            .collect();
        // half of them resume from a kept step
        let from: Vec<Step> = (0..3000)
            .map(|n| {
                if n % 2 == 0 {
                    Step::default()
                } else {
                    Step {
                        done: 3,
                        offset: Vec2::new(1., 2.),
                        velocity: Vec2::new(3., 4.),
                    }
                }
            })
            .collect();
        let wind = wind::History::default();
        let (mut one, mut four) = (spray.clone(), spray);
        let born: Vec<f64> = one.iter().map(|p| p.index as f64 / 400.).collect();
        let a = forces.fly_all(&mut one, &launches, &born, &from, &wind, 1);
        let b = forces.fly_all(&mut four, &launches, &born, &from, &wind, 4);
        assert_eq!(one, four);
        assert!(
            a.iter()
                .zip(&b)
                .all(|(a, b)| (a.done, a.offset, a.velocity) == (b.done, b.offset, b.velocity))
        );
        assert_eq!(a.len(), 3000);
    }

    /// Playing through, a frame integrates each living flight only from where the frame before left it: at most the
    /// whole steps since then and one partial step each, where a cold seek integrates every flight from birth.
    #[test]
    fn a_frame_played_through_integrates_only_the_steps_since_the_last() {
        let src = r##"export default (
          <Composition id="r" width={640} height={360} fps={30} duration={6} background="#000">
            <Layer id="f">
              <Emitter id="e" rate={60} seed={7} angle={0} spread={20} speed={100} life={2} />
              <Solver id="s" in={ref("e")} turbulence={[{at:0,value:100},{at:3,value:200}]} />
              <Rect id="dot" w={4} h={4} fill="#fff" />
              <Instances id="copies" in={ref("s")} of={ref("dot")} />
              <Draw id="draw" in={[ref("copies")]} />
              <Output id="out" in={ref("draw")} />
            </Layer>
          </Composition>
        );"##;
        std::thread::spawn(move || {
            let comp = crate::format::compile(src).comp.unwrap();
            fn find(nodes: &[Node]) -> Option<&Node> {
                nodes.iter().find_map(|n| {
                    if n.id == "s" {
                        Some(n)
                    } else {
                        find(&n.children)
                    }
                })
            }
            let solver = find(&comp.nodes).unwrap();
            let at = |t: f64| crate::format::At {
                t,
                ..crate::format::At::default()
            };
            let paths = crate::format::PathCache::default();
            let steps = |t: f64| {
                STEPS.set(0);
                let n = crate::format::particles(solver, at(t), &paths).len() as u64;
                (n, STEPS.get())
            };
            for f in 0..90 {
                steps(f as f64 / 30.);
            }
            // 120 Hz steps, 30 frames a second: four whole steps since the last frame, and a partial one
            let (living, played) = steps(3.);
            assert!(living > 100, "{living} living");
            assert!(played <= living * 5, "{played} steps for {living} flights");
            FLIGHTS.take();
            let (_, cold) = steps(3.);
            assert!(cold > living * 100, "a cold seek integrates {cold} steps");
        })
        .join()
        .unwrap();
    }

    /// A rate keyed over time, with turbulence, an attractor and wind: a film played to 2 s, its rate key then
    /// changed (an edit compiles it again; the flights kept on this thread stay), and played on draws every particle
    /// bit for bit as a cold seek. A key on the rate moves each birth without moving its index, so a kept flight must
    /// know the birth it flew from. Also each copy of a `<Repeat>` whose rate reads `i`.
    #[test]
    fn a_rate_key_changed_while_playing_draws_what_a_cold_seek_draws() {
        let film = |rate: &str, count: usize| {
            format!(
                r##"export default (
          <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{6}} background="#000">
            <Repeat id="rep" count={{{count}}} gap={{0}}>
              <Layer id="f">
                <Emitter id="e" rate={{{rate}}} seed={{7}} angle={{0}} spread={{20}} speed={{100}} life={{2}} />
                <Solver id="s" in={{ref("e")}} turbulence={{120}} attractor={{{{x:200,y:40,strength:80}}}} wind={{60}} />
                <Rect id="dot" w={{4}} h={{4}} fill="#fff" />
                <Instances id="copies" in={{ref("s")}} of={{ref("dot")}} />
                <Draw id="draw" in={{[ref("copies")]}} />
                <Output id="out" in={{ref("draw")}} />
              </Layer>
            </Repeat>
          </Composition>
        );"##
            )
        };
        fn bits(comp: &crate::format::Comp, t: f64) -> Vec<u64> {
            let text = serde_json::to_string(&comp.frame(t).items).unwrap();
            // every number drawn, as bits: a particle's place is in its matrix
            text.split(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == 'e'))
                .filter_map(|n| n.parse::<f64>().ok())
                .map(f64::to_bits)
                .collect()
        }
        std::thread::spawn(move || {
            for (before, after, count) in [
                (
                    "[{at:0,value:40},{at:3,value:120}]",
                    "[{at:0,value:40},{at:1,value:200},{at:3,value:120}]",
                    1,
                ),
                (
                    "(t, i) => 30 + i * 30 + t * 10",
                    "(t, i) => 30 + i * 50 + t * 10",
                    2,
                ),
            ] {
                FLIGHTS.take();
                let played = crate::format::compile(&film(before, count)).comp.unwrap();
                for f in 0..=60 {
                    played.frame(f as f64 / 30.);
                }
                let edited = crate::format::compile(&film(after, count)).comp.unwrap();
                let warm: Vec<Vec<u64>> =
                    (61..=75).map(|f| bits(&edited, f as f64 / 30.)).collect();
                FLIGHTS.take();
                let cold = bits(&edited, 2.5);
                assert!(cold.len() > 200, "{after}: {} numbers", cold.len());
                assert!(
                    warm[14] == cold,
                    "{after}: played on, the frame at 2.5 s differs from a cold seek"
                );
            }
        })
        .join()
        .unwrap();
    }

    /// Copies whose rate reads `i` each go on from where they were a frame before, and copies all alike fly once.
    #[test]
    fn copies_played_through_integrate_only_the_steps_since_the_last() {
        const COPIES: u64 = 12;
        let film = |rate: &str| {
            let src = format!(
                r##"export default (
          <Composition id="r" width={{640}} height={{360}} fps={{30}} duration={{6}} background="#000">
            <Repeat id="rep" count={{{COPIES}}} gap={{0}}>
              <Layer id="f">
                <Emitter id="e" rate={{{rate}}} seed={{7}} speed={{100}} life={{2}} />
                <Solver id="s" in={{ref("e")}} turbulence={{120}} />
                <Rect id="dot" w={{4}} h={{4}} fill="#fff" />
                <Instances id="copies" in={{ref("s")}} of={{ref("dot")}} />
                <Draw id="draw" in={{[ref("copies")]}} />
                <Output id="out" in={{ref("draw")}} />
              </Layer>
            </Repeat>
          </Composition>
        );"##
            );
            crate::format::compile(&src).comp.unwrap()
        };
        std::thread::spawn(move || {
            let steps = |comp: &crate::format::Comp, f: u64| {
                STEPS.set(0);
                comp.frame(f as f64 / 30.);
                STEPS.get()
            };
            for (rate, alike) in [("(t, i) => 30 + i", false), ("40", true)] {
                FLIGHTS.take();
                let comp = film(rate);
                let cold = steps(&comp, 89);
                FLIGHTS.take();
                for f in 0..90 {
                    steps(&comp, f);
                }
                let played = steps(&comp, 90);
                assert!(
                    played * 5 < cold,
                    "{rate}: {played} steps played, {cold} cold"
                );
                let kept = FLIGHTS.take();
                assert_eq!(kept.of.len() == 1, alike, "{rate}: {} kept", kept.of.len());
            }
        })
        .join()
        .unwrap();
    }

    /// Whatever is drawn, at whatever time, what is kept stays inside its total and is counted right; emitters drawn
    /// in turn that do not all fit leave some of them kept from one turn to the next.
    #[test]
    fn kept_flights_monkey() {
        let mut seed = 0x2433_u32;
        let mut next = |n: u32| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) % n
        };
        let of = |n: usize, at: f64| Flights {
            at,
            flights: vec![None; n],
            ..Flights::default()
        };
        let each = 10 * size_of::<Option<Flight>>();
        let held = 8 * each;
        let mut kept = Kept::default();
        for turn in 0..400 {
            let key = u64::from(next(20));
            if let Some(f) = kept.of.remove(&key) {
                kept.bytes -= f.bytes;
            }
            kept.keep(key, of(next(30) as usize, f64::from(next(5))), held);
            let sum: usize = kept.of.values().map(|f| f.bytes).sum();
            assert_eq!(kept.bytes, sum, "turn {turn}");
            assert!(sum <= held, "turn {turn}: {sum} of {held}");
        }
        let mut kept = Kept::default();
        let mut found = 0;
        for turn in 0..10 {
            for key in 0..12 {
                if let Some(f) = kept.of.remove(&key) {
                    kept.bytes -= f.bytes;
                    found += 1;
                }
                kept.keep(key, of(10, f64::from(turn) / 30.), held);
            }
        }
        assert_eq!(found, 9 * 8);
        // drawn far from there, they make room
        kept.keep(99, of(80, 5.), held);
        assert_eq!(kept.of.len(), 1);
    }
}
