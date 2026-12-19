//! A sound's noise taken out off line (docs/decisions/media.md#denoise): 48 kHz stereo samples in, the same out, each
//! channel through a speech model and lined up with the input again, so nothing moves later. Two models:
//! DeepFilterNet3 (Schröter et al. 2023, MIT or Apache-2.0, code and weights) in pure Rust through tract, a full-band
//! deep filter that keeps a voice's highs, and RNNoise (Valin 2018, BSD-3-Clause) through nnnoiseless, a small
//! recurrent network built in, for when the larger one is not fetched or a quick pass will do. The work is done once
//! for a file and kept (ops/denoise.ts), as a conformed sound is: a model's cost is in the fetch and the first pass, not
//! in every playback.
use std::path::Path;

use deep_filter_rt::tract::{DfParams, DfTract, RuntimeParams};

#[cfg(target_arch = "wasm32")]
mod web;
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
#[derive(Clone, Copy)]
pub enum Weights<'a> {
    Folder(&'a Path),
    /// its files' bytes, where there is no folder to read (the browser's build)
    Bytes(&'a ModelFiles),
    /// for tests: the shipped program reads a folder, and so carries none of it (8 MB of weights)
    #[cfg(test)]
    BuiltIn,
}

/// DeepFilterNet3's four files, read.
pub struct ModelFiles {
    pub config: Vec<u8>,
    pub enc: Vec<u8>,
    pub erb_dec: Vec<u8>,
    pub df_dec: Vec<u8>,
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
    /// channels the model runs on: 1 when both are the same (a mono recording conformed to stereo), its left run once
    /// and given to both, which is what running each would give at half the work
    lanes: usize,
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
        Denoiser::with_channels(model, reduce, weights, false)
    }

    /// As [`Denoiser::new`]; `same`: both channels of what will be pushed are the same throughout, so the model runs
    /// on one and its output is given to both ([`same_channels`] says whether they are).
    pub fn with_channels(
        model: Model,
        reduce: f64,
        weights: Weights,
        same: bool,
    ) -> Result<Denoiser, String> {
        let lanes = if same { 1 } else { CHANNELS };
        let (run, late) = match model {
            Model::RnNoise => (
                Run::RnNoise {
                    states: (0..lanes)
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
                    Weights::Bytes(f) => DfParams::from_bytes(
                        &f.config,
                        f.enc.clone(),
                        f.erb_dec.clone(),
                        f.df_dec.clone(),
                    )
                    .map_err(|e| format!("DeepFilterNet3's files: {e:#}"))?,
                    #[cfg(test)]
                    Weights::BuiltIn => DfParams::default(),
                };
                let mut rp = RuntimeParams::default_with_ch(lanes);
                rp.atten_lim_db = reduce.min(FULL) as f32;
                let df = DfTract::new(params, &rp).map_err(|e| format!("DeepFilterNet3: {e:#}"))?;
                let (hop, late) = (df.hop_size, df.delay());
                (
                    Run::DeepFilter {
                        df: Box::new(df),
                        noisy: Array2::zeros((lanes, hop)),
                        clean: Array2::zeros((lanes, hop)),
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
            lanes,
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
                        for c in 0..self.lanes {
                            noisy[[c, j]] = x[j * CHANNELS + c];
                        }
                    }
                    df.process(noisy.view(), clean.view_mut())
                        .map_err(|e| format!("DeepFilterNet3: {e:#}"))?;
                    for j in 0..hop {
                        for c in 0..CHANNELS {
                            got[j * CHANNELS + c] = clean[[c.min(self.lanes - 1), j]];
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
                        // one lane: its output is both channels'
                        for c in if self.lanes == 1 {
                            0..CHANNELS
                        } else {
                            c..c + 1
                        } {
                            for (j, v) in clean.iter().enumerate() {
                                let i = j * CHANNELS + c;
                                got[i] = v / SCALE * (1.0 - *keep) + before[i] * *keep;
                            }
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

/// A long sound is taken out a block at a time, each on its own and so on any core: [`BLOCK`] frames, run in from
/// [`RUN_IN`] frames before (so the model's recurrent state has settled on the sound there, and the block's first
/// frames sound as they would mid-file), and run [`SEAM`] frames past its end, where it is faded into the next block's
/// start. The blocks are the file's, never the number of cores', so a file comes out the same on every computer.
pub const BLOCK: usize = 300 * RATE;
pub const RUN_IN: usize = 2 * RATE;
pub const SEAM: usize = RATE / 100;

/// How many blocks a sound of `total` frames is taken out in.
pub fn blocks(total: usize) -> usize {
    total.div_ceil(BLOCK).max(1)
}

/// The frames of the sound block `k` reads, [from, to), of a sound of `total` frames.
pub fn block_input(k: usize, total: usize) -> (usize, usize) {
    let (a, b) = (k * BLOCK, ((k + 1) * BLOCK).min(total));
    (a.saturating_sub(RUN_IN), (b + SEAM).min(total))
}

/// Block `k` taken out as its input comes, a stretch at a time, from the first frame [`block_input`] names: what comes
/// out is its own frames, then the ones it runs past its end (the seam [`fade`] joins the next block over).
pub struct Block {
    d: Denoiser,
    /// samples of the run-in still to drop
    drop: usize,
    got: Vec<f32>,
}

impl Block {
    /// `same`: both channels of its input are the same throughout ([`same_channels`]).
    pub fn new(
        model: Model,
        reduce: f64,
        weights: Weights,
        k: usize,
        same: bool,
    ) -> Result<Block, String> {
        Ok(Block {
            d: Denoiser::with_channels(model, reduce, weights, same)?,
            drop: (k * BLOCK).min(RUN_IN) * CHANNELS,
            got: vec![],
        })
    }

    pub fn push(&mut self, pcm: &[f32], out: &mut Vec<f32>) -> Result<(), String> {
        self.got.clear();
        self.d.push(pcm, &mut self.got)?;
        self.keep(out);
        Ok(())
    }

    pub fn finish(self, out: &mut Vec<f32>) -> Result<(), String> {
        let (mut got, mut drop) = (self.got, self.drop);
        got.clear();
        self.d.finish(&mut got)?;
        keep(&got, &mut drop, out);
        Ok(())
    }

    fn keep(&mut self, out: &mut Vec<f32>) {
        keep(&self.got, &mut self.drop, out);
    }
}

/// Block `k` of a sound of `total` frames taken out as its input comes, what comes out sorted by where it goes: its own
/// frames past the [`SEAM`] it starts with, in order, to be written from [`Placed::start`] on; its first frames and those
/// it runs past its end kept for the seams ([`Seam`]), which [`fade`] joins once the blocks on both sides are done. So
/// a block is written as it is worked out, wherever the file is (a desktop's disk, a browser's storage), and never held.
pub struct Placed {
    block: Block,
    /// the sample of the file its own output after the seam starts at
    start: usize,
    sorted: Sorted,
    out: Vec<f32>,
}

/// Where a block's output goes, as it comes.
struct Sorted {
    /// samples of its own, and how many of them are its first seam
    own: usize,
    head_len: usize,
    /// samples come out so far
    at: usize,
    head: Vec<f32>,
    past: Vec<f32>,
}

impl Sorted {
    fn sort(&mut self, mut rest: &[f32], own: &mut Vec<f32>) {
        let take = rest.len().min(self.head_len.saturating_sub(self.at));
        self.head.extend_from_slice(&rest[..take]);
        (self.at, rest) = (self.at + take, &rest[take..]);
        let mine = rest.len().min(self.own.saturating_sub(self.at));
        own.extend_from_slice(&rest[..mine]);
        (self.at, rest) = (self.at + mine, &rest[mine..]);
        self.past.extend_from_slice(rest);
        self.at += rest.len();
    }
}

/// A block's seams: its first frames (none for the first block), then the ones it ran past its end.
pub struct Seam {
    pub head: Vec<f32>,
    pub past: Vec<f32>,
}

impl Placed {
    /// `same`: both channels of its input are the same throughout ([`same_channels`]).
    pub fn new(
        model: Model,
        reduce: f64,
        weights: Weights,
        k: usize,
        total: usize,
        same: bool,
    ) -> Result<Placed, String> {
        let own = block_frames(k, total) * CHANNELS;
        let head_len = if k == 0 {
            0
        } else {
            (SEAM * CHANNELS).min(own)
        };
        Ok(Placed {
            block: Block::new(model, reduce, weights, k, same)?,
            start: k * BLOCK * CHANNELS + head_len,
            sorted: Sorted {
                own,
                head_len,
                at: 0,
                head: vec![],
                past: vec![],
            },
            out: vec![],
        })
    }

    /// The sample of the file (interleaved, from its start) the first of its own output goes to.
    pub fn start(&self) -> usize {
        self.start
    }

    /// Its input from where [`block_input`] says, a stretch at a time; what of its own came out is added to `own`.
    pub fn push(&mut self, pcm: &[f32], own: &mut Vec<f32>) -> Result<(), String> {
        self.out.clear();
        self.block.push(pcm, &mut self.out)?;
        self.sorted.sort(&self.out, own);
        Ok(())
    }

    /// The rest of its own output added to `own`, and its seams.
    pub fn finish(self, own: &mut Vec<f32>) -> Result<Seam, String> {
        let (mut out, mut sorted) = (self.out, self.sorted);
        out.clear();
        self.block.finish(&mut out)?;
        sorted.sort(&out, own);
        Ok(Seam {
            head: sorted.head,
            past: sorted.past,
        })
    }
}

/// What came out past the run-in still to `drop` (samples), added to `out`.
fn keep(got: &[f32], drop: &mut usize, out: &mut Vec<f32>) {
    let n = (*drop).min(got.len());
    *drop -= n;
    out.extend_from_slice(&got[n..]);
}

/// Block `k` with its noise taken out, from its whole input as [`block_input`] names it.
pub fn denoise_block(
    model: Model,
    reduce: f64,
    weights: Weights,
    k: usize,
    input: &[f32],
) -> Result<Vec<f32>, String> {
    let mut b = Block::new(model, reduce, weights, k, same_channels(input))?;
    let mut out = Vec::with_capacity(input.len());
    b.push(input, &mut out)?;
    b.finish(&mut out)?;
    Ok(out)
}

/// A block's first frames faded in over the ones the block before ran past its end, in place.
pub fn fade(over: &[f32], head: &mut [f32]) {
    let n = over.len().min(head.len()) / CHANNELS;
    for i in 0..n {
        let w = (i as f32 + 0.5) / n as f32;
        for c in 0..CHANNELS {
            let j = i * CHANNELS + c;
            head[j] = over[j] * (1.0 - w) + head[j] * w;
        }
    }
}

/// Frames block `k` has of its own, of a sound of `total` frames.
pub fn block_frames(k: usize, total: usize) -> usize {
    ((k + 1) * BLOCK).min(total) - k * BLOCK
}

/// Puts the blocks together in order: each block's first [`SEAM`] frames are faded in over the end the block before
/// ran past its own.
#[derive(Default)]
pub struct Joiner {
    /// the frames the block before ran past its end
    over: Vec<f32>,
}

impl Joiner {
    /// The frames block `k` (its output as [`denoise_block`] gave it) adds to the sound, of `total` frames.
    pub fn join(&mut self, k: usize, mut out: Vec<f32>, total: usize) -> Vec<f32> {
        let past = out.split_off((block_frames(k, total) * CHANNELS).min(out.len()));
        fade(&self.over, &mut out);
        self.over = past;
        out
    }
}

/// Whether both channels of `pcm` (interleaved stereo) are the same, sample for sample.
pub fn same_channels(pcm: &[f32]) -> bool {
    pcm.as_chunks::<CHANNELS>()
        .0
        .iter()
        .all(|f| f[0].to_bits() == f[1].to_bits())
}

/// `pcm` (interleaved stereo at [`RATE`]) with its noise taken out, lowered at most `reduce` dB, as long as it came and
/// lined up with it.
pub fn denoise(
    model: Model,
    pcm: &[f32],
    reduce: f64,
    weights: Weights,
) -> Result<Vec<f32>, String> {
    let mut d = Denoiser::with_channels(model, reduce, weights, same_channels(pcm))?;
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
    fn a_mono_sound_run_once_is_what_each_channel_run_gives() {
        let x: Vec<f32> = noise(1.3, 0.03)
            .chunks(CHANNELS)
            .flat_map(|f| [f[0], f[0]])
            .collect();
        assert!(same_channels(&x) && !same_channels(&noise(0.1, 0.03)));
        for model in [Model::RnNoise, Model::DeepFilterNet3] {
            let once = denoise(model, &x, 30.0, Weights::BuiltIn).unwrap();
            let mut d = Denoiser::with_channels(model, 30.0, Weights::BuiltIn, false).unwrap();
            let mut each = vec![];
            d.push(&x, &mut each).unwrap();
            d.finish(&mut each).unwrap();
            let off = once
                .iter()
                .zip(&each)
                .map(|(a, b)| (a - b).abs())
                .fold(0f32, f32::max);
            assert!(off < 1e-5, "{model:?}: {off}");
        }
    }

    #[test]
    fn a_sound_taken_out_in_blocks_sounds_as_taken_whole() {
        // speech-like bursts over noise, long enough for two blocks
        let total = BLOCK + RATE * 3;
        let mut x = noise(total as f64 / RATE as f64, 0.02);
        for (i, v) in x.iter_mut().enumerate() {
            let t = (i / CHANNELS) as f64 / RATE as f64;
            if (t * 2.0) as i64 % 2 == 0 {
                *v += (0.3 * (std::f64::consts::TAU * 220.0 * t).sin()) as f32;
            }
        }
        let model = Model::RnNoise;
        let whole = denoise(model, &x, FULL, Weights::BuiltIn).unwrap();
        let mut joined = vec![];
        let mut j = Joiner::default();
        assert_eq!(blocks(total), 2);
        for k in 0..blocks(total) {
            let (a, b) = block_input(k, total);
            let out = denoise_block(
                model,
                FULL,
                Weights::BuiltIn,
                k,
                &x[a * CHANNELS..b * CHANNELS],
            )
            .unwrap();
            joined.extend(j.join(k, out, total));
        }
        assert_eq!(joined.len(), whole.len());
        // the same sound: what differs at the seams is far under it
        let diff: Vec<f32> = joined.iter().zip(&whole).map(|(a, b)| a - b).collect();
        let ratio = rms(&diff) / rms(&whole);
        assert!(ratio < 0.01, "{ratio}");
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
