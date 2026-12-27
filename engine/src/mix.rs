//! A film's sound, mixed (docs/decisions/web.md, section 10 row 9): the composition's sounds (core/types.ts `Sound`:
//! its audio elements, and its video elements' own sound) trimmed, faded, at their volume or keyframed gain, placed
//! at their times and summed without normalising, at 48 kHz stereo in 32-bit floats. The one mixer the desktop and
//! the web share: the host decodes each sound into samples at [`RATE`] (natively ffmpeg's conform,
//! ops/sound-conform.ts; in the browser WebCodecs' `AudioDecoder`), and this mixes them sample by sample, so the same
//! samples in give the same mix out everywhere. It is given a stretch at a time ([`Mixer`]), each file read a block at a
//! time ([`Samples`]), so a mix never holds a whole file or the whole film. What the mix is written with (AAC, Opus) is the encoder's.
//!
//! Per sample, a sound placed at `at` seconds of the film, starting `in` seconds into its file and lasting `dur`:
//!   t = the film's time − at (seconds since the sound began), from 0 to dur
//!   sample = its file's sample at in + t, × level(t) × fade(t)
//!   level  = `gain` points joined by straight lines (flat before the first and after the last), else `volume` (1)
//!   fade   = rising linearly over `fadeIn` from 0, falling linearly over the last `fadeOut` to 0
//! as ffmpeg's `atrim`, `afade` (its default triangular curve), `volume` and `adelay` take them, but evaluated at every
//! sample rather than once per decoded frame.
//!
//! A sound at another speed (docs/decisions/media.md#speed) has a time `map` in place of `in + t`: [seconds from its
//! start, its file's second] points joined by straight lines, so a keyed speed is sampled into it and the mixer reads
//! no curve of its own. Its pitch is kept by default: [`Stretch`] lays grains of its file along the map by WSOLA
//! (storytold's `craft-audio-dsp`), each one moved within a few milliseconds of where the map puts it to the place
//! that continues the grain before it, so a voice at 2× is quicker, not higher. `pitch: "shift"` reads the file along
//! the map instead, higher when faster, as tape is. Where the map holds still (a frame held, speed 0) it is silent.

use craft_audio_dsp::stretch::Wsola;

use crate::effects::{Chain, Effect};
use crate::loudness::{Mastering, Measure, Meter};
use crate::memory::{Charge, Class, Ledger};
use serde::Deserialize;

/// Samples a second, every sound's and the mix's.
pub const RATE: u32 = 48_000;
/// Channels, interleaved left then right.
pub const CHANNELS: usize = 2;

/// How a sound at another speed sounds: its pitch kept (time stretched, the default) or moved with its speed (read
/// faster or slower, as tape is).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Pitch {
    #[default]
    Keep,
    Shift,
}

/// Below this speed a sound holds still and is not heard: a held frame is silent.
pub const HELD: f64 = 0.01;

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
    /// at another speed: [seconds from its start, its file's second] points joined by straight lines, in place of
    /// `in + t` (`in` is then its first point's)
    #[serde(default)]
    pub map: Vec<(f64, f64)>,
    #[serde(default)]
    pub pitch: Pitch,
    /// its own effects, in order, before its volume and fades (effects.rs)
    #[serde(default)]
    pub effects: Vec<Effect>,
}

impl From<&moga_format::sounds::Sound> for Sound {
    /// A TSX composition's sound as its track places it (moga_format::sounds), as the mixer takes it.
    fn from(s: &moga_format::sounds::Sound) -> Sound {
        Sound {
            src: s.src.clone(),
            video: s.video,
            at: s.at,
            skip: s.skip,
            dur: Some(s.dur),
            volume: s.volume,
            fade_in: s.fade_in,
            fade_out: s.fade_out,
            gain: s.gain.clone(),
            map: s.map.clone(),
            pitch: if s.pitch.as_deref() == Some("shift") {
                Pitch::Shift
            } else {
                Pitch::Keep
            },
            effects: s.effects.clone(),
        }
    }
}

impl Sound {
    /// Its file's second `t` seconds from its start: `in + t`, or along its map (the first or last straight line
    /// carried on before or after it).
    pub fn source(&self, t: f64) -> f64 {
        let m = &self.map;
        match m.len() {
            0 => self.skip + t,
            1 => m[0].1,
            n => {
                let k = m.partition_point(|p| p.0 <= t).clamp(1, n - 1);
                let ((a, sa), (b, sb)) = (m[k - 1], m[k]);
                if b > a {
                    sa + (sb - sa) * (t - a) / (b - a)
                } else {
                    sb
                }
            }
        }
    }

