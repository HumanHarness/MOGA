//! A film's loudness, measured and brought to a target (docs/decisions/media.md#loudness).
//!
//! [`measure`] reads a mix (stereo at [`RATE`], interleaved, as [`crate::mix::mix`] gives it) as ITU-R BS.1770-5 and
//! EBU R 128 measure it: K-weighted, in 400 ms blocks overlapping by 75 %, gated at −70 LUFS and then 10 LU under the
//! level of the blocks left (integrated loudness, `I`); the loudness range over 3 s windows gated at −70 LUFS and 20 LU
//! under, from their 10th to their 95th percentile (EBU Tech 3342, `LRA`); the true peak from the signal 4× oversampled
//! (BS.1770 annex 2); and the loudest momentary (400 ms) and short-term (3 s) loudness, read every 100 ms. The measuring
//! is `ebur128`'s, a Rust port of libebur128 (MIT), so the web build measures the same.
//!
//! [`normalize`] raises or lowers the whole mix by one gain, so its integrated loudness lands on the target, at most
//! `max_gain` dB up, and then holds its true peak under the ceiling with a look-ahead limiter ([`limit`]): the gain
//! needed at each sample is worked out from the signal 4× oversampled, its minimum taken over the look-ahead and
//! averaged over the same span, so the gain is already down when the peak arrives and never clips; it recovers over
//! the release. One gain for the whole film keeps its dynamics as they were mixed; the limiter touches only the peaks
//! the gain pushed over. What loudness the limiter takes off is given back as more gain, the limiter run again, up to
//! [`PASSES`] times, so a mix limited hard still lands on its target. A mix with nothing above the absolute gate is silent and is left as it is.

use crate::mix::{CHANNELS, RATE};
use ebur128::{EbuR128, Mode};
use serde::{Deserialize, Serialize};

/// What [`measure`] found: loudness in LUFS, its range in LU, the true peak in dBTP. A silent mix measures `None`
/// (minus infinity) for every loudness.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Measure {
    /// integrated loudness (`I`)
    pub integrated: Option<f64>,
    /// loudness range (`LRA`)
    pub range: f64,
    /// the higher channel's true peak
    pub true_peak: Option<f64>,
    /// the loudest 400 ms
    pub max_momentary: Option<f64>,
    /// the loudest 3 s
    pub max_short_term: Option<f64>,
    /// nothing above the absolute gate
    pub silent: bool,
}

/// Seconds read between two readings of the momentary and short-term loudness.
const STEP: f64 = 0.1;

fn db(v: f64) -> Option<f64> {
    v.is_finite().then_some(v)
}

/// The loudness of `pcm`: stereo at [`RATE`], interleaved.
pub fn measure(pcm: &[f32]) -> Measure {
    let mut m = EbuR128::new(CHANNELS as u32, RATE, Mode::I | Mode::LRA | Mode::TRUE_PEAK)
        .expect("stereo at 48 kHz");
    let step = (STEP * RATE as f64) as usize * CHANNELS;
    let (mut momentary, mut short) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    let mut read = 0usize;
    for chunk in pcm.chunks(step) {
        m.add_frames_f32(chunk).expect("whole frames");
        read += chunk.len() / CHANNELS;
        // a window is read only once it is whole: the first 400 ms (3 s) give no momentary (short-term) reading
        if read >= (0.4 * RATE as f64) as usize {
            momentary = momentary.max(m.loudness_momentary().unwrap_or(f64::NEG_INFINITY));
        }
        if read >= 3 * RATE as usize {
            short = short.max(m.loudness_shortterm().unwrap_or(f64::NEG_INFINITY));
        }
    }
    // a film shorter than 3 s has one short-term window: all of it
    if !short.is_finite() && read > 0 {
        short = m
            .loudness_window((read as f64 / RATE as f64 * 1000.0) as u32)
            .unwrap_or(f64::NEG_INFINITY);
    }
    let integrated = m.loudness_global().ok().and_then(db);
    let peak = (0..CHANNELS as u32)
        .map(|c| m.true_peak(c).unwrap_or(0.0))
        .fold(0.0, f64::max);
    Measure {
        integrated,
        range: m
            .loudness_range()
            .ok()
            .filter(|v| v.is_finite())
            .unwrap_or(0.0),
        true_peak: db(20.0 * peak.log10()),
        max_momentary: db(momentary),
        max_short_term: db(short),
        silent: integrated.is_none(),
    }
}

