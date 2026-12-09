// One "heavy poster": a pure function of frame -> list of shapes + text, the same for every engine.
export const W = 1920,
  H = 1080,
  FPS = 60,
  COLS = 50,
  ROWS = 27;
export const N = COLS * ROWS; // 1350 shapes
const hue = (i) => `hsl(${(i * 7) % 360} 70% 55%)`;
export function scene(f) {
  const t = f / FPS,
    cw = W / COLS,
    ch = H / ROWS,
    out = [];
  for (let i = 0; i < N; i++) {
    const c = i % COLS,
      r = (i / COLS) | 0;
    const ph = t * 2 + c * 0.15 + r * 0.2;
    out.push({
      x: c * cw + 3,
      y: r * ch + 3,
      w: cw - 6,
      h: ch - 6,
      rad: 8,
      rot: Math.sin(ph) * 35,
      s: 0.75 + 0.25 * Math.sin(ph * 1.3),
      o: 0.55 + 0.45 * Math.cos(ph),
      color: hue(i),
    });
  }
  const texts = [];
  for (let k = 0; k < 8; k++)
    texts.push({
      x: 120,
      y: 160 + k * 110 + Math.sin(t * 3 + k) * 20,
      size: 64,
      text: `Code to video · line ${k + 1} · 帧 ${f}`,
      o: 0.6 + 0.4 * Math.sin(t * 4 + k),
    });
  return { shapes: out, texts };
}
