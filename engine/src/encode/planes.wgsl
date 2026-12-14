// Only compiled for writable plane formats. One invocation owns a chroma sample and all its luma samples.
@group(0) @binding(2) var plane_y: texture_storage_2d<Y_FORMAT, write>;
@group(0) @binding(3) var plane_uv: texture_storage_2d<UV_FORMAT, write>;

fn write_y(p: vec2u) -> vec3f {
    let c = rgb(p);
    textureStore(plane_y, p, y_code(c, p));
    return c;
}

@compute @workgroup_size(8, 8)
fn planes(@builtin(global_invocation_id) id: vec3u) {
    let uv = id.xy;
    if (any(uv >= textureDimensions(plane_uv))) {
        return;
    }
    let p = block_origin(uv);
    let pair = write_y(p) + write_y(p + vec2u(1, 0));
    if (yuv.k.w > 0.5) {
        textureStore(plane_uv, uv, uv_code(pair * 0.5, uv));
    } else {
        let sum = pair + write_y(p + vec2u(0, 1)) + write_y(p + vec2u(1, 1));
        textureStore(plane_uv, uv, uv_code(sum * 0.25, uv));
    }
}
