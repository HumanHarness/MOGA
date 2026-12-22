//! `<Noise>`: a w × h box of procedural noise, drawn by a fragment shader of the engine's own through the same path a
//! `<Shader>` takes (natively and on the web). Its values are display values about mid grey, so it is a map for
//! `<Displace>` (red across, green down) as it is, a grain laid over a picture with a blend, or a texture of its own.
//!
//! Every kind is a pure function of the pixel, `seed`, `evolution` and the element's own time: any frame renders the
//! same in any order. `fractal` is gradient noise summed over `octaves` (each twice as fine and `roughness` as
//! strong); `turbulent` sums its absolute value, folding it into ridges; `cells` is the distance to the nearest of
//! scattered points (Worley); `grain` is a new random value per `size`-sized cell `rate` times a second, as film grain
//! boils. `evolution` moves the pattern through a third dimension (keyed, or `speed` units a second added to it), so a
//! fractal changes shape smoothly instead of sliding. With `color="rgb"` each channel is its own pattern: the map a
//! displacement wants to move both ways; `mono` gives grey.

use super::{At, Node};

pub(super) const KINDS: &[&str] = &["fractal", "turbulent", "cells", "grain"];
pub(super) const COLORS: &[&str] = &["mono", "rgb"];

/// The shader every `<Noise>` draws with: GLSL as a `<Shader>`'s `frag` is written (`crate::shader`).
pub(super) const FRAG: &str = r#"precision highp float;
uniform float uKind;
uniform float uScale;
uniform float uOctaves;
uniform float uRoughness;
// the seed's 32 bits as two 16-bit halves: a float holds whole numbers exactly only up to 2^24
uniform float uSeedHi;
uniform float uSeedLo;
uniform float uPhase;
uniform float uContrast;
uniform float uBrightness;
uniform float uRgb;
uniform float uFrame;
// the box's size on the canvas: a pattern's size is in canvas pixels, whatever the texture it is drawn into
uniform vec2 uBox;

// PCG3D (Jarzynski and Olano, 2020) on whole numbers: every GPU computes the same bits, where a hash of floats can turn
// a last-bit difference (a fused multiply-add one compiler makes and another does not) into another random number.
// The seed is mixed into the lattice point, not added to it as a float.
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

// three numbers in [0, 1) for a lattice point: the top 24 bits of each, which a float holds exactly
vec3 hash33(ivec3 c, uint seed) {
  uvec3 v = pcg3d(uvec3(c) ^ (seed * uvec3(0x9E3779B9u, 0x85EBCA6Bu, 0xC2B2AE35u)));
  return vec3(v >> 8u) * (1.0 / 16777216.0);
}

// gradient noise in 3D, about -1 to 1, smooth to the second derivative
float gradient(vec3 p, uint seed) {
  vec3 fl = floor(p);
  ivec3 i = ivec3(fl);
  vec3 f = p - fl;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(hash33(i, seed) * 2.0 - 1.0, f);
  float n100 = dot(hash33(i + ivec3(1, 0, 0), seed) * 2.0 - 1.0, f - vec3(1.0, 0.0, 0.0));
  float n010 = dot(hash33(i + ivec3(0, 1, 0), seed) * 2.0 - 1.0, f - vec3(0.0, 1.0, 0.0));
  float n110 = dot(hash33(i + ivec3(1, 1, 0), seed) * 2.0 - 1.0, f - vec3(1.0, 1.0, 0.0));
  float n001 = dot(hash33(i + ivec3(0, 0, 1), seed) * 2.0 - 1.0, f - vec3(0.0, 0.0, 1.0));
  float n101 = dot(hash33(i + ivec3(1, 0, 1), seed) * 2.0 - 1.0, f - vec3(1.0, 0.0, 1.0));
  float n011 = dot(hash33(i + ivec3(0, 1, 1), seed) * 2.0 - 1.0, f - vec3(0.0, 1.0, 1.0));
  float n111 = dot(hash33(i + ivec3(1, 1, 1), seed) * 2.0 - 1.0, f - vec3(1.0, 1.0, 1.0));
  float x00 = mix(n000, n100, u.x);
  float x10 = mix(n010, n110, u.x);
  float x01 = mix(n001, n101, u.x);
  float x11 = mix(n011, n111, u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z) * 1.7;
}

// distance to the nearest scattered point, 0 at a point and about 1 between them
float cells(vec3 p, uint seed) {
  vec3 fl = floor(p);
  ivec3 i = ivec3(fl);
  vec3 f = p - fl;
  float d = 8.0;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        ivec3 o = ivec3(x, y, z);
        vec3 r = vec3(o) + hash33(i + o, seed) - f;
        d = min(d, dot(r, r));
      }
    }
  }
  return min(sqrt(d), 1.0);
}

