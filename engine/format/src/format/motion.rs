//! Compare placements at shutter open and now. A camera with a lens needs the
//! element's depth first. Once placed, all motion is in the container's plane.
use super::{At, Cam, Kind, Node};
use crate::scene::Streak;
use kurbo::Affine;

#[derive(Debug, Clone, Copy)]
pub enum Exposure {
    Camera(Cam),
    Local { seconds: f64, previous: Affine },
}

impl Cam {
    pub(super) fn flat(self) -> Affine {
        let (s, c) = (-self.roll).to_radians().sin_cos();
        let (cs, sn) = (c * self.zoom, s * self.zoom);
        let [w, h] = self.frame;
        Affine::new([
            cs,
            sn,
            -sn,
            cs,
            w / 2.0 - (cs * self.x - sn * self.y),
            h / 2.0 - (sn * self.x + cs * self.y),
        ])
    }

    pub(super) fn exposure(self, before: Cam, seconds: f64) -> Exposure {
        if self.lens > 0. {
            Exposure::Camera(before)
        } else {
            Exposure::Local {
                seconds,
                previous: self.flat().inverse() * before.flat(),
            }
        }
    }
}

fn streak(previous: Affine) -> Option<Streak> {
    if !previous.is_finite() {
        return None;
    }
    let [a, b, c, d, x, y] = previous.as_coeffs();
    if [a - 1., b, c, d - 1.].iter().all(|v| v.abs() < 1e-12) {
        // Only the painter knows the final scale, so keep subpixel moves until then.
        return (x.hypot(y) > 1e-9).then_some(Streak::Move([-x, -y]));
    }
    Some(Streak::Previous(previous.as_coeffs()))
}

impl Node {
    fn separate_exposure(&self) -> bool {
        self.kind == Kind::Instances
            || self.bool("motionBlurOff")
            || self.children.iter().any(Self::separate_exposure)
    }

    /// Consume the shutter here, or carry it into the group for separate particle
    /// velocities and opt-outs. Never smear both a group and its copies.
    pub(super) fn motion(&self, t: &mut At) -> Option<Streak> {
        let inherited = t.exposure.take().filter(|_| !self.fixed());
        if (inherited.is_none() && self.prop("motionBlur").is_none())
            || self.bool("motionBlurOff")
            || t.fps <= 0.
            || matches!(
                self.kind,
                Kind::Camera
                    | Kind::Null
                    | Kind::Audio
                    | Kind::Grade
                    | Kind::Blur
                    | Kind::Glow
                    | Kind::Shadow
                    | Kind::Displace
            )
            || self.points().is_some()
        {
            return None;
        }
        let own = self.num("motionBlur", *t, 0.) / 360. / t.fps;
        let (seconds, previous, cam) = match inherited {
            Some(Exposure::Camera(before)) => (
                t.cam?.shutter / 360. / t.fps,
                Affine::IDENTITY,
                Some(before),
            ),
            Some(Exposure::Local { seconds, previous }) => (seconds, previous, t.cam),
            None if own > 0. => (own, Affine::IDENTITY, t.cam),
            None => return None,
        };
        if self.kind == Kind::Group && !self.placed() && t.cam.is_some() {
            // This group has no projection of its own. Each child supplies its depth.
            t.exposure = inherited.or(Some(Exposure::Local { seconds, previous }));
            return None;
        }
        let before = At {
            t: t.t - seconds,
            cam,
            ..*t
        };
        let now = crate::placed(&self.place(*t), 0., 0.);
        let mut then = previous * crate::placed(&self.place(before), 0., 0.);
        // An override changes the duration of the whole relative move. Stretching
        // just the flight would make a tracked particle streak again.
        if own > 0. && own != seconds {
            let (a, b) = (now.as_coeffs(), then.as_coeffs());
            then = Affine::new(std::array::from_fn(|i| {
                a[i] + (b[i] - a[i]) * own / seconds
            }));
        }
        let seconds = if own > 0. { own } else { seconds };
        if self.kind == Kind::Instances
            || (self.kind == Kind::Group && !self.placed())
            || (matches!(self.kind, Kind::Group | Kind::Repeat) && self.separate_exposure())
        {
            let previous = now.inverse() * then;
            if previous.is_finite() {
                t.exposure = Some(Exposure::Local { seconds, previous });
            }
            return None;
        }
        streak(then * now.inverse())
    }
}

impl Exposure {
    /// Move from today's particle position back along its final local velocity
    /// before projecting through the earlier layer and camera.
    pub(super) fn particle(self, vx: f64, vy: f64) -> Option<Streak> {
        let Self::Local { seconds, previous } = self else {
            return None;
        };
        streak(previous * Affine::translate((-vx * seconds, -vy * seconds)))
    }
}
