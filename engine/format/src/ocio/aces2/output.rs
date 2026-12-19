// SPDX-License-Identifier: BSD-3-Clause
// Copyright Contributors to the OpenColorIO Project.
// Copyright (c) 2026 Philippe Llerena.

//! `FIXED_FUNCTION_ACES_OUTPUT_TRANSFORM_20`: the ACES 2.0 display rendering, forward from ACES2065-1 (AP0, clamped
//! to AP1 before it) to the limiting primaries' linear light, and back (port of `FixedFunctionOpCPU.cpp`'s
//! `Renderer_ACES_OutputTransform20`, as the `ocio` crate ports it).

use super::common::*;
use super::matrix::*;
use super::*;

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Output {
    pub inverse: bool,
    pub p_in: JMhParams,
    pub p_out: JMhParams,
    pub t: ToneScaleParams,
    pub s: SharedCompressionParameters,
    pub c: ChromaCompressParams,
    pub g: GamutCompressParams,
}

impl Output {
    /// From OpenColorIO's parameters: the peak luminance in nits, then the limiting primaries' red, green, blue and
    /// white chromaticities. `None` when the primaries have no inverse matrix.
    pub(crate) fn new(params: [f64; 9], inverse: bool) -> Option<Self> {
        let peak_luminance = params[0] as f32;
        let p: [f32; 8] = std::array::from_fn(|i| params[i + 1] as f32);
        let lim_primaries = Primaries::from_f32(&p);
        let p_in = init_jmh_params(&ACES_AP0).ok()?;
        let p_out = init_jmh_params(&lim_primaries).ok()?;
        let t = init_tone_scale_params(peak_luminance);
        let reach_gamut = init_jmh_params(&ACES_AP1).ok()?;
        let s = init_shared_compression_params(peak_luminance, &p_in, &reach_gamut);
        let c = init_chroma_compress_params(peak_luminance, &t);
        let g = init_gamut_compress_params(peak_luminance, &p_in, &p_out, &t, &s, &reach_gamut);
        Some(Output {
            inverse,
            p_in,
            p_out,
            t,
            s,
            c,
            g,
        })
    }

    #[inline]
    pub(crate) fn apply(&self, px: &mut [f32; 3]) {
        *px = if self.inverse {
            self.backward(px)
        } else {
            self.forward(px)
        };
    }

    fn forward(&self, rgb_in: &F3) -> F3 {
        let aab = rgb_to_aab(rgb_in, &self.p_in);
        let jmh = aab_to_jmh(&aab, &self.p_in);
        let rp = resolve_compression_params(jmh[2], &self.s);
        let h_rad = to_radians(jmh[2]);
        let (cos_hr1, sin_hr1) = (h_rad.cos(), h_rad.sin());
        let m_norm = chroma_compress_norm(cos_hr1, sin_hr1, self.c.chroma_compress_scale);
        let j_ts = tonescale_a_to_j_fwd(aab[0], &self.p_in, &self.t);
        let tonemapped = chroma_compress_fwd(&jmh, j_ts, m_norm, &rp, &self.c);
        let compressed = gamut_compress_fwd(&tonemapped, &rp, &self.g);
        let aab_out = jmh_to_aab_trig(&compressed, cos_hr1, sin_hr1, &self.p_out);
        aab_to_rgb(&aab_out, &self.p_out)
    }

    fn backward(&self, rgb_out: &F3) -> F3 {
        let compressed = rgb_to_jmh(rgb_out, &self.p_out);
        let rp = resolve_compression_params(compressed[2], &self.s);
        let h_rad = to_radians(compressed[2]);
        let (cos_hr1, sin_hr1) = (h_rad.cos(), h_rad.sin());
        let m_norm = chroma_compress_norm(cos_hr1, sin_hr1, self.c.chroma_compress_scale);
        let tonemapped = gamut_compress_inv(&compressed, &rp, &self.g);
        let j = tonescale_inv(tonemapped[0], &self.p_in, &self.t);
        let jmh = chroma_compress_inv(&tonemapped, j, m_norm, &rp, &self.c);
        let aab = jmh_to_aab_trig(&jmh, cos_hr1, sin_hr1, &self.p_in);
        aab_to_rgb(&aab, &self.p_in)
    }
}

/// A CAM's parameters as texels: its four matrices' rows, then `(F_L_n, cz, 1/cz, A_w_J)` and `(1/A_w_J)`.
fn jmh_texels(p: &JMhParams, out: &mut Vec<[f32; 4]>) {
    for m in [
        &p.matrix_rgb_to_cam16_c,
        &p.matrix_cone_response_to_aab,
        &p.matrix_aab_to_cone_response,
        &p.matrix_cam16_c_to_rgb,
    ] {
        for r in 0..3 {
            out.push([m[3 * r], m[3 * r + 1], m[3 * r + 2], 0.0]);
        }
    }
    out.push([p.f_l_n, p.cz, p.inv_cz, p.a_w_j]);
    out.push([p.inv_a_w_j, 0.0, 0.0, 0.0]);
}

/// Texels a CAM's parameters take ([`jmh_texels`]).
pub(crate) const JMH_TEXELS: usize = 14;

impl Output {
    /// Its parameters and tables as a GPU program's texels (`ocio.wgsl` kind 13, `aces2_output`): the input and
    /// output CAMs, the tone scale, the shared, chroma and gamut compression figures and the model's constants, then
    /// a texel a hue of the gamut cusp table with the hue table in `w`, then the reach table four to a texel.
    pub(crate) fn encode(&self) -> Vec<[f32; 4]> {
        let mut out = Vec::with_capacity(2 * JMH_TEXELS + 7 + table::TOTAL_SIZE * 5 / 4 + 1);
        jmh_texels(&self.p_in, &mut out);
        jmh_texels(&self.p_out, &mut out);
        let (t, s, c, g) = (&self.t, &self.s, &self.c, &self.g);
        out.push([t.n_r, t.g, t.t_1, t.s_2]);
        out.push([t.m_2, t.inverse_limit, s.limit_j_max, s.model_gamma_inv]);
        out.push([c.sat, c.sat_thr, c.compr, c.chroma_compress_scale]);
        out.push([
            g.mid_j,
            g.focus_dist,
            g.lower_hull_gamma_inv,
            g.hue_linearity_search_range[0] as f32,
        ]);
        out.push([
            g.hue_linearity_search_range[1] as f32,
            CAM_NL_OFFSET,
            SMOOTH_CUSPS,
            COMPRESSION_THRESHOLD,
        ]);
        out.push([FOCUS_GAIN_BLEND, J_SCALE, REFERENCE_LUMINANCE, PI]);
        out.push([CUSP_MID_BLEND, 0.0, 0.0, 0.0]);
        for i in 0..table::TOTAL_SIZE {
            let cusp = g.gamut_cusp_table[i];
            out.push([cusp[0], cusp[1], cusp[2], g.hue_table[i]]);
        }
        for chunk in s.reach_m_table.chunks(4) {
            out.push(std::array::from_fn(|i| {
                chunk.get(i).copied().unwrap_or(0.0)
            }));
        }
        out
    }
}
