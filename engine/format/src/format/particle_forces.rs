//! A draw belongs to a birth, and a force to the trajectory from that birth.
use super::{At, Func, Node, Param, Particle, Value, call, key_name, mix64, number, unparen, wind};
use kurbo::Vec2;
use oxc_ast::ast::{Expression, ObjectPropertyKind};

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
    turbulence: f64,
    gravity: f64,
    drag: f64,
}

impl Forces {
    pub fn new(solver: &Node, t: At, gravity: f64, drag: f64) -> Option<Self> {
        let target = match solver.prop("attractor") {
            Some(Param::Fixed(Value::Attractor { x, y, strength })) if *strength != 0. => {
                Some((Vec2::new(*x, *y), *strength))
            }
            _ => None,
        };
        let turbulence = solver.num("turbulence", t, 0.).max(0.);
        (target.is_some() || turbulence > 0.).then_some(Self {
            target,
            turbulence,
            gravity,
            drag,
        })
    }

    /// Integrate just the extra displacement and velocity. The analytical trajectory and
    /// the shared wind have already been applied at the playhead.
    pub fn apply(
        &self,
        p: &mut Particle,
        launch: Vec2,
        seed: u64,
        births: &super::particle_limit::Births,
        wind: &wind::History,
    ) {
        let (gravity, drag) = (self.gravity, self.drag);
        let birth = births.born(p.index);
        let noise_seed = |slot| draw(seed, p.index, slot) * 4_294_967_296.;
        let seeds = [noise_seed(5), noise_seed(6)];
        let acceleration = |age: f64, extra: Vec2| {
            let mut a = Vec2::ZERO;
            if self.turbulence > 0. {
                let noise = |s| call(Func::Noise, &[age, s]) * self.turbulence;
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
        const MAX_STEPS: usize = 1200;
        let hz = wind::HZ as f64;
        let stride = (p.life * hz / MAX_STEPS as f64).ceil().max(1.);
        let (mut offset, mut velocity) = (Vec2::ZERO, Vec2::ZERO);
        for step in 0..MAX_STEPS {
            let age = step as f64 * stride / hz;
            if age >= p.age {
                break;
            }
            let h = (p.age - age).min(stride / hz);
            let half = wind::Motion::over(drag, h / 2.);
            let mid = offset + velocity * half.carry + acceleration(age, offset) * half.fall;
            let a = acceleration(age + h / 2., mid);
            let full = wind::Motion::over(drag, h);
            offset += velocity * full.carry + a * full.fall;
            velocity = velocity * full.decay + a * full.carry;
        }
        p.x += offset.x;
        p.y += offset.y;
        p.vx += velocity.x;
        p.vy += velocity.y;
    }
}
