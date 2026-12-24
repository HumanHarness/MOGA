// Premultiplied RGBA16F on the working space's primaries (BT.709's unless the project chose another, colour.wgsl
// WorkingColour). A composition chooses the transfer curve for hardware blending. The final working texture is linear
// for presentation and encoding. What is display-referred (the sRGB curve, a LUT, text's glyph gamma, a displacement
// map) works on BT.709's values, converted from and back to the working space around it.
//
// Three kinds of quad, each covering only the pixels it may touch:
// - a box: coverage from its rounded rectangle's signed distance, in its own space (any rotation or scale);
// - a path (shapes, strokes, glyphs): coverage as the exact area of each pixel inside the outline, summed over its
//   line segments (nonzero), so an edge is antialiased as a box filter would and no tile, atlas or MSAA is needed;
// - a layer: a group drawn on its own texture, laid over what is under it at its opacity, inside its clip.

struct View {
  size: vec2<f32>,
  origin: vec2<f32>,
  colour: OutputColour,
  srgb: f32,
  scale: f32,  // frame px per texel of the target: past 1 for a wide blur's small textures
  working: WorkingColour,
};

// linear BT.709 into the working space, and back
fn into_working(c: vec3<f32>) -> vec3<f32> {
  return bt709_to_working(c, view.working);
}
fn out_of_working(c: vec3<f32>) -> vec3<f32> {
  return working_to_bt709(c, view.working);
}

// Luminance (Y) of a working-space colour: BT.709's weights on its BT.709 values, the same light whatever the primaries
fn luminance(c: vec3<f32>) -> f32 {
  return dot(out_of_working(c), vec3(0.2126, 0.7152, 0.0722));
}

// The curve applies to straight colour, never to coverage. Both curves extend past white and below zero.
fn blend_colour(c: vec4<f32>) -> vec4<f32> {
  if (view.srgb > 0.5 && c.a > 0.0) {
    return vec4(to_display(out_of_working(c.rgb / c.a)) * c.a, c.a);
  }
  return c;
}

fn working_colour(c: vec4<f32>, srgb: f32) -> vec4<f32> {
  if (srgb > 0.5 && c.a > 0.0) {
    return vec4(into_working(to_linear(c.rgb / c.a)) * c.a, c.a);
  }
  return c;
}

struct BoxPrim {
  inv: vec4<f32>,     // frame pixels to the box's space: a b c d
  inv_t: vec4<f32>,   // e f, box units per pixel, opacity
  bounds: vec4<f32>,  // pixels it may touch: x0 y0 x1 y1
  size: vec4<f32>,    // w h radius border
  fill: vec4<f32>,
  stroke: vec4<f32>,
  paints: vec4<f32>,  // fill and stroke gradient offsets + 1, or zero for a solid colour
  uv: vec4<f32>,      // a picture's (pictures.wgsl): box space to texture coordinates, a b c d; a box's corner radii
  uv_t: vec4<f32>,    // e f for a picture; for a box, first outer shadow, first inset and end in segs
  dest: vec4<f32>,    // where the picture lies in the box: x0 y0 x1 y1
  original: vec4<f32>, // source transfer, primaries, Log strength, colour space transform's strength
  cst: vec4<f32>,      // the transform's source transfer and primaries ids, its target's (0 0: the working space)
};

struct PathPrim {
  bounds: vec4<f32>,
  ranges: vec4<u32>,  // fill start, fill count, stroke start, stroke count
  fill: vec4<f32>,
  stroke: vec4<f32>,
  extra: vec4<f32>,   // opacity, fill gradient offset + 1, 1 for a glyph, stroke gradient offset + 1
  m: vec4<f32>,       // segment space to pixels: a b c d
  mt: vec4<f32>,      // e f
};

struct LayerPrim {
  origins: vec4<f32>,  // source xy and mask zw, in frame pixels
  inv: vec4<f32>,     // frame pixels to the clip's space
  inv_t: vec4<f32>,   // e f, clip units per pixel, opacity
  bounds: vec4<f32>,
  clip: vec4<f32>,    // w h, 1 when it clips, mask mode (1 alpha, 2 luma, 3 inverse, 4 displace)
  corners: vec4<f32>, // the clip's radii: top left, top right, bottom right, bottom left
  streak: vec4<f32>,  // motion blur: move at origin in px, cap (a blur pass: step x y, σ, taps)
  gradient: vec4<f32>, // change in the move per pixel right (xy) and down (zw)
  grade: vec4<f32>,   // a colour grade: white balance gains (linear), 2^exposure
  grade2: vec4<f32>,  // contrast (1 + c), saturation, the LUT's share, the graded picture's share (0: none)
  lut: vec4<f32>,     // LUT offset, size (0: none), sRGB source, sRGB mask
  lut_min: vec4<f32>,
  lut_max: vec4<f32>,
  warp0: vec4<f32>,   // turned in depth: frame pixels to the flat layer's, row by row (warp2.w 1 when set)
  warp1: vec4<f32>,
  warp2: vec4<f32>,
  backdrop: vec4<f32>, // crop origin xy, z the blend mode (blend_mode)
  tone: vec4<f32>,    // a grade's levels-and-curve table and gradient map (start in segs + 1; 0: none), threshold (< 0: none)
};

