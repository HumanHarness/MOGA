// Only compiled for writable plane formats. One invocation owns a chroma sample and all its luma samples.
@group(0) @binding(2) var plane_y: texture_storage_2d<Y_FORMAT, write>;
@group(0) @binding(3) var plane_uv: texture_storage_2d<UV_FORMAT, write>;

fn write_y(p: vec2u) -> vec3f {
    let c = rgb(p);
    textureStore(plane_y, p, y_code(c, p));
    return c;
}

// Return the encoded colours before subsampling or dithering for HDR10 measurement.
fn write_block(uv: vec2u) -> mat4x3f {
    let p = block_origin(uv);
    let a = write_y(p);
    let b = write_y(p + vec2u(1, 0));
    if (yuv.k.w > 0.5) {
        textureStore(plane_uv, uv, uv_code((a + b) * 0.5, uv));
        return mat4x3f(a, b, vec3f(0), vec3f(0));
    }
    let c = write_y(p + vec2u(0, 1));
    let d = write_y(p + vec2u(1, 1));
    textureStore(plane_uv, uv, uv_code((a + b + c + d) * 0.25, uv));
    return mat4x3f(a, b, c, d);
}

@compute @workgroup_size(8, 8)
fn planes(@builtin(global_invocation_id) id: vec3u) {
    if (all(id.xy < textureDimensions(plane_uv))) {
        write_block(id.xy);
    }
}

@compute @workgroup_size(8, 8)
fn planes_pq(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) i: u32) {
    var n = vec4u(0);
    if (all(id.xy < textureDimensions(plane_uv))) {
        let c = write_block(id.xy);
        n.x = pixel_nits(c[0]);
        n.y = pixel_nits(c[1]);
        if (yuv.k.w < 0.5) {
            n.z = pixel_nits(c[2]);
            n.w = pixel_nits(c[3]);
        }
    }
    // Lanes outside the frame must also reach the workgroup barrier.
    reduce_light(i, max(max(n.x, n.y), max(n.z, n.w)), n.x + n.y + n.z + n.w);
}
