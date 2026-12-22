// OpenColorIO conversions on the GPU (docs/decisions/colour.md#ocio-gpu): a processor of the evaluated subset
// (engine/format/src/ocio/ops.rs) as a program of RGBA f32 texels in `colour_programs` (gpu/programs.rs), read
// here with the CPU's arithmetic, op for op. A program starts with a header (ops, 0, 0, texels after it); each op
// is a header (kind, flags, scalar, texels after it), then its numbers and any table (ops.rs Op::encode).

// texels a row of `colour_programs`: a program's texel i is at (i % width, i / width)
const PROGRAM_WIDTH: u32 = 2048u;
// f32's smallest normal number, OpenColorIO's floor before a logarithm
const OCIO_MIN: f32 = 1.17549435e-38;

fn program_at(i: u32) -> vec4<f32> {
  return textureLoad(colour_programs, vec2<i32>(i32(i % PROGRAM_WIDTH), i32(i / PROGRAM_WIDTH)), 0);
}

// std::max(a, b): `a` when `b` is NaN
fn ocio_max(a: vec3<f32>, b: vec3<f32>) -> vec3<f32> {
  return select(a, b, a < b);
}

// OpenColorIO's Clamp: NaN becomes the lower bound
fn ocio_clamp(v: vec3<f32>, lo: vec3<f32>, hi: vec3<f32>) -> vec3<f32> {
  return select(lo, select(hi, v, v < hi), v > lo);
}

fn ocio_clamp1(v: f32, lo: f32, hi: f32) -> f32 {
  return select(lo, select(hi, v, v < hi), v > lo);
}

// 1 or -1 by the sign bit, as copysign(1, v)
fn sign_bit(v: vec3<f32>) -> vec3<f32> {
  return select(vec3(1.0), vec3(-1.0), (bitcast<vec3<u32>>(v) & vec3(0x80000000u)) != vec3(0u));
}

// x^e for x >= 0, with 0^e = 0 for e > 0 (pow is exp2(e · log2 x) on most GPUs)
fn ocio_pow(x: vec3<f32>, e: vec3<f32>) -> vec3<f32> {
  return select(pow(max(x, vec3(OCIO_MIN)), e), select(vec3(1.0), vec3(0.0), e > vec3(0.0)), x <= vec3(0.0));
}

fn ocio_log2(x: vec3<f32>) -> vec3<f32> {
  return log2(ocio_max(vec3(OCIO_MIN), x));
}

// a 1D table's entry for one channel, read from the high end as OpenColorIO does
fn lut1d_at(base: u32, n: u32, c: u32, v: f32) -> f32 {
  let last = f32(n - 1u);
  let i = select(0.0, last * v, 0.0 < last * v);
  let idx = select(last, i, i < last);
  let low = u32(floor(idx));
  let high = u32(ceil(idx));
  let delta = f32(high) - idx;
  let a = program_at(base + high)[c];
  let b = program_at(base + low)[c];
  return (b - a) * delta + a;
}

// a strictly rising 1D table read backwards for one channel
fn lut1d_inverse_at(base: u32, n: u32, c: u32, v: f32) -> f32 {
  let end = n - 1u;
  let first = program_at(base)[c];
  let last = program_at(base + end)[c];
  let lo = select(v, first, v < first);
  let cv = select(lo, last, last < lo);
  // the first entry of the first `end` not below cv
  var a = 0u;
  var b = end;
  loop {
    if (a >= b) {
      break;
    }
    let mid = (a + b) / 2u;
    if (program_at(base + mid)[c] < cv) {
      a = mid + 1u;
    } else {
      b = mid;
    }
  }
  let low = select(a - 1u, 0u, a == 0u);
  let high = min(low + 1u, end);
  let l = program_at(base + low)[c];
  let h = program_at(base + high)[c];
  let delta = select(0.0, (cv - l) / (h - l), h > l);
  return (f32(low) + delta) * (1.0 / f32(end));
}

fn lut3d_at(base: u32, dim: u32, r: u32, g: u32, b: u32) -> vec3<f32> {
  return program_at(base + b + dim * (g + dim * r)).rgb;
}

