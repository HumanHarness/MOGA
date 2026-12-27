//! The effects that change how a voice sounds rather than clean it (docs/decisions/media.md#voice-effects): a pitch
//! shift (a voice higher or lower without its speed changing), a ring modulator (a robot), an echo and a distortion
//! (with the chain's filters, a telephone or a megaphone). They run in a sound's chain (effects.rs) as the others do,
//! a frame at a time with no look-ahead, so a short line of a talking-head video can be made funny or loud on the
//! timeline and is heard so in the preview and every render.
//!
//! The pitch shift is the delay-line shifter of the studio harmonizers (Eventide H910 onwards; described in Zölzer
//! ed., "DAFX", 2nd ed., §6.4): the sound is read from a line at a delay that slides at the speed the pitch moves, by
//! two heads half a window apart, each faded in and out over the window (sin², which sum to one) as it wraps round.
//! It costs two reads a frame and holds 40 ms, light enough for a preview of many sounds; it moves formants with the
//! pitch, which is the chipmunk or giant voice it is wanted for.

use std::f64::consts::PI;

use crate::mix::RATE;

/// Frames of sound a pitch shift's heads sweep: 40 ms, longer than a voice's period at its lowest, short enough that
/// a syllable does not smear.
const WINDOW: f64 = 0.04 * RATE as f64;
/// How far a head that starts again may be moved to line up with the other (frames): a period of a voice at 80 Hz.
const SEEK: usize = RATE as usize / 80;
/// Frames the two heads are compared over when one starts again: 10 ms, the start of its fade in.
const MATCH: usize = RATE as usize / 100;
/// The longest a frame is read back at the highest pitch: what is compared reads ahead of the heads by up to
/// MATCH × 4 (two octaves up), and the line holds a sweep and a seek beyond that.
const NEAREST: f64 = (MATCH * 4 + 2) as f64;

/// A voice's pitch moved by a ratio, its speed kept.
pub(crate) struct PitchShift {
    line: Vec<[f64; 2]>,
    at: usize,
    /// each head's delay (frames) and where it is through its sweep, 0 to 1
    heads: [(f64, f64); 2],
}

impl PitchShift {
    pub(crate) fn new() -> PitchShift {
        let len = (NEAREST + WINDOW) as usize + 2 * SEEK + 2 * MATCH + 4;
        PitchShift {
            line: vec![[0.0; 2]; len.next_power_of_two()],
            at: 0,
            heads: [(NEAREST, 0.0), (NEAREST + WINDOW / 2.0, 0.5)],
        }
    }

    pub(crate) fn held(&self) -> usize {
        size_of_val(&self.line[..])
    }

