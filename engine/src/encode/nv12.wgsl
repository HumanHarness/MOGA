// From the linear premultiplied working texture directly to limited-range Y′CbCr. Both paths use
// the same output colours and centred chroma (average after transfer), and dither only at plane depth.

@group(0) @binding(0) var frame: texture_2d<f32>;

struct Yuv {
  colour: OutputColour,
  // Kr, Kb, bit depth, 1 for 4:2:2
  k: vec4f,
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

// An 8-bit code (16–235 luma, 16–240 chroma) as the plane stores it, dithered (`n`, from `dither`) at the plane's own
// depth: over 255 for 8 bits, the target rounding it; for 10 bits, four times it, rounded, in the top 10 bits of a
// 16-bit word
fn stored(code: f32, n: f32) -> f32 {
    if (yuv.k.z < 9.0) {
        return clamp(code + n, 0.0, 255.0) / 255.0;
    }
    return round(clamp(code * 4.0 + n, 0.0, 1023.0)) * 64.0 / 65535.0;
}

fn rgb(p: vec2u) -> vec3f {
    return output_colour(textureLoad(frame, p, 0), yuv.colour).rgb;
}

fn y_code(c: vec3f, p: vec2u) -> vec4f {
    return vec4f(stored(16.0 + 219.0 * luma(c), dither(vec2f(p))), 0.0, 0.0, 1.0);
}

fn uv_code(c: vec3f, p: vec2u) -> vec4f {
    let at = vec2f(p);
    let y = luma(c);
    let cb = (c.b - y) / (2.0 * (1.0 - yuv.k.y));
    let cr = (c.r - y) / (2.0 * (1.0 - yuv.k.x));
    // each plane's noise from elsewhere in the pattern, so luma's and the two chromas' do not line up
    return vec4f(stored(128.0 + 224.0 * cb, dither(at + vec2f(17.0, 5.0))), stored(128.0 + 224.0 * cr, dither(at + vec2f(5.0, 29.0))), 0.0, 1.0);
}

fn block_origin(p: vec2u) -> vec2u {
    return p * vec2u(2u, select(2u, 1u, yuv.k.w > 0.5));
}

// The same codes as whole 16-bit words, for a plane WebGPU always has (r16uint, rg16uint) where the device has no
// 16-bit normalised one (a browser's).
@fragment
fn y_words_fs(@builtin(position) at: vec4f) -> @location(0) vec4u {
    return vec4u(round(y_fs_code(vec2u(at.xy)) * 65535.0));
}

@fragment
fn uv_words_fs(@builtin(position) at: vec4f) -> @location(0) vec4u {
    return vec4u(round(uv_fs_code(vec2u(at.xy)) * 65535.0));
}

fn y_fs_code(p: vec2u) -> vec4f {
    return y_code(rgb(p), p);
}

@fragment
fn y_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return y_fs_code(vec2u(at.xy));
}

@fragment
fn uv_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    return uv_fs_code(vec2u(at.xy));
}

fn uv_fs_code(uv: vec2u) -> vec4f {
    let p = block_origin(uv);
    let pair = rgb(p) + rgb(p + vec2u(1, 0));
    if (yuv.k.w > 0.5) {
        return uv_code(pair * 0.5, uv);
    }
    return uv_code((pair + rgb(p + vec2u(0, 1)) + rgb(p + vec2u(1, 1))) * 0.25, uv);
}

// The whole frame as 16-bit straight RGBA (Layout::Rgba16): its colours by themselves and how much each covers, as a
// PNG keeps them. Nothing under a part that covers nothing.
@fragment
fn straight_fs(@builtin(position) at: vec4f) -> @location(0) vec4u {
    let c = output_colour(textureLoad(frame, vec2u(at.xy), 0), yuv.colour);
    if (c.a <= 0.0) {
        return vec4u(0u);
    }
    return vec4u(round(clamp(vec4f(c.rgb / c.a, c.a), vec4f(0.0), vec4f(1.0)) * 65535.0));
}
