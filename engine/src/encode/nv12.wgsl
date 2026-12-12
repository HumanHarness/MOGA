// A drawn frame (Rgba8Unorm, sRGB-encoded as the stage's pixels are) into the two planes of NV12, the layout every
// hardware encoder takes: Y at full size, Cb and Cr interleaved at half width and half height. BT.709, limited
// ("video") range, as the encoder's output is tagged. Chroma is the mean of each 2×2 block (centre sited).

@group(0) @binding(0) var frame: texture_2d<f32>;

@vertex
fn full_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    // one triangle that covers the target
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

const KR: f32 = 0.2126;
const KB: f32 = 0.0722;

fn luma(c: vec3f) -> f32 {
    return KR * c.r + (1.0 - KR - KB) * c.g + KB * c.b;
}

@fragment
fn y_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let c = textureLoad(frame, vec2i(at.xy), 0).rgb;
    return vec4f((16.0 + 219.0 * luma(c)) / 255.0, 0.0, 0.0, 1.0);
}

@fragment
fn uv_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let p = vec2i(at.xy) * 2;
    let c = (textureLoad(frame, p, 0).rgb + textureLoad(frame, p + vec2i(1, 0), 0).rgb
        + textureLoad(frame, p + vec2i(0, 1), 0).rgb + textureLoad(frame, p + vec2i(1, 1), 0).rgb) * 0.25;
    let y = luma(c);
    let cb = (c.b - y) / (2.0 * (1.0 - KB));
    let cr = (c.r - y) / (2.0 * (1.0 - KR));
    return vec4f((128.0 + 224.0 * cb) / 255.0, (128.0 + 224.0 * cr) / 255.0, 0.0, 1.0);
}
