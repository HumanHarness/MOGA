//! Light as MOGA's engine measures it, shared by the engine (moga-gpu's `colour`, which re-exports these) and what
//! bakes its looks without a GPU (the compiler's Wasm: stills of a file read in a colour configuration's space): one
//! working-space value of 1.0 is SDR reference white, and HDR or camera Log light past it is rolled off the same way
//! everywhere a frame is made.

/// SDR reference white in cd/m² (BT.2408): working 1.0, PQ 58 %, HLG 75 %.
pub const REFERENCE_WHITE: f64 = 203.0;
/// The peak camera Log footage is taken to reach when it is tone mapped into SDR, cd/m² (FilmCraft takes the same):
/// past the brightest 0.1 % of every real Log clip measured (180 to 1900), under most curves' top codes. The makers' own
/// SDR renders of the same frames pull it both ways (docs/decisions/colour.md, camera Log).
pub const LOG_PEAK: f64 = 4000.0;

const PQ_M1: f64 = 2610.0 / 16384.0;
const PQ_M2: f64 = 2523.0 / 4096.0 * 128.0;
const PQ_C1: f64 = 3424.0 / 4096.0;
const PQ_C2: f64 = 2413.0 / 4096.0 * 32.0;
const PQ_C3: f64 = 2392.0 / 4096.0 * 32.0;

/// PQ signal (0–1) to cd/m².
pub fn pq_eotf(v: f64) -> f64 {
    let p = v.max(0.0).powf(1.0 / PQ_M2);
    10000.0 * ((p - PQ_C1).max(0.0) / (PQ_C2 - PQ_C3 * p)).powf(1.0 / PQ_M1)
}

/// cd/m² to PQ signal.
pub fn pq_inverse_eotf(nits: f64) -> f64 {
    let y = (nits / 10000.0).clamp(0.0, 1.0).powf(PQ_M1);
    ((PQ_C1 + PQ_C2 * y) / (1.0 + PQ_C3 * y)).powf(PQ_M2)
}

/// HDR footage's display light (its own primaries, 1.0 at reference white) brought within an SDR output's range:
/// BT.2390's EETF (BT.2408 annex 5), a Hermite roll-off in PQ from the footage's `peak` (cd/m², Source::peak) down to
/// reference white, applied to the brightest channel with the others scaled by as much, so a colour keeps its hue and
/// no channel clips first. Below the knee (`1.5 · maxLum − 0.5` in PQ: 88 cd/m² from 1000) nothing changes; footage
/// that peaks at reference white (an SDR film written as PQ) is not changed at all. The engine's shaders' `tone_map`
/// (`engine/src/colour.wgsl`) is the same.
pub fn tone_map(l: [f64; 3], peak: f64) -> [f64; 3] {
    let m = l[0].max(l[1]).max(l[2]) * REFERENCE_WHITE;
    if m <= 0.0 {
        return l;
    }
    let top = pq_inverse_eotf(peak);
    let e1 = pq_inverse_eotf(m.min(peak)) / top;
    let max_lum = pq_inverse_eotf(REFERENCE_WHITE) / top;
    let ks = 1.5 * max_lum - 0.5;
    let e2 = if e1 <= ks {
        e1
    } else {
        let t = (e1 - ks) / (1.0 - ks);
        let (t2, t3) = (t * t, t * t * t);
        (2.0 * t3 - 3.0 * t2 + 1.0) * ks
            + (t3 - 2.0 * t2 + t) * (1.0 - ks)
            + (-2.0 * t3 + 3.0 * t2) * max_lum
    };
    let k = pq_eotf(e2 * top) / m;
    l.map(|v| v * k)
}