fn lut3d(c: vec3<f32>, base: u32, dim: u32, tetrahedral: bool) -> vec3<f32> {
  let step = f32(dim) - 1.0;
  let idx = ocio_clamp(c * step, vec3(0.0), vec3(step));
  let low = vec3<u32>(floor(idx));
  let high = vec3<u32>(ceil(idx));
  let f = idx - floor(idx);
  let n000 = lut3d_at(base, dim, low.x, low.y, low.z);
  let n111 = lut3d_at(base, dim, high.x, high.y, high.z);
  if (tetrahedral) {
    if (f.x > f.y) {
      if (f.y > f.z) {
        return (1.0 - f.x) * n000 + (f.x - f.y) * lut3d_at(base, dim, high.x, low.y, low.z)
          + (f.y - f.z) * lut3d_at(base, dim, high.x, high.y, low.z) + f.z * n111;
      }
      if (f.x > f.z) {
        return (1.0 - f.x) * n000 + (f.x - f.z) * lut3d_at(base, dim, high.x, low.y, low.z)
          + (f.z - f.y) * lut3d_at(base, dim, high.x, low.y, high.z) + f.y * n111;
      }
      return (1.0 - f.z) * n000 + (f.z - f.x) * lut3d_at(base, dim, low.x, low.y, high.z)
        + (f.x - f.y) * lut3d_at(base, dim, high.x, low.y, high.z) + f.y * n111;
    }
    if (f.z > f.y) {
      return (1.0 - f.z) * n000 + (f.z - f.y) * lut3d_at(base, dim, low.x, low.y, high.z)
        + (f.y - f.x) * lut3d_at(base, dim, low.x, high.y, high.z) + f.x * n111;
    }
    if (f.z > f.x) {
      return (1.0 - f.y) * n000 + (f.y - f.z) * lut3d_at(base, dim, low.x, high.y, low.z)
        + (f.z - f.x) * lut3d_at(base, dim, low.x, high.y, high.z) + f.x * n111;
    }
    return (1.0 - f.y) * n000 + (f.y - f.x) * lut3d_at(base, dim, low.x, high.y, low.z)
      + (f.x - f.z) * lut3d_at(base, dim, high.x, high.y, low.z) + f.z * n111;
  }
  let n001 = lut3d_at(base, dim, low.x, low.y, high.z);
  let n010 = lut3d_at(base, dim, low.x, high.y, low.z);
  let n011 = lut3d_at(base, dim, low.x, high.y, high.z);
  let n100 = lut3d_at(base, dim, high.x, low.y, low.z);
  let n101 = lut3d_at(base, dim, high.x, low.y, high.z);
  let n110 = lut3d_at(base, dim, high.x, high.y, low.z);
  let g1 = mix(mix(n000, n001, f.z), mix(n010, n011, f.z), f.y);
  let g2 = mix(mix(n100, n101, f.z), mix(n110, n111, f.z), f.y);
  return mix(g1, g2, f.x);
}

fn cdl_pow(p: vec3<f32>, power: vec3<f32>, clamping: bool) -> vec3<f32> {
  if (clamping) {
    return ocio_pow(ocio_clamp(p, vec3(0.0), vec3(1.0)), power);
  }
  // NaN becomes 0; below 0 passes
  let nan = p != p;
  return select(select(ocio_pow(p, power), p, p < vec3(0.0)), vec3(0.0), nan);
}

fn cdl_sat(p: vec3<f32>, saturation: f32) -> vec3<f32> {
  let luma = p.r * 0.2126 + p.g * 0.7152 + p.b * 0.0722;
  return luma + saturation * (p - luma);
}

// a curve's constant i, from the texel `k` its constants start at
fn curve_k(k: u32, i: u32) -> f32 {
  return program_at(k + i / 4u)[i % 4u];
}

// `std::min(a, b)`: `a` when `b` is NaN
fn ocio_min1(a: f32, b: f32) -> f32 {
  return select(a, b, b < a);
}

fn ocio_max1(a: f32, b: f32) -> f32 {
  return select(a, b, a < b);
}

// |m| with the sign bit of s, as copysign(m, s)
fn copysign1(m: f32, s: f32) -> f32 {
  return select(abs(m), -abs(m), (bitcast<u32>(s) & 0x80000000u) != 0u);
}

fn pow10(y: f32) -> f32 {
  return exp2(y * 3.321928094887362);
}

fn log10_(x: f32) -> f32 {
  return log2(x) * 0.3010299956639812;
}

