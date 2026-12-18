//! A sound's noise taken out off line (docs/decisions/media.md#denoise): 48 kHz stereo samples in, the same out, each
//! channel through a speech model and lined up with the input again, so nothing moves later. Two models:
//! DeepFilterNet3 (Schröter et al. 2023, MIT or Apache-2.0, code and weights) in pure Rust through tract, a full-band
//! deep filter that keeps a voice's highs, and RNNoise (Valin 2018, BSD-3-Clause) through nnnoiseless, a small
//! recurrent network built in, for when the larger one is not fetched or a quick pass will do. The work is done once
//! for a file and kept (ops/denoise.ts), as a conformed sound is: a model's cost is in the fetch and the first pass, not
//! in every playback.
use std::path::Path;

use deep_filter_rt::tract::{DfParams, DfTract, RuntimeParams};
use ndarray::Array2;

/// The rate and channels every sound is conformed to before it is mixed (ops/sound-conform.ts).
pub const RATE: usize = 48_000;
pub const CHANNELS: usize = 2;
/// The most a model lowers anything, dB: at or above it nothing is held back.
pub const FULL: f64 = 100.0;

/// Which model runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Model {
    DeepFilterNet3,
    RnNoise,
}

impl Model {
    /// The model named as a `<Denoise>`'s `model` names it.
    pub fn named(name: &str) -> Option<Model> {
        match name {
            "deepFilterNet3" => Some(Model::DeepFilterNet3),
            "rnnoise" => Some(Model::RnNoise),
            _ => None,
        }
    }
}

/// Where DeepFilterNet3's files are read from: its folder (config.ini, enc.onnx, erb_dec.onnx, df_dec.onnx), or its
/// copy built into the crate, which only tests use so the shipped program carries none of it.
pub enum Weights<'a> {
    Folder(&'a Path),
    /// for tests: the shipped program reads a folder
    BuiltIn,
}

/// Samples ([`RATE`], [`CHANNELS`] interleaved) through a model a stretch at a time, so a long file is never held whole:
/// what comes out is lined up with what went in, the model's delay taken off.
pub struct Denoiser {
    run: Run,
    /// interleaved frames in, not a whole hop yet
    pending: Vec<f32>,
    /// the model's delay, in frames
    delay: usize,
    /// frames of output still to drop at the front: the delay, until it has passed
    late: usize,
    /// frames in, and frames out so far
    frames_in: usize,
    frames_out: usize,
}

enum Run {
    DeepFilter {
        df: Box<DfTract>,
        noisy: Array2<f32>,
        clean: Array2<f32>,
    },
    RnNoise {
        states: Vec<Box<nnnoiseless::DenoiseState<'static>>>,
        /// the hop before, which is what comes out with this one's output, kept to mix back in
        before: Vec<f32>,
        keep: f32,
    },
}

/// RNNoise was trained on 16-bit levels.
const SCALE: f32 = 32768.0;

impl Denoiser {
    /// A model lowering anything at most `reduce` dB (at [`FULL`] or more, as far as it goes).
    pub fn new(model: Model, reduce: f64, weights: Weights) -> Result<Denoiser, String> {
        let (run, late) = match model {
            Model::RnNoise => (
                Run::RnNoise {
                    states: (0..CHANNELS)
                        .map(|_| nnnoiseless::DenoiseState::new())
                        .collect(),
                    before: vec![0.0; nnnoiseless::DenoiseState::FRAME_SIZE * CHANNELS],
                    // it takes no limit of its own: one is made by adding back the share of the input the limit keeps,
                    // as DeepFilterNet's own limit does
                    keep: if reduce >= FULL {
                        0.0
                    } else {
                        10f64.powf(-reduce / 20.0) as f32
                    },
                },
                // its output is one frame late
                nnnoiseless::DenoiseState::FRAME_SIZE,
            ),
            Model::DeepFilterNet3 => {
                let params = match weights {
                    Weights::Folder(dir) => {
                        DfParams::new(dir).map_err(|e| format!("DeepFilterNet3's files: {e:#}"))?
                    }
                    Weights::BuiltIn => DfParams::default(),
                };
                let mut rp = RuntimeParams::default_with_ch(CHANNELS);
                rp.atten_lim_db = reduce.min(FULL) as f32;
                let df = DfTract::new(params, &rp).map_err(|e| format!("DeepFilterNet3: {e:#}"))?;
                let (hop, late) = (df.hop_size, df.delay());
                (
                    Run::DeepFilter {
                        df: Box::new(df),
                        noisy: Array2::zeros((CHANNELS, hop)),
                        clean: Array2::zeros((CHANNELS, hop)),
                    },
                    late,
                )
            }
        };
        Ok(Denoiser {
            run,
            pending: vec![],
            delay: late,
            late,
            frames_in: 0,
            frames_out: 0,
        })
    }

