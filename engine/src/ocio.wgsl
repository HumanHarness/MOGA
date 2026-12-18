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
      default: {}
    }
    at = body + u32(h.w);
  }
  return c;
}