    /// The sound `d` frames back, between frames.
    fn read(&self, d: f64) -> [f64; 2] {
        let n = self.line.len();
        let (i, f) = (d.floor() as usize, d.fract());
        let a = self.line[(self.at + n - i % n) % n];
        let b = self.line[(self.at + n - (i + 1) % n) % n];
        [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    }

    /// Where a head starting its sweep again at delay `d` reads best: moved by up to [`SEEK`] frames so what it reads
    /// rises in step with what the other head, at `other`, is reading as it fades out (as WSOLA lines grains up), so
    /// the two do not cancel where they overlap.
    fn line_up(&self, d: f64, other: f64) -> f64 {
        let mono = |back: f64| {
            let [l, r] = self.read(back.max(0.0));
            l + r
        };
        let mut best = (f64::MIN, 0.0);
        for s in 0..=2 * SEEK {
            let to = d + s as f64 - SEEK as f64;
            if to < NEAREST {
                continue;
            }
            let c: f64 = (0..MATCH)
                .map(|i| mono(other - i as f64) * mono(to - i as f64))
                .sum();
            if c > best.0 {
                best = (c, to);
            }
        }
        if best.0 == f64::MIN { d } else { best.1 }
    }

    /// The next frame, `semitones` higher (lower when negative), `mix` of it over the dry sound (0 to 1).
    pub(crate) fn frame(&mut self, y: [f64; 2], semitones: f64, mix: f64) -> [f64; 2] {
        self.line[self.at] = y;
        let ratio = (semitones / 12.0).exp2();
        let slide = 1.0 - ratio;
        let mut out = [0.0; 2];
        for h in 0..2 {
            let (d, phase) = self.heads[h];
            let w = (PI * phase).sin().powi(2);
            let [l, r] = self.read(d);
            out[0] += w * l;
            out[1] += w * r;
        }
        self.at = (self.at + 1) % self.line.len();
        for h in 0..2 {
            let (mut d, mut phase) = self.heads[h];
            // a head reading `ratio` frames for each frame written comes nearer by ratio − 1 each frame, and starts
            // again from the other end of the window once it has swept it
            d += slide;
            phase += slide.abs() / WINDOW;
            let far = NEAREST + WINDOW + SEEK as f64;
            if phase >= 1.0 || d < NEAREST || d > far {
                phase = phase.fract();
                let start = if slide < 0.0 {
                    NEAREST + WINDOW
                } else {
                    NEAREST + SEEK as f64
                };
                d = self.line_up(start, self.heads[1 - h].0);
            }
            self.heads[h] = (d, phase);
        }
        [
            y[0] * (1.0 - mix) + out[0] * mix,
            y[1] * (1.0 - mix) + out[1] * mix,
        ]
    }
}

/// A sound multiplied by a sine: its partials split into sums and differences with the sine's frequency, which no
/// longer line up as a voice's harmonics do, so it sounds made by a machine (the BBC Radiophonic Workshop's Daleks, 30
/// Hz).
pub(crate) struct RingModulator {
    phase: f64,
}

impl RingModulator {
    pub(crate) fn new() -> RingModulator {
        RingModulator { phase: 0.0 }
    }

    pub(crate) fn frame(&mut self, y: [f64; 2], frequency: f64, mix: f64) -> [f64; 2] {
        let m = (2.0 * PI * self.phase).sin();
        self.phase = (self.phase + frequency / RATE as f64).fract();
        [y[0] * (1.0 - mix + mix * m), y[1] * (1.0 - mix + mix * m)]
    }
}

/// The longest an echo waits, seconds.
pub(crate) const ECHO_MOST: f64 = 2.0;

/// A sound heard again `time` later, and again, each `feedback` as loud as the one before.
pub(crate) struct Echo {
    line: Vec<[f64; 2]>,
    at: usize,
}

impl Echo {
    pub(crate) fn new(time: f64) -> Echo {
        Echo {
            line: vec![
                [0.0; 2];
                ((time.clamp(1.0, ECHO_MOST * 1e3) * 1e-3 * RATE as f64) as usize).max(1)
            ],
            at: 0,
        }
    }

    pub(crate) fn held(&self) -> usize {
        size_of_val(&self.line[..])
    }