    /// Its file's seconds a second `t` seconds from its start: 1, or its map's slope there.
    pub fn speed(&self, t: f64) -> f64 {
        let m = &self.map;
        if m.len() < 2 {
            return if m.is_empty() { 1.0 } else { 0.0 };
        }
        let k = m.partition_point(|p| p.0 <= t).clamp(1, m.len() - 1);
        let ((a, sa), (b, sb)) = (m[k - 1], m[k]);
        if b > a { (sb - sa) / (b - a) } else { 0.0 }
    }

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

/// WSOLA grains are chained from one to the next, and laid afresh (at the place that continues where the grain before
/// would have been) every this many: so a stretch of the film is the same mixed alone or as part of the whole, and a
/// player that jumps lays at most this many grains to get going again.
const ANCHOR: i64 = 16;
/// Farther apart than this (frames) a grain's nominal place and the continuation of the one before are not matched:
/// at a speed that high nothing would match.
const REACH: i64 = RATE as i64 / 4;

/// A sound read through its time map at [`RATE`], frame by frame (frames counted from its start): its pitch kept by
/// WSOLA, or moved with its speed. Holds the grains it laid last, so frames asked for in order lay each grain once.
pub struct Stretch {
    wsola: Wsola,
    hop: i64,
    /// the last grain laid, where it is read from, and where the one before it is
    last: Option<(i64, i64, i64)>,
    guide: Vec<f32>,
}

impl Default for Stretch {
    fn default() -> Self {
        let wsola = Wsola::new(RATE);
        let hop = wsola.hop() as i64;
        Self {
            wsola,
            hop,
            last: None,
            guide: Vec::new(),
        }
    }
}

impl Stretch {
    /// Where grain `j` would be read from: its file's frame at the grain's start, along the map.
    fn nominal(&self, s: &Sound, j: i64) -> i64 {
        (s.source((j * self.hop) as f64 / RATE as f64) * RATE as f64).round() as i64
    }

    /// Where grain `j` is read from, given where the grain before it is (a fresh lay at an anchor ignores it).
    fn lay(
        &mut self,
        s: &Sound,
        j: i64,
        before: i64,
        read: &mut impl FnMut(i64) -> [f32; 2],
    ) -> i64 {
        let h = self.hop;
        let continuation = if j.rem_euclid(ANCHOR) == 0 {
            self.nominal(s, j - 1) + h
        } else {
            before + h
        };
        let nominal = self.nominal(s, j);
        let tol = self.wsola.tolerance() as i64;
        let (lo, hi) = (
            continuation.min(nominal - tol),
            continuation.max(nominal + tol) + h,
        );
        if hi - lo > REACH {
            return nominal;
        }
        self.guide.clear();
        self.guide.extend((lo..hi).map(|i| {
            let [l, r] = read(i);
            0.5 * (l + r)
        }));
        lo + self
            .wsola
            .align(&self.guide, continuation - lo, nominal - lo)
    }

    /// Where grains `j` and `j - 1` are read from: on from the last laid, else laid from the anchor before.
    fn grains(&mut self, s: &Sound, j: i64, read: &mut impl FnMut(i64) -> [f32; 2]) -> (i64, i64) {
        match self.last {
            Some((k, p, before)) if k == j => return (p, before),
            Some((k, p, _)) if k + 1 == j => {
                let next = self.lay(s, j, p, read);
                self.last = Some((j, next, p));
                return (next, p);
            }
            _ => {}
        }
        let a = (j - 1).div_euclid(ANCHOR) * ANCHOR;
        let mut before = self.nominal(s, a - 1);
        let mut p = self.lay(s, a, before, read);
        for k in a + 1..=j {
            before = p;
            p = self.lay(s, k, before, read);
        }
        self.last = Some((j, p, before));
        (p, before)
    }

    /// Its frame `n` (from its start) on both channels, reading its file's frames through `read` (silence outside it).
    pub fn frame(&mut self, s: &Sound, n: i64, read: &mut impl FnMut(i64) -> [f32; 2]) -> [f32; 2] {
        let t = n as f64 / RATE as f64;
        if s.speed(t).abs() < HELD {
            return [0.0; 2];
        }
        if s.pitch == Pitch::Shift {
            let x = s.source(t) * RATE as f64;
            let i = x.floor() as i64;
            let f = (x - i as f64) as f32;
            let ([a, b], [c, d]) = (read(i), read(i + 1));
            return [a + (c - a) * f, b + (d - b) * f];
        }
        let h = self.hop;
        let (j, r) = (n.div_euclid(h), n.rem_euclid(h));
        let (p, before) = self.grains(s, j, read);
        let w = self.wsola.rise(r as usize);
        let ([a, b], [c, d]) = (read(before + h + r), read(p + r));
        [a * (1.0 - w) + c * w, b * (1.0 - w) + d * w]
    }
}

/// Where a mix's sounds are read from: their decoded samples (interleaved stereo at [`RATE`]), by a sound's `src`.
pub trait Samples {
    /// How many frames `src` holds; none when it has no sound.
    fn frames(&mut self, src: &str) -> Result<usize, String>;
    /// Fills `out` with the frames of `src` from frame `at` on, all of them within [`Samples::frames`].
    fn read(&mut self, src: &str, at: usize, out: &mut [f32]) -> Result<(), String>;
}

/// Samples whole in memory, by `src`.
struct Held<F>(F);

impl<'a, F: Fn(&str) -> Option<&'a [f32]>> Samples for Held<F> {
    fn frames(&mut self, src: &str) -> Result<usize, String> {
        Ok((self.0)(src).map_or(0, |p| p.len() / CHANNELS))
    }