    fn hop(&self) -> usize {
        match &self.run {
            Run::DeepFilter { noisy, .. } => noisy.ncols(),
            Run::RnNoise { .. } => nnnoiseless::DenoiseState::FRAME_SIZE,
        }
    }

    /// Takes `pcm` in and adds what is ready to `out`.
    pub fn push(&mut self, pcm: &[f32], out: &mut Vec<f32>) -> Result<(), String> {
        self.frames_in += pcm.len() / CHANNELS;
        self.pending.extend_from_slice(pcm);
        self.drain(out)
    }

    /// Adds the rest to `out`: as many frames, all told, as went in.
    pub fn finish(mut self, out: &mut Vec<f32>) -> Result<(), String> {
        let (hop, total) = (self.hop(), self.frames_in);
        let tail = (self.delay + hop) * CHANNELS;
        self.pending.extend(std::iter::repeat_n(0.0, tail));
        self.drain(out)?;
        out.truncate(out.len() - (self.frames_out - total.min(self.frames_out)) * CHANNELS);
        Ok(())
    }

    fn drain(&mut self, out: &mut Vec<f32>) -> Result<(), String> {
        let hop = self.hop();
        let mut at = 0;
        let mut got = vec![0f32; hop * CHANNELS];
        while self.pending.len() - at >= hop * CHANNELS {
            let x = &self.pending[at..at + hop * CHANNELS];
            match &mut self.run {
                Run::DeepFilter { df, noisy, clean } => {
                    for j in 0..hop {
                        for c in 0..CHANNELS {
                            noisy[[c, j]] = x[j * CHANNELS + c];
                        }
                    }
                    df.process(noisy.view(), clean.view_mut())
                        .map_err(|e| format!("DeepFilterNet3: {e:#}"))?;
                    for j in 0..hop {
                        for c in 0..CHANNELS {
                            got[j * CHANNELS + c] = clean[[c, j]];
                        }
                    }
                }
                Run::RnNoise {
                    states,
                    before,
                    keep,
                } => {
                    const N: usize = nnnoiseless::DenoiseState::FRAME_SIZE;
                    let (mut one, mut clean) = ([0f32; N], [0f32; N]);
                    for (c, st) in states.iter_mut().enumerate() {
                        for (j, v) in one.iter_mut().enumerate() {
                            *v = x[j * CHANNELS + c] * SCALE;
                        }
                        st.process_frame(&mut clean, &one);
                        for (j, v) in clean.iter().enumerate() {
                            let i = j * CHANNELS + c;
                            got[i] = v / SCALE * (1.0 - *keep) + before[i] * *keep;
                        }
                    }
                    before.copy_from_slice(x);
                }
            }
            // the first `late` frames come before the input's first: dropped
            let skip = self.late.min(hop);
            self.late -= skip;
            out.extend_from_slice(&got[skip * CHANNELS..]);
            self.frames_out += hop - skip;
            at += hop * CHANNELS;
        }
        self.pending.drain(..at);
        Ok(())
    }
}

