//! Frame time, exact: integer ticks and frame rates as fractions (docs/decisions/media.md, section 5).
//!
//! A second is [`TICKS`] ticks, 254,016,000,000 (2¹² · 3⁴ · 5⁶ · 7², Premiere's and FilmCraft's unit). It divides evenly
//! by every frame rate in use, the NTSC ones included (a frame at 24000/1001 is 10,594,584,000 ticks), by the sample
//! rates (44,100, 48,000, 96,000) and by the containers' time scales (90,000, 600, 15,360, 12,800, 1,000), so frame and
//! sample boundaries are whole numbers and comparing them needs no tolerance. An `i64` holds about 420 days.
//!
//! A frame rate is a [`Rate`], `num / den`: 29.97 is 30000/1001, never the decimal. Each frame's time is worked out
//! from its index, so nothing accumulates.

/// Ticks in a second.
pub const TICKS: i64 = 254_016_000_000;

/// A time in ticks.
pub type Tick = i64;

/// Frames per second as a fraction, reduced.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Rate {
    pub num: u32,
    pub den: u32,
}

/// The rates film, television and phones use; a decimal within 0.005 of one is taken to mean it.
const STANDARD: [Rate; 11] = [
    Rate::exact(24000, 1001),
    Rate::exact(24, 1),
    Rate::exact(25, 1),
    Rate::exact(30000, 1001),
    Rate::exact(30, 1),
    Rate::exact(48, 1),
    Rate::exact(50, 1),
    Rate::exact(60000, 1001),
    Rate::exact(60, 1),
    Rate::exact(120000, 1001),
    Rate::exact(120, 1),
];

const fn gcd(a: u64, b: u64) -> u64 {
    if b == 0 { a } else { gcd(b, a % b) }
}

impl Rate {
    const fn exact(num: u32, den: u32) -> Self {
        Self { num, den }
    }

    /// `num / den`, reduced. Panics on a zero.
    pub fn new(num: u32, den: u32) -> Self {
        assert!(num > 0 && den > 0, "a frame rate is positive");
        let g = gcd(num as u64, den as u64) as u32;
        Self {
            num: num / g,
            den: den / g,
        }
    }

    /// The rate a decimal means: a standard rate when it is within 0.005 of one (29.97 is 30000/1001, 23.976
    /// 24000/1001), else the decimal to a thousandth.
    pub fn from_f64(fps: f64) -> Self {
        Self::within(fps, 0.005)
    }

    /// The rate of footage from its mean frame duration: a standard rate within 0.5 % (a phone's time stamps rounded to
    /// whole milliseconds read as 30, not 29.94), else the rate to a thousandth.
    pub fn of_footage(fps: f64) -> Self {
        Self::within(fps, fps * 0.005)
    }

    fn within(fps: f64, tolerance: f64) -> Self {
        if let Some(r) = STANDARD
            .iter()
            .filter(|r| (r.fps() - fps).abs() <= tolerance)
            .min_by(|a, b| (a.fps() - fps).abs().total_cmp(&(b.fps() - fps).abs()))
        {
            return *r;
        }
        let milli = (fps * 1000.0).round().max(1.0) as u32;
        Self::new(milli, 1000)
    }

    pub fn fps(self) -> f64 {
        self.num as f64 / self.den as f64
    }

    /// The frame whose span holds `t`: frame `f` covers `[tick_of(f), tick_of(f + 1))`.
    pub fn frame_at(self, t: Tick) -> i64 {
        (t as i128 * self.num as i128).div_euclid(TICKS as i128 * self.den as i128) as i64
    }

    /// When frame `f` starts: the first tick at or after `f` frames.
    pub fn tick_of(self, f: i64) -> Tick {
        let n = f as i128 * TICKS as i128 * self.den as i128;
        let d = self.num as i128;
        (n.div_euclid(d) + i128::from(n.rem_euclid(d) != 0)) as Tick
    }