@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> boxes: array<BoxPrim>;
@group(0) @binding(2) var<storage, read> paths: array<PathPrim>;
@group(0) @binding(3) var<storage, read> segs: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> layers: array<LayerPrim>;
// OpenColorIO conversions' programs (gpu/programs.rs, ocio.wgsl)
@group(0) @binding(5) var colour_programs: texture_2d<f32>;
@group(1) @binding(0) var layer_tex: texture_2d<f32>;
@group(2) @binding(0) var mask_tex: texture_2d<f32>;
@group(3) @binding(0) var backdrop_tex: texture_2d<f32>;

struct Out {
  @builtin(position) pos: vec4<f32>,
  @location(0) @interpolate(flat) index: u32,
};

fn corner(bounds: vec4<f32>, v: u32) -> vec4<f32> {
  // two triangles: 0 1 2, 2 1 3
  let k = array<vec2<f32>, 6>(vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
  let p = mix(bounds.xy, bounds.zw, k[v]) - view.origin;
  return vec4(p.x / view.size.x * 2.0 - 1.0, 1.0 - p.y / view.size.y * 2.0, 0.0, 1.0);
}

fn to_local(inv: vec4<f32>, inv_t: vec4<f32>, p: vec2<f32>) -> vec2<f32> {
  return vec2(inv.x * p.x + inv.z * p.y + inv_t.x, inv.y * p.x + inv.w * p.y + inv_t.y);
}

// signed distance to a w × h box from its own (0, 0) corner, corners rounded by r: negative inside
fn rounded(p: vec2<f32>, size: vec2<f32>, r: f32) -> f32 {
  let half = size * 0.5;
  let q = abs(p - half) - half + vec2(r);
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// the same with each corner its own radius: top left, top right, bottom right, bottom left (y down)
fn rounded4(p: vec2<f32>, size: vec2<f32>, radii: vec4<f32>) -> f32 {
  let half = size * 0.5;
  let right = p.x > half.x;
  let r = select(select(radii.x, radii.y, right), select(radii.w, radii.z, right), p.y > half.y);
  return rounded(p, size, r);
}

fn coverage(sd: f32, aa: f32) -> f32 {
  return clamp(0.5 - sd / aa, 0.0, 1.0);
}

@vertex
fn box_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  return Out(corner(boxes[i].bounds, v), i);
}

// A shadow follows the offset, spread box. An inset shadow is the complement
// of a shrinking hole. A collapsed hole shades the whole inside.
fn shadow_coverage(p: vec2<f32>, size: vec2<f32>, radii: vec4<f32>, aa: f32, params: vec4<f32>, inset: bool) -> f32 {
  let spread = select(params.w, -params.w, inset);
  let extent = size + vec2(2.0 * spread);
  if (min(extent.x, extent.y) <= 0.0) {
    return select(0.0, 1.0, inset);
  }
  let limit = min(extent.x, extent.y) * 0.5;
  // CSS reduces positive spread at small radii so a square corner stays square.
  var growth = vec4(spread);
  if (spread > 0.0) {
    let k = max(vec4(1.0) - radii / spread, vec4(0.0));
    growth *= vec4(1.0) - k * k * k;
  }
  let corners = clamp(radii + growth, vec4(0.0), vec4(limit));
  let sd = rounded4(p - params.xy + vec2(spread), extent, corners);
  let d = select(sd, -sd, inset);
  if (params.z <= 0.0) {
    return coverage(d, aa);
  }
  // Gaussian edge integral (tanh approximation), sigma = blur / 2.
  let x = d / max(0.5 * params.z, 0.4 * aa);
  return 0.5 - 0.5 * tanh(0.79788456 * x * (1.0 + 0.044715 * x * x));
}

@fragment
fn box_fs(in: Out) -> @location(0) vec4<f32> {
  let frame_px = in.pos.xy + view.origin;
  let b = boxes[in.index];
  let p = to_local(b.inv, b.inv_t, frame_px);
  let aa = b.inv_t.z;
  let outer = coverage(rounded4(p, b.size.xy, b.uv), aa);
  let fill = paint(b.fill, b.paints.x, frame_px);
  var color = fill * outer;
  var inside = outer;
  let border = b.size.w;
  if (border > 0.0) {
    // CSS: the fill reaches the outer edge, the border lies over it inside the edge, its inner corners r − border
    let inner_size = b.size.xy - vec2(2.0 * border);
    var inner = 0.0;
    if (inner_size.x > 0.0 && inner_size.y > 0.0) {
      inner = coverage(rounded4(p - vec2(border), inner_size, max(b.uv - vec4(border), vec4(0.0))), aa);
    }
    inside = inner;
    let ring = max(outer - inner, 0.0);
    let stroke = paint(b.stroke, b.paints.y, frame_px);
    color = fill * inner + (stroke + fill * (1.0 - stroke.a)) * ring;
  }
  if (b.uv_t.z > b.uv_t.x) {
    var outside_shadow = vec4(0.0);
    var inside_shadow = vec4(0.0);
    for (var i = u32(b.uv_t.x); i < u32(b.uv_t.z); i += 2u) {
      let inset = i >= u32(b.uv_t.y);
      let border_width = select(0.0, border, inset);
      let size = b.size.xy - vec2(2.0 * border_width);
      let radii = max(b.uv - vec4(border_width), vec4(0.0));
      let shade = segs[i + 1u] * shadow_coverage(p - vec2(border_width), size, radii, aa, segs[i], inset);
      // First in the list is on top. Accumulate front to back before clipping once.
      if (inset) {
        inside_shadow += shade * (1.0 - inside_shadow.a);
      } else {
        outside_shadow += shade * (1.0 - outside_shadow.a);
      }
    }
    color += outside_shadow * (1.0 - outer) + (inside_shadow - fill * inside_shadow.a) * inside;
  }
  return color * b.inv_t.w;
}

fn paint(solid: vec4<f32>, offset: f32, px: vec2<f32>) -> vec4<f32> {
  if (offset > 0.0) {
    return blend_colour(gradient(u32(offset) - 1u, px));
  }
  return solid;
}

// A gradient at a frame pixel, premultiplied in the working space. Its stops are interpolated in linear light,
// premultiplied (paint.rs).
fn gradient(at: u32, px: vec2<f32>) -> vec4<f32> {
  let head = segs[at];
  let k = segs[at + 1u];
  let kt = segs[at + 2u];
  let g = vec2(k.x * px.x + k.z * px.y + kt.x, k.y * px.x + k.w * px.y + kt.y);
  var t = g.x;
  if (head.x > 0.5) {
    t = length(g);
  }
  let n = u32(head.y);
  var c = lin_stop(segs[at + 3u]);
  if (t > segs[at + 4u].x) {
    c = lin_stop(segs[at + 3u + 2u * (n - 1u)]);
    for (var i = 1u; i < n; i++) {
      let p1 = segs[at + 4u + 2u * i].x;
      if (t <= p1) {
        let p0 = segs[at + 4u + 2u * (i - 1u)].x;
        let u = select(1.0, (t - p0) / (p1 - p0), p1 > p0);
        c = mix(lin_stop(segs[at + 3u + 2u * (i - 1u)]), lin_stop(segs[at + 3u + 2u * i]), u);
        break;
      }
    }
  }
  return c;
}

// a stop's colour (sRGB, straight) in linear light, premultiplied
fn lin_stop(c: vec4<f32>) -> vec4<f32> {
  return vec4(into_working(to_linear(c.rgb)) * c.a, c.a);
}

// ∫ over a segment's height of how much of [c − 1, c] lies right of it: x runs linearly from xa to xa + dx over
// height h. The integrand clamp(c − x, 0, 1) is linear between its bends at c − 1 and c, so each of the (at most
// three) pieces is exact at its midpoint. Nothing subtracts two nearly equal numbers or divides by a tiny dx: the old
// (G(xb) − G(xa)) / dx lost the pixel a near-vertical edge crosses on NVIDIA's Vulkan (#1279)
fn right_of(c: f32, xa: f32, dx: f32, h: f32) -> f32 {
  if (abs(dx) < 1e-6) {
    return h * clamp(c - xa - 0.5 * dx, 0.0, 1.0);
  }
  let t1 = clamp((c - 1.0 - xa) / dx, 0.0, 1.0);
  let t2 = clamp((c - xa) / dx, 0.0, 1.0);
  let lo = min(t1, t2);
  let hi = max(t1, t2);
  let f0 = clamp(c - xa - dx * 0.5 * lo, 0.0, 1.0);
  let f1 = clamp(c - xa - dx * 0.5 * (lo + hi), 0.0, 1.0);
  let f2 = clamp(c - xa - dx * 0.5 * (hi + 1.0), 0.0, 1.0);
  return h * (lo * f0 + (hi - lo) * f1 + (1.0 - hi) * f2);
}

// how much of the pixel whose top left corner is px lies inside the segments' outline, nonzero
fn area(px: vec2<f32>, start: u32, count: u32, m: vec4<f32>, mt: vec2<f32>) -> f32 {
  var acc = 0.0;
  for (var i = start; i < start + count; i++) {
    let s = segs[i];
    var a = vec2(m.x * s.x + m.z * s.y, m.y * s.x + m.w * s.y) + mt;
    var b = vec2(m.x * s.z + m.z * s.w, m.y * s.z + m.w * s.w) + mt;
    var dir = 1.0;
    if (a.y > b.y) {
      let t = a;
      a = b;
      b = t;
      dir = -1.0;
    }
    let y0 = max(a.y, px.y);
    let y1 = min(b.y, px.y + 1.0);
    if (y1 <= y0) {
      continue;
    }
    // wholly right of the pixel: covers none of it
    if (min(a.x, b.x) >= px.x + 1.0) {
      continue;
    }
    // wholly left of it: covers the pixel for its whole height there. Exact, where the general case below would
    // subtract two nearly equal numbers far from the pixel and divide by their tiny difference: an edge turned by a
    // hundredth of a degree lost whole rows that way on NVIDIA's Vulkan (#1279)
    if (max(a.x, b.x) <= px.x) {
      acc += dir * (y1 - y0);
      continue;
    }
    let k = (b.x - a.x) / (b.y - a.y);
    // relative to the pixel's left edge, so large coordinates keep their precision; dx from the slope, not as the
    // difference of two large x's
    let xa = (a.x - px.x) + k * (y0 - a.y);
    acc += dir * right_of(1.0, xa, k * (y1 - y0), y1 - y0);
  }
  return min(abs(acc), 1.0);
}

@vertex
fn path_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  return Out(corner(paths[i].bounds, v), i);
}

