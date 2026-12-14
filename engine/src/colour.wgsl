// Colour (engine/src/colour.rs): sRGB's curve mirrored about 0, PQ and HLG, a source into the working space and the
// working space out to the frame's output. The matrices and constants are written by colour.rs (wgsl) ahead of this.

// sRGB's curve, encoded to linear and back, mirrored about 0 (CSS Color 4's extended sRGB), so colours outside sRGB's
// gamut and highlights past white survive it
fn to_linear(c: vec3<f32>) -> vec3<f32> {
  let a = abs(c);
  return select(pow((a + 0.055) / 1.055, vec3(2.4)), a / 12.92, a <= vec3(0.04045)) * sign(c);
}
fn to_display(c: vec3<f32>) -> vec3<f32> {
  let a = abs(c);
  return select(1.055 * pow(a, vec3(1.0 / 2.4)) - 0.055, a * 12.92, a <= vec3(0.0031308)) * sign(c);
}

const PQ_M1: f32 = 0.1593017578125;
const PQ_M2: f32 = 78.84375;
const PQ_C1: f32 = 0.8359375;
const PQ_C2: f32 = 18.8515625;
const PQ_C3: f32 = 18.6875;

// PQ signal to cd/m²
fn pq_eotf(v: vec3<f32>) -> vec3<f32> {
  let p = pow(max(v, vec3(0.0)), vec3(1.0 / PQ_M2));
  return 10000.0 * pow(max(p - PQ_C1, vec3(0.0)) / (PQ_C2 - PQ_C3 * p), vec3(1.0 / PQ_M1));
}
// cd/m² to PQ signal
fn pq_inverse_eotf(nits: vec3<f32>) -> vec3<f32> {
  let y = pow(clamp(nits / 10000.0, vec3(0.0), vec3(1.0)), vec3(PQ_M1));
  return pow((PQ_C1 + PQ_C2 * y) / (1.0 + PQ_C3 * y), vec3(PQ_M2));
}

const HLG_A: f32 = 0.17883277;
const HLG_B: f32 = 0.28466892;
const HLG_C: f32 = 0.55991073;

fn hlg_inverse_oetf(v: vec3<f32>) -> vec3<f32> {
  let x = max(v, vec3(0.0));
  return select((exp((x - HLG_C) / HLG_A) + HLG_B) / 12.0, x * x / 3.0, x <= vec3(0.5));
}
fn hlg_oetf(e: vec3<f32>) -> vec3<f32> {
  let x = max(e, vec3(0.0));
  return select(HLG_A * log(max(12.0 * x - HLG_B, vec3(1e-6))) + HLG_C, sqrt(3.0 * x), x <= vec3(1.0 / 12.0));
}
fn bt2020_luma(c: vec3<f32>) -> f32 {
  return dot(c, vec3(BT2020_KR, 1.0 - BT2020_KR - BT2020_KB, BT2020_KB));
}

// A picture's encoded RGB into the working space: `src` is its transfer (0 sRGB, 1 linear, 2 PQ, 3 HLG) and primaries
// (0 BT.709, 1 Display P3, 2 BT.2020), colour.rs Source::ids. PQ and HLG land with reference white (203 cd/m²) at 1.
fn source_to_working(c: vec3<f32>, src: vec2<f32>) -> vec3<f32> {
  var l = c;
  if (src.x < 0.5) {
    l = to_linear(c);
  } else if (src.x > 2.5) {
    // the scene's light through BT.2100's OOTF onto a 1000 cd/m² display
    let e = hlg_inverse_oetf(c);
    l = e * (HLG_PEAK * pow(max(bt2020_luma(e), 0.0), HLG_GAMMA - 1.0) / REFERENCE_WHITE);
  } else if (src.x > 1.5) {
    l = pq_eotf(c) / REFERENCE_WHITE;
  }
  // HDR footage in an SDR film: its highlights rolled off under reference white instead of clipped there
  if (src.x > 1.5 && view.out.x < 0.5) {
    l = tone_map(l, source_peak(src.x));
  }
  if (src.y > 1.5) {
    return BT2020_TO_WORKING * l;
  }
  if (src.y > 0.5) {
    return P3_TO_WORKING * l;
  }
  return l;
}

// The peak a clip's tone mapping starts from (colour.rs Source::peak): a PQ clip's own rides in its transfer id's
// fraction (2 + peak / 25 000); one that does not say, and HLG, HDR_PEAK.
fn source_peak(transfer: f32) -> f32 {
  if (transfer > 2.001 && transfer < 2.5) {
    return (transfer - 2.0) * 25000.0;
  }
  return HDR_PEAK;
}

fn pq1(nits: f32) -> f32 {
  return pq_inverse_eotf(vec3(nits)).x;
}

// HDR footage in an SDR output (colour.rs tone_map): BT.2390's EETF, a Hermite roll-off in PQ from the source's `peak`
// to reference white, on the brightest channel, the others scaled with it so a colour keeps its hue and
// none of them clips. Below the knee (about 88 cd/m²) nothing changes. `l` is display light, 1.0 at reference white.
fn tone_map(l: vec3<f32>, peak: f32) -> vec3<f32> {
  let m = max(l.r, max(l.g, l.b)) * REFERENCE_WHITE;
  if (m <= 0.0) {
    return l;
  }
  let top = pq1(peak);
  let e1 = pq1(min(m, peak)) / top;
  let max_lum = pq1(REFERENCE_WHITE) / top;
  let ks = 1.5 * max_lum - 0.5;
  var e2 = e1;
  if (e1 > ks) {
    let t = (e1 - ks) / (1.0 - ks);
    let t2 = t * t;
    let t3 = t2 * t;
    e2 = (2.0 * t3 - 3.0 * t2 + 1.0) * ks + (t3 - 2.0 * t2 + t) * (1.0 - ks) + (-2.0 * t3 + 3.0 * t2) * max_lum;
  }
  let out = pq_eotf(vec3(e2 * top)).x;
  return l * (out / m);
}

// The working space (linear) out to the frame's output, encoded: what is outside its gamut is clipped per channel.
fn from_working(w: vec3<f32>) -> vec3<f32> {
  let rgb = vec3(dot(view.out_r.xyz, w), dot(view.out_g.xyz, w), dot(view.out_b.xyz, w));
  let t = view.out.x;
  if (t < 0.5) {
    return to_display(clamp(rgb, vec3(0.0), vec3(1.0)));
  }
  if (t < 1.5) {
    return rgb;
  }
  if (t < 2.5) {
    return pq_inverse_eotf(max(rgb, vec3(0.0)) * REFERENCE_WHITE);
  }
  // HLG: display light back to the scene's through the inverse OOTF, then the OETF
  let d = min(max(rgb, vec3(0.0)) * (REFERENCE_WHITE / HLG_PEAK), vec3(1.0));
  let yd = bt2020_luma(d);
  if (yd <= 0.0) {
    return vec3(0.0);
  }
  return hlg_oetf(d * pow(yd, (1.0 - HLG_GAMMA) / HLG_GAMMA));
}