// a built-in curve's formula (engine/format/src/ocio/fixed.rs Curve::formula), its constants from texel k
fn curve_formula(curve: u32, inverse_in: bool, v: f32, k: u32) -> f32 {
  var id = curve;
  var inverse = inverse_in;
  // PQ's and HLG's decoding tables are their encoding formulas read the other way
  if (id == 1u || id == 3u) {
    id = id - 1u;
    inverse = !inverse;
  }
  switch id {
    case 0u: {
      let m1 = curve_k(k, 0u);
      let m2 = curve_k(k, 1u);
      let c1 = curve_k(k, 2u);
      let c2 = curve_k(k, 3u);
      let c3 = curve_k(k, 4u);
      if (!inverse) {
        let y = ocio_pow(vec3(abs(v) * 0.01), vec3(m1)).x;
        return copysign1(ocio_pow(vec3(ocio_max1(0.0, (c1 + c2 * y) / (1.0 + c3 * y))), vec3(m2)).x, v);
      }
      let x = ocio_pow(vec3(abs(v)), vec3(1.0 / m2)).x;
      // past what PQ decodes the quotient is negative: 0 here, NaN on the CPU, and the table holds 0 for either
      let q = ocio_max1(0.0, x - c1) / (c2 - c3 * x);
      return copysign1(ocio_pow(vec3(q), vec3(1.0 / m1)).x * 100.0, v);
    }
    case 2u: {
      let a = curve_k(k, 0u);
      let b = curve_k(k, 1u);
      let c = curve_k(k, 2u);
      let brk = curve_k(k, 3u);
      let e = abs(v);
      if (!inverse) {
        return copysign1(select(a * log(e - b) + c, sqrt(e), e < brk), v);
      }
      return copysign1(select(b + exp((e - c) / a), e * e, e < 0.5), v);
    }
    case 4u: {
      let brk = curve_k(k, 0u);
      let s = curve_k(k, 1u);
      let lin = curve_k(k, 2u);
      if (!inverse) {
        let x = ocio_clamp1(v, 0.0, 1.0);
        return select((pow10((x - brk) / s) - 1.0) / lin, -(pow10((brk - x) / s) - 1.0) / lin, x < brk) * 0.9;
      }
      let y = v / 0.9;
      return ocio_clamp1(select(brk + s * log10_(lin * y + 1.0), brk - s * log10_(1.0 - lin * y), y < 0.0), 0.0, 1.0);
    }
    case 5u: {
      let lo = curve_k(k, 0u);
      let hi = curve_k(k, 1u);
      let toe = curve_k(k, 2u);
      let s = curve_k(k, 3u);
      let lin = curve_k(k, 4u);
      let off = curve_k(k, 5u);
      let slope = curve_k(k, 6u);
      let shoulder = curve_k(k, 7u);
      if (!inverse) {
        let x = ocio_clamp1(v, 0.0, 1.0);
        var out = (pow10((x - shoulder) / s) - 1.0) / lin;
        if (x < lo) {
          out = -(pow10((toe - x) / s) - 1.0) / lin;
        } else if (x <= hi) {
          out = (x - off) / slope;
        }
        return out * 0.9;
      }
      let y = v / 0.9;
      var x = shoulder + s * log10_(lin * y + 1.0);
      if (y < (lo - off) / slope) {
        x = toe - s * log10_(1.0 - lin * y);
      } else if (y <= (hi - off) / slope) {
        x = y * slope + off;
      }
      return ocio_clamp1(x, 0.0, 1.0);
    }
    case 6u: {
      let r0 = curve_k(k, 0u);
      let rt = curve_k(k, 1u);
      let c = curve_k(k, 2u);
      let beta = curve_k(k, 3u);
      let gamma = curve_k(k, 4u);
      let delta = curve_k(k, 5u);
      if (!inverse) {
        let pt = c * (rt - r0) * (rt - r0);
        if (v >= pt) {
          return exp2((v - delta) / gamma) - beta;
        }
        return select(r0, sqrt(v / c) + r0, v >= 0.0);
      }
      if (v >= rt) {
        return gamma * log2(v + beta) + delta;
      }
      return select(0.0, c * (v - r0) * (v - r0), v >= r0);
    }
    case 7u: {
      let lo = curve_k(k, 0u);
      let hi = curve_k(k, 1u);
      if (!inverse) {
        let x = ocio_clamp1(v, 0.0, 1.0) * (hi - lo) + lo;
        let e = exp2(x * 17.52 - 9.72);
        return select(e, (e - exp2(-16.0)) * 2.0, x < (9.72 - 15.0) / 17.52);
      }
      let x = select((log2(v) + 9.72) / 17.52, (log2(v * 0.5 + exp2(-16.0)) + 9.72) / 17.52, v < exp2(-15.0));
      return ocio_clamp1((x - lo) / (hi - lo), 0.0, 1.0);
    }
    default: {
      // ADX: 11 (in, out) pairs, then the reference, the top and the bottom
      let reference = curve_k(k, 22u);
      let top = curve_k(k, 23u);
      let bottom = curve_k(k, 24u);
      let i_of = select(0u, 1u, inverse);
      let o_of = 1u - i_of;
      let first = curve_k(k, i_of);
      let slope = (curve_k(k, 3u) - curve_k(k, 1u)) / (curve_k(k, 2u) - curve_k(k, 0u));
      if (!inverse) {
        if (v < first) {
          return ocio_max1(bottom, curve_k(k, 1u) - slope * (curve_k(k, 0u) - v));
        }
        if (v > curve_k(k, 20u)) {
          return ocio_min1(top, (100.0 / 55.0) * v - reference);
        }
      } else {
        if (v < first) {
          return curve_k(k, 0u) - (curve_k(k, 1u) - ocio_max1(bottom, v)) / slope;
        }
        if (v > curve_k(k, 21u)) {
          return (ocio_min1(top, v) + reference) * (55.0 / 100.0);
        }
      }
      // the segment v falls in: the last pair whose side is not above v, at most the one before the end
      var i = 0u;
      for (var j = 1u; j < 10u; j++) {
        if (curve_k(k, 2u * j + i_of) <= v) {
          i = j;
        }
      }
      let a_in = curve_k(k, 2u * i + i_of);
      let b_in = curve_k(k, 2u * i + 2u + i_of);
      let t = (v - a_in) / (b_in - a_in);
      return curve_k(k, 2u * i + o_of) * (1.0 - t) + curve_k(k, 2u * i + 2u + o_of) * t;
    }
  }
}

const HALF_MAX: f32 = 65504.0;
const F32_MAX: f32 = 0x1.fffffep+127f;

