// Pieces of what a project component's renderAt gets as ctx (runtime.ts), kept pure here.

/** A number in [0, 1) from the layer's seed and i: the same every frame, every render (ctx.random). */
export const seeded = (seed: number) => (i: number) => {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((i | 0) + 0x632be5ab, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

/** ctx.wait: a picture or font a component loads holds the frame until it settles (a failed load does not hang it). */
export const settled = (w: Promise<unknown>): Promise<void> =>
  w.then(
    () => {},
    () => {},
  );
