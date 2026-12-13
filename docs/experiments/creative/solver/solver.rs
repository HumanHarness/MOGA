//! A recorded swipe changes the future motion of nearby particles.
//! Standalone study. All times below are local to one Solver.
use std::collections::{BTreeMap, VecDeque};

pub const HZ: i64 = 120;
const STRIDE: i64 = HZ / 2;
const CAPACITY: usize = 8;
const COUNT: usize = 24;
const UNIT: i32 = 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Swipe {
    pub centre_px: [i16; 2],
    pub impulse_px_s: [i16; 2],
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Particle {
    pub position: [i32; 2], // 1/1024 px
    pub velocity: [i32; 2], // 1/1024 px per step
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct State {
    pub step: i64,
    pub particles: [Particle; COUNT],
}

impl State {
    fn start(mut seed: u64, warmup: u32) -> Self {
        // SplitMix64 is used only at birth. No RNG cursor is needed on restore.
        let mut next = || {
            seed = seed.wrapping_add(0x9e3779b97f4a7c15);
            let z = (seed ^ (seed >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            z ^ (z >> 31)
        };
        let mut particles = [Particle::default(); COUNT];
        for p in &mut particles {
            for axis in 0..2 {
                p.position[axis] = (next() % 129) as i32 * UNIT - 64 * UNIT;
                p.velocity[axis] = (next() % 2049) as i32 - UNIT;
            }
        }
        Self {
            step: -i64::from(warmup),
            particles,
        }
    }

    fn advance(&mut self, swipe: Option<Swipe>) {
        for p in &mut self.particles {
            let impulse = swipe
                .filter(|s| {
                    let [dx, dy] = std::array::from_fn(|i| {
                        i128::from(p.position[i]) - i128::from(s.centre_px[i]) * i128::from(UNIT)
                    });
                    dx * dx + dy * dy <= i128::from(96 * UNIT).pow(2)
                })
                .map_or([0, 0], |s| s.impulse_px_s);
            for (axis, kick) in impulse.into_iter().enumerate() {
                let v = p.velocity[axis] * 127 / 128 + i32::from(kick) * UNIT / HZ as i32;
                p.velocity[axis] = v.clamp(-16 * UNIT, 16 * UNIT);
                p.position[axis] = p.position[axis].saturating_add(p.velocity[axis]);
            }
        }
        self.step += 1;
    }
}

pub struct Solver {
    origin: State,
    inputs: BTreeMap<i64, Swipe>,
    saved: VecDeque<State>,
    cursor: State,
}

impl Solver {
    pub fn new(seed: u64, warmup_steps: u32) -> Self {
        let origin = State::start(seed, warmup_steps);
        Self {
            origin,
            inputs: BTreeMap::new(),
            saved: VecDeque::new(),
            cursor: origin,
        }
    }

    /// The impulse at s affects the transition s -> s+1. None erases it.
    pub fn edit(&mut self, step: u32, swipe: Option<Swipe>) {
        let s = i64::from(step);
        if self.inputs.get(&s).copied() == swipe {
            return;
        }
        if let Some(value) = swipe {
            self.inputs.insert(s, value);
        } else {
            self.inputs.remove(&s);
        }
        self.saved.retain(|state| state.step <= s);
        if self.cursor.step > s {
            self.cursor = self.origin;
        }
    }

    /// Return the latest completed step and the number of transitions replayed.
    pub fn frame(&mut self, frame: u32, num: u32, den: u32) -> Option<(State, i64)> {
        if num == 0 || den == 0 {
            return None;
        }
        let target = u128::from(frame) * u128::from(den) * HZ as u128 / u128::from(num);
        Some(self.seek(u32::try_from(target).ok()?))
    }

    pub fn seek(&mut self, step: u32) -> (State, i64) {
        let target = i64::from(step);
        let mut state = self
            .saved
            .iter()
            .chain([&self.cursor])
            .filter(|s| s.step <= target)
            .max_by_key(|s| s.step)
            .copied()
            .unwrap_or(self.origin);
        let replayed = target - state.step;
        while state.step < target {
            state.advance(self.inputs.get(&state.step).copied());
            if state.step >= 0 && state.step % STRIDE == 0 {
                if self.saved.len() == CAPACITY {
                    self.saved.pop_front();
                }
                self.saved.push_back(state);
            }
        }
        self.cursor = state;
        (state, replayed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SWIPE: Swipe = Swipe {
        centre_px: [0, 0],
        impulse_px_s: [240, -120],
    };

    fn fixture() -> Solver {
        let mut solver = Solver::new(42, 15);
        for step in [0, 59, 60, 237, 790] {
            solver.edit(step, Some(SWIPE));
        }
        solver
    }

    // Forward-only reference with no checkpoint lookup, eviction or seek logic.
    fn reference(s: &Solver, end: i64) -> Vec<State> {
        let mut state = s.origin;
        let mut expected = vec![];
        loop {
            if state.step >= 0 {
                expected.push(state);
            }
            if state.step == end {
                return expected;
            }
            state.advance(s.inputs.get(&state.step).copied());
        }
    }

    #[test]
    fn impulse_at_radius_and_extreme_distances() {
        let mut state = State {
            step: 0,
            particles: [Particle::default(); COUNT],
        };
        state.particles[0].position = [96 * UNIT, 0];
        state.particles[1].position = [96 * UNIT + 1, 0];
        state.particles[2].position = [i32::MIN; 2];
        state.advance(Some(SWIPE));
        assert_eq!(state.particles[0].position, [98 * UNIT, -UNIT]);
        assert_eq!(state.particles[1].velocity, [0, 0]);
        assert_eq!(state.particles[2].velocity, [0, 0]);
    }

    #[test]
    fn seek_orders_match_every_particle_and_velocity() {
        let mut s = fixture();
        let expected = reference(&s, 1008);
        for n in (0..1009)
            .chain((0..1009).rev())
            .chain((0..1009).map(|i| i * 619 % 1009))
        {
            assert_eq!(s.seek(n).0, expected[n as usize]);
            assert!(s.saved.len() <= CAPACITY);
            assert_eq!(s.seek(n), (expected[n as usize], 0));
        }
        for n in [0, 1, 59, 60, 61, 1008] {
            assert_eq!(fixture().seek(n).0, expected[n as usize]);
        }
    }

    #[test]
    fn equal_times_and_fractional_boundaries() {
        let mut s = fixture();
        let expected = reference(&s, 1201);
        for (f, num, den, step) in [
            (24, 24, 1, 120),
            (25, 25, 1, 120),
            (30, 30, 1, 120),
            (60, 60, 1, 120),
            (1, 25, 1, 4),
            (1, 24000, 1001, 5),
            (299, 30000, 1001, 1197),
            (300, 30000, 1001, 1201),
            (600, 60000, 1001, 1201),
        ] {
            assert_eq!(s.frame(f, num, den).unwrap().0, expected[step]);
        }
        assert!(s.frame(0, 0, 1).is_none());
        assert!(s.frame(0, 1, 0).is_none());
        assert!(s.frame(u32::MAX, 1, u32::MAX).is_none());
    }

    #[test]
    fn seed_warmup_and_history_are_observable() {
        let mut s = Solver::new(0, 15);
        let (initial, count) = s.seek(0);
        assert_eq!(count, 15);
        assert_eq!(initial.particles, Solver::new(0, 0).seek(15).0.particles);
        assert_ne!(initial, Solver::new(1, 15).seek(0).0);
        let mut changed = Solver::new(0, 15);
        changed.edit(0, Some(SWIPE));
        assert_eq!(changed.seek(0).0, initial);
        assert_ne!(changed.seek(120).0, s.seek(120).0);
        let mut distant = Solver::new(0, 15);
        distant.edit(
            0,
            Some(Swipe {
                centre_px: [30000, 30000],
                ..SWIPE
            }),
        );
        assert_eq!(distant.seek(120).0, s.seek(120).0);
    }

    #[test]
    fn replacement_move_and_deletion_reuse_only_valid_prefix() {
        let mut s = Solver::new(42, 0);
        s.edit(120, Some(SWIPE));
        let before = s.seek(300).0;
        s.edit(120, Some(SWIPE));
        assert_eq!(s.seek(300), (before, 0));
        s.edit(
            120,
            Some(Swipe {
                impulse_px_s: [-120, 0],
                ..SWIPE
            }),
        );
        assert_eq!(
            s.saved.iter().map(|s| s.step).collect::<Vec<_>>(),
            [60, 120]
        );
        let (after, count) = s.seek(300);
        assert_ne!(before, after);
        assert_eq!(after, reference(&s, 300)[300]);
        assert_eq!(count, 180);
        s.edit(120, None);
        s.edit(119, Some(SWIPE));
        assert_eq!(s.seek(300), (reference(&s, 300)[300], 240));
        s.edit(119, None);
        assert_eq!(s.seek(300).0, Solver::new(42, 0).seek(300).0);
    }

    #[test]
    fn late_cold_seek_nearby_replay_and_eviction() {
        let mut s = fixture();
        let late = 120 * 600;
        let (cold, replayed) = s.seek(late);
        assert_eq!(replayed, i64::from(late) + 15);
        assert_eq!(s.saved.len(), CAPACITY);
        assert_eq!(s.seek(late - 1).1, STRIDE - 1);
        assert_eq!(s.seek(late), (cold, 0));
        assert_eq!(s.seek(1), (fixture().seek(1).0, 16));
        s.edit(
            late - 1,
            Some(Swipe {
                centre_px: cold.particles[0].position.map(|v| (v / UNIT) as i16),
                ..SWIPE
            }),
        );
        assert_eq!(s.seek(late), (reference_late(&s, late), STRIDE));
        assert_ne!(s.seek(late).0, cold);
    }

    fn reference_late(s: &Solver, end: u32) -> State {
        let mut state = s.origin;
        while state.step < i64::from(end) {
            state.advance(s.inputs.get(&state.step).copied());
        }
        state
    }
}