/// `pcm` (interleaved stereo at [`RATE`]) with its noise taken out, lowered at most `reduce` dB, as long as it came and
/// lined up with it.
pub fn denoise(
    model: Model,
    pcm: &[f32],
    reduce: f64,
    weights: Weights,
) -> Result<Vec<f32>, String> {
    let mut d = Denoiser::new(model, reduce, weights)?;
    let mut out = Vec::with_capacity(pcm.len());
    d.push(pcm, &mut out)?;
    d.finish(&mut out)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Stereo noise, the same each run.
    fn noise(seconds: f64, level: f32) -> Vec<f32> {
        let mut s = 0x2545_f491_4f6c_dd1du64;
        (0..(seconds * RATE as f64) as usize * CHANNELS)
            .map(|_| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                ((s >> 40) as f32 / (1u64 << 24) as f32 * 2.0 - 1.0) * level
            })
            .collect()
    }
    fn rms(v: &[f32]) -> f64 {
        (v.iter().map(|x| (*x as f64).powi(2)).sum::<f64>() / v.len().max(1) as f64).sqrt()
    }

    #[test]
    fn each_model_takes_steady_noise_down_and_gives_back_as_many_samples() {
        // white noise is not what RNNoise learned from (it has rooms, fans and streets), so it is lowered less: 6 dB at
        // a level it takes for noise under a voice; DeepFilterNet3 takes most of it away
        for (model, level, most) in [
            (Model::RnNoise, 0.03, 0.5),
            (Model::DeepFilterNet3, 0.1, 0.1),
        ] {
            let x = noise(3.0, level);
            let y = denoise(model, &x, FULL, Weights::BuiltIn).unwrap();
            assert_eq!(y.len(), x.len(), "{model:?}");
            let (a, b) = (rms(&x[RATE * CHANNELS..]), rms(&y[RATE * CHANNELS..]));
            assert!(b < a * most, "{model:?}: {a} → {b}");
        }
    }

    #[test]
    fn a_limit_of_nothing_gives_back_the_input_in_place() {
        // what each model's delay is taken off against: with nothing lowered the output is the input, sample for sample
        let x = noise(1.0, 0.1);
        for model in [Model::RnNoise, Model::DeepFilterNet3] {
            let y = denoise(model, &x, 0.0, Weights::BuiltIn).unwrap();
            let off = x
                .iter()
                .zip(&y)
                .skip(RATE / 10 * CHANNELS)
                .map(|(a, b)| (a - b).abs())
                .fold(0.0f32, f32::max);
            assert!(off < 1e-3, "{model:?}: {off}");
        }
    }

    #[test]
    fn a_limit_keeps_that_share_of_the_noise() {
        let x = noise(3.0, 0.1);
        let y = denoise(Model::RnNoise, &x, 12.0, Weights::BuiltIn).unwrap();
        let ratio = rms(&y[RATE * CHANNELS..]) / rms(&x[RATE * CHANNELS..]);
        // at least the 12 dB share is kept, and less than all of it
        assert!(
            ratio > 10f64.powf(-12.0 / 20.0) * 0.9 && ratio < 0.9,
            "{ratio}"
        );
    }

    #[test]
    fn a_sound_taken_in_stretches_comes_out_as_taken_whole() {
        let x = noise(1.3, 0.03);
        for model in [Model::RnNoise, Model::DeepFilterNet3] {
            let whole = denoise(model, &x, 30.0, Weights::BuiltIn).unwrap();
            let mut d = Denoiser::new(model, 30.0, Weights::BuiltIn).unwrap();
            let mut parts = vec![];
            // stretches that end mid-hop
            for c in x.chunks(777 * CHANNELS) {
                d.push(c, &mut parts).unwrap();
            }
            d.finish(&mut parts).unwrap();
            assert_eq!(parts, whole, "{model:?}");
        }
    }
}
