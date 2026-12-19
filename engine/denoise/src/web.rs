//! The browser's build (`node scripts/engine-wasm.ts denoise` into engine/denoise/pkg): what the web version takes a sound's
//! noise out with in its engine worker (web/src/denoise-job.ts), a block at a time as the desktop's program does
//! (src/bin/moga-denoise.rs), so the two give the same samples. The worker reads the conformed sound and writes what
//! comes out in browser storage; only a second of sound and the model cross here at a time.
use wasm_bindgen::prelude::*;

use crate::{BLOCK, CHANNELS, Model, ModelFiles, Placed, RATE, SEAM, Weights};

/// A model to take noise out with: DeepFilterNet3 with its four files' bytes, or RNNoise, built in.
#[wasm_bindgen]
pub struct DenoiseModel {
    model: Model,
    files: Option<ModelFiles>,
}

#[wasm_bindgen]
impl DenoiseModel {
    /// DeepFilterNet3 from its files (config.ini, enc.onnx, erb_dec.onnx, df_dec.onnx), as ops/denoise.ts fetches them.
    #[wasm_bindgen(js_name = deepFilterNet3)]
    pub fn deep_filter_net3(
        config: Vec<u8>,
        enc: Vec<u8>,
        erb_dec: Vec<u8>,
        df_dec: Vec<u8>,
    ) -> DenoiseModel {
        DenoiseModel {
            model: Model::DeepFilterNet3,
            files: Some(ModelFiles {
                config,
                enc,
                erb_dec,
                df_dec,
            }),
        }
    }

    pub fn rnnoise() -> DenoiseModel {
        DenoiseModel {
            model: Model::RnNoise,
            files: None,
        }
    }
}

/// Block `k` of a sound being taken out ([`Placed`]): its input pushed a stretch at a time from the frame
/// [`block_from`] names to [`block_to`]; what comes back is its own samples, in order, from [`DenoiseBlock::start`].
#[wasm_bindgen]
pub struct DenoiseBlock {
    placed: Option<Placed>,
    head: Vec<f32>,
    past: Vec<f32>,
}

#[wasm_bindgen]
impl DenoiseBlock {
    /// `same`: both channels of its input are the same throughout ([`same_channels`]); `reduce`: dB at most.
    #[wasm_bindgen(constructor)]
    pub fn new(
        model: &DenoiseModel,
        reduce: f64,
        k: usize,
        total: usize,
        same: bool,
    ) -> Result<DenoiseBlock, JsError> {
        let weights = match &model.files {
            Some(f) => Weights::Bytes(f),
            // RNNoise reads none
            None => Weights::Folder(std::path::Path::new("")),
        };
        Ok(DenoiseBlock {
            placed: Some(
                Placed::new(model.model, reduce, weights, k, total, same)
                    .map_err(|e| JsError::new(&e))?,
            ),
            head: vec![],
            past: vec![],
        })
    }

    /// The sample of the file (interleaved, from its start) its own output is written from.
    pub fn start(&self) -> usize {
        self.placed.as_ref().map_or(0, Placed::start)
    }

    /// The next stretch of its input; what of its own came out.
    pub fn push(&mut self, pcm: &[f32]) -> Result<Vec<f32>, JsError> {
        let p = self
            .placed
            .as_mut()
            .ok_or_else(|| JsError::new("finished"))?;
        let mut own = vec![];
        p.push(pcm, &mut own).map_err(|e| JsError::new(&e))?;
        Ok(own)
    }

    /// The rest of its own output; its seams are then [`DenoiseBlock::head`] and [`DenoiseBlock::past`].
    pub fn finish(&mut self) -> Result<Vec<f32>, JsError> {
        let p = self.placed.take().ok_or_else(|| JsError::new("finished"))?;
        let mut own = vec![];
        let seam = p.finish(&mut own).map_err(|e| JsError::new(&e))?;
        (self.head, self.past) = (seam.head, seam.past);
        Ok(own)
    }

    /// Its first samples, to be faded in over the ones the block before ran past its end ([`fade`]).
    pub fn head(&self) -> Vec<f32> {
        self.head.clone()
    }

    /// The samples it ran past its end, which the next block's head fades in over.
    pub fn past(&self) -> Vec<f32> {
        self.past.clone()
    }
}

/// How many blocks a sound of `total` frames is taken out in.
#[wasm_bindgen]
pub fn blocks(total: usize) -> usize {
    crate::blocks(total)
}

/// The first frame block `k` reads.
#[wasm_bindgen(js_name = blockFrom)]
pub fn block_from(k: usize, total: usize) -> usize {
    crate::block_input(k, total).0
}

/// The frame block `k` reads up to.
#[wasm_bindgen(js_name = blockTo)]
pub fn block_to(k: usize, total: usize) -> usize {
    crate::block_input(k, total).1
}

/// The frame block `k` starts at in the file.
#[wasm_bindgen(js_name = blockStart)]
pub fn block_start(k: usize) -> usize {
    k * BLOCK
}

/// Whether both channels of `pcm` (interleaved stereo) are the same, sample for sample.
#[wasm_bindgen(js_name = sameChannels)]
pub fn same_channels(pcm: &[f32]) -> bool {
    crate::same_channels(pcm)
}

/// `head` faded in over `over`.
#[wasm_bindgen]
pub fn fade(over: &[f32], mut head: Vec<f32>) -> Vec<f32> {
    crate::fade(over, &mut head);
    head
}

/// The rate, channels and seam the samples are taken at: 48 kHz stereo, a seam of 10 ms.
#[wasm_bindgen]
pub fn layout() -> Vec<usize> {
    vec![RATE, CHANNELS, SEAM]
}
