//! A film's sound, mixed (docs/decisions/web.md, section 10 row 9): the composition's sounds (core/types.ts `Sound`:
//! its audio elements, and its video elements' own sound) trimmed, faded, at their volume or keyframed gain, placed
//! at their times and summed without normalising, at 48 kHz stereo in 32-bit floats. The one mixer the desktop and
//! the web share: the host decodes each sound into samples at [`RATE`] (natively ffmpeg's conform,
//! ops/sound-conform.ts; in the browser WebCodecs' `AudioDecoder`), and this mixes them sample by sample, so the same
//! samples in give the same mix out everywhere. What the mix is written with (AAC, Opus) is the encoder's.
//!
//! Per sample, a sound placed at `at` seconds of the film, starting `in` seconds into its file and lasting `dur`:
//!   t = the film's time − at (seconds since the sound began), from 0 to dur
//!   sample = its file's sample at in + t, × level(t) × fade(t)
//!   level  = `gain` points joined by straight lines (flat before the first and after the last), else `volume` (1)
//!   fade   = rising linearly over `fadeIn` from 0, falling linearly over the last `fadeOut` to 0
//! as ffmpeg's `atrim`, `afade` (its default triangular curve), `volume` and `adelay` take them, but evaluated at every
//! sample rather than once per decoded frame.

use serde::Deserialize;

/// Samples a second, every sound's and the mix's.
pub const RATE: u32 = 48_000;
/// Channels, interleaved left then right.
pub const CHANNELS: usize = 2;

/// One sound of the film, as core/types.ts `Sound` says it (seconds).
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    pub src: String,
    /// the video element whose own sound it is: a file with no samples adds nothing rather than failing the mix
    #[serde(default)]
    pub video: bool,
    #[serde(default)]
    pub at: f64,
    #[serde(default, rename = "in")]
    pub skip: f64,
    pub dur: Option<f64>,
    pub volume: Option<f64>,
    pub fade_in: Option<f64>,
    pub fade_out: Option<f64>,
    /// a keyframed volume: [seconds from its start, level] points, in place of `volume`
    #[serde(default)]
    pub gain: Vec<(f64, f64)>,
}

impl Sound {
    /// Its level `t` seconds from its start (core/types.ts `gainAt`).
    pub fn level(&self, t: f64) -> f64 {
        let g = &self.gain;
        let Some(&(t0, v0)) = g.first() else {
            return self.volume.unwrap_or(1.0);
        };
        if t <= t0 {
            return v0;
        }
        for k in 1..g.len() {
            let ((a, va), (b, vb)) = (g[k - 1], g[k]);
            if t <= b {
                return if b > a {
                    va + (vb - va) * (t - a) / (b - a)
                } else {
                    vb
                };
            }
        }
        g[g.len() - 1].1
    }

    /// Its fade `t` seconds from its start, when it lasts `dur`.
    pub fn fade(&self, t: f64, dur: f64) -> f64 {
        let mut f = 1.0;
        if let Some(d) = self.fade_in.filter(|d| *d > 0.0) {
            f *= (t / d).clamp(0.0, 1.0);
        }
        if let Some(d) = self.fade_out.filter(|d| *d > 0.0)
            && dur.is_finite()
        {
            f *= ((dur - t) / d).clamp(0.0, 1.0);
        }
        f
    }
}