// a built-in curve per channel (fixed.rs Curve::apply): its ends at texel `body`, its constants after them
fn ocio_curve(c: vec3<f32>, flags: u32, body: u32) -> vec3<f32> {
  let id = flags / 2u;
  let inverse = (flags & 1u) != 0u;
  let ends = program_at(body);
  let k = body + 1u;
  // OpenColorIO's tables of PQ, HLG, Apple Log and ADX: one entry a half float
  let half = id <= 3u || id == 6u || id == 8u;
  var out: vec3<f32>;
  for (var ch = 0u; ch < 3u; ch++) {
    var v = c[ch];
    if (!half) {
      out[ch] = curve_formula(id, inverse, v, k);
    } else if (inverse) {
      v = ocio_min1(ocio_max1(ends.x, v), ends.y);
      out[ch] = ocio_min1(ocio_max1(-HALF_MAX, curve_formula(id, true, v, k)), HALF_MAX);
    } else {
      v = select(v, 0.0, v != v);
      let r = curve_formula(id, false, ocio_min1(ocio_max1(-HALF_MAX, v), HALF_MAX), k);
      out[ch] = select(ocio_min1(ocio_max1(-F32_MAX, r), F32_MAX), 0.0, r != r);
    }
  }
  return out;
}

// the ACES 1.3 reference gamut compression's one channel (fixed.rs GamutComp13::channel)
fn gamut_comp_13(val: f32, ach: f32, thr: f32, scale: f32, limit_offset: f32, limit_tail: f32, power: f32, inverse: bool) -> f32 {
  if (ach == 0.0) {
    return 0.0;
  }
  let dist = (ach - val) / abs(ach);
  if (dist < thr) {
    return val;
  }
  let nd = (dist - thr) / scale;
  var compressed: f32;
  if (!inverse) {
    compressed = thr + scale * nd / pow(1.0 + pow(nd, power), 1.0 / power);
  } else if (nd > 0.99) {
    // Keep both parts of the pole, as in GamutComp13::channel.
    let v = select(val, val - 2.0 * ach, ach < 0.0);
    let high = fma(abs(ach), limit_offset, v);
    let gap = (high / abs(ach) + limit_tail) / scale;
    if (gap <= 0.0) { return val; }
    let denom = power * gap * (1.0 - 0.5 * (power - 1.0) * gap * (1.0 - (power - 2.0) * gap / 3.0));
    compressed = thr + scale * nd / pow(denom, 1.0 / power);
  } else {
    let p = pow(nd, power);
    compressed = thr + scale * pow(-(p / (p - 1.0)), 1.0 / power);
  }
  return ach - compressed * abs(ach);
}

// ACES 2.0's display rendering (engine/format/src/ocio/aces2, `Output::forward` and `backward`), from the texels
// `output.rs` `Output::encode` writes at `b`: the input CAM (14 texels), the output CAM (14), the tone scale, the
// compression figures and constants (6), the gamut cusp table with its hues (363), the reach table four to a texel.

const ACES2_TABLE: u32 = 363u;

struct Cam {
  to_cam16: mat3x3<f32>,
  to_aab: mat3x3<f32>,
  from_aab: mat3x3<f32>,
  from_cam16: mat3x3<f32>,
  f_l_n: f32,
  cz: f32,
  inv_cz: f32,
  a_w_j: f32,
  inv_a_w_j: f32,
}

// a matrix of three rows applied to a column (aces2::matrix::mult_f3_f33)
fn rows3(b: u32) -> mat3x3<f32> {
  // WGSL matrices are columns: build the transpose so `v * m` is the rows' dot products
  return mat3x3<f32>(program_at(b).xyz, program_at(b + 1u).xyz, program_at(b + 2u).xyz);
}

fn cam_at(b: u32) -> Cam {
  let k = program_at(b + 12u);
  return Cam(rows3(b), rows3(b + 3u), rows3(b + 6u), rows3(b + 9u), k.x, k.y, k.z, k.w, program_at(b + 13u).x);
}

struct Aces2 {
  p_in: Cam,
  p_out: Cam,
  n_r: f32,
  g: f32,
  t_1: f32,
  s_2: f32,
  m_2: f32,
  inverse_limit: f32,
  limit_j_max: f32,
  model_gamma_inv: f32,
  sat: f32,
  sat_thr: f32,
  compr: f32,
  chroma_compress_scale: f32,
  mid_j: f32,
  focus_dist: f32,
  lower_hull_gamma_inv: f32,
  search_lo: i32,
  search_hi: i32,
  nl_offset: f32,
  smooth_cusps: f32,
  compression_threshold: f32,
  focus_gain_blend: f32,
  j_scale: f32,
  reference_luminance: f32,
  pi: f32,
  cusp_mid_blend: f32,
  cusps: u32,
  reach: u32,
}