    /// The frame nearest `t`, halves away from zero: how ffmpeg's fps filter places a source frame on the output's
    /// grid, with no rounding error for any time a container can state.
    pub fn nearest_frame(self, t: Tick) -> i64 {
        let n = t as i128 * self.num as i128;
        let d = TICKS as i128 * self.den as i128;
        let f = (2 * n.abs() + d).div_euclid(2 * d);
        (if n < 0 { -f } else { f }) as i64
    }

    /// Whether its timecode drops frame numbers: 29.97, 59.94 and 119.88 (over 1001, a base that is a multiple of 30).
    pub fn drop_frame(self) -> bool {
        self.den == 1001 && (self.num as f64 / 1001.0).round() as u32 % 30 == 0
    }

    /// When frame `f` starts, in seconds (for what still counts in seconds: eases, keys).
    pub fn seconds(self, f: i64) -> f64 {
        f as f64 * self.den as f64 / self.num as f64
    }
}

impl std::fmt::Display for Rate {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.den == 1 {
            write!(f, "{}", self.num)
        } else {
            write!(f, "{}/{}", self.num, self.den)
        }
    }
}

/// Seconds as ticks, to the nearest tick. A time a container states (a whole number of its time scale's units) comes
/// out exact: an `f64` second is off by far less than half a tick for any clip under a few hours.
pub fn ticks(seconds: f64) -> Tick {
    (seconds * TICKS as f64).round() as Tick
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_common_rate_and_time_scale_divides_a_second() {
        for (num, den) in [
            (24000, 1001),
            (30000, 1001),
            (60000, 1001),
            (120000, 1001),
            (24, 1),
            (25, 1),
            (30, 1),
            (50, 1),
            (60, 1),
            (120, 1),
            (44100, 1),
            (48000, 1),
            (96000, 1),
            (90000, 1),
            (600, 1),
            (15360, 1),
            (12800, 1),
        ] {
            assert_eq!(
                (TICKS as i128 * den as i128) % num as i128,
                0,
                "{num}/{den}"
            );
        }
        assert_eq!(Rate::new(24000, 1001).tick_of(1), 10_594_584_000);
    }

    #[test]
    fn decimals_mean_the_standard_rates() {
        assert_eq!(Rate::from_f64(29.97), Rate::new(30000, 1001));
        assert_eq!(Rate::from_f64(23.976), Rate::new(24000, 1001));
        assert_eq!(Rate::from_f64(59.94), Rate::new(60000, 1001));
        assert_eq!(Rate::from_f64(30.0), Rate::new(30, 1));
        assert_eq!(Rate::from_f64(12.5), Rate::new(25, 2));
        assert!(Rate::from_f64(29.97).drop_frame() && Rate::from_f64(59.94).drop_frame());
        assert!(!Rate::from_f64(23.976).drop_frame() && !Rate::from_f64(30.0).drop_frame());
        // footage whose time stamps were rounded averages a hair off a standard rate
        assert_eq!(Rate::of_footage(30.04), Rate::new(30, 1));
        assert_eq!(Rate::of_footage(29.95), Rate::new(30000, 1001));
        assert_eq!(Rate::of_footage(27.0), Rate::new(27, 1));
    }

    #[test]
    fn frames_and_ticks_agree_with_no_drift() {
        let r = Rate::new(30000, 1001);
        // an hour and more of 29.97: every frame starts where its index says, and lies in itself
        for f in [0, 1, 2, 1799, 107_892, 108_000, 10_000_000] {
            let t = r.tick_of(f);
            assert_eq!(r.frame_at(t), f);
            assert_eq!(r.frame_at(t - 1), f - 1);
        }
    }

    #[test]
    fn nearest_frame_rounds_halves_away_from_zero() {
        let r = Rate::new(60, 1);
        // frame 49 of 24 fps is 2.041666… s = 122.5 frames at 60: exactly half, so 123
        assert_eq!(r.nearest_frame(Rate::new(24, 1).tick_of(49)), 123);
        assert_eq!(r.nearest_frame(Rate::new(24, 1).tick_of(48)), 120);
        assert_eq!(r.nearest_frame(-r.tick_of(1) / 2), -1);
    }
}