@fragment
fn path_fs(in: Out) -> @location(0) vec4<f32> {
  let frame_px = in.pos.xy + view.origin;
  let p = paths[in.index];
  let px = floor(frame_px);
  var color = vec4(0.0);
  if (p.ranges.y > 0u) {
    let fill = paint(p.fill, p.extra.y, frame_px);
    var c = area(px, p.ranges.x, p.ranges.y, p.m, p.mt.xy);
    if (view.srgb < 0.5 && p.extra.z > 0.5) {
      c = text_coverage(c, fill);
    }
    color = fill * c;
  }
  if (p.ranges.w > 0u) {
    let s = paint(p.stroke, p.extra.w, frame_px) * area(px, p.ranges.z, p.ranges.w, p.m, p.mt.xy);
    color = s + color * (1.0 - s.a);
  }
  return color * p.extra.x;
}

// A glyph edge blended in linear light looks lighter than a browser draws it: dark text on light thins, light text
// on dark thickens. Remap its coverage so that dark text on white and light text on black come out exactly as the
// browser's sRGB-encoded blend would, and colours between take a mix weighted by the text's own lightness (the
// luminance-dependent glyph gamma Skia and DirectWrite apply, for the same reason).
fn text_coverage(c: f32, fill: vec4<f32>) -> f32 {
  if (fill.a <= 0.0 || c <= 0.0 || c >= 1.0) {
    return c;
  }
  let y = dot(max(out_of_working(fill.rgb / fill.a), vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
  let e = clamp(to_display(vec3(y)).x, 0.0, 1.0);
  let dark = 1.0 - to_linear(vec3(1.0 - c)).x;
  let light = to_linear(vec3(c)).x;
  return mix(dark, light, smoothstep(0.25, 0.75, e));
}

@vertex
fn layer_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  return Out(corner(layers[i].bounds, v), i);
}

@fragment
fn layer_fs(in: Out) -> @location(0) vec4<f32> {
  return layer_color(in);
}

// Integer loads outside a crop must be transparent on every backend. Blur, displacement and
// streak taps clamp instead, to the crop's transparent rim or to the actual edge of the frame.
fn load_at(tex: texture_2d<f32>, p: vec2<f32>) -> vec4<f32> {
  if (any(p < vec2(0.0)) || any(p >= vec2<f32>(textureDimensions(tex)))) {
    return vec4(0.0);
  }
  return textureLoad(tex, vec2<i32>(p), 0);
}

fn layer_color(in: Out) -> vec4<f32> {
  let frame_px = in.pos.xy + view.origin;
  let l = layers[in.index];
  if (l.warp2.w > 0.5) {
    return blend_colour(warped(l, frame_px));
  }
  var k = l.inv_t.w;
  if (l.clip.z > 0.0) {
    k = k * coverage(rounded4(to_local(l.inv, l.inv_t, frame_px), l.clip.xy, l.corners), l.inv_t.z);
  }
  if (l.streak.z > 0.0) {
    let travel = l.streak.xy + l.gradient.xy * frame_px.x + l.gradient.zw * frame_px.y;
    let distance_px = length(travel);
    if (distance_px >= 1.0) {
      return exposed(l, frame_px, travel, distance_px) * k;
    }
  }
  let c = load_at(layer_tex, frame_px - l.origins.xy);
  // No round trip through half floats for a nested composition in the same space.
  if (l.lut.z == view.srgb && l.grade2.w <= 0.0) {
    return c * k;
  }
  return blend_colour(graded(l, working_colour(c, l.lut.z))) * k;
}

fn exposed(l: LayerPrim, frame_px: vec2<f32>, travel: vec2<f32>, distance_px: f32) -> vec4<f32> {
  // motion blur: the layer averaged at copies spread evenly along its move, centred on where it is now
  // Keep taps at most one pixel apart even at the ends of a spinning bar.
  let span = min(distance_px, l.streak.z);
  let delta = travel * (span / distance_px);
  let n = i32(ceil(span)) + 1;
  let size = vec2<i32>(textureDimensions(layer_tex));
  var sum = vec4(0.0);
  for (var i = 0; i < n; i++) {
    let u = f32(i) / f32(n - 1) - 0.5;
    // past the frame's edge the layer goes on as its edge pixels (what was drawn there is not kept), so a move or
    // a blur that crosses the edge does not fade into it
    let at = clamp(vec2<i32>(floor(frame_px - delta * u)) - vec2<i32>(l.origins.xy), vec2(0), size - 1);
    sum += textureLoad(layer_tex, at, 0);
  }
  return blend_colour(sum / f32(n));
}

// A colour grade as core/grade.ts GRADE_GLSL applies it, on display values: white balance and exposure in linear
// light, contrast about 18 % grey, saturation against Rec. 709 luma, back to display values, then the LUT, and the
// graded picture mixed over the untouched one.
// A layer moved by a displacement map (After Effects' Displacement Map): where the map is drawn, its red moves the
// content across by up to lut_min.w px and its green down by up to lut_max.w, as display values about mid grey; where
// it is not, nothing moves. Read between the content's four nearest pixels.
fn displaced(l: LayerPrim, m: vec4<f32>, px: vec2<f32>) -> vec4<f32> {
  var d = vec2(0.5);
  if (m.a > 0.0) {
    d = mix(vec2(0.5), to_display(clamp(out_of_working(m.rgb / m.a), vec3(0.0), vec3(1.0))).rg, m.a);
  }
  let p = px - (d - 0.5) * 2.0 * vec2(l.lut_min.w, l.lut_max.w);
  let size = vec2<i32>(textureDimensions(layer_tex));
  let q = p - 0.5;
  let i0 = vec2<i32>(floor(q)) - vec2<i32>(l.origins.xy);
  let f = q - floor(q);
  var c = vec4(0.0);
  for (var j = 0; j < 4; j++) {
    let o = vec2<i32>(j & 1, j >> 1);
    let at = clamp(i0 + o, vec2(0), size - 1);
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    c += textureLoad(layer_tex, at, 0) * w;
  }
  return graded(l, c) * l.inv_t.w;
}

// A layer turned in depth: each pixel where it is seen reads the flat layer where that point was drawn, between
// its four nearest pixels
fn warped(l: LayerPrim, px: vec2<f32>) -> vec4<f32> {
  let h = vec3(px, 1.0);
  let z = dot(l.warp2.xyz, h);
  if (z <= 0.0) {
    return vec4(0.0);
  }
  let p = vec2(dot(l.warp0.xyz, h), dot(l.warp1.xyz, h)) / z;
  var k = l.inv_t.w;
  if (l.clip.z > 0.0) {
    k = k * coverage(rounded4(to_local(l.inv, l.inv_t, p), l.clip.xy, l.corners), l.inv_t.z);
  }
  let size = vec2<i32>(textureDimensions(layer_tex));
  let q = p - 0.5;
  let i0 = vec2<i32>(floor(q)) - vec2<i32>(l.origins.xy);
  let f = q - floor(q);
  var c = vec4(0.0);
  for (var j = 0; j < 4; j++) {
    let o = vec2<i32>(j & 1, j >> 1);
    let at = i0 + o;
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    if (all(at >= vec2(0)) && all(at < size)) {
      c += textureLoad(layer_tex, at, 0) * w;
    }
  }
  return graded(l, c) * k;
}

fn lut_at(l: LayerPrim, p: vec3<i32>) -> vec3<f32> {
  let n = i32(l.lut.y);
  return segs[i32(l.lut.x) + (p.z * n + p.y) * n + p.x].rgb;
}
fn lut(l: LayerPrim, d: vec3<f32>) -> vec3<f32> {
  let n = l.lut.y;
  let at = clamp((d - l.lut_min.xyz) / (l.lut_max.xyz - l.lut_min.xyz), vec3(0.0), vec3(1.0)) * (n - 1.0);
  let i0 = min(floor(at), vec3(n - 2.0));
  let f = at - i0;
  let p = vec3<i32>(i0);
  let x00 = mix(lut_at(l, p), lut_at(l, p + vec3(1, 0, 0)), f.x);
  let x10 = mix(lut_at(l, p + vec3(0, 1, 0)), lut_at(l, p + vec3(1, 1, 0)), f.x);
  let x01 = mix(lut_at(l, p + vec3(0, 0, 1)), lut_at(l, p + vec3(1, 0, 1)), f.x);
  let x11 = mix(lut_at(l, p + vec3(0, 1, 1)), lut_at(l, p + vec3(1, 1, 1)), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}
// one of a grade's tables (crate::tone) at v in [0, 1], between its two nearest entries
const TONE_SAMPLES: f32 = 1024.0;
fn tone_at(start: f32, v: f32) -> vec4<f32> {
  let x = clamp(v, 0.0, 1.0) * (TONE_SAMPLES - 1.0);
  let i = min(floor(x), TONE_SAMPLES - 2.0);
  let at = i32(start - 1.0 + i);
  return mix(segs[at], segs[at + 1], x - i);
}
fn graded(l: LayerPrim, s: vec4<f32>) -> vec4<f32> {
  if (l.grade2.w <= 0.0 || s.a <= 0.0) {
    return s;
  }
  // premultiplied: grade the colour, keep the coverage. Graded in the working space, unbounded
  // (docs/decisions/colour.md#grades): a highlight past reference white or a colour outside sRGB goes through white
  // balance, exposure, contrast and saturation as it is, where it used to be clipped to [0, 1] first. Within [0, 1]
  // each step is core/grade.ts's: contrast is mirrored about 0 for a negative channel, the extended sRGB curve
  // (to_display) takes values past 1, and the grade's opacity mixes display values as before.
  let w = s.rgb / s.a;
  let rgb = to_display(out_of_working(w));
  var c = w * l.grade.xyz * l.grade.w;
  c = 0.18 * pow(abs(c) / 0.18, vec3(l.grade2.x)) * sign(c);
  let y = luminance(c);
  c = y + (c - y) * l.grade2.y;
  var d = to_display(out_of_working(c));
  // levels, the curve, the threshold and the gradient map are on display values in [0, 1], as After Effects' are
  let luma = vec3(0.2126, 0.7152, 0.0722);
  if (l.tone.x > 0.0) {
    d = vec3(tone_at(l.tone.x, d.r).r, tone_at(l.tone.x, d.g).g, tone_at(l.tone.x, d.b).b);
  }
  if (l.tone.z >= 0.0) {
    d = vec3(select(0.0, 1.0, dot(clamp(d, vec3(0.0), vec3(1.0)), luma) >= l.tone.z));
  }
  if (l.tone.y > 0.0) {
    let m = tone_at(l.tone.y, dot(clamp(d, vec3(0.0), vec3(1.0)), luma));
    d = mix(d, m.rgb, m.a);
  }
  if (l.lut.y > 1.5) {
    // a LUT is display-referred (a .cube for Rec. 709 / sRGB delivery): it takes and gives display values in [0, 1],
    // so where it applies a highlight is brought within white
    d = mix(d, clamp(lut(l, clamp(d, vec3(0.0), vec3(1.0))), vec3(0.0), vec3(1.0)), l.grade2.z);
  }
  return vec4(into_working(to_linear(mix(rgb, d, l.grade2.w))) * s.a, s.a);
}

// One direction of a Gaussian blur: streak holds the step between taps (px, x y), σ, and the taps either side.
@fragment
fn blur_fs(in: Out) -> @location(0) vec4<f32> {
  let frame_px = in.pos.xy * view.scale + view.origin;
  let l = layers[in.index];
  let n = i32(l.streak.w);
  let size = vec2<i32>(textureDimensions(layer_tex));
  let s = l.streak.z;
  // in the texels of what it reads (and writes): k frame px each for a wide blur's small copy
  let p = (frame_px - l.origins.xy) / max(l.gradient.x, 1.0);
  // tap i weighs exp(-i² c / 2), c = |step|² / σ²: each weight is the last times r, and r grows by exp(-c), so the
  // loop takes no exp, and the taps either side of the centre share a weight
  let c = dot(l.streak.xy, l.streak.xy) / (s * s);
  let grow = exp(-c);
  var r = exp(-0.5 * c);
  var w = 1.0;
  var sum = textureLoad(layer_tex, clamp(vec2<i32>(floor(p)), vec2(0), size - 1), 0);
  var total = 1.0;
  for (var i = 1; i <= n; i++) {
    w *= r;
    r *= grow;
    let d = l.streak.xy * f32(i);
    let a = clamp(vec2<i32>(floor(p + d)), vec2(0), size - 1);
    let b = clamp(vec2<i32>(floor(p - d)), vec2(0), size - 1);
    sum += (textureLoad(layer_tex, a, 0) + textureLoad(layer_tex, b, 0)) * w;
    total += 2.0 * w;
  }
  return sum / total;
}

// A wide blur's picture averaged into its small copy: each texel the mean of the scale × scale px it covers.
@fragment
fn shrink_fs(in: Out) -> @location(0) vec4<f32> {
  let l = layers[in.index];
  let k = i32(view.scale);
  let size = vec2<i32>(textureDimensions(layer_tex));
  let first = vec2<i32>(floor(in.pos.xy) * view.scale + view.origin - l.origins.xy);
  var sum = vec4(0.0);
  for (var y = 0; y < k; y++) {
    for (var x = 0; x < k; x++) {
      sum += textureLoad(layer_tex, clamp(first + vec2(x, y), vec2(0), size - 1), 0);
    }
  }
  return sum / f32(k * k);
}

// The blurred small copy drawn back at full size: between the four texels nearest each pixel's centre.
@fragment
fn grow_fs(in: Out) -> @location(0) vec4<f32> {
  let l = layers[in.index];
  let size = vec2<i32>(textureDimensions(layer_tex));
  let p = (in.pos.xy * view.scale + view.origin - l.origins.xy) / l.gradient.x - 0.5;
  let i = vec2<i32>(floor(p));
  let f = p - floor(p);
  let t00 = textureLoad(layer_tex, clamp(i, vec2(0), size - 1), 0);
  let t10 = textureLoad(layer_tex, clamp(i + vec2(1, 0), vec2(0), size - 1), 0);
  let t01 = textureLoad(layer_tex, clamp(i + vec2(0, 1), vec2(0), size - 1), 0);
  let t11 = textureLoad(layer_tex, clamp(i + vec2(1, 1), vec2(0), size - 1), 0);
  return mix(mix(t00, t10, f.x), mix(t01, t11, f.x), f.y);
}

@fragment
fn masked_fs(in: Out) -> @location(0) vec4<f32> {
  return masked_color(in);
}

fn masked_color(in: Out) -> vec4<f32> {
  let frame_px = in.pos.xy + view.origin;
  let l = layers[in.index];
  let m = working_colour(load_at(mask_tex, frame_px - l.origins.zw), l.lut.w);
  if (l.clip.w > 3.5) {
    return blend_colour(displaced(l, m, frame_px));
  }
  var k = m.a;
  if (l.clip.w > 2.5) {
    k = 1.0 - m.a;
  } else if (l.clip.w > 1.5) {
    k = luminance(m.rgb);
  }
  return layer_color(in) * k;
}

// The separable blend sees straight channels in the parent composition's blending space.
// Only the overlap uses it. The uncovered parts keep their own premultiplied colour.
fn blend_lum(c: vec3<f32>) -> f32 {
  return dot(c, vec3(0.3, 0.59, 0.11));
}
fn blend_clip(c: vec3<f32>) -> vec3<f32> {
  let y = blend_lum(c);
  let n = min(min(c.r, c.g), c.b);
  let x = max(max(c.r, c.g), c.b);
  var o = c;
  if (n < 0.0) { o = y + (o - y) * y / max(y - n, 1e-6); }
  if (x > 1.0) { o = y + (o - y) * (1.0 - y) / max(x - y, 1e-6); }
  return o;
}
fn blend_set_lum(c: vec3<f32>, y: f32) -> vec3<f32> {
  return blend_clip(c + (y - blend_lum(c)));
}
fn blend_sat(c: vec3<f32>) -> f32 {
  return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
}
fn blend_set_sat(c: vec3<f32>, s: f32) -> vec3<f32> {
  let n = min(min(c.r, c.g), c.b);
  let x = max(max(c.r, c.g), c.b);
  if (x <= n) { return vec3(0.0); }
  return (c - n) * s / (x - n);
}

// A blend mode that reads its backdrop, by the code LayerBlend::backdrop_code gives (W3C Compositing and Blending; the
// non-separable hue, saturation, color and luminosity weigh luminance 0.3 0.59 0.11 as it does). b and s are straight.
fn blend_mode(code: f32, b: vec3<f32>, s: vec3<f32>) -> vec3<f32> {
  let mode = i32(code + 0.5);
  switch mode {
    case 0: { return select(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, b <= vec3(0.5)); }
    case 1: {
      let d = select(sqrt(max(b, vec3(0.0))), ((16.0 * b - 12.0) * b + 4.0) * b, b <= vec3(0.25));
      return b + (2.0 * s - 1.0) * select(d - b, b * (1.0 - b), s <= vec3(0.5));
    }
    case 2: { return abs(b - s); }
    case 3: { return b + s - 2.0 * b * s; }
    case 4: { return min(b, s); }
    case 5: { return max(b, s); }
    case 6: {
      let up = select(min(vec3(1.0), b / max(1.0 - s, vec3(1e-6))), vec3(1.0), s >= vec3(1.0));
      return select(up, vec3(0.0), b <= vec3(0.0));
    }
    case 7: {
      let down = select(1.0 - min(vec3(1.0), (1.0 - b) / max(s, vec3(1e-6))), vec3(0.0), s <= vec3(0.0));
      return select(down, vec3(1.0), b >= vec3(1.0));
    }
    case 8: { return select(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, s <= vec3(0.5)); }
    case 9: { return max(b - s, vec3(0.0)); }
    case 10: { return select(b / max(s, vec3(1e-6)), select(vec3(1.0), vec3(0.0), b <= vec3(0.0)), s <= vec3(0.0)); }
    case 11: { return blend_set_lum(blend_set_sat(s, blend_sat(b)), blend_lum(b)); }
    case 12: { return blend_set_lum(blend_set_sat(b, blend_sat(s)), blend_lum(b)); }
    case 13: { return blend_set_lum(s, blend_lum(b)); }
    case 14: { return blend_set_lum(b, blend_lum(s)); }
    default: { return b * s; }
  }
}

@fragment
fn blend_fs(in: Out) -> @location(0) vec4<f32> {
  let l = layers[in.index];
  var src: vec4<f32>;
  if (l.clip.w > 0.5) {
    src = masked_color(in);
  } else {
    src = layer_color(in);
  }
  let dst = load_at(backdrop_tex, in.pos.xy + view.origin - l.backdrop.xy);
  if (src.a <= 0.0) { return dst; }
  if (dst.a <= 0.0) { return src; }
  let b = dst.rgb / dst.a;
  let s = src.rgb / src.a;
  let mixed = blend_mode(l.backdrop.z, b, s);
  let rgb = src.rgb * (1.0 - dst.a) + dst.rgb * (1.0 - src.a) + mixed * src.a * dst.a;
  return vec4(rgb, src.a + dst.a * (1.0 - src.a));
}

// The present pass: the working texture (RGBA16F) onto the output, one triangle over the frame. An 8-bit sRGB
// output takes the working values as they are (encoded to sRGB first when they are linear), exactly as before colour
// management; any other is converted from the working space (colour.wgsl from_working).
@vertex
fn present_vs(@builtin(vertex_index) v: u32) -> @builtin(position) vec4<f32> {
  let p = vec2<f32>(f32((v << 1u) & 2u), f32(v & 2u));
  return vec4<f32>(p * 2.0 - 1.0, 0.0, 1.0);
}

// One code of the present target's (1/255 for 8 bits, gpu.rs present_for), or 0 for a float target, which needs no
// dither. Set per pipeline, so it costs nothing at run time.
override PRESENT_CODE: f32 = 0.0;

// The finished frame out: through the display view's program when one is set (view.colour.out.z, its start plus 1;
// docs/decisions/colour.md#views), its result the display's code values, written as they are, once, in place of the
// output transform; else the output transform (colour.wgsl output_colour). Straight colour is converted, alpha kept.
fn present_colour(c: vec4<f32>) -> vec4<f32> {
  if (view.colour.out.z < 0.5) {
    return output_colour(c, view.colour);
  }
  if (c.a <= 0.0) {
    return vec4(0.0);
  }
  let code = ocio_run(c.rgb / c.a, u32(view.colour.out.z) - 1u);
  return vec4(clamp(code, vec3(0.0), vec3(1.0)) * c.a, c.a);
}

@fragment
fn present_fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let c = textureLoad(layer_tex, vec2<i32>(pos.xy), 0);
  return present_encoded(present_colour(c), pos);
}

@fragment
fn present_output_fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let c = textureLoad(layer_tex, vec2<i32>(pos.xy), 0);
  return present_encoded(output_colour(c, view.colour), pos);
}

fn present_encoded(encoded: vec4<f32>, pos: vec4<f32>) -> vec4<f32> {
  var out = encoded;
  if (PRESENT_CODE > 0.0) {
    // premultiplied: no channel past alpha
    out = vec4(clamp(out.rgb + dither(pos.xy) * PRESENT_CODE, vec3(0.0), vec3(out.a)), out.a);
  }
  return out;
}
