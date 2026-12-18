struct OutputColour {
  // the output (colour.rs Output::uniform): x its transfer (0 sRGB, 1 linear, 2 PQ, 3 HLG), y 1 when it is 8-bit
  // sRGB, which takes the working values as they are; z the display view's program start plus 1 (present pass only,
  // shaders.wgsl present_colour); w 1 when the frame already holds a display view's code values (an encoder's
  // input: encode::Convert), which go out as they are
  out: vec4<f32>,
  // the working space's primaries to the output's, by rows
  out_r: vec4<f32>,
  out_g: vec4<f32>,
  out_b: vec4<f32>,
};

// The project's working space (colour.rs Working::uniform): BT.709's linear RGB to its own by rows, then back.
// from_r.w is 1 for BT.709's itself, where nothing is converted, so a project without one draws exactly as before.
struct WorkingColour {
  from_r: vec4<f32>,
  from_g: vec4<f32>,
  from_b: vec4<f32>,
  to_r: vec4<f32>,
  to_g: vec4<f32>,
  to_b: vec4<f32>,
};

fn bt709_to_working(c: vec3<f32>, w: WorkingColour) -> vec3<f32> {
  if (w.from_r.w > 0.5) {
    return c;
  }
  return vec3(dot(w.from_r.xyz, c), dot(w.from_g.xyz, c), dot(w.from_b.xyz, c));
}

fn working_to_bt709(c: vec3<f32>, w: WorkingColour) -> vec3<f32> {
  if (w.from_r.w > 0.5) {
    return c;
  }
  return vec3(dot(w.to_r.xyz, c), dot(w.to_g.xyz, c), dot(w.to_b.xyz, c));
}

// Colour (engine/src/colour.rs): sRGB's curve mirrored about 0, PQ and HLG, camera Log, a source into the working
// space and the working space out to the frame's output. The matrices and constants are written by colour.rs (wgsl) ahead of this.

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

// A picture's encoded RGB into BT.709's linear light (shaders.wgsl into_working takes it on to the working space): `src` is its transfer (0 sRGB, 1 linear, 2 PQ, 3 HLG, 4 to 13 a camera
// Log curve, camera_decode) and primaries (0 BT.709, 1 Display P3, 2 BT.2020, 3 to 11 a camera's gamut), colour.rs
// Source::ids. PQ and HLG land with reference white (203 cd/m²) at 1, camera Log with an 18 % grey card at 0.18.
fn source_to_working(c: vec3<f32>, src: vec2<f32>, output_transfer: f32) -> vec3<f32> {
  // a PQ clip's peak rides in its transfer's fraction (source_peak), under a half
  let t = u32(src.x + 0.5);
  var l = c;
  if (t == 0u) {
    l = to_linear(c);
  } else if (t == 2u) {
    l = pq_eotf(c) / REFERENCE_WHITE;
  } else if (t == 3u) {
    // the scene's light through BT.2100's OOTF onto a 1000 cd/m² display
    let e = hlg_inverse_oetf(c);
    l = e * (HLG_PEAK * pow(max(bt2020_luma(e), 0.0), HLG_GAMMA - 1.0) / REFERENCE_WHITE);
  } else if (t >= 4u) {
    l = camera_decode(c, t);
  }
  // HDR footage and camera Log in an SDR film: their highlights rolled off under reference white instead of clipped
  // there
  if (t >= 2u && output_transfer < 0.5) {
    l = tone_map(l, source_peak(src.x));
  }
  let p = u32(src.y + 0.5);
  if (p == 0u) {
    return l;
  }
  if (p == 1u) {
    return P3_TO_WORKING * l;
  }
  if (p == 2u) {
    return BT2020_TO_WORKING * l;
  }
  return camera_gamut_to_working(p) * l;
}

// The peak a clip's tone mapping starts from (colour.rs Source::peak): a PQ clip's own rides in its transfer id's
// fraction (2 + peak / 25 000); one that does not say, and HLG, HDR_PEAK; camera Log LOG_PEAK.
fn source_peak(transfer: f32) -> f32 {
  if (transfer > 2.001 && transfer < 2.5) {
    return (transfer - 2.0) * 25000.0;
  }
  if (transfer > 3.5) {
    return LOG_PEAK;
  }
  return HDR_PEAK;
}

// Camera Log (colour/camera.rs), on code / 1023 as the picture's texture holds it (yuv.rs Planes::codes).

// A curve of OpenColorIO's LogCameraTransform form, or Fujifilm's: from the signal p1.y up (p0.x^((y − p1.x) / p0.w) −
// p0.z) / p0.y, the straight line (y − p1.w) / p1.z under it
fn log_curve(c: vec3<f32>, p0: vec4<f32>, p1: vec4<f32>) -> vec3<f32> {
  let curve = (pow(vec3(p0.x), (c - p1.x) / p0.w) - p0.z) / p0.y;
  return select((c - p1.w) / p1.z, curve, c >= vec3(p1.y));
}

