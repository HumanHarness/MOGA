
// Pictures and video frames (engine/src/media): a box as box_fs draws it, with a picture inside its border, fitted
// (`uv` maps the box's space to the texture, `dest` is where the picture lies) and clipped to the inner corners.
// Their data is in `boxes` (BoxPrim's last three fields), so the frame still binds four storage buffers.

@group(1) @binding(0) var picture_tex: texture_2d<f32>;
@group(1) @binding(1) var picture_sampler: sampler;

@vertex
fn picture_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  return Out(corner(boxes[i].bounds, v), i);
}

// A picture's straight values into the working space from its colour (`src`, gpu.rs draw_into `ids`): its tags or a
// camera interpretation (colour.rs Source::ids), an sRGB one linearised.
fn picture_to_working(rgb: vec3<f32>, src: vec2<f32>) -> vec3<f32> {
  if (src.x > 0.5 || src.y > 0.5) {
    return into_working(source_to_working(rgb, src, view.colour.out.x));
  }
  return into_working(to_linear(rgb));
}

// The same where src.x under 0 is a space of the project's colour configuration, whose program starts at texel
// -src.x - 1 and ends in the working space (moga_format's ocio::Input). A camera's light (src.y 1) is rolled off in
// an SDR output as camera Log is, on its BT.709 light (Input::to_engine_light), so a clip looks the same read either
// way.
fn config_to_working(rgb: vec3<f32>, src: vec2<f32>) -> vec3<f32> {
  if (src.x < -0.5) {
    let w = ocio_run(rgb, u32(-src.x - 0.5));
    if (src.y > 0.5 && view.colour.out.x < 0.5) {
      return into_working(tone_map(out_of_working(w), LOG_PEAK));
    }
    return w;
  }
  return picture_to_working(rgb, src);
}

// A placement's colour space transform (colour.md, "A colour space transform on a layer"), on the picture as it reaches
// it in working light (a camera source, or a configuration's space, has been decoded into it by the Log node). The
// target (ends.zw): the working space, or a camera's gamut and curve (its transfer id, 4 and up). A target's values
// come back as display values, as a LUT takes them. The untouched and the converted picture are mixed in linear
// working light, never as codes.
fn layer_cst(w: vec3<f32>, ends: vec4<f32>) -> vec3<f32> {
  if (ends.z > 3.5) {
    let gamut = bt709_to_gamut(u32(ends.w + 0.5)) * out_of_working(w);
    return into_working(to_linear(camera_encode(gamut, u32(ends.z + 0.5))));
  }
  return w;
}

// The same where ends.z under 0 is a space of the project's colour configuration, whose program from the working
// space starts at texel -ends.z - 1.
fn config_cst(w: vec3<f32>, ends: vec4<f32>) -> vec3<f32> {
  if (ends.z < -0.5) {
    return into_working(to_linear(ocio_run(w, u32(-ends.z - 0.5))));
  }
  return layer_cst(w, ends);
}

struct PictureSample {
  uv: vec2<f32>,
  level: f32,
  inner: f32,
  outer: f32,
  dest: f32,
  straight: vec4<f32>,
}

fn picture_sample(in: Out) -> PictureSample {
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
  var rgb = vec3(0.0);
  if (c.a > 0.0) {
    rgb = c.rgb / c.a;
  }
  return PictureSample(uv, level, inner, outer, dest, vec4(rgb, c.a));
}

@fragment
fn srgb_picture_fs(in: Out) -> @location(0) vec4<f32> {
  let s = picture_sample(in);
  return picture_paint(in, s, into_working(to_linear(s.straight.rgb)));
}

// Group 2 holds the original frame for pictures (a mask for masked layers).
fn original_codes(s: PictureSample) -> vec3<f32> {
  let raw = textureSampleLevel(mask_tex, picture_sampler, s.uv, s.level);
  return raw.rgb / max(raw.a, 1e-8);
}

@fragment
fn picture_fs(in: Out) -> @location(0) vec4<f32> {
  let b = boxes[in.index];
  let s = picture_sample(in);
  var rgb = picture_to_working(s.straight.rgb, b.uv_t.zw);
  if (b.original.z < 1.0) {
    rgb = mix(picture_to_working(original_codes(s), b.original.xy), rgb, b.original.z);
  }
  if (b.original.w > 0.0) {
    rgb = mix(rgb, layer_cst(rgb, b.cst), b.original.w);
  }
  return picture_paint(in, s, rgb);
}

// picture_fs for a picture read or converted through the project's colour configuration. An entry of its own, as a
// compiler builds all of `ocio_run` into whatever may call it: with it, picture_fs took D3D12's 13 times as long.
@fragment
fn config_picture_fs(in: Out) -> @location(0) vec4<f32> {
  let b = boxes[in.index];
  let s = picture_sample(in);
  var rgb = config_to_working(s.straight.rgb, b.uv_t.zw);
  if (b.original.z < 1.0) {
    rgb = mix(config_to_working(original_codes(s), b.original.xy), rgb, b.original.z);
  }
  if (b.original.w > 0.0) {
    rgb = mix(rgb, config_cst(rgb, b.cst), b.original.w);
  }
  return picture_paint(in, s, rgb);
}

fn picture_paint(in: Out, s: PictureSample, rgb: vec3<f32>) -> vec4<f32> {
  let b = boxes[in.index];
  let inner = s.inner;
  let outer = s.outer;
  let border = b.size.w;
  let pic = blend_colour(vec4(rgb * s.straight.a, s.straight.a)) * inner * s.dest;
  let fill = paint(b.fill, b.paints.x, in.pos.xy + view.origin);
  var color = pic + fill * inner * (1.0 - pic.a);
  if (border > 0.0) {
    let ring = max(outer - inner, 0.0);
    let stroke = paint(b.stroke, b.paints.y, in.pos.xy + view.origin);
    color = color + (stroke + fill * (1.0 - stroke.a)) * ring;
  }
  return color * b.inv_t.w;
}