fn aces2_at(b: u32) -> Aces2 {
  let t0 = program_at(b + 28u);
  let t1 = program_at(b + 29u);
  let c = program_at(b + 30u);
  let g0 = program_at(b + 31u);
  let g1 = program_at(b + 32u);
  let k = program_at(b + 33u);
  return Aces2(
    cam_at(b), cam_at(b + 14u),
    t0.x, t0.y, t0.z, t0.w, t1.x, t1.y, t1.z, t1.w,
    c.x, c.y, c.z, c.w,
    g0.x, g0.y, g0.z, i32(g0.w), i32(g1.x), g1.y, g1.z, g1.w,
    k.x, k.y, k.z, k.w, program_at(b + 34u).x,
    b + 35u, b + 35u + ACES2_TABLE,
  );
}

fn aces2_reach(a: Aces2, i: u32) -> f32 {
  return program_at(a.reach + i / 4u)[i % 4u];
}

fn cone_fwd_abs(a: Aces2, rc: f32) -> f32 {
  let f = pow(rc, 0.42);
  return f / (a.nl_offset + f);
}

fn cone_inv_abs(a: Aces2, ra: f32) -> f32 {
  let lim = ocio_min1(ra, 0.99);
  return pow((a.nl_offset * lim) / (1.0 - lim), 1.0 / 0.42);
}

fn rgb_to_aab(a: Aces2, rgb: vec3<f32>, p: Cam) -> vec3<f32> {
  let m = rgb * p.to_cam16;
  let c = vec3(
    copysign1(cone_fwd_abs(a, abs(m.x)), m.x),
    copysign1(cone_fwd_abs(a, abs(m.y)), m.y),
    copysign1(cone_fwd_abs(a, abs(m.z)), m.z),
  );
  return c * p.to_aab;
}

fn aab_to_rgb(a: Aces2, aab: vec3<f32>, p: Cam) -> vec3<f32> {
  let c = aab * p.from_aab;
  let m = vec3(
    copysign1(cone_inv_abs(a, abs(c.x)), c.x),
    copysign1(cone_inv_abs(a, abs(c.y)), c.y),
    copysign1(cone_inv_abs(a, abs(c.z)), c.z),
  );
  return m * p.from_cam16;
}

fn aab_to_jmh(a: Aces2, aab: vec3<f32>, p: Cam) -> vec3<f32> {
  if (aab.x <= 0.0) {
    return vec3(0.0);
  }
  let j = a.j_scale * pow(aab.x, p.cz);
  let m = sqrt(aab.y * aab.y + aab.z * aab.z);
  var h = 180.0 * atan2(aab.z, aab.y) / a.pi;
  if (h < 0.0) {
    h = h + 360.0;
  }
  return vec3(j, m, h);
}

fn j_to_achromatic(a: Aces2, j: f32, inv_cz: f32) -> f32 {
  return pow(j * (1.0 / a.j_scale), inv_cz);
}

fn jmh_to_aab(a: Aces2, jmh: vec3<f32>, cos_h: f32, sin_h: f32, p: Cam) -> vec3<f32> {
  return vec3(j_to_achromatic(a, jmh.x, p.inv_cz), jmh.y * cos_h, jmh.y * sin_h);
}

fn a_to_y(a: Aces2, ach: f32, p: Cam) -> f32 {
  return cone_inv_abs(a, p.a_w_j * ach) / p.f_l_n;
}

fn y_to_j_abs(a: Aces2, y: f32, p: Cam) -> f32 {
  let ra = cone_fwd_abs(a, y * p.f_l_n);
  return a.j_scale * pow(ra * p.inv_a_w_j, p.cz);
}

fn aces_tonescale(a: Aces2, y: f32, inverse: bool) -> f32 {
  if (inverse) {
    let z = ocio_max1(0.0, ocio_min1(a.inverse_limit, y / a.reference_luminance));
    let f = (z + sqrt(z * (4.0 * a.t_1 + z))) / 2.0;
    return a.s_2 / (pow(a.m_2 / f, 1.0 / a.g) - 1.0);
  }
  let f = a.m_2 * pow(y / (y + a.s_2), a.g);
  return ocio_max1(0.0, f * f / (f + a.t_1)) * a.n_r;
}

fn chroma_compress_norm(a: Aces2, c1: f32, s1: f32) -> f32 {
  let c2 = 2.0 * c1 * c1 - 1.0;
  let s2 = 2.0 * c1 * s1;
  let c3 = 4.0 * c1 * c1 * c1 - 3.0 * c1;
  let s3 = 3.0 * s1 - 4.0 * s1 * s1 * s1;
  let m = 11.34072 * c1 + 16.46899 * c2 + 7.88380 * c3 + 14.66441 * s1 + -6.37224 * s2 + 9.19364 * s3 + 77.12896;
  return m * a.chroma_compress_scale;
}

fn toe(x: f32, limit: f32, k1_in: f32, k2_in: f32, inverse: bool) -> f32 {
  if (x > limit) {
    return x;
  }
  let k2 = ocio_max1(k2_in, 0.001);
  let k1 = sqrt(k1_in * k1_in + k2 * k2);
  let k3 = (limit + k1) / (limit + k2);
  if (inverse) {
    return (x * x + k1 * x) / (k3 * (x + k2));
  }
  let minus_b = k3 * x - k1;
  let minus_ac = k2 * k3 * x;
  return 0.5 * (minus_b + sqrt(minus_b * minus_b + 4.0 * minus_ac));
}

