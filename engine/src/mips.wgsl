// A picture's mip chain (gpu.rs `Renderer::mipped`): each level's texel the mean of the level below over the area it
// covers, each texel there weighed by how much of it is covered (an odd size leaves no corner to sample between: one
// linear sample there takes one column and skips the next, and a picture of stripes shows bands). Level 0 is the picture itself, texel for
// texel. The values are averaged as the picture stores them (premultiplied, sRGB-encoded for most), as browsers' mipmaps average them:
// premultiplied, a transparent texel's RGB never darkens the edge it borders.

@group(0) @binding(0) var src: texture_2d<f32>;

@vertex
fn full_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

struct Level {
    // the size of the level drawn
    size: vec2f,
};

@group(0) @binding(1) var<uniform> level: Level;

// how much of texel `i` (of the level below) the span `a` to `b` covers
fn cover(i: i32, a: f32, b: f32) -> f32 {
    return max(min(b, f32(i) + 1.0) - max(a, f32(i)), 0.0);
}

@fragment
fn mip_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let below = vec2f(textureDimensions(src));
    let k = below / level.size;
    // the span of the level below this texel covers, and the texels it touches
    let a = floor(at.xy) * k;
    let b = a + k;
    let lo = vec2i(floor(a));
    let hi = vec2i(ceil(b)) - 1;
    var sum = vec4f(0.0);
    for (var y = lo.y; y <= hi.y; y++) {
        let wy = cover(y, a.y, b.y);
        for (var x = lo.x; x <= hi.x; x++) {
            sum += textureLoad(src, vec2i(x, y), 0) * (cover(x, a.x, b.x) * wy);
        }
    }
    return sum / (k.x * k.y);
}