    fn read(&mut self, src: &str, at: usize, out: &mut [f32]) -> Result<(), String> {
        let pcm = (self.0)(src).unwrap_or_default();
        out.copy_from_slice(&pcm[at * CHANNELS..][..out.len()]);
        Ok(())
    }
}

/// Frames a file is read at once.
const BLOCK: usize = 8192;
/// Blocks a sound along a map keeps: a grain is matched over at most [`REACH`] frames, which three hold, and laid
/// beside the one before it. One read straight through needs the block it is in.
const BLOCKS: usize = 4;

/// The stretch of its file a sound is being read from: a few blocks, the one read last first.
struct Window {
    have: usize,
    most: usize,
    blocks: Vec<(usize, Vec<f32>)>,
    /// why its file could not be read: the frames asked for since are silent, and the mix fails
    failed: Option<String>,
}

impl Window {
    fn new(have: usize, most: usize) -> Self {
        Self {
            have,
            most,
            blocks: Vec::with_capacity(most),
            failed: None,
        }
    }

    /// Its file's frame `i`, silence outside it.
    fn frame(&mut self, src: &str, samples: &mut dyn Samples, i: i64) -> [f32; 2] {
        if i < 0 || i as usize >= self.have {
            return [0.0; 2];
        }
        let (block, o) = (i as usize / BLOCK, i as usize % BLOCK * CHANNELS);
        if self.blocks.first().is_none_or(|b| b.0 != block) {
            self.bring(src, samples, block);
        }
        if self.failed.is_some() {
            return [0.0; 2];
        }
        let pcm = &self.blocks[0].1;
        [pcm[o], pcm[o + 1]]
    }

    /// Puts `block` first, read from the file in place of the one read longest ago when it is not here.
    fn bring(&mut self, src: &str, samples: &mut dyn Samples, block: usize) {
        if self.failed.is_some() {
            return;
        }
        if let Some(k) = self.blocks.iter().position(|b| b.0 == block) {
            self.blocks[..=k].rotate_right(1);
            return;
        }
        let mut pcm = if self.blocks.len() == self.most {
            self.blocks.pop().map(|b| b.1).unwrap_or_default()
        } else {
            Vec::new()
        };
        let at = block * BLOCK;
        pcm.resize((self.have - at).min(BLOCK) * CHANNELS, 0.0);
        match samples.read(src, at, &mut pcm) {
            Ok(()) => self.blocks.insert(0, (block, pcm)),
            Err(e) => self.failed = Some(e),
        }
    }
}

/// One sound's place in a mix (frames), and what mixing it holds while it is heard.
struct Voice {
    sound: Sound,
    have: usize,
    /// where in the mix its first frame lands
    start: i64,
    /// how long it lasts: seconds as its fade counts them, and frames
    len: f64,
    last: i64,
    /// the mix's frames it is heard in, the ring of its effects with it
    begin: i64,
    end: i64,
    playing: Option<Playing>,
}

/// A sound being heard: what is held from one stretch of the mix to the next.
struct Playing {
    window: Window,
    stretch: Stretch,
    chain: Chain,
    /// the sound's next frame into its effects
    fed: i64,
    /// what it holds, in the process's account
    _held: Charge,
}

impl Voice {
    fn new(sound: &Sound, have: usize, from: f64, frames: i64) -> Self {
        let rate = RATE as f64;
        let start = ((sound.at - from) * rate).round() as i64;
        let (len, last) = if sound.map.is_empty() {
            let dur = sound.dur.unwrap_or(f64::INFINITY);
            let rest = have as i64 - (sound.skip * rate).round() as i64;
            let last = if dur.is_finite() {
                ((dur * rate).round() as i64).min(rest)
            } else {
                rest
            };
            (dur, last)
        } else {
            // along its map: as long as it lasts, its file read where the map says (silence past its end)
            let len = sound
                .dur
                .unwrap_or_else(|| sound.map.last().map_or(0.0, |p| p.0));
            (len, (len * rate).round() as i64)
        };
        // a room in its effects rings on past its last frame, at the gain the sound ended with
        let ring = (crate::effects::ring(&sound.effects) * rate).ceil() as i64;
        Voice {
            sound: sound.clone(),
            have,
            start,
            len,
            last,
            begin: start.max(0),
            end: (start + last + ring).min(frames),
            playing: None,
        }
    }

    /// Its effects, run from a little before the first frame heard (`Chain::preroll`), and nothing of its file yet.
    fn play(&self) -> Playing {
        let mut chain = Chain::new(&self.sound.effects);
        let mut fed = 0;
        if !chain.is_empty() {
            fed = (self.begin - self.start - (chain.preroll() * RATE as f64) as i64).max(0);
            chain.restart(fed);
        }
        let most = if self.sound.map.is_empty() { 1 } else { BLOCKS };
        let held = most * BLOCK * CHANNELS * size_of::<f32>() + chain.held();
        Playing {
            window: Window::new(self.have, most),
            stretch: Stretch::default(),
            chain,
            fed,
            _held: Ledger::shared().charge(Class::Asked, held as u64),
        }
    }