fn reach_max_m(a: Aces2, h: f32) -> f32 {
  let base = select(0u, min(u32(h), 360u), h > 0.0);
  let t = h - f32(base);
  let lo = base + 1u;
  let r0 = aces2_reach(a, lo);
  return (aces2_reach(a, lo + 1u) - r0) * t + r0;
}

struct Hue {
  cusp_j: f32,
  cusp_m: f32,
  gamma_top_inv: f32,
  focus_j: f32,
  analytical_threshold: f32,
}

fn hue_params(a: Aces2, h: f32) -> Hue {
  // the hue table's interval holding h, searched near where a uniform table would put it
  var i = 1u + select(0u, min(u32(h), 360u), h > 0.0);
  var lo = u32(max(0, i32(i) + a.search_lo));
  var hi = u32(min(361, i32(i) + a.search_hi));
  loop {
    if (lo + 1u >= hi) {
      break;
    }
    if (h > program_at(a.cusps + i).w) {
      lo = i;
    } else {
      hi = i;
    }
    i = (lo + hi) / 2u;
  }
  let ih = max(hi, 1u);
  let lower = program_at(a.cusps + ih - 1u);
  let upper = program_at(a.cusps + ih);
  let t = (h - lower.w) / (upper.w - lower.w);
  let cusp = (upper.xyz - lower.xyz) * t + lower.xyz;
  let focus = (a.mid_j - cusp.x) * ocio_min1(1.0, a.cusp_mid_blend - cusp.x / a.limit_j_max) + cusp.x;
  let threshold = (a.limit_j_max - cusp.x) * a.focus_gain_blend + cusp.x;
  return Hue(cusp.x, cusp.y, cusp.z, focus, threshold);
}

fn solve_j_intersect(j: f32, m: f32, focus_j: f32, max_j: f32, slope_gain: f32) -> f32 {
  let ms = m / slope_gain;
  let a = ms / focus_j;
  if (j < focus_j) {
    let b = 1.0 - ms;
    let c = -j;
    return -2.0 * c / (b + sqrt(b * b - 4.0 * a * c));
  }
  let b = -(1.0 + ms + max_j * a);
  let c = max_j * ms + j;
  return -2.0 * c / (b - sqrt(b * b - 4.0 * a * c));
}

fn line_boundary_m(j_axis: f32, slope: f32, inv_gamma: f32, j_max: f32, m_max: f32, j_ref: f32) -> f32 {
  let shifted = j_ref * pow(j_axis / j_ref, inv_gamma);
  return shifted * m_max / (j_max - slope * m_max);
}

fn compress_gamut(a: Aces2, jmh: vec3<f32>, jx: f32, reach_m: f32, hp: Hue, inverse: bool) -> vec3<f32> {
  let j = jmh.x;
  let m = jmh.y;
  var gain = a.limit_j_max * a.focus_dist;
  if (jx > hp.analytical_threshold) {
    var adj = log10_((a.limit_j_max - hp.analytical_threshold) / ocio_max1(0.0001, a.limit_j_max - jx));
    adj = adj * adj + 1.0;
    gain = gain * adj;
  }
  let j_source = solve_j_intersect(j, m, hp.focus_j, a.limit_j_max, gain);
  let scaler = select(a.limit_j_max - j_source, j_source, j_source < hp.focus_j);
  let slope = scaler * (j_source - hp.focus_j) / (hp.focus_j * gain);
  let j_cusp = solve_j_intersect(hp.cusp_j, hp.cusp_m, hp.focus_j, a.limit_j_max, gain);
  let lower = line_boundary_m(j_source, slope, a.lower_hull_gamma_inv, hp.cusp_j, hp.cusp_m, j_cusp);
  let upper = line_boundary_m(a.limit_j_max - j_source, -slope, hp.gamma_top_inv, a.limit_j_max - hp.cusp_j, hp.cusp_m, a.limit_j_max - j_cusp);
  // the smooth minimum of the two (smin_scaled)
  let s = a.smooth_cusps * hp.cusp_m;
  let hh = ocio_max1(s - abs(lower - upper), 0.0) / s;
  let boundary = ocio_min1(lower, upper) - hh * hh * hh * s * (1.0 / 6.0);
  if (boundary <= 0.0) {
    return vec3(j, 0.0, jmh.z);
  }
  let reach = line_boundary_m(j_source, slope, a.model_gamma_inv, a.limit_j_max, reach_m, a.limit_j_max);
  // remap_m
  let proportion = ocio_max1(boundary / reach, a.compression_threshold);
  let threshold = proportion * boundary;
  var remapped = m;
  if (!(m <= threshold || proportion >= 1.0)) {
    let gamut_off = boundary - threshold;
    let reach_off = reach - threshold;
    let scale = reach_off / ((reach_off / gamut_off) - 1.0);
    let nd = (m - threshold) / scale;
    var r: f32;
    if (inverse) {
      r = select(scale * -(nd / (nd - 1.0)), scale, nd >= 1.0);
    } else {
      r = scale * nd / (1.0 + nd);
    }
    remapped = threshold + r;
  }
  return vec3(j_source + remapped * slope, remapped, jmh.z);
}