// one channel's value, 0 to 1 before contrast
float channel(vec2 px, uint seed) {
  if (uKind > 2.5) {
    // a whole cell and frame number; the small offset keeps a pixel's centre off a cell's edge (`size={1.5}` puts
    // every third one on it), where a GPU rounding the division down would take the cell before
    ivec2 cell = ivec2(floor(px / max(uScale, 1.0) + 1.0 / 4096.0));
    return hash33(ivec3(cell, int(uFrame)), seed).x;
  }
  // half a cell off the lattice in depth: at a whole depth every lattice point of gradient noise is 0, whatever the
  // seed, which a still pattern would show as a regular grid
  vec3 p = vec3(px / max(uScale, 1.0), uPhase + 0.5);
  float sum = 0.0;
  float amp = 1.0;
  float total = 0.0;
  for (int k = 0; k < 10; k++) {
    if (float(k) >= uOctaves) {
      break;
    }
    float n;
    if (uKind > 1.5) {
      n = 1.0 - cells(p, seed);
    } else if (uKind > 0.5) {
      n = abs(gradient(p, seed));
    } else {
      n = 0.5 + 0.5 * gradient(p, seed);
    }
    sum += n * amp;
    total += amp;
    amp *= uRoughness;
    p = p * 2.0 + vec3(19.19, 7.13, 3.71);
  }
  return sum / max(total, 1e-6);
}

void main() {
  // canvas pixels from the box's top left, y down, as every other element measures: the texture's pixels are as many
  // as the box covers on screen times its resolution (a preview scale, a 2x export, a scaled group), so a feature
  // `size` across is the same part of the picture in each
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes * uBox;
  // the seed's bits as they are, negative too
  uint seed = ((uint(uSeedHi) << 16u) | uint(uSeedLo)) * 3u;
  vec3 v = vec3(channel(px, seed));
  if (uRgb > 0.5) {
    v.g = channel(px, seed + 1u);
    v.b = channel(px, seed + 2u);
  }
  v = clamp((v - 0.5) * uContrast + 0.5 + uBrightness, 0.0, 1.0);
  gl_FragColor = vec4(v, 1.0);
}
"#;

impl Node {
    /// The uniforms a `<Noise>` gives its shader at `t`.
    pub(super) fn noise_uniforms(&self, t: At) -> Vec<(String, Vec<f64>)> {
        let kind = self.str("type");
        let kind = KINDS
            .iter()
            .position(|k| Some(*k) == kind.as_deref())
            .unwrap_or(0);
        let rate = self.num("rate", t, 24.0).max(1.0);
        let one = |k: &str, v: f64| (k.to_owned(), vec![v]);
        vec![
            (
                "uBox".to_owned(),
                vec![self.num("w", t, 100.0), self.num("h", t, 100.0)],
            ),
            one("uKind", kind as f64),
            one(
                "uScale",
                self.num("size", t, if kind == 3 { 2.0 } else { 80.0 }),
            ),
            one(
                "uOctaves",
                self.num("octaves", t, if kind == 2 { 1.0 } else { 4.0 })
                    .round()
                    .clamp(1.0, 10.0),
            ),
            one("uRoughness", self.num("roughness", t, 0.5)),
            // the seed's bits (a negative one's too, as an i32), in halves a float holds exactly
            one(
                "uSeedHi",
                f64::from(seed_bits(self.num("seed", t, 0.0)) >> 16),
            ),
            one(
                "uSeedLo",
                f64::from(seed_bits(self.num("seed", t, 0.0)) & 0xffff),
            ),
            one(
                "uPhase",
                self.num("evolution", t, 0.0) + self.num("speed", t, 0.0) * t.t,
            ),
            one("uContrast", self.num("contrast", t, 1.0)),
            one("uBrightness", self.num("brightness", t, 0.0)),
            one(
                "uRgb",
                f64::from(self.str("color").as_deref() == Some("rgb")),
            ),
            // the grain's frame: whole steps of 1/rate s, wrapped to stay exact in a float
            one("uFrame", (t.t * rate + 1e-6).floor().rem_euclid(9973.0)),
        ]
    }
}

/// A seed as the shader takes it: its whole number's low 32 bits.
fn seed_bits(seed: f64) -> u32 {
    seed.round() as i64 as u32
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_noise_shader_compiles() {
        let p = crate::shader::prepare(super::FRAG).unwrap();
        assert!(!p.takes_in);
    }
}
