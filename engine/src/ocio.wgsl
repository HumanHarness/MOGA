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
fn gamut_comp_13(val: f32, ach: f32, thr: f32, scale: f32, power: f32, inverse: bool) -> f32 {
  if (ach == 0.0) {
    return 0.0;
  }
  let dist = (ach - val) / abs(ach);
  if (dist < thr) {
    return val;
  }
  let nd = (dist - thr) / scale;
  let p = pow(nd, power);
  var compressed: f32;
  if (!inverse) {
    compressed = thr + scale * nd / pow(1.0 + p, 1.0 / power);
  } else if (dist >= thr + scale) {
    compressed = dist;
  } else {
    compressed = thr + scale * pow(-(p / (p - 1.0)), 1.0 / power);
  }
  return ach - compressed * abs(ach);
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
        let ach = ocio_max1(c.r, ocio_max1(c.g, c.b));
        let inverse = flags == 1u;
        c = vec3(
          gamut_comp_13(c.r, ach, thr.x, scale.x, h.z, inverse),
          gamut_comp_13(c.g, ach, thr.y, scale.y, h.z, inverse),
          gamut_comp_13(c.b, ach, thr.z, scale.z, h.z, inverse),
        );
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