fn gamut_compress(a: Aces2, jmh: vec3<f32>, reach_m: f32, inverse: bool) -> vec3<f32> {
  if (jmh.x <= 0.0) {
    return vec3(0.0, 0.0, jmh.z);
  }
  if (jmh.y <= 0.0 || jmh.x > a.limit_j_max) {
    return vec3(jmh.x, 0.0, jmh.z);
  }
  let hp = hue_params(a, jmh.z);
  if (!inverse) {
    return compress_gamut(a, jmh, jmh.x, reach_m, hp, false);
  }
  var jx = jmh.x;
  if (jx > hp.analytical_threshold) {
    jx = compress_gamut(a, jmh, jx, reach_m, hp, true).x;
  }
  return compress_gamut(a, jmh, jx, reach_m, hp, true);
}

fn aces2_output(rgb: vec3<f32>, b: u32, inverse: bool) -> vec3<f32> {
  let a = aces2_at(b);
  if (!inverse) {
    let aab = rgb_to_aab(a, rgb, a.p_in);
    let jmh = aab_to_jmh(a, aab, a.p_in);
    let reach_m = reach_max_m(a, jmh.z);
    let hr = a.pi * jmh.z / 180.0;
    let c1 = cos(hr);
    let s1 = sin(hr);
    let m_norm = chroma_compress_norm(a, c1, s1);
    let j_ts = copysign1(y_to_j_abs(a, aces_tonescale(a, a_to_y(a, aab.x, a.p_in), false), a.p_in), aab.x);
    // chroma_compress_fwd
    var m_cp = jmh.y;
    if (jmh.y != 0.0) {
      let n_j = j_ts / a.limit_j_max;
      let sn_j = ocio_max1(0.0, 1.0 - n_j);
      let limit = pow(n_j, a.model_gamma_inv) * reach_m / m_norm;
      m_cp = jmh.y * pow(j_ts / jmh.x, a.model_gamma_inv) / m_norm;
      m_cp = limit - toe(limit - m_cp, limit - 0.001, sn_j * a.sat, sqrt(n_j * n_j + a.sat_thr), false);
      m_cp = toe(m_cp, limit, n_j * a.compr, sn_j, false) * m_norm;
    }
    let out = gamut_compress(a, vec3(j_ts, m_cp, jmh.z), reach_m, false);
    return aab_to_rgb(a, jmh_to_aab(a, out, c1, s1, a.p_out), a.p_out);
  }
  let compressed = aab_to_jmh(a, rgb_to_aab(a, rgb, a.p_out), a.p_out);
  let reach_m = reach_max_m(a, compressed.z);
  let hr = a.pi * compressed.z / 180.0;
  let c1 = cos(hr);
  let s1 = sin(hr);
  let m_norm = chroma_compress_norm(a, c1, s1);
  let tm = gamut_compress(a, compressed, reach_m, true);
  // tonescale_inv in J
  let j_abs = abs(tm.x);
  let y_in = a_to_y(a, j_to_achromatic(a, j_abs, a.p_in.inv_cz), a.p_in);
  let j = copysign1(y_to_j_abs(a, aces_tonescale(a, y_in, true), a.p_in), tm.x);
  // chroma_compress_inv
  var m = tm.y;
  if (tm.y != 0.0) {
    let n_j = tm.x / a.limit_j_max;
    let sn_j = ocio_max1(0.0, 1.0 - n_j);
    let limit = pow(n_j, a.model_gamma_inv) * reach_m / m_norm;
    m = toe(tm.y / m_norm, limit, n_j * a.compr, sn_j, true);
    m = limit - toe(limit - m, limit - 0.001, sn_j * a.sat, sqrt(n_j * n_j + a.sat_thr), true);
    m = m * m_norm * pow(tm.x / j, -a.model_gamma_inv);
  }
  return aab_to_rgb(a, jmh_to_aab(a, vec3(j, m, tm.z), c1, s1, a.p_in), a.p_in);
}

