// A drawn frame into the two planes of Y′CbCr every hardware encoder takes: Y at full size, Cb and Cr interleaved at
// half width (and half height, but for 4:2:2). The frame holds the export's colour space already encoded
// (engine/src/colour.rs: sRGB-encoded for BT.709 SDR and Display P3, PQ or HLG on BT.2020 primaries for HDR); this
// pass applies only the matrix (BT.709's, or BT.2020's non-constant luminance one), limited ("video") range, 8 bits
// (NV12) or 10 bits in 16-bit words (P010, P210), as the encoder's output is tagged. Chroma is the mean of each 2×2
// block (centre sited), or of each pair for 4:2:2.

@group(0) @binding(0) var frame: texture_2d<f32>;

struct Yuv {
  // the matrix's Kr and Kb, the bit depth (8 or 10)
  k: vec4f,
  // x: 1 for 4:2:2 (chroma at full height)
  chroma: vec4f,
};

@group(0) @binding(1) var<uniform> yuv: Yuv;

@vertex
fn full_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    // one triangle that covers the target
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

fn luma(c: vec3f) -> f32 {
    return yuv.k.x * c.r + (1.0 - yuv.k.x - yuv.k.y) * c.g + yuv.k.y * c.b;
}

// An 8-bit code (16–235 luma, 16–240 chroma) as the plane stores it: as it is over 255 for 8 bits; for 10 bits, four
// times it, rounded, in the top 10 bits of a 16-bit word
fn stored(code: f32) -> f32 {
    if (yuv.k.z < 9.0) {
        return code / 255.0;
    }
    return round(clamp(code * 4.0, 0.0, 1023.0)) * 64.0 / 65535.0;
}

@fragment
fn y_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let c = textureLoad(frame, vec2i(at.xy), 0).rgb;
    return vec4f(stored(16.0 + 219.0 * luma(c)), 0.0, 0.0, 1.0);
}

@fragment
fn uv_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    var c: vec3f;
    if (yuv.chroma.x > 0.5) {
        let p = vec2i(at.xy) * vec2i(2, 1);
        c = (textureLoad(frame, p, 0).rgb + textureLoad(frame, p + vec2i(1, 0), 0).rgb) * 0.5;
    } else {
        let p = vec2i(at.xy) * 2;
        c = (textureLoad(frame, p, 0).rgb + textureLoad(frame, p + vec2i(1, 0), 0).rgb
            + textureLoad(frame, p + vec2i(0, 1), 0).rgb + textureLoad(frame, p + vec2i(1, 1), 0).rgb) * 0.25;
    }
    let y = luma(c);
    let cb = (c.b - y) / (2.0 * (1.0 - yuv.k.y));
    let cr = (c.r - y) / (2.0 * (1.0 - yuv.k.x));
    return vec4f(stored(128.0 + 224.0 * cb), stored(128.0 + 224.0 * cr), 0.0, 1.0);
}
