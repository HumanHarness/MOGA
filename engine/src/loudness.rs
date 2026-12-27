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
use std::collections::VecDeque;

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

/// Samples between two readings.
const STEP_SAMPLES: usize = (STEP * RATE as f64) as usize * CHANNELS;

/// A mix's loudness read as the mix comes, a stretch at a time of any length. It keeps the last 3 s and one level for
/// every 100 ms (8 bytes), which is what gating reads at the end.
pub struct Meter {
    read: EbuR128,
    /// samples short of a whole step, kept so that the steps are the same however the mix is cut
    part: Vec<f32>,
    frames: usize,
    momentary: f64,
    short: f64,
}

impl Default for Meter {
    fn default() -> Self {
        Self {
            read: EbuR128::new(CHANNELS as u32, RATE, Mode::I | Mode::LRA | Mode::TRUE_PEAK)
                .expect("stereo at 48 kHz"),
            part: Vec::with_capacity(STEP_SAMPLES),
            frames: 0,
            momentary: f64::NEG_INFINITY,
            short: f64::NEG_INFINITY,
        }
    }
}

impl Meter {
    /// Takes the mix's next samples (whole frames).
    pub fn push(&mut self, mut pcm: &[f32]) {
        if !self.part.is_empty() {
            let (fill, rest) = pcm.split_at(pcm.len().min(STEP_SAMPLES - self.part.len()));
            self.part.extend_from_slice(fill);
            pcm = rest;
            if self.part.len() < STEP_SAMPLES {
                return;
            }
            let part = std::mem::take(&mut self.part);
            self.step(&part);
            self.part = part;
            self.part.clear();
        }
        let (steps, rest) = pcm.as_chunks::<STEP_SAMPLES>();
        steps.iter().for_each(|step| self.step(step));
        self.part.extend_from_slice(rest);
    }

    fn step(&mut self, pcm: &[f32]) {
        self.read.add_frames_f32(pcm).expect("whole frames");
        self.frames += pcm.len() / CHANNELS;
        // a window is read only once it is whole: the first 400 ms (3 s) give no momentary (short-term) reading
        if self.frames >= (0.4 * RATE as f64) as usize {
            let now = self.read.loudness_momentary();
            self.momentary = self.momentary.max(now.unwrap_or(f64::NEG_INFINITY));
        }
        if self.frames >= 3 * RATE as usize {
            let now = self.read.loudness_shortterm();
            self.short = self.short.max(now.unwrap_or(f64::NEG_INFINITY));
        }
    }

    /// The loudness of all it took.
    pub fn finish(mut self) -> Measure {
        let part = std::mem::take(&mut self.part);
        if !part.is_empty() {
            self.step(&part);
        }
        let (m, mut short) = (self.read, self.short);
        // a film shorter than 3 s has one short-term window: all of it
        if !short.is_finite() && self.frames > 0 {
            short = m
                .loudness_window((self.frames as f64 / RATE as f64 * 1000.0) as u32)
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
            max_momentary: db(self.momentary),
            max_short_term: db(short),
            silent: integrated.is_none(),
        }
    }
}