// rgb through the program that starts at texel `start`
fn ocio_run(rgb: vec3<f32>, start: u32) -> vec3<f32> {
  var c = rgb;
  let head = program_at(start);
  let ops = u32(head.x);
  var at = start + 1u;
  for (var k = 0u; k < ops; k++) {
    let h = program_at(at);
    let kind = u32(h.x);
    let flags = u32(h.y);
    let body = at + 1u;
    switch kind {
      case 1u: {
        let r0 = program_at(body);
        let r1 = program_at(body + 1u);
        let r2 = program_at(body + 2u);
        c = vec3(dot(r0.xyz, c) + r0.w, dot(r1.xyz, c) + r1.w, dot(r2.xyz, c) + r2.w);
      }
      case 2u: {
        let e = program_at(body).xyz;
        if (flags == 0u) {
          c = ocio_pow(ocio_max(vec3(0.0), c), e);
        } else if (flags == 1u) {
          c = sign_bit(c) * ocio_pow(abs(c), e);
        } else {
          c = select(c, ocio_pow(c, e), c > vec3(0.0));
        }
      }
      case 3u: {
        let gamma = program_at(body).xyz;
        let offset = program_at(body + 1u).xyz;
        let brk = program_at(body + 2u).xyz;
        let slope = program_at(body + 3u).xyz;
        let scale = program_at(body + 4u).xyz;
        let mirror = (flags & 2u) != 0u;
        let s = select(vec3(1.0), sign_bit(c), mirror);
        let x = select(c, abs(c), mirror);
        var curve: vec3<f32>;
        if ((flags & 1u) != 0u) {
          curve = ocio_pow(x * scale + offset, gamma);
        } else {
          curve = ocio_pow(x, gamma) * scale - offset;
        }
        c = s * select(curve, x * slope, x <= brk);
      }
      case 4u: {
        if (flags == 0u) {
          c = ocio_log2(c) * h.z;
        } else if (flags == 1u) {
          c = exp2(c * h.z);
        } else {
          let p0 = program_at(body).xyz;
          let p1 = program_at(body + 1u).xyz;
          let p2 = program_at(body + 2u).xyz;
          let p3 = program_at(body + 3u).xyz;
          if (flags == 2u) {
            c = ocio_log2(c * p0 + p1) * p2 + p3;
          } else if (flags == 3u) {
            c = (exp2((c + p1) * p0) + p2) * p3;
          } else {
            let p4 = program_at(body + 4u).xyz;
            let p5 = program_at(body + 5u).xyz;
            let p6 = program_at(body + 6u).xyz;
            if (flags == 4u) {
              c = select(ocio_log2(c * p0 + p1) * p2 + p3, p5 * c + p6, c < p4);
            } else {
              c = select((exp2((c + p1) * p0) + p2) * p3, p5 * (c + p6), c < p4);
            }
          }
        }
      }
      case 5u: {
        let slope = program_at(body).xyz;
        let offset = program_at(body + 1u).xyz;
        let power = program_at(body + 2u).xyz;
        let clamping = (flags & 2u) != 0u;
        if ((flags & 1u) == 0u) {
          c = cdl_sat(cdl_pow(c * slope + offset, power, clamping), h.z);
          if (clamping) {
            c = ocio_clamp(c, vec3(0.0), vec3(1.0));
          }
        } else {
          if (clamping) {
            c = ocio_clamp(c, vec3(0.0), vec3(1.0));
          }
          c = (cdl_pow(cdl_sat(c, h.z), power, clamping) + offset) * slope;
          if (clamping) {
            c = ocio_clamp(c, vec3(0.0), vec3(1.0));
          }
        }
      }
      case 6u: {
        let n = program_at(body);
        if (flags == 0u) {
          c = ocio_clamp(c * n.x + n.y, vec3(n.z), vec3(n.w));
        } else if (flags == 1u) {
          c = ocio_clamp(c, vec3(n.z), vec3(n.w));
        } else if (flags == 2u) {
          c = ocio_max(vec3(n.z), c);
        } else if (flags == 3u) {
          c = select(vec3(n.w), c, c < vec3(n.w));
        } else {
          c = c * n.x + n.y;
        }
      }
      case 7u: {
        let n = u32(h.w);
        c = vec3(lut1d_at(body, n, 0u, c.r), lut1d_at(body, n, 1u, c.g), lut1d_at(body, n, 2u, c.b));
      }
      case 8u: {
        let n = u32(h.w);
        c = vec3(lut1d_inverse_at(body, n, 0u, c.r), lut1d_inverse_at(body, n, 1u, c.g), lut1d_inverse_at(body, n, 2u, c.b));
      }
      case 9u: {
        c = lut3d(c, body, u32(h.z), flags == 1u);
      }
      case 10u: {
        c = ocio_curve(c, flags, body);
      }
      case 11u: {
        let thr = program_at(body).xyz;
        let scale = program_at(body + 1u).xyz;
        let limit_offset = program_at(body + 2u).xyz;
        let limit_tail = program_at(body + 3u).xyz;
        let ach = ocio_max1(c.r, ocio_max1(c.g, c.b));
        let inverse = flags == 1u;
        c = vec3(
          gamut_comp_13(c.r, ach, thr.x, scale.x, limit_offset.x, limit_tail.x, h.z, inverse),
          gamut_comp_13(c.g, ach, thr.y, scale.y, limit_offset.y, limit_tail.y, h.z, inverse),
          gamut_comp_13(c.b, ach, thr.z, scale.z, limit_offset.z, limit_tail.z, h.z, inverse),
        );
      }
      case 13u: {
        c = aces2_output(c, body, flags == 1u);
      }
      case 12u: {
        let y = abs(0.2627 * c.r + 0.6780 * c.g + 0.0593 * c.b);
        c = c * pow(ocio_max1(program_at(body).x, y), h.z);
      }
      default: {}
    }
    at = body + u32(h.w);
  }
  return c;
}
