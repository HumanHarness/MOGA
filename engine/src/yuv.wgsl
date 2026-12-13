// A decoded video frame's two planes, Y′ at full size and Cb, Cr interleaved at half width and height (NV12, limited
// range), into R′G′B′: the matrix only (BT.709, or BT.601 for standard definition), the values staying encoded as the
// clip stores them, as Media Foundation's own conversion to RGB32 left them. The reverse of encode/nv12.wgsl.

@group(0) @binding(0) var y_plane: texture_2d<f32>;
@group(0) @binding(1) var uv_plane: texture_2d<f32>;
@group(0) @binding(2) var linear: sampler;

struct Matrix {
  // Kr, Kb
  k: vec4f,
};

@group(0) @binding(3) var<uniform> m: Matrix;

@vertex
fn full_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn rgb_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let size = vec2f(textureDimensions(y_plane));
    let y = textureLoad(y_plane, vec2i(at.xy), 0).r;
    // chroma between the four pixels it stands for (centre sited)
    let c = textureSampleLevel(uv_plane, linear, at.xy / size, 0.0).rg;
    let luma = (y * 255.0 - 16.0) / 219.0;
    let cb = (c.x * 255.0 - 128.0) / 224.0;
    let cr = (c.y * 255.0 - 128.0) / 224.0;
    let kr = m.k.x;
    let kb = m.k.y;
    let r = luma + 2.0 * (1.0 - kr) * cr;
    let b = luma + 2.0 * (1.0 - kb) * cb;
    let g = (luma - kr * r - kb * b) / (1.0 - kr - kb);
    return vec4f(clamp(vec3f(r, g, b), vec3f(0.0), vec3f(1.0)), 1.0);
}
