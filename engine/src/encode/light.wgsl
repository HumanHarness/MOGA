// HDR10's content light levels measured over a PQ film as it is drawn (CTA-861.3): MaxCLL, the brightest pixel's
// brightest component, and MaxFALL, the brightest frame's mean of each pixel's brightest component, both in cd/m².
// Reproduce the previous RGBA16F PQ measurement, including its rounding, without storing the frame.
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
@group(0) @binding(2) var<uniform> colour: OutputColour;

var<workgroup> group_max: atomic<u32>;
var<workgroup> group_sum: atomic<u32>;

// Apple silicon stores a positive RGBA16F render target towards zero. A register conversion
// rounds to nearest instead. Keep the top ten fraction bits on that path, for the meter alone.
// Values below the normal half range already measure zero whole cd/m².
override TRUNCATE_PQ: bool = false;

fn measured_pq(signal: f32) -> f32 {
  if (TRUNCATE_PQ) {
    return bitcast<f32>(bitcast<u32>(signal) & 0xffffe000u);
  }
  return quantizeToF16(signal);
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
    let c = output_colour(textureLoad(frame, at.xy, 0), colour).rgb;
    let peak = measured_pq(max(c.r, max(c.g, c.b)));
    // 256 pixels of at most 10 000 cd/m² fit in 32 bits
    let n = u32(round(pq_eotf(vec3f(peak)).x));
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
