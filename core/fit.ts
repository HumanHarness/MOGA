// Where a nested composition's picture lands in its element's box: the part it shows (crop, in its own pixels; the
// whole picture by default) fitted into the box by fit (contain, cover, fill). One answer for the renderer, the
// motion rules and lint, so what they measure is what is drawn.

/** A region of a composition in its own pixels: x, y its top left corner, w × h its size. */
export type Crop = { x: number; y: number; w: number; h: number };

/** The crop a composition element asks for, kept inside the picture (W × H); none when it asks for none or for nothing. */
export function cropOf(p: Record<string, any>, W: number, H: number): Crop | null {
  const c = p.crop;
  if (!c || typeof c !== 'object') return null;
  const x = Math.max(0, Math.min(W, Number(c.x) || 0)),
    y = Math.max(0, Math.min(H, Number(c.y) || 0));
  const w = Math.min(W - x, Number(c.w) || W - x),
    h = Math.min(H - y, Number(c.h) || H - y);
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/**
 * The picture placed in a w × h box: drawn at (ox, oy) in the box and scaled sx, sy, so a point (X, Y) of the nested
 * composition lands at (ox + X sx, oy + Y sy). With a crop, the crop region is what is fitted, and only it shows.
 */
export function fitNested(p: Record<string, any>, bw: number, bh: number, W: number, H: number) {
  const crop = cropOf(p, W, H);
  const cw = crop ? crop.w : W,
    ch = crop ? crop.h : H;
  const fit = String(p.fit || 'contain');
  let sx = bw / cw,
    sy = bh / ch;
  if (fit === 'contain') sx = sy = Math.min(sx, sy);
  if (fit === 'cover') sx = sy = Math.max(sx, sy);
  const ox = (bw - cw * sx) / 2 - (crop ? crop.x * sx : 0),
    oy = (bh - ch * sy) / 2 - (crop ? crop.y * sy : 0);
  return { sx, sy, ox, oy, crop };
}

/** The box size a composition element gets when it names none: its crop's size, else the composition's own. */
export function nestedSize(p: Record<string, any>, W: number, H: number) {
  const crop = cropOf(p, W, H);
  return crop ? { w: crop.w, h: crop.h } : { w: W, h: H };
}
