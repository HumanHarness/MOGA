// A decoded video frame's two planes, Y′ at full size and Cb, Cr interleaved (NV12: half width and height, limited
// range; also 4:2:2 or 4:4:4, 10 or 16 bits, either range), into R′G′B′: the matrix only (the clip's own), the values
// staying encoded as the clip stores them, as Media Foundation's own conversion to RGB32 left them. A frame with an
// alpha plane (ProRes 4444's) comes out multiplied by it, as every picture's texture holds its colour; one without has
// a white texel bound there. The reverse of encode/nv12.wgsl. `Planes::rgb` in yuv.rs does the same sums on the CPU.

@group(0) @binding(0) var y_plane: texture_2d<f32>;
@group(0) @binding(1) var uv_plane: texture_2d<f32>;
@group(0) @binding(2) var linear: sampler;

struct Matrix {
  // Kr, Kb, the factor from a sampled value to code values, 0
  k: vec4f,
  // Y′'s offset and span, Cb and Cr's offset and span, in code values
  range: vec4f,
  // how chroma is spread (0 linear, 1 held, 2 filtered, 3 bicubic: yuv.rs Chroma), how far past a sample a pair of
  // pixels lies
  spread: vec4f,
};

@group(0) @binding(3) var<uniform> m: Matrix;
@group(0) @binding(4) var alpha_plane: texture_2d<f32>;

@vertex
fn full_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

// swscale's bicubic weight of a sample t samples away (B 0, C 0.6): yuv.rs cubic
fn cubic(t: f32) -> f32 {
    let a = abs(t);
    if a < 1.0 {
        return (8.4 * a * a * a - 14.4 * a * a + 6.0) / 6.0;
    }
    if a < 2.0 {
        return (-3.6 * a * a * a + 18.0 * a * a - 28.8 * a + 14.4) / 6.0;
    }
    return 0.0;
}

@fragment
fn rgb_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let size = vec2f(textureDimensions(y_plane));
    let y = textureLoad(y_plane, vec2i(at.xy), 0).r;
    // chroma between the four pixels it stands for (centre sited), or spread as ffmpeg's conversion spreads it
    var c = textureSampleLevel(uv_plane, linear, at.xy / size, 0.0).rg;
    if m.spread.x > 0.5 {
        let csize = vec2f(textureDimensions(uv_plane));
        let s = csize / size;
        let p = floor(at.xy);
        let last = vec2i(csize) - 1;
        if m.spread.x < 1.5 {
            c = textureLoad(uv_plane, vec2i(floor(p * s)), 0).rg;
        } else {
            var f = vec2f(floor(p.x * s.x), p.y);
            if s.x < 1.0 {
                f.x += m.spread.y;
                // bicubic: at the pixel's own place along the row, not its pair's
                if m.spread.x > 2.5 {
                    f.x = at.x * s.x - 0.5;
                }
            }
            if s.y < 1.0 {
                f.y = at.y * s.y - 0.5;
            }
            let o = floor(f);
            c = vec2f(0.0);
            for (var j = -1; j <= 2; j++) {
                let wy = cubic(f.y - (o.y + f32(j)));
                for (var i = -1; i <= 2; i++) {
                    let wt = wy * cubic(f.x - (o.x + f32(i)));
                    let q = clamp(vec2i(o) + vec2i(i, j), vec2i(0), last);
                    c += wt * textureLoad(uv_plane, q, 0).rg;
                }
            }
        }
    }
    let scale = m.k.z;
    let luma = (y * scale - m.range.x) / m.range.y;
    let cb = (c.x * scale - m.range.z) / m.range.w;
    let cr = (c.y * scale - m.range.z) / m.range.w;
    let kr = m.k.x;
    let kb = m.k.y;
    let r = luma + 2.0 * (1.0 - kr) * cr;
    let b = luma + 2.0 * (1.0 - kb) * cb;
    let g = (luma - kr * r - kb * b) / (1.0 - kr - kb);
    // at the pixel's own sample (full size), or the white texel standing for none
    let a = textureSampleLevel(alpha_plane, linear, at.xy / size, 0.0).r;
    return vec4f(clamp(vec3f(r, g, b), vec3f(0.0), vec3f(1.0)) * a, a);
}
