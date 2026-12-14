// HDR10's content light levels measured over a PQ film as it is drawn (CTA-861.3): MaxCLL, the brightest pixel's
// brightest component, and MaxFALL, the brightest frame's mean of each pixel's brightest component, both in cd/m².
// The frame holds PQ-encoded values (nv12.wgsl), and PQ only rises, so a pixel's brightest component is decoded once.
//
// `measure` runs a thread a pixel: each workgroup folds its pixels' cd/m² (rounded to whole ones) into a maximum and a
// sum, then adds the sum to the frame's (64 bits, as a low and a high word with its carry) and raises MaxCLL. `fold`,
// one thread, then raises MaxFALL by the frame's mean and clears the sum for the next frame. Nothing is read back
// until the film ends.

@group(0) @binding(0) var frame: texture_2d<f32>;

struct Light {
  max_cll: atomic<u32>,
  max_fall: atomic<u32>,
  // the frame's sum of cd/m², low then high word
  lo: atomic<u32>,
  hi: atomic<u32>,
};

@group(0) @binding(1) var<storage, read_write> light: Light;

var<workgroup> group_max: atomic<u32>;
var<workgroup> group_sum: atomic<u32>;

fn nits(v: f32) -> f32 {
  let p = pow(clamp(v, 0.0, 1.0), 1.0 / 78.84375);
  return 10000.0 * pow(max(p - 0.8359375, 0.0) / (18.8515625 - 18.6875 * p), 1.0 / 0.1593017578125);
}

@compute @workgroup_size(16, 16)
fn measure(@builtin(global_invocation_id) at: vec3u, @builtin(local_invocation_index) i: u32) {
  let size = textureDimensions(frame);
  if (i == 0u) {
    atomicStore(&group_max, 0u);
    atomicStore(&group_sum, 0u);
  }
  workgroupBarrier();
  if (at.x < size.x && at.y < size.y) {
    let c = textureLoad(frame, vec2i(at.xy), 0).rgb;
    // 256 pixels of at most 10 000 cd/m² fit in 32 bits
    let n = u32(round(nits(max(c.r, max(c.g, c.b)))));
    atomicMax(&group_max, n);
    atomicAdd(&group_sum, n);
  }
  workgroupBarrier();
  if (i == 0u) {
    atomicMax(&light.max_cll, atomicLoad(&group_max));
    let s = atomicLoad(&group_sum);
    let old = atomicAdd(&light.lo, s);
    if (old > 0xffffffffu - s) {
      atomicAdd(&light.hi, 1u);
    }
  }
}

@compute @workgroup_size(1)
fn fold() {
  let size = textureDimensions(frame);
  let sum = f32(atomicLoad(&light.hi)) * 4294967296.0 + f32(atomicLoad(&light.lo));
  atomicMax(&light.max_fall, u32(round(sum / (f32(size.x) * f32(size.y)))));
  atomicStore(&light.lo, 0u);
  atomicStore(&light.hi, 0u);
}