    pub(crate) fn frame(&mut self, y: [f64; 2], feedback: f64, mix: f64) -> [f64; 2] {
        let back = self.line[self.at];
        self.line[self.at] = [y[0] + back[0] * feedback, y[1] + back[1] * feedback];
        self.at = (self.at + 1) % self.line.len();
        [y[0] + back[0] * mix, y[1] + back[1] * mix]
    }
}

/// A sound driven `drive` dB into a soft clip (tanh) and brought back down by as much as the drive raised a quiet
/// part's loudness by half, so turning it up adds grit more than level; `output` dB after.
pub(crate) fn distort(y: [f64; 2], drive: f64, output: f64, mix: f64) -> [f64; 2] {
    let g = 10f64.powf(drive / 20.0);
    let out = 10f64.powf(output / 20.0) / g.sqrt();
    let d = |x: f64| x * (1.0 - mix) + (g * x).tanh() * out * mix;
    [d(y[0]), d(y[1])]
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: usize = RATE as usize;

    fn sine(f: f64, seconds: f64) -> Vec<f64> {
        (0..(seconds * RATE as f64) as usize)
            .map(|i| 0.5 * (2.0 * PI * f * i as f64 / RATE as f64).sin())
            .collect()
    }

    /// The loudest frequency of `x`, to the hertz, between 50 Hz and 1 kHz.
    fn pitch(x: &[f64]) -> f64 {
        let level = |hz: f64| {
            let (mut re, mut im) = (0.0, 0.0);
            for (i, v) in x.iter().enumerate() {
                let w = 2.0 * PI * hz * i as f64 / RATE as f64;
                re += v * w.cos();
                im += v * w.sin();
            }
            re * re + im * im
        };
        (50..1000)
            .map(f64::from)
            .max_by(|a, b| level(*a).total_cmp(&level(*b)))
            .unwrap()
    }

    #[test]
    fn a_pitch_shift_moves_a_tone_by_its_semitones_and_keeps_its_length() {
        for (semitones, want) in [
            (12.0, 440.0),
            (7.0, 220.0 * 1.4983),
            (-12.0, 110.0),
            (0.0, 220.0),
        ] {
            let mut p = PitchShift::new();
            let y: Vec<f64> = sine(220.0, 2.0)
                .iter()
                .map(|v| p.frame([*v, *v], semitones, 1.0)[0])
                .collect();
            assert_eq!(y.len(), 2 * R);
            let got = pitch(&y[R / 2..R]);
            assert!(
                (got / want - 1.0).abs() < 0.02,
                "{semitones} st: {got} Hz, not {want}"
            );
        }
    }

    #[test]
    fn a_pitch_shift_keeps_a_steady_tone_about_as_loud() {
        let mut p = PitchShift::new();
        let x = sine(300.0, 2.0);
        let y: Vec<f64> = x.iter().map(|v| p.frame([*v, *v], 5.0, 1.0)[0]).collect();
        let rms = |v: &[f64]| (v.iter().map(|x| x * x).sum::<f64>() / v.len() as f64).sqrt();
        let ratio = rms(&y[R / 2..]) / rms(&x);
        assert!((0.6..1.4).contains(&ratio), "{ratio}");
    }

    #[test]
    fn a_ring_modulator_splits_a_tone_into_its_sum_and_difference() {
        let mut r = RingModulator::new();
        let y: Vec<f64> = sine(1000.0, 1.0)
            .iter()
            .map(|v| r.frame([*v, *v], 100.0, 1.0)[0])
            .collect();
        // 900 and 1100 Hz beat at 200 Hz: as many crossings as 1000 Hz, its loudness swinging
        let level = |hz: f64| {
            let (mut re, mut im) = (0.0, 0.0);
            for (i, v) in y.iter().enumerate() {
                let w = 2.0 * PI * hz * i as f64 / RATE as f64;
                re += v * w.cos();
                im += v * w.sin();
            }
            (re * re + im * im).sqrt() / y.len() as f64
        };
        assert!(level(900.0) > 0.1 && level(1100.0) > 0.1);
        assert!(level(1000.0) < 0.01);
    }

    #[test]
    fn an_echo_repeats_a_click_after_its_time_each_quieter() {
        let mut e = Echo::new(100.0);
        let y: Vec<f64> = (0..R / 2)
            .map(|i| e.frame([if i == 0 { 1.0 } else { 0.0 }; 2], 0.5, 1.0)[0])
            .collect();
        let step = R / 10;
        assert_eq!(y[0], 1.0);
        assert!((y[step] - 1.0).abs() < 1e-12);
        assert!((y[2 * step] - 0.5).abs() < 1e-12);
        assert!((y[3 * step] - 0.25).abs() < 1e-12);
        assert_eq!(y[step + 1], 0.0);
    }

    #[test]
    fn distortion_clips_softly_and_mix_nothing_is_the_dry_sound() {
        let loud = distort([0.9, -0.9], 24.0, 0.0, 1.0);
        let quiet = distort([0.01, -0.01], 24.0, 0.0, 1.0);
        // a quiet part raised half the drive (12 dB), a loud one flattened under it
        assert!((quiet[0] / 0.01 - 10f64.powf(12.0 / 20.0)).abs() < 0.1);
        assert!(loud[0] / 0.9 < 0.5 && loud[1] < 0.0);
        assert_eq!(distort([0.3, -0.2], 24.0, 0.0, 0.0), [0.3, -0.2]);
    }
}