// log_curve the other way: scene-linear light to the signal, the line under the curve's cut
fn log_curve_encode(x: vec3<f32>, p0: vec4<f32>, p1: vec4<f32>) -> vec3<f32> {
  let curve = p0.w * log2(max(p0.y * x + p0.z, vec3(1e-30))) / log2(p0.x) + p1.x;
  return select(p1.z * x + p1.w, curve, x >= vec3((p1.y - p1.w) / p1.z));
}

// the video-range signal back to code / 1023
fn full_range(s: vec3<f32>) -> vec3<f32> {
  return (s * 876.0 + 64.0) / 1023.0;
}

fn canon_log2_encode(l: vec3<f32>) -> vec3<f32> {
  let x = l / CANON_SCALE;
  let up = CLOG2.y * log2(x * CLOG2.x + 1.0) / log2(10.0) + CLOG2.z;
  let down = -CLOG2.y * log2(-x * CLOG2.x + 1.0) / log2(10.0) + CLOG2.z;
  return select(up, down, x < vec3(0.0));
}

fn canon_log3_encode(l: vec3<f32>) -> vec3<f32> {
  let x = l / CANON_SCALE;
  let up = CLOG3.y * log2(x * CLOG3.x + 1.0) / log2(10.0) + CLOG3.z;
  let line = CLOG3_LINE.x * x + CLOG3_LINE.y;
  let down = -CLOG3.y * log2(-x * CLOG3.x + 1.0) / log2(10.0) + CLOG3.w;
  return select(select(up, line, x <= vec3(0.014)), down, x < vec3(-0.014));
}

fn apple_log_encode(r: vec3<f32>) -> vec3<f32> {
  let up = APPLE_LOG.y * log2(max(r + APPLE_LOG.x, vec3(1e-30))) + APPLE_LOG.z;
  let low = APPLE.z * (r - APPLE.x) * (r - APPLE.x);
  return select(select(vec3(0.0), low, r >= vec3(APPLE.x)), up, r >= vec3(APPLE.y));
}

// code / 1023 to the video-range signal Canon's and Apple's curves are stated on
fn video_range(c: vec3<f32>) -> vec3<f32> {
  return (c * 1023.0 - 64.0) / 876.0;
}

fn canon_log2(y: vec3<f32>) -> vec3<f32> {
  let up = (pow(vec3(10.0), (y - CLOG2.z) / CLOG2.y) - 1.0) / CLOG2.x;
  let down = -(pow(vec3(10.0), (CLOG2.z - y) / CLOG2.y) - 1.0) / CLOG2.x;
  return select(up, down, y < vec3(CLOG2.z)) * CANON_SCALE;
}

fn canon_log3(y: vec3<f32>) -> vec3<f32> {
  let up = (pow(vec3(10.0), (y - CLOG3.z) / CLOG3.y) - 1.0) / CLOG3.x;
  let line = (y - CLOG3_LINE.y) / CLOG3_LINE.x;
  let down = -(pow(vec3(10.0), (CLOG3.w - y) / CLOG3.y) - 1.0) / CLOG3.x;
  return select(select(up, line, y <= vec3(CLOG3_LINE.w)), down, y < vec3(CLOG3_LINE.z)) * CANON_SCALE;
}

fn apple_log(p: vec3<f32>) -> vec3<f32> {
  let pt = APPLE.z * (APPLE.y - APPLE.x) * (APPLE.y - APPLE.x);
  let up = exp2((p - APPLE_LOG.z) / APPLE_LOG.y) - APPLE_LOG.x;
  let root = sqrt(max(p, vec3(0.0)) / APPLE.z) + APPLE.x;
  return select(select(vec3(APPLE.x), root, p >= vec3(0.0)), up, p >= vec3(pt));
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
fn from_working(w: vec3<f32>, view: OutputColour) -> vec3<f32> {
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

// Convert straight RGB, then restore coverage. In a video the premultiplied result is the colour over black.
fn output_colour(c: vec4f, view: OutputColour) -> vec4f {
  if (c.a <= 0.0) {
    return vec4(0.0);
  }
  if (view.out.w > 0.5) {
    return vec4<f32>(clamp(c.rgb / c.a, vec3(0.0), vec3(1.0)) * c.a, c.a);
  }
  if (view.out.y > 0.5) {
    let rgb = clamp(c.rgb / c.a, vec3(0.0), vec3(1.0));
    return vec4<f32>(to_display(rgb) * c.a, c.a);
  } else {
    return vec4<f32>(from_working(c.rgb / c.a, view) * c.a, c.a);
  }
}

// A fixed noise in [-0.4, 0.4) at a pixel (interleaved gradient noise, Jimenez 2014: about uniform, and high in
// frequency, so it reads as grain finer than a pixel rather than a pattern). Added before the target rounds to its
// codes, it dithers: a dark gradient rounds to the codes on either side in proportion instead of in flat bands. The same
// every frame, so a still frame stays still (the frame cache, the encoder). 0.4 of a code either way, not the full
// half: a flat colour lands within about 0.05 of its code after the trip through linear half floats, and must still
// round to that code whatever the noise (256 random flat colours: not one pixel changed).
fn dither(pos: vec2<f32>) -> f32 {
  return (fract(52.9829189 * fract(dot(floor(pos), vec2(0.06711056, 0.00583715)))) - 0.5) * 0.8;
}