/// The loudness of `pcm`: stereo at [`RATE`], interleaved.
pub fn measure(pcm: &[f32]) -> Measure {
    let mut m = Meter::default();
    m.push(pcm);
    m.finish()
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

/// A mix [`normalize`] can read again from its start.
pub trait Replay {
    /// Gives `each` the whole mix, a stretch at a time.
    fn play(&mut self, each: &mut dyn FnMut(&[f32]) -> Result<(), String>) -> Result<(), String>;
}

/// Where [`normalize`] writes a mix: its next samples, and whether they are the first of a pass.
pub type Written<'a> = dyn FnMut(bool, &[f32]) -> Result<(), String> + 'a;

/// `mix`, which measures `before`, brought to `target`. It is written to `out` once for each pass, whose first call
/// has true: what was written before that is written over.
pub fn normalize(
    mix: &mut dyn Replay,
    before: Measure,
    target: &Target,
    out: &mut Written<'_>,
) -> Result<Normalized, String> {
    let Some(i) = before.integrated else {
        out(true, &[])?;
        mix.play(&mut |pcm| out(false, pcm))?;
        return Ok(Normalized {
            after: before.clone(),
            before,
            ..Normalized::default()
        });
    };
    let want = target.integrated - i;
    let mut gain = want.min(target.max_gain);
    let mut tries = 0;
    loop {
        let limiter = Limiter::new(target.true_peak, target.lookahead, target.release);
        let mut mastering = Mastering::new(Some(gain), Some(limiter));
        let mut meter = Meter::default();
        let mut pcm = Vec::new();
        out(true, &[])?;
        mix.play(&mut |raw| {
            pcm.clear();
            mastering.push(raw, &mut pcm);
            meter.push(&pcm);
            out(false, &pcm)
        })?;
        pcm.clear();
        let limited = mastering.finish(&mut pcm);
        meter.push(&pcm);
        out(false, &pcm)?;
        let after = meter.finish();
        // the limiter takes loudness off the peaks it holds down: that much more gain, and the limiter again, until the
        // mix lands within a tenth of an LU of the target (or the gain reaches its cap)
        let short = after.integrated.map_or(0.0, |v| target.integrated - v);
        tries += 1;
        if limited == 0.0 || short.abs() < 0.1 || gain >= target.max_gain || tries == PASSES {
            return Ok(Normalized {
                after,
                before,
                gain,
                capped: want > target.max_gain,
                limited,
            });
        }
        gain = (gain + short).min(target.max_gain);
    }
}

/// The most times [`normalize`] limits a mix to land it on its target.
const PASSES: usize = 4;

/// A gain and then a limiter put on a mix as it comes, a stretch at a time of any length: as many samples come out as
/// went in, the last of them with [`Mastering::finish`].
pub struct Mastering {
    gain: f32,
    limiter: Option<Limiter>,
    /// frames the limiter still answers with silence
    early: usize,
}

impl Mastering {
    /// `gain` in dB.
    fn new(gain: Option<f64>, limiter: Option<Limiter>) -> Self {
        Self {
            gain: gain.map_or(1.0, |g| 10f64.powf(g / 20.0) as f32),
            early: limiter.as_ref().map_or(0, Limiter::delay),
            limiter,
        }
    }

    /// A composition's master: its gain, then its limiter when it has a ceiling. One with neither leaves every sample
    /// as it was.
    pub fn of(m: &crate::sounds::Master) -> Self {
        let limiter = m.true_peak.map(|c| Limiter::new(c, LOOKAHEAD, RELEASE));
        Self::new(m.gain, limiter)
    }

    /// Takes the mix's next samples (whole frames), and puts what is ready at the end of `out`.
    pub fn push(&mut self, pcm: &[f32], out: &mut Vec<f32>) {
        let gain = self.gain;
        let Some(l) = &mut self.limiter else {
            out.extend(pcm.iter().map(|v| v * gain));
            return;
        };
        for x in pcm.as_chunks::<CHANNELS>().0 {
            let y = l.frame(x.map(|v| v * gain));
            if self.early > 0 {
                self.early -= 1;
            } else {
                out.extend(y);
            }
        }
    }

    /// Puts what is still held at the end of `out`. Answers the deepest the limiter went, in dB (0 when it never acted
    /// or there is none).
    pub fn finish(&mut self, out: &mut Vec<f32>) -> f64 {
        let Some(l) = &mut self.limiter else {
            return 0.0;
        };
        out.extend(l.finish().into_iter().flatten());
        if l.deepest >= 1.0 {
            return 0.0;
        }
        20.0 * (l.deepest as f64).log10()
    }
}

/// A composition's master ([`crate::sounds::Master`]) applied to its whole mix in place ([`Mastering::of`]). Answers
/// the deepest the limiter went, in dB.
pub fn master(pcm: &mut [f32], m: &crate::sounds::Master) -> f64 {
    in_place(pcm, Mastering::of(m))
}

fn in_place(pcm: &mut [f32], mut mastering: Mastering) -> f64 {
    let mut out = Vec::with_capacity(pcm.len());
    mastering.push(pcm, &mut out);
    let limited = mastering.finish(&mut out);
    pcm.copy_from_slice(&out);
    limited
}

/// A master's limiter: look-ahead and release, ms.
pub const LOOKAHEAD: f64 = 3.0;
pub const RELEASE: f64 = 100.0;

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

/// A look-ahead limiter that holds a stereo signal's true peak under a ceiling, a frame at a time, so the export
/// ([`limit`]) and a player limit the same samples the same way. Its gain comes down over the look-ahead before a peak
/// and recovers over the release after it, the same on both channels.
///
/// For each frame the gain it needs is worked out from the signal 4× oversampled (the points on either side of it);
/// the least of those over the look-ahead behind it is averaged over the look-ahead in front, so every average that
/// reaches a frame's need is taken with it in its window: the gain at a frame is never above what it needs, and it
/// falls in a straight line over the look-ahead rather than at once. Each frame comes out [`Limiter::delay`] frames
/// after it went in.
pub struct Limiter {
    top: f32,
    ahead: usize,
    /// how much of the way back up the gain is left after a frame
    recover: f32,
    phases: [[f32; TAPS]; OVER],
    /// the last frames in, for the interpolator, the newest last
    taps: VecDeque<[f32; CHANNELS]>,
    /// frames in, waiting to be put out
    held: VecDeque<[f32; CHANNELS]>,
    /// the last peak found, for the next frame's need
    peak: Option<f32>,
    /// needs not yet put out, the oldest first, as many as `held` less what the interpolator still waits for
    needs: VecDeque<f32>,
    /// the least need over the look-ahead: (frame, need), rising
    least: VecDeque<(u64, f32)>,
    /// the least needs whose average is the gain, the oldest first, and their sum
    window: VecDeque<f32>,
    sum: f64,
    /// frames whose need is known
    known: u64,
    gain: f32,
    /// the lowest gain yet
    pub deepest: f32,
}

impl Limiter {
    /// Limits to `ceiling` dBTP, looking `lookahead` ms ahead, recovering over `release` ms.
    pub fn new(ceiling: f64, lookahead: f64, release: f64) -> Limiter {
        Limiter::at(RATE as f64, ceiling, lookahead, release)
    }

    /// The same for a signal at `rate` frames a second (a sound card's, which may not run at [`RATE`]).
    pub fn at(rate: f64, ceiling: f64, lookahead: f64, release: f64) -> Limiter {
        let ahead = ((lookahead / 1000.0 * rate).round() as usize).max(1);
        Limiter {
            // the interpolator's ripple and the gain moving under it: aim a tenth of a dB under the ceiling
            top: 10f64.powf((ceiling - 0.1) / 20.0) as f32,
            ahead,
            recover: (-1.0 / (release / 1000.0 * rate)).exp() as f32,
            phases: phases(),
            taps: VecDeque::from(vec![[0.0; CHANNELS]; TAPS]),
            held: VecDeque::new(),
            peak: None,
            needs: VecDeque::new(),
            least: VecDeque::new(),
            window: VecDeque::from(vec![1.0; ahead + 1]),
            sum: (ahead + 1) as f64,
            known: 0,
            gain: 1.0,
            deepest: 1.0,
        }
    }

    /// Frames between one going in and coming out: the look-ahead and half the interpolator.
    pub fn delay(&self) -> usize {
        self.ahead + TAPS / 2
    }

    /// Takes one frame in; answers the frame [`Limiter::delay`] before it, limited (silence while the first are held).
    pub fn frame(&mut self, x: [f32; CHANNELS]) -> [f32; CHANNELS] {
        self.held.push_back(x);
        self.detect(x);
        if self.held.len() > self.delay() {
            self.out()
        } else {
            [0.0; CHANNELS]
        }
    }

    /// Every frame still held, limited.
    pub fn finish(&mut self) -> Vec<[f32; CHANNELS]> {
        let mut out = Vec::new();
        let mut after = 0;
        while !self.held.is_empty() {
            // a frame goes out once the needs of it and the look-ahead after it are known: silence after the end lets
            // the interpolator reach the last frames' peaks, and past that nothing needs bringing down
            while self.needs.len() <= self.ahead {
                if after < TAPS / 2 {
                    self.detect([0.0; CHANNELS]);
                    after += 1;
                } else {
                    self.know(1.0);
                }
            }
            out.push(self.out());
        }
        out
    }

    /// Finds the peak between the frame [`TAPS`] / 2 back and the one before it, whose taps are all in with `x`.
    fn detect(&mut self, x: [f32; CHANNELS]) {
        self.taps.pop_front();
        self.taps.push_back(x);
        let mid = TAPS / 2;
        let mut p = 0f32;
        for c in 0..CHANNELS {
            p = p.max(self.taps[mid][c].abs());
            for phase in &self.phases[1..] {
                let v: f32 = phase.iter().zip(&self.taps).map(|(w, t)| w * t[c]).sum();
                p = p.max(v.abs());
            }
        }
        // a frame's need takes the peaks on either side of it: the one just found closes the frame before
        if let Some(before) = self.peak.replace(p) {
            let q = before.max(p);
            self.know(if q > self.top { self.top / q } else { 1.0 });
        }
    }

    /// The next frame's need is `g`.
    fn know(&mut self, g: f32) {
        let n = self.known;
        self.known += 1;
        self.needs.push_back(g);
        while self.least.back().is_some_and(|&(_, v)| v >= g) {
            self.least.pop_back();
        }
        self.least.push_back((n, g));
        if self.least[0].0 + (self.ahead as u64) < n {
            self.least.pop_front();
        }
        let l = self.least[0].1;
        self.sum += l as f64 - self.window.pop_front().unwrap_or(1.0) as f64;
        self.window.push_back(l);
    }

    /// The oldest frame held, limited: its gain the average over the look-ahead in front of it, recovering no faster
    /// than the release.
    fn out(&mut self) -> [f32; CHANNELS] {
        let x = self.held.pop_front().unwrap_or([0.0; CHANNELS]);
        // the window holds the least needs of this frame and the look-ahead after it
        let need = self.needs.pop_front().unwrap_or(1.0);
        let avg = (self.sum / self.window.len() as f64) as f32;
        let want = avg.min(need);
        self.gain = if want < self.gain {
            want
        } else {
            want + (self.gain - want) * self.recover
        };
        self.deepest = self.deepest.min(self.gain);
        x.map(|v| v * self.gain)
    }
}

/// Holds the true peak of `pcm` (stereo at [`RATE`], interleaved) under `ceiling` dBTP, in place, by a [`Limiter`]
/// looking `lookahead` ms ahead and recovering over `release` ms. Answers the deepest it went, in dB (0 when nothing
/// reached the ceiling).
pub fn limit(pcm: &mut [f32], ceiling: f64, lookahead: f64, release: f64) -> f64 {
    let limiter = Limiter::new(ceiling, lookahead, release);
    in_place(pcm, Mastering::new(None, Some(limiter)))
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

    /// A mix in memory, and given in uneven stretches.
    struct Whole(Vec<f32>);

    impl Replay for Whole {
        fn play(
            &mut self,
            each: &mut dyn FnMut(&[f32]) -> Result<(), String>,
        ) -> Result<(), String> {
            self.0.chunks(7_002).try_for_each(each)
        }
    }

    /// `pcm` brought to `target` in place.
    fn normalized(pcm: &mut Vec<f32>, target: &Target) -> Normalized {
        let mut mix = Whole(std::mem::take(pcm));
        let before = measure(&mix.0);
        normalize(&mut mix, before, target, &mut |again, out| {
            if again {
                pcm.clear();
            }
            pcm.extend_from_slice(out);
            Ok(())
        })
        .unwrap()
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
        let n = normalized(&mut pcm, &Target::default());
        assert!(n.before.silent && n.gain == 0.0 && pcm.iter().all(|&s| s == 0.0));
    }

    #[test]
    fn pink_noise_is_brought_to_the_target_under_its_ceiling() {
        let mut pcm = pink(30.0, 1.0);
        let at = measure(&pcm).integrated.unwrap();
        let k = dbfs(-30.0 - at) as f32;
        pcm.iter_mut().for_each(|s| *s *= k);
        assert!((measure(&pcm).integrated.unwrap() + 30.0).abs() < 0.05);
        let n = normalized(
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
        let n = normalized(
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
        let n = normalized(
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
        let n = normalized(
            &mut pcm,
            &Target {
                integrated: -23.0,
                ..Target::default()
            },
        );
        assert!((n.gain + 17.0).abs() < 0.1 && n.limited == 0.0 && !n.capped);
        assert!((n.after.integrated.unwrap() + 23.0).abs() < 0.1);
    }

    #[test]
    fn a_click_at_either_end_is_held_down() {
        let mut pcm = vec![0f32; 4800 * 2];
        let n = pcm.len();
        pcm[0] = 1.0;
        pcm[1] = -1.0;
        pcm[n - 2] = 1.0;
        pcm[n - 1] = 1.0;
        assert!(limit(&mut pcm, -1.0, 3.0, 100.0) < -0.9);
        assert!(
            measure(&pcm).true_peak.unwrap() <= -1.0,
            "{:?}",
            measure(&pcm)
        );
    }

    #[test]
    fn a_player_limits_the_same_samples_as_an_export() {
        let mut pcm = pink(2.0, 6.0);
        let source = pcm.clone();
        limit(&mut pcm, -1.0, 3.0, 100.0);
        let mut l = Limiter::new(-1.0, 3.0, 100.0);
        let d = l.delay();
        let played: Vec<f32> = source
            .chunks(2)
            .map(|f| l.frame([f[0], f[1]]))
            .flatten()
            .collect();
        assert_eq!(&played[d * 2..], &pcm[..pcm.len() - d * 2]);
    }

    #[test]
    fn a_master_with_nothing_written_changes_nothing() {
        let pcm = pink(1.0, 8.0);
        let mut same = pcm.clone();
        assert_eq!(master(&mut same, &crate::sounds::Master::default()), 0.0);
        assert_eq!(same, pcm);
        let mut louder = sine(1000.0, dbfs(-20.0), 1.0, true);
        let m = crate::sounds::Master {
            gain: Some(6.0),
            true_peak: Some(-1.0),
            ..Default::default()
        };
        assert_eq!(master(&mut louder, &m), 0.0);
        assert!(
            (louder[2] as f64 / dbfs(-14.0) - (2.0 * std::f64::consts::PI * 1000.0 / R).sin())
                .abs()
                < 1e-4
        );
    }

    #[test]
    fn a_mix_is_mastered_and_measured_the_same_however_it_is_cut() {
        let mut pcm = pink(3.7, 1.0);
        pcm.extend(sine(997.0, 0.9, 0.7, true));
        pcm.extend(vec![0.0; 5_002]);
        let film = crate::sounds::Master {
            gain: Some(9.0),
            true_peak: Some(-2.0),
            ..Default::default()
        };
        let mut whole = pcm.clone();
        let deepest = master(&mut whole, &film);
        assert!(deepest < -1.0, "{deepest}");
        let said = measure(&whole);
        for cut in [2, 26, 4_096, 9_600, 100_002] {
            let (mut mastering, mut meter) = (Mastering::of(&film), Meter::default());
            let mut out = Vec::new();
            for part in pcm.chunks(cut) {
                let before = out.len();
                mastering.push(part, &mut out);
                meter.push(&out[before..]);
            }
            let before = out.len();
            assert_eq!(mastering.finish(&mut out), deepest);
            meter.push(&out[before..]);
            assert!(out == whole, "cut at {cut}");
            assert_eq!(meter.finish(), said, "cut at {cut}");
        }
    }
}