/// How [`normalize`] brings a mix to a target.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Target {
    /// integrated loudness, LUFS
    pub integrated: f64,
    /// the true peak's ceiling, dBTP
    pub true_peak: f64,
    /// the most the mix is raised, dB
    pub max_gain: f64,
    /// the limiter's look-ahead, ms (1.5 to 5)
    pub lookahead: f64,
    /// the limiter's release, ms (50 to 150)
    pub release: f64,
}

impl Default for Target {
    fn default() -> Target {
        Target {
            integrated: -14.0,
            true_peak: -1.0,
            max_gain: 20.0,
            lookahead: 3.0,
            release: 100.0,
        }
    }
}

/// What [`normalize`] did.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Normalized {
    /// the mix as it came
    pub before: Measure,
    /// the mix as it leaves
    pub after: Measure,
    /// the gain the whole mix was given, dB
    pub gain: f64,
    /// the gain stopped at `max_gain` short of the target
    pub capped: bool,
    /// the deepest the limiter went, dB (0 when it never acted)
    pub limited: f64,
}

/// `pcm` (stereo at [`RATE`], interleaved) brought to `target` in place.
pub fn normalize(pcm: &mut [f32], target: &Target) -> Normalized {
    let before = measure(pcm);
    let Some(i) = before.integrated else {
        return Normalized {
            after: before.clone(),
            before,
            ..Normalized::default()
        };
    };
    let want = target.integrated - i;
    let mut gain = want.min(target.max_gain);
    let source = pcm.to_vec();
    let mut tries = 0;
    loop {
        let g = 10f64.powf(gain / 20.0) as f32;
        for (s, &v) in pcm.iter_mut().zip(&source) {
            *s = v * g;
        }
        let limited = limit(pcm, target.true_peak, target.lookahead, target.release);
        let after = measure(pcm);
        // the limiter takes loudness off the peaks it holds down: that much more gain, and the limiter again, until the
        // mix lands within a tenth of an LU of the target (or the gain reaches its cap)
        let short = after.integrated.map_or(0.0, |v| target.integrated - v);
        tries += 1;
        if limited == 0.0 || short.abs() < 0.1 || gain >= target.max_gain || tries == PASSES {
            return Normalized {
                after,
                before,
                gain,
                capped: want > target.max_gain,
                limited,
            };
        }
        gain = (gain + short).min(target.max_gain);
    }
}

/// The most times [`normalize`] limits a mix to land it on its target.
const PASSES: usize = 4;

/// Oversampling of the limiter's peak detector, as BS.1770's true peak.
const OVER: usize = 4;
/// Taps of each of the interpolator's [`OVER`] phases.
const TAPS: usize = 16;

/// The interpolator's phases: a Kaiser-windowed sinc cut at the input's Nyquist frequency, phase `p` giving the point
/// `p / OVER` of a sample past the middle of its taps.
fn phases() -> [[f32; TAPS]; OVER] {
    let beta = 8.0f64;
    let bessel = |x: f64| {
        // the zeroth modified Bessel function of the first kind, by its series
        let (mut sum, mut term) = (1.0, 1.0);
        for k in 1..32 {
            term *= (x / 2.0 / k as f64).powi(2);
            sum += term;
        }
        sum
    };
    let n = (TAPS * OVER) as f64;
    let mut out = [[0f32; TAPS]; OVER];
    for (p, phase) in out.iter_mut().enumerate() {
        let mut sum = 0.0;
        for (k, c) in phase.iter_mut().enumerate() {
            // the tap's place, in input samples, from the point interpolated
            let x = k as f64 - (TAPS as f64 / 2.0 - 1.0) - p as f64 / OVER as f64;
            let sinc = if x == 0.0 {
                1.0
            } else {
                (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x)
            };
            let r = (x * OVER as f64 + n / 2.0) / n * 2.0 - 1.0;
            let w = bessel(beta * (1.0 - r * r).max(0.0).sqrt()) / bessel(beta);
            *c = (sinc * w) as f32;
            sum += sinc * w;
        }
        // each phase passes a still signal at its level
        for c in phase.iter_mut() {
            *c /= sum as f32;
        }
    }
    out
}