    /// Adds its part of the mix's frames from `at` on into `out`.
    fn add(&mut self, samples: &mut dyn Samples, at: i64, out: &mut [f32]) -> Result<(), String> {
        let (from, to) = (
            self.begin.max(at),
            self.end.min(at + (out.len() / CHANNELS) as i64),
        );
        if from >= to {
            return Ok(());
        }
        let mut playing = match self.playing.take() {
            Some(p) => p,
            None => self.play(),
        };
        let Playing {
            window,
            stretch,
            chain,
            fed,
            ..
        } = &mut playing;
        let s = &self.sound;
        let rate = RATE as f64;
        let first = (s.skip * rate).round() as i64;
        let mut read = |i: i64| window.frame(&s.src, samples, i);
        // its k-th frame before its effects, read in order
        let mut source = |k: i64| {
            if s.map.is_empty() {
                read(first + k)
            } else {
                stretch.frame(s, k, &mut read)
            }
        };
        // read ahead by what its effects hold back
        let delay = chain.delay() as i64;
        for n in from..to {
            // frames since the sound began
            let k = n - self.start;
            let x = if chain.is_empty() {
                source(k)
            } else {
                let mut y = [0.0; 2];
                while *fed <= k + delay {
                    let x = if *fed < self.last {
                        source(*fed)
                    } else {
                        [0.0; 2]
                    };
                    y = chain.frame(x);
                    *fed += 1;
                }
                y
            };
            let t = k.min(self.last) as f64 / rate;
            let g = (s.level(t) * s.fade(t, self.len)) as f32;
            let o = (n - at) as usize * CHANNELS;
            out[o] += x[0] * g;
            out[o + 1] += x[1] * g;
        }
        if let Some(e) = window.failed.take() {
            return Err(e);
        }
        // one heard to its end lets go of all it held
        if to < self.end {
            self.playing = Some(playing);
        }
        Ok(())
    }
}

/// The mix of a film's sounds, given a stretch at a time in order. A sound holds a few blocks of its file and its
/// effects' state only while it is heard, so what a mix holds follows how many sounds are heard at once, never how
/// long the film or its files are, and is counted in the process's ledger. Whatever the stretches, the samples are
/// the same.
pub struct Mixer {
    voices: Vec<Voice>,
    frames: usize,
    at: usize,
}

impl Mixer {
    /// The mix of `sounds` over the film's seconds [from, from + len). A sound with no samples fails it unless it is
    /// a video's own (a video with no sound track). None when no sound plays in the stretch.
    pub fn new(
        sounds: &[Sound],
        samples: &mut dyn Samples,
        from: f64,
        len: f64,
    ) -> Result<Option<Self>, String> {
        let frames = (len * RATE as f64).ceil().max(0.0) as usize;
        let mut voices = Vec::new();
        for s in sounds {
            let have = samples.frames(&s.src)?;
            if have == 0 {
                if s.video {
                    continue;
                }
                return Err(format!("sound {} has no samples", s.src));
            }
            let voice = Voice::new(s, have, from, frames as i64);
            if voice.begin < voice.end {
                voices.push(voice);
            }
        }
        Ok((!voices.is_empty()).then_some(Self {
            voices,
            frames,
            at: 0,
        }))
    }

    /// Frames the whole mix has.
    pub fn frames(&self) -> usize {
        self.frames
    }

    /// Fills `out` with the mix's next frames; answers how many, 0 once it is over.
    pub fn fill(&mut self, samples: &mut dyn Samples, out: &mut [f32]) -> Result<usize, String> {
        let frames = (out.len() / CHANNELS).min(self.frames - self.at);
        let out = &mut out[..frames * CHANNELS];
        out.fill(0.0);
        for v in &mut self.voices {
            v.add(samples, self.at as i64, out)?;
        }
        self.at += frames;
        Ok(frames)
    }
}

/// Frames of a film's sound mixed at once: 0.2 s, a whole number of microseconds, as WebCodecs counts time.
pub const STRETCH: usize = RATE as usize / 5;

/// A film's sound as an export writes it, a stretch at a time: its mix through the composition's master, and the
/// loudness that comes to.
pub struct FilmSound {
    mixer: Mixer,
    mastering: Mastering,
    meter: Meter,
    raw: Vec<f32>,
    limited: Option<f64>,
}

impl FilmSound {
    /// The sound over the film's seconds [from, from + len), as [`Mixer::new`] takes them.
    pub fn new(
        sounds: &[Sound],
        samples: &mut dyn Samples,
        from: f64,
        len: f64,
        master: &crate::sounds::Master,
    ) -> Result<Option<Self>, String> {
        Ok(Mixer::new(sounds, samples, from, len)?.map(|mixer| Self {
            mixer,
            mastering: Mastering::of(master),
            meter: Meter::default(),
            raw: vec![0.0; STRETCH * CHANNELS],
            limited: None,
        }))
    }

    /// Frames it has in all.
    pub fn frames(&self) -> usize {
        self.mixer.frames()
    }

    /// Puts its next samples in `out`, in place of what is there: about [`STRETCH`] frames, fewer at either end, where
    /// a limiter holds some back. False, with none, once it is over.
    pub fn next(&mut self, samples: &mut dyn Samples, out: &mut Vec<f32>) -> Result<bool, String> {
        out.clear();
        while out.is_empty() && self.limited.is_none() {
            let n = self.mixer.fill(samples, &mut self.raw)?;
            self.mastering.push(&self.raw[..n * CHANNELS], out);
            if n == 0 {
                self.limited = Some(self.mastering.finish(out));
            }
            self.meter.push(out);
        }
        Ok(!out.is_empty())
    }