/// The mix of `sounds` over the film's seconds [from, from + len): stereo samples at [`RATE`], interleaved. `samples`
/// gives each sound's decoded samples (interleaved stereo at [`RATE`]), by its `src`; a sound with none fails the mix
/// unless it is a video's own (a video with no sound track). None when no sound plays in the stretch.
pub fn mix<'a>(
    sounds: &[Sound],
    samples: impl Fn(&str) -> Option<&'a [f32]>,
    from: f64,
    len: f64,
) -> Result<Option<Vec<f32>>, String> {
    let rate = RATE as f64;
    let frames = (len * rate).ceil().max(0.0) as usize;
    let mut out = vec![0f32; frames * CHANNELS];
    let mut any = false;
    for s in sounds {
        let Some(pcm) = samples(&s.src).filter(|p| !p.is_empty()) else {
            if s.video {
                continue;
            }
            return Err(format!("sound {} has no samples", s.src));
        };
        let dur = s.dur.unwrap_or(f64::INFINITY);
        // the sound's own frames, and where in the mix its first one lands (frames from the stretch's start)
        let have = pcm.len() / CHANNELS;
        let start = ((s.at - from) * rate).round() as i64;
        let first = (s.skip * rate).round() as i64;
        let last = if dur.is_finite() {
            ((dur * rate).round() as i64).min(have as i64 - first)
        } else {
            have as i64 - first
        };
        let begin = start.max(0);
        let end = (start + last).min(frames as i64);
        for n in begin..end {
            // frames since the sound began, and the file's frame that is
            let k = n - start;
            let at = (first + k) as usize;
            let t = k as f64 / rate;
            let g = (s.level(t) * s.fade(t, dur)) as f32;
            let o = n as usize * CHANNELS;
            out[o] += pcm[at * CHANNELS] * g;
            out[o + 1] += pcm[at * CHANNELS + 1] * g;
            any = true;
        }
    }
    Ok(any.then_some(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// a second of a constant level on both channels
    fn tone(v: f32, seconds: f64) -> Vec<f32> {
        vec![v; (seconds * RATE as f64) as usize * CHANNELS]
    }

    fn at(mix: &[f32], seconds: f64) -> f32 {
        mix[(seconds * RATE as f64) as usize * CHANNELS]
    }

    #[test]
    fn sounds_are_placed_trimmed_and_summed_without_normalising() {
        let a = tone(0.5, 4.0);
        let b = tone(0.25, 4.0);
        let sounds = [
            Sound {
                src: "a".into(),
                at: 1.0,
                dur: Some(1.0),
                ..Default::default()
            },
            Sound {
                src: "b".into(),
                at: 1.5,
                skip: 1.0,
                volume: Some(2.0),
                ..Default::default()
            },
        ];
        let m = mix(
            &sounds,
            |s| Some(if s == "a" { &a[..] } else { &b[..] }),
            0.0,
            4.0,
        )
        .unwrap()
        .unwrap();
        assert_eq!(m.len(), 4 * RATE as usize * CHANNELS);
        assert_eq!(at(&m, 0.5), 0.0);
        assert_eq!(at(&m, 1.25), 0.5);
        // both: 0.5 + 0.25 × 2, not scaled down
        assert_eq!(at(&m, 1.75), 1.0);
        // a over after its second; b from 1 s into its file lasts 3 s, to 4.5 s, cut at the stretch's end
        assert_eq!(at(&m, 2.5), 0.5);
    }

    #[test]
    fn fades_and_keyframed_gain_follow_straight_lines() {
        let a = tone(1.0, 2.0);
        let s = Sound {
            src: "a".into(),
            dur: Some(2.0),
            fade_in: Some(0.5),
            fade_out: Some(0.5),
            gain: vec![(0.0, 0.0), (1.0, 1.0)],
            ..Default::default()
        };
        let m = mix(std::slice::from_ref(&s), |_| Some(&a[..]), 0.0, 2.0)
            .unwrap()
            .unwrap();
        // fade 0.5 × gain 0.25 a quarter second in; gain 1 and no fade at 1.2 s; halfway out at 1.75 s
        assert!((at(&m, 0.25) - 0.125).abs() < 1e-4);
        assert!((at(&m, 1.2) - 1.0).abs() < 1e-4);
        assert!((at(&m, 1.75) - 0.5).abs() < 1e-3);
    }

    #[test]
    fn a_stretch_later_in_the_film_starts_partway_into_a_sound() {
        let a: Vec<f32> = (0..2 * RATE as usize)
            .flat_map(|i| [i as f32, i as f32])
            .collect();
        let s = Sound {
            src: "a".into(),
            at: 1.0,
            ..Default::default()
        };
        let m = mix(std::slice::from_ref(&s), |_| Some(&a[..]), 1.5, 1.0)
            .unwrap()
            .unwrap();
        // the stretch's first sample is the file's sample half a second in
        assert_eq!(m[0], (RATE / 2) as f32);
    }

    #[test]
    fn a_video_with_no_sound_adds_nothing_and_a_missing_sound_fails() {
        let v = Sound {
            src: "v".into(),
            video: true,
            ..Default::default()
        };
        assert_eq!(
            mix(std::slice::from_ref(&v), |_| None, 0.0, 1.0).unwrap(),
            None
        );
        let a = Sound {
            src: "a".into(),
            ..Default::default()
        };
        assert!(mix(std::slice::from_ref(&a), |_| None, 0.0, 1.0).is_err());
    }
}
