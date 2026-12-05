// The nested picture's place in its box, for the Studio's crop rectangle (crop-trim.tsx).
/** A region of the nested composition, in its own pixels. */
export type Crop = { x: number; y: number; w: number; h: number };

/** Where the nested picture sits in its box: the same answer as core/fit.ts gives the renderer (the Studio calls only
 * operations, so it keeps its own copy of these few lines; test/crop-fit.test.ts holds them to it). */
export function fitOf(p: Record<string, any>, bw: number, bh: number, W: number, H: number) {
  const c = p.crop;
  let crop: Crop | null = null;
  if (c && typeof c === 'object') {
    const x = Math.max(0, Math.min(W, Number(c.x) || 0)),
      y = Math.max(0, Math.min(H, Number(c.y) || 0));
    const w = Math.min(W - x, Number(c.w) || W - x),
      h = Math.min(H - y, Number(c.h) || H - y);
    crop = w > 0 && h > 0 ? { x, y, w, h } : null;
  }
  const cw = crop ? crop.w : W,
    ch = crop ? crop.h : H;
  const fit = String(p.fit || 'contain');
  let sx = (bw || cw) / cw,
    sy = (bh || ch) / ch;
  if (fit === 'contain') sx = sy = Math.min(sx, sy);
  if (fit === 'cover') sx = sy = Math.max(sx, sy);
  return { sx, sy, ox: ((bw || cw) - cw * sx) / 2 - (crop ? crop.x * sx : 0), oy: ((bh || ch) - ch * sy) / 2 - (crop ? crop.y * sy : 0), crop };
}