    /// Its loudness, and the deepest its master's limiter went, in dB, once it is over.
    pub fn finish(self) -> (Measure, f64) {
        (self.meter.finish(), self.limited.unwrap_or(0.0))
    }
}

/// The mix of `sounds` over the film's seconds [from, from + len), whole ([`Mixer`]): stereo samples at [`RATE`],
/// interleaved. `samples` gives each sound's decoded samples by its `src`.
pub fn mix<'a>(
    sounds: &[Sound],
    samples: impl Fn(&str) -> Option<&'a [f32]>,
    from: f64,
    len: f64,
) -> Result<Option<Vec<f32>>, String> {
    let mut samples = Held(samples);
    let Some(mut mixer) = Mixer::new(sounds, &mut samples, from, len)? else {
        return Ok(None);
    };
    let mut out = vec![0f32; mixer.frames() * CHANNELS];
    mixer.fill(&mut samples, &mut out)?;
    Ok(Some(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A sound's k-th frame, read in order.
    type Frames<'a> = Box<dyn FnMut(i64) -> [f32; 2] + 'a>;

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

    /// a sine at `hz` on both channels for `seconds`
    fn sine(hz: f64, seconds: f64) -> Vec<f32> {
        (0..(seconds * RATE as f64) as usize)
            .flat_map(|i| {
                let v = (std::f64::consts::TAU * hz * i as f64 / RATE as f64).sin() as f32 * 0.5;
                [v, v]
            })
            .collect()
    }

    /// upward zero crossings a second of the left channel over [a, b) seconds
    fn pitch(mix: &[f32], a: f64, b: f64) -> f64 {
        let (i, j) = ((a * RATE as f64) as usize, (b * RATE as f64) as usize);
        let ups = (i + 1..j)
            .filter(|&n| mix[(n - 1) * CHANNELS] < 0.0 && mix[n * CHANNELS] >= 0.0)
            .count();
        ups as f64 / (b - a)
    }

    fn timed(map: Vec<(f64, f64)>, pitch: Pitch, dur: f64) -> Sound {
        Sound {
            src: "a".into(),
            dur: Some(dur),
            map,
            pitch,
            ..Default::default()
        }
    }

    #[test]
    fn at_twice_the_speed_a_tone_keeps_its_pitch_or_rises_an_octave() {
        let a = sine(440.0, 4.0);
        // 4 s of file in 2 s
        let map = vec![(0.0, 0.0), (2.0, 4.0)];
        let kept = mix(
            &[timed(map.clone(), Pitch::Keep, 2.0)],
            |_| Some(&a[..]),
            0.0,
            2.0,
        )
        .unwrap()
        .unwrap();
        let hz = pitch(&kept, 0.2, 1.8);
        assert!((hz - 440.0).abs() < 5.0, "kept at {hz} Hz");
        let level = kept[(RATE as usize) * CHANNELS..(RATE as usize + 4800) * CHANNELS]
            .iter()
            .fold(0f32, |m, v| m.max(v.abs()));
        assert!((level - 0.5).abs() < 0.05, "level {level}");
        let shifted = mix(&[timed(map, Pitch::Shift, 2.0)], |_| Some(&a[..]), 0.0, 2.0)
            .unwrap()
            .unwrap();
        let hz = pitch(&shifted, 0.2, 1.8);
        assert!((hz - 880.0).abs() < 5.0, "shifted to {hz} Hz");
    }

    #[test]
    fn at_its_own_speed_the_map_plays_the_file_as_it_is() {
        let a: Vec<f32> = (0..2 * RATE as usize)
            .flat_map(|i| [(i % 97) as f32, 1.0])
            .collect();
        let plain = mix(
            &[Sound {
                src: "a".into(),
                skip: 0.5,
                dur: Some(1.0),
                ..Default::default()
            }],
            |_| Some(&a[..]),
            0.0,
            1.0,
        )
        .unwrap()
        .unwrap();
        let mapped = mix(
            &[timed(vec![(0.0, 0.5), (1.0, 1.5)], Pitch::Keep, 1.0)],
            |_| Some(&a[..]),
            0.0,
            1.0,
        )
        .unwrap()
        .unwrap();
        let worst = plain
            .iter()
            .zip(&mapped)
            .map(|(x, y)| (x - y).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-3, "worst {worst}");
    }

    #[test]
    fn a_held_stretch_is_silent_and_a_stretch_mixed_alone_is_the_whole_mix_there() {
        let a = sine(220.0, 6.0);
        // 1 s at 1.5×, held for a second, then 1 s at 0.5×
        let s = timed(
            vec![(0.0, 0.0), (1.0, 1.5), (2.0, 1.5), (3.0, 2.0)],
            Pitch::Keep,
            3.0,
        );
        let whole = mix(std::slice::from_ref(&s), |_| Some(&a[..]), 0.0, 3.0)
            .unwrap()
            .unwrap();
        assert!(
            whole[(1.2 * RATE as f64) as usize * CHANNELS..(1.8 * RATE as f64) as usize * CHANNELS]
                .iter()
                .all(|v| *v == 0.0)
        );
        let hz = pitch(&whole, 2.2, 2.9);
        assert!((hz - 220.0).abs() < 5.0, "slowed at {hz} Hz");
        let part = mix(std::slice::from_ref(&s), |_| Some(&a[..]), 2.3, 0.4)
            .unwrap()
            .unwrap();
        let o = (2.3 * RATE as f64).round() as usize * CHANNELS;
        let worst = part
            .iter()
            .zip(&whole[o..])
            .map(|(x, y)| (x - y).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-6, "worst {worst}");
    }

    fn wave(f: f64, amp: f32, seconds: f64) -> Vec<f32> {
        (0..(seconds * RATE as f64) as usize)
            .flat_map(|i| {
                let v =
                    amp * (2.0 * std::f64::consts::PI * f * i as f64 / RATE as f64).sin() as f32;
                [v, v]
            })
            .collect()
    }

    fn with(kind: &str, values: &[(&str, f64)]) -> Effect {
        Effect {
            kind: kind.into(),
            values: values
                .iter()
                .map(|(k, v)| (k.to_string(), crate::effects::Level::Still(*v)))
                .collect(),
            choice: None,
        }
    }

    fn peak(m: &[f32], from: f64, to: f64) -> f32 {
        let r = RATE as f64;
        m[(from * r) as usize * CHANNELS..(to * r) as usize * CHANNELS]
            .iter()
            .fold(0f32, |a, v| a.max(v.abs()))
    }

    #[test]
    fn a_sound_is_heard_through_its_effects_before_its_volume() {
        let pcm = wave(60.0, 0.5, 3.0);
        let s = Sound {
            src: "a".into(),
            at: 1.0,
            volume: Some(0.5),
            effects: vec![with("highPass", &[("frequency", 500.0), ("slope", 24.0)])],
            ..Default::default()
        };
        let m = mix(&[s], |_| Some(&pcm), 0.0, 4.0).unwrap().unwrap();
        assert!(peak(&m, 2.0, 4.0) < 0.25 * 0.01, "{}", peak(&m, 2.0, 4.0));
        assert_eq!(peak(&m, 0.0, 1.0), 0.0);
    }

    #[test]
    fn a_window_of_a_sound_with_effects_sounds_as_the_whole_mix_does_there() {
        // speech-like bursts through a gate and a compressor: state carries from one word to the next
        let mut pcm = wave(300.0, 0.6, 6.0);
        for (i, v) in pcm.iter_mut().enumerate() {
            if (i / CHANNELS / 12_000) % 2 == 1 {
                *v *= 0.01;
            }
        }
        let s = Sound {
            src: "a".into(),
            effects: vec![
                with("gate", &[("threshold", -30.0)]),
                with("compressor", &[("threshold", -20.0)]),
                // a large room: its tail from the words before is heard in the window, so it starts further back
                with("reverb", &[("size", 90.0), ("mix", 30.0)]),
            ],
            ..Default::default()
        };
        let whole = mix(std::slice::from_ref(&s), |_| Some(&pcm), 0.0, 6.0)
            .unwrap()
            .unwrap();
        let part = mix(std::slice::from_ref(&s), |_| Some(&pcm), 3.0, 1.0)
            .unwrap()
            .unwrap();
        let o = 3 * RATE as usize * CHANNELS;
        let worst = part
            .iter()
            .zip(&whole[o..])
            .fold(0f32, |a, (p, w)| a.max((p - w).abs()));
        assert!(worst < 1e-4, "{worst}");
    }

    #[test]
    fn a_rooms_tail_rings_on_past_the_end_of_its_sound() {
        let pcm = wave(440.0, 0.5, 1.0);
        let s = Sound {
            src: "a".into(),
            effects: vec![with("reverb", &[("size", 80.0), ("mix", 50.0)])],
            ..Default::default()
        };
        let m = mix(std::slice::from_ref(&s), |_| Some(&pcm), 0.0, 8.0)
            .unwrap()
            .unwrap();
        // the file ends at 1 s; its room is still heard after, and has faded by the end of its ring
        assert!(peak(&m, 1.05, 1.5) > 0.01, "{}", peak(&m, 1.05, 1.5));
        let ring = crate::effects::ring(&s.effects);
        assert!(ring > 1.0 && ring < 6.0, "{ring}");
        assert!(peak(&m, 1.0 + ring - 0.1, 8.0) < 1e-3);
        // with no room nothing is heard past its end
        let dry = Sound {
            effects: vec![],
            ..s
        };
        let m = mix(&[dry], |_| Some(&pcm), 0.0, 2.0).unwrap().unwrap();
        assert_eq!(peak(&m, 1.0, 2.0), 0.0);
    }

    #[test]
    fn a_limiter_on_a_sound_holds_it_without_moving_it_later() {
        let pcm = wave(997.0, 1.0, 2.0);
        let s = Sound {
            src: "a".into(),
            effects: vec![with("limiter", &[("ceiling", -6.0)])],
            ..Default::default()
        };
        let m = mix(&[s], |_| Some(&pcm), 0.0, 2.0).unwrap().unwrap();
        assert!(peak(&m, 0.5, 2.0) <= 0.502);
        // in step with its file: where the file crosses zero going up, so does the mix
        let k = (RATE as usize / 997) * 50;
        let at = (k..k + 100)
            .find(|&i| pcm[i * CHANNELS] <= 0.0 && pcm[(i + 1) * CHANNELS] > 0.0)
            .unwrap();
        assert!(
            m[at * CHANNELS] <= 0.01 && m[(at + 1) * CHANNELS] > 0.0,
            "{} {}",
            m[at * CHANNELS],
            m[(at + 1) * CHANNELS]
        );
    }

    /// The mix worked out with every file and the whole film in memory, one sound after another: what the mixer gives a
    /// stretch at a time must be to the bit.
    fn at_once<'a>(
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
            let read = |i: i64| -> [f32; 2] {
                if i < 0 || i as usize >= have {
                    return [0.0; 2];
                }
                let o = i as usize * CHANNELS;
                [pcm[o], pcm[o + 1]]
            };
            // how long it lasts, frames, and its k-th frame before its effects, read in order
            let (len, last, mut source): (f64, i64, Frames<'_>) = if !s.map.is_empty() {
                // along its map: as long as it lasts, its file read where the map says (silence past its end)
                let len = s.dur.unwrap_or_else(|| s.map.last().map_or(0.0, |p| p.0));
                let mut stretch = Stretch::default();
                let mut read = read;
                (
                    len,
                    (len * rate).round() as i64,
                    Box::new(move |k| stretch.frame(s, k, &mut read)),
                )
            } else {
                let first = (s.skip * rate).round() as i64;
                let last = if dur.is_finite() {
                    ((dur * rate).round() as i64).min(have as i64 - first)
                } else {
                    have as i64 - first
                };
                (dur, last, Box::new(move |k| read(first + k)))
            };
            // a room in its effects rings on past its last frame, at the gain the sound ended with
            let ring = (crate::effects::ring(&s.effects) * rate).ceil() as i64;
            let (begin, end) = (start.max(0), (start + last + ring).min(frames as i64));
            if begin >= end {
                continue;
            }
            // its effects, run from a little before the first frame heard here (`Chain::preroll`) and read ahead by their delay
            let mut chain = Chain::new(&s.effects);
            let delay = chain.delay() as i64;
            let mut fed = 0;
            if !chain.is_empty() {
                fed = (begin - start - (chain.preroll() * rate) as i64).max(0);
                chain.restart(fed);
            }
            for n in begin..end {
                // frames since the sound began
                let k = n - start;
                let x = if chain.is_empty() {
                    source(k)
                } else {
                    let mut y = [0.0; 2];
                    while fed <= k + delay {
                        let x = if fed < last { source(fed) } else { [0.0; 2] };
                        y = chain.frame(x);
                        fed += 1;
                    }
                    y
                };
                let t = k.min(last) as f64 / rate;
                let g = (s.level(t) * s.fade(t, len)) as f32;
                let o = n as usize * CHANNELS;
                out[o] += x[0] * g;
                out[o + 1] += x[1] * g;
                any = true;
            }
        }
        Ok(any.then_some(out))
    }

    /// xorshift: the same films every run
    struct Dice(u64);

    impl Dice {
        fn roll(&mut self) -> f64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 >> 11) as f64 / (1u64 << 53) as f64
        }

        fn within(&mut self, a: f64, b: f64) -> f64 {
            a + (b - a) * self.roll()
        }

        fn pick<T: Clone>(&mut self, of: &[T]) -> T {
            of[(self.roll() * of.len() as f64) as usize].clone()
        }

        fn sound(&mut self) -> Sound {
            let mut maybe = |chance: f64, a: f64, b: f64| {
                let v = self.within(a, b);
                (self.roll() < chance).then_some(v)
            };
            let mut s = Sound {
                at: maybe(1.0, -1.0, 2.0).unwrap(),
                skip: maybe(0.5, 0.0, 1.0).unwrap_or(0.0),
                dur: maybe(0.8, 0.01, 2.0),
                volume: maybe(0.5, 0.0, 2.0),
                fade_in: maybe(0.4, 0.0, 0.5),
                fade_out: maybe(0.4, 0.0, 0.5),
                ..Default::default()
            };
            s.src = self.pick(&["a", "b"]).into();
            if self.roll() < 0.3 {
                s.gain = (0..4)
                    .map(|k| (k as f64 * 0.3, self.within(0.0, 1.5)))
                    .collect();
            }
            if self.roll() < 0.5 {
                let (mut t, mut f) = (0.0, self.within(0.0, 1.0));
                s.map.push((t, f));
                for _ in 0..3 {
                    let d = self.within(0.05, 0.6);
                    t += d;
                    f += d * self.pick(&[0.0, 0.5, 1.0, 1.7, 7.0, 100.0, -1.0]);
                    s.map.push((t, f));
                }
                s.pitch = self.pick(&[Pitch::Keep, Pitch::Shift]);
            }
            let effects = [
                with("highPass", &[("frequency", 300.0), ("slope", 24.0)]),
                with("compressor", &[("threshold", -20.0)]),
                with("reverb", &[("size", 60.0), ("mix", 30.0)]),
                with("limiter", &[("ceiling", -6.0)]),
                with("echo", &[("time", 120.0), ("mix", 40.0)]),
                with("pitchShift", &[("semitones", 3.0), ("mix", 100.0)]),
            ];
            while s.effects.len() < 3 && self.roll() < 0.3 {
                s.effects.push(self.pick(&effects));
            }
            s
        }
    }

    #[test]
    fn a_monkeys_mix_is_the_same_to_the_bit_however_it_is_cut() {
        let mut dice = Dice(0x9e37_79b9_7f4a_7c15);
        let mut noise = |seconds: f64| -> Vec<f32> {
            (0..(seconds * RATE as f64) as usize * CHANNELS)
                .map(|_| dice.within(-0.5, 0.5) as f32)
                .collect()
        };
        let (a, b) = (noise(3.3), noise(0.7));
        let samples = |src: &str| Some(if src == "a" { &a[..] } else { &b[..] });
        let mut heard = 0;
        for film in 0..40 {
            let sounds: Vec<Sound> = (0..1 + film % 5).map(|_| dice.sound()).collect();
            for e in sounds.iter().flat_map(|s| &s.effects) {
                assert!(!Chain::new(std::slice::from_ref(e)).is_empty(), "{e:?}");
            }
            let (from, len) = (dice.pick(&[0.0, 0.4]), dice.within(0.01, 2.5));
            let want = at_once(&sounds, samples, from, len).unwrap();
            let mut held = Held(samples);
            let mixer = Mixer::new(&sounds, &mut held, from, len).unwrap();
            assert_eq!(mixer.is_some(), want.is_some(), "film {film}: {sounds:?}");
            let (Some(mut mixer), Some(want)) = (mixer, want) else {
                continue;
            };
            heard += 1;
            let mut got = Vec::new();
            loop {
                let mut part = vec![f32::NAN; dice.within(1.0, 30_000.0) as usize * CHANNELS];
                let n = mixer.fill(&mut held, &mut part).unwrap();
                if n == 0 {
                    break;
                }
                got.extend_from_slice(&part[..n * CHANNELS]);
            }
            let bits = |m: &[f32]| m.iter().map(|v| v.to_bits()).collect::<Vec<_>>();
            assert!(bits(&got) == bits(&want), "film {film}: {sounds:?}");
        }
        assert!(heard > 20, "{heard} films had sound");
    }

    /// A recording as long as asked, made as it is read; it counts what was read of it.
    struct Recording {
        frames: usize,
        read: usize,
        most: usize,
        broken: bool,
    }

    impl Samples for Recording {
        fn frames(&mut self, _: &str) -> Result<usize, String> {
            Ok(self.frames)
        }

        fn read(&mut self, src: &str, at: usize, out: &mut [f32]) -> Result<(), String> {
            if self.broken {
                return Err(format!("{src}: gone"));
            }
            assert!(at + out.len() / CHANNELS <= self.frames);
            self.read += out.len() / CHANNELS;
            self.most = self.most.max(out.len() / CHANNELS);
            for (k, v) in out.iter_mut().enumerate() {
                *v = ((at * CHANNELS + k) % 997) as f32 / 997.0;
            }
            Ok(())
        }
    }

    fn recording(seconds: usize) -> Recording {
        Recording {
            frames: seconds * RATE as usize,
            read: 0,
            most: 0,
            broken: false,
        }
    }

    #[test]
    fn a_mix_reads_what_the_film_plays_of_a_file_and_holds_a_few_blocks_of_it() {
        let map = vec![(0.0, 7000.0), (3.0, 7006.0)];
        for s in [
            Sound {
                skip: 7000.0,
                dur: Some(3.0),
                ..Default::default()
            },
            timed(map, Pitch::Keep, 3.0),
        ] {
            // two hours, of which 3 s (6 s at twice the speed) are heard
            let mut file = recording(7200);
            let mut mixer = Mixer::new(&[s], &mut file, 0.0, 10.0).unwrap().unwrap();
            let mut part = vec![0f32; 4800 * CHANNELS];
            while mixer.fill(&mut file, &mut part).unwrap() > 0 {
                let Some(p) = &mixer.voices[0].playing else {
                    continue;
                };
                let held: usize = p.window.blocks.iter().map(|b| size_of_val(&b.1[..])).sum();
                assert!(p.window.blocks.len() <= BLOCKS);
                assert!(held as u64 <= p._held.bytes(), "in the account");
            }
            assert!(
                file.most <= BLOCK && file.read < 10 * RATE as usize,
                "{}",
                file.read
            );
            assert!(mixer.voices[0].playing.is_none(), "let go once heard");
        }
    }

    #[test]
    fn a_films_sound_comes_mastered_whole_and_measured() {
        let pcm = wave(300.0, 0.5, 2.0);
        let master = crate::sounds::Master {
            gain: Some(9.0),
            true_peak: Some(-3.0),
            ..Default::default()
        };
        let sounds = [Sound {
            src: "a".into(),
            at: 0.3,
            ..Default::default()
        }];
        // shorter than the limiter looks ahead, less than a stretch, exactly some, and more
        for len in [0.001, 0.1, 0.4, 2.123] {
            let mut want = mix(&sounds, |_| Some(&pcm), 0.3, len).unwrap().unwrap();
            let limited = crate::loudness::master(&mut want, &master);
            let mut held = Held(|_: &str| Some(&pcm[..]));
            let film = FilmSound::new(&sounds, &mut held, 0.3, len, &master).unwrap();
            let (mut film, mut got, mut part) = (film.unwrap(), Vec::new(), Vec::new());
            while film.next(&mut held, &mut part).unwrap() {
                got.extend_from_slice(&part);
            }
            assert!(got == want, "{len} s");
            assert_eq!(film.finish(), (crate::loudness::measure(&want), limited));
        }
    }

    #[test]
    fn a_file_that_cannot_be_read_fails_the_mix() {
        let s = Sound {
            src: "a.f32".into(),
            ..Default::default()
        };
        let mut file = recording(2);
        let mut mixer = Mixer::new(&[s], &mut file, 0.0, 2.0).unwrap().unwrap();
        let mut part = vec![0f32; BLOCK * CHANNELS];
        mixer.fill(&mut file, &mut part).unwrap();
        file.broken = true;
        assert_eq!(mixer.fill(&mut file, &mut part), Err("a.f32: gone".into()));
    }
}
