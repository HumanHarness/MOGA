
// Pictures and video frames (engine/src/media): a box as box_fs draws it, with a picture inside its border, fitted
// (`uv` maps the box's space to the texture, `dest` is where the picture lies) and clipped to the inner corners.
// Their data is in `boxes` (BoxPrim's last three fields), so the frame still binds four storage buffers.

@group(1) @binding(0) var picture_tex: texture_2d<f32>;
@group(1) @binding(1) var picture_sampler: sampler;

@vertex
fn picture_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  return Out(corner(boxes[i].bounds, v), i);
}

@fragment
fn picture_fs(in: Out) -> @location(0) vec4<f32> {
  let b = boxes[in.index];
  let p = to_local(b.inv, b.inv_t, in.pos.xy + view.origin);
  let aa = b.inv_t.z;
  let outer = coverage(rounded(p, b.size.xy, b.size.z), aa);
  let border = b.size.w;
  var inner = outer;
  if (border > 0.0) {
    let inner_size = b.size.xy - vec2(2.0 * border);
    inner = 0.0;
    if (inner_size.x > 0.0 && inner_size.y > 0.0) {
      inner = coverage(rounded(p - vec2(border), inner_size, max(b.size.z - border, 0.0)), aa);
    }
  }
  // the picture's own edge, for a fit that leaves part of the box bare
  let dest = coverage(rounded(p - b.dest.xy, b.dest.zw - b.dest.xy, 0.0), aa);
  let uv = vec2(b.uv.x * p.x + b.uv.z * p.y + b.uv_t.x, b.uv.y * p.x + b.uv.w * p.y + b.uv_t.y);
  // a picture drawn at under half its size has a mip chain (gpu.rs small_pictures): the level whose texels are about
  // two to a pixel, so nothing drawn at half its size or more changes; a picture without one has only level 0
  let texels = uv * vec2f(textureDimensions(picture_tex));
  let span = max(length(dpdx(texels)), length(dpdy(texels)));
  let level = max(log2(max(span, 1e-6)) - 1.0, 0.0);
  // a picture texture holds premultiplied values (gpu.rs Renderer::uploaded), so the filter and the mips average
  // colour weighed by how opaque it is: a transparent texel, whatever its RGB, adds nothing to its neighbours' edge
  var c = textureSampleLevel(picture_tex, picture_sampler, uv, level);
  // into the working space from the picture's own colour (uv_t.zw: its transfer and primaries, colour.rs
  // Source::ids); an sRGB one is linearised. The curves are of straight values: unpremultiplied first, and
  // premultiplied again in linear light below
  let src = b.uv_t.zw;
  var rgb = vec3(0.0);
  if (c.a > 0.0) {
    rgb = c.rgb / c.a;
  }
  if (src.x > 0.5 || src.y > 0.5) {
    rgb = into_working(source_to_working(rgb, src, view.colour.out.x));
  } else {
    rgb = into_working(to_linear(rgb));
  }
  if (b.original.z < 1.0) {
    // Group 2 holds the original frame for pictures (a mask for masked layers).
    let raw = textureSampleLevel(mask_tex, picture_sampler, uv, level);
    let codes = raw.rgb / max(raw.a, 1e-8);
    rgb = mix(into_working(source_to_working(codes, b.original.xy, view.colour.out.x)), rgb, b.original.z);
  }
  let pic = blend_colour(vec4(rgb * c.a, c.a)) * inner * dest;
  let fill = paint(b.fill, b.paints.x, in.pos.xy + view.origin);
  var color = pic + fill * inner * (1.0 - pic.a);
  if (border > 0.0) {
    let ring = max(outer - inner, 0.0);
    let stroke = paint(b.stroke, b.paints.y, in.pos.xy + view.origin);
    color = color + (stroke + fill * (1.0 - stroke.a)) * ring;
  }
  return color * b.inv_t.w;
}