/// Each frame's peak, the louder channel's, between it and the frame before as the signal 4× oversampled shows it.
fn peaks(pcm: &[f32]) -> Vec<f32> {
    let frames = pcm.len() / CHANNELS;
    let phases = phases();
    let at = |i: isize, c: usize| {
        if i < 0 || i as usize >= frames {
            0.0
        } else {
            pcm[i as usize * CHANNELS + c]
        }
    };
    let mut out = vec![0f32; frames];
    let half = TAPS as isize / 2 - 1;
    for (n, peak) in out.iter_mut().enumerate() {
        let mut m = 0f32;
        for c in 0..CHANNELS {
            m = m.max(at(n as isize, c).abs());
            // the points between frame n − 1 and n
            for phase in &phases[1..] {
                let mut v = 0f32;
                for (k, w) in phase.iter().enumerate() {
                    v += w * at(n as isize - 1 - half + k as isize, c);
                }
                m = m.max(v.abs());
            }
        }
        *peak = m;
    }
    out
}

/// Holds the true peak of `pcm` (stereo at [`RATE`], interleaved) under `ceiling` dBTP, in place, by a gain that comes
/// down over `lookahead` ms before a peak and recovers over `release` ms after it, the same on both channels. Answers
/// the deepest it went, in dB (0 when nothing reached the ceiling).
pub fn limit(pcm: &mut [f32], ceiling: f64, lookahead: f64, release: f64) -> f64 {
    let frames = pcm.len() / CHANNELS;
    // the interpolator's ripple and the gain moving under it: aim a tenth of a dB under the ceiling
    let top = 10f64.powf((ceiling - 0.1) / 20.0) as f32;
    let found = peaks(pcm);
    // a frame's peaks are the points on either side of it, which its gain scales with its neighbours'
    let need: Vec<f32> = (0..frames)
        .map(|n| {
            let p = found[n].max(found.get(n + 1).copied().unwrap_or(0.0));
            if p > top { top / p } else { 1.0 }
        })
        .collect();
    if need.iter().all(|&g| g >= 1.0) {
        return 0.0;
    }
    let ahead = ((lookahead / 1000.0 * RATE as f64).round() as usize).max(1);
    // the least gain needed over the frames [n − ahead, n]
    let mut least = vec![1f32; frames];
    let mut window: std::collections::VecDeque<usize> = std::collections::VecDeque::new();
    for n in 0..frames {
        while window.back().is_some_and(|&k| need[k] >= need[n]) {
            window.pop_back();
        }
        window.push_back(n);
        if window[0] + ahead < n {
            window.pop_front();
        }
        least[n] = need[window[0]];
    }
    // averaged over [n, n + ahead]: every one of those windows holds frame n, so the gain at n is never above its need,
    // and it moves down in a straight line over the look-ahead rather than at once
    let mut gain = vec![1f32; frames];
    let span = ahead + 1;
    let mut sum: f64 = (0..span)
        .map(|k| if k < frames { least[k] as f64 } else { 1.0 })
        .sum();
    for n in 0..frames {
        gain[n] = (sum / span as f64) as f32;
        sum -= least[n] as f64;
        sum += if n + span < frames {
            least[n + span] as f64
        } else {
            1.0
        };
    }
    // recovering: up no faster than the release, down at once (still never above the need)
    let k = (-1.0 / (release / 1000.0 * RATE as f64)).exp() as f32;
    let mut g = 1f32;
    let mut deepest = 1f32;
    for n in 0..frames {
        let want = gain[n].min(need[n]);
        g = if want < g {
            want
        } else {
            want + (g - want) * k
        };
        deepest = deepest.min(g);
        for c in 0..CHANNELS {
            pcm[n * CHANNELS + c] *= g;
        }
    }
    20.0 * (deepest as f64).log10()
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: f64 = RATE as f64;

    /// A sine of `hz` at `peak` (full scale 1), `secs` long, on both channels or the left alone.
    fn sine(hz: f64, peak: f64, secs: f64, both: bool) -> Vec<f32> {
        let n = (secs * R) as usize;
        let mut out = Vec::with_capacity(n * 2);
        for i in 0..n {
            let v = (peak * (2.0 * std::f64::consts::PI * hz * i as f64 / R).sin()) as f32;
            out.push(v);
            out.push(if both { v } else { 0.0 });
        }
        out
    }

    fn dbfs(db: f64) -> f64 {
        10f64.powf(db / 20.0)
    }

    /// Pink noise (Paul Kellett's filter over a fixed white noise), at roughly `level`.
    fn pink(secs: f64, level: f64) -> Vec<f32> {
        let n = (secs * R) as usize;
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let mut b = [0f64; 7];
        let mut out = Vec::with_capacity(n * 2);
        for _ in 0..n {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            let w = (seed >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0;
            b[0] = 0.99886 * b[0] + w * 0.0555179;
            b[1] = 0.99332 * b[1] + w * 0.0750759;
            b[2] = 0.96900 * b[2] + w * 0.1538520;
            b[3] = 0.86650 * b[3] + w * 0.3104856;
            b[4] = 0.55000 * b[4] + w * 0.5329522;
            b[5] = -0.7616 * b[5] - w * 0.0168980;
            let v = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362) * 0.11 * level;
            b[6] = w * 0.115926;
            out.push(v as f32);
            out.push(v as f32);
        }
        out
    }

    #[test]
    fn a_sine_at_1khz_measures_as_ebu_tech_3341_says() {
        // EBU Tech 3341 case 1 and 2: a 1 kHz stereo sine at −23 (−33) dBFS measures −23 (−33) LUFS, ±0.1
        for level in [-23.0, -33.0] {
            let m = measure(&sine(1000.0, dbfs(level), 20.0, true));
            assert!(
                (m.integrated.unwrap() - level).abs() < 0.1,
                "{level}: {m:?}"
            );
            assert!(m.range < 0.1, "{m:?}");
            assert!((m.max_momentary.unwrap() - level).abs() < 0.1);
            assert!((m.max_short_term.unwrap() - level).abs() < 0.1);
            assert!(!m.silent);
        }
    }

    #[test]
    fn one_channel_measures_3_lu_under_two() {
        let two = measure(&sine(1000.0, dbfs(-20.0), 10.0, true))
            .integrated
            .unwrap();
        let one = measure(&sine(1000.0, dbfs(-20.0), 10.0, false))
            .integrated
            .unwrap();
        assert!((two - one - 3.01).abs() < 0.05, "{two} {one}");
    }

    #[test]
    fn quiet_stretches_are_gated_out() {
        // 10 s at −23 then 10 s at −80 (under the absolute gate): the quiet half does not count
        let mut pcm = sine(1000.0, dbfs(-23.0), 10.0, true);
        pcm.extend(sine(1000.0, dbfs(-80.0), 10.0, true));
        assert!((measure(&pcm).integrated.unwrap() + 23.0).abs() < 0.1);
        // 10 s at −23 then 10 s at −40 (more than 10 LU under it): the relative gate drops the quiet half too
        let mut pcm = sine(1000.0, dbfs(-23.0), 10.0, true);
        pcm.extend(sine(1000.0, dbfs(-40.0), 10.0, true));
        assert!((measure(&pcm).integrated.unwrap() + 23.0).abs() < 0.2);
    }

    #[test]
    fn loudness_range_follows_ebu_tech_3342() {
        // Tech 3342 case 1: 20 s at −20 dBFS then 20 s at −30, a 1 kHz stereo sine: LRA 10 LU ±1
        let mut pcm = sine(1000.0, dbfs(-20.0), 20.0, true);
        pcm.extend(sine(1000.0, dbfs(-30.0), 20.0, true));
        let m = measure(&pcm);
        assert!((m.range - 10.0).abs() < 1.0, "{m:?}");
    }

    #[test]
    fn the_true_peak_is_found_between_samples() {
        // a quarter of the rate, sampled at 45°: every sample is 0.707 of its true peak (−3 dB under it)
        let n = 48_000;
        let mut pcm = Vec::with_capacity(n * 2);
        for i in 0..n {
            let v = (0.5
                * (std::f64::consts::FRAC_PI_2 * i as f64 + std::f64::consts::FRAC_PI_4).sin())
                as f32;
            pcm.extend([v, v]);
        }
        let tp = measure(&pcm).true_peak.unwrap();
        assert!((tp - 20.0 * 0.5f64.log10()).abs() < 0.3, "{tp}");
    }

    #[test]
    fn silence_is_silent() {
        let m = measure(&vec![0f32; 48_000 * 2 * 5]);
        assert!(m.silent && m.integrated.is_none() && m.true_peak.is_none());
        let mut pcm = vec![0f32; 48_000 * 2];
        let n = normalize(&mut pcm, &Target::default());
        assert!(n.before.silent && n.gain == 0.0 && pcm.iter().all(|&s| s == 0.0));
    }

    #[test]
    fn pink_noise_is_brought_to_the_target_under_its_ceiling() {
        let mut pcm = pink(30.0, 1.0);
        let at = measure(&pcm).integrated.unwrap();
        let k = dbfs(-30.0 - at) as f32;
        pcm.iter_mut().for_each(|s| *s *= k);
        assert!((measure(&pcm).integrated.unwrap() + 30.0).abs() < 0.05);
        let n = normalize(
            &mut pcm,
            &Target {
                integrated: -14.0,
                true_peak: -1.0,
                ..Target::default()
            },
        );
        assert!((n.gain - 16.0).abs() < 0.05, "{n:?}");
        assert!(n.after.true_peak.unwrap() <= -1.0, "{n:?}");
        assert!((n.after.integrated.unwrap() + 14.0).abs() < 0.5, "{n:?}");
        // at −8 LUFS its peaks pass the ceiling: the limiter takes them down and the loudness stays within 0.5 LU
        let n = normalize(
            &mut pcm,
            &Target {
                integrated: -8.0,
                true_peak: -1.0,
                ..Target::default()
            },
        );
        assert!(n.limited < -0.5, "{n:?}");
        assert!(n.after.true_peak.unwrap() <= -1.0, "{n:?}");
        assert!((n.after.integrated.unwrap() + 8.0).abs() < 0.5, "{n:?}");
    }

    #[test]
    fn the_limiter_holds_a_loud_sine_under_its_ceiling() {
        let mut pcm = sine(997.0, 1.0, 5.0, true);
        let deepest = limit(&mut pcm, -1.0, 3.0, 100.0);
        assert!((deepest + 1.0).abs() < 0.3, "{deepest}");
        assert!(measure(&pcm).true_peak.unwrap() <= -1.0);
        // nothing near the ceiling: untouched, sample for sample
        let quiet = sine(997.0, 0.25, 2.0, true);
        let mut same = quiet.clone();
        assert_eq!(limit(&mut same, -1.0, 3.0, 100.0), 0.0);
        assert_eq!(same, quiet);
    }

    #[test]
    fn the_gain_stops_at_its_cap() {
        let mut pcm = sine(1000.0, dbfs(-50.0), 10.0, true);
        let n = normalize(
            &mut pcm,
            &Target {
                integrated: -14.0,
                max_gain: 20.0,
                ..Target::default()
            },
        );
        assert!(n.capped && n.gain == 20.0);
        assert!((n.after.integrated.unwrap() + 30.0).abs() < 0.1, "{n:?}");
    }

    #[test]
    fn a_loud_mix_is_brought_down() {
        let mut pcm = sine(1000.0, dbfs(-6.0), 10.0, true);
        let n = normalize(
            &mut pcm,
            &Target {
                integrated: -23.0,
                ..Target::default()
            },
        );
        assert!((n.gain + 17.0).abs() < 0.1 && n.limited == 0.0 && !n.capped);
        assert!((n.after.integrated.unwrap() + 23.0).abs() < 0.1);
    }
}
