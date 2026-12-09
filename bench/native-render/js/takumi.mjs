import { Renderer } from '@takumi-rs/core';
import { scene, W, H } from './scene.mjs';
import fs from 'node:fs';
// Takumi takes a web-shaped tree: nodes with CSS styles (flexbox, transform, opacity, border-radius).
const r = new Renderer({ fonts: [fs.readFileSync(process.env.FONT ?? '/usr/share/fonts/opentype/inter/Inter-Bold.otf')] });
function tree(f) {
  const { shapes, texts } = scene(f);
  const children = shapes.map((s) => ({
    type: 'container',
    style: {
      position: 'absolute',
      left: s.x,
      top: s.y,
      width: s.w,
      height: s.h,
      borderRadius: s.rad,
      backgroundColor: s.color,
      opacity: s.o,
      transform: `rotate(${s.rot}deg) scale(${s.s})`,
    },
  }));
  for (const t of texts)
    children.push({
      type: 'text',
      text: t.text,
      style: { position: 'absolute', left: t.x, top: t.y - t.size, fontSize: t.size, fontWeight: 700, color: '#fff', opacity: t.o, fontFamily: 'Inter' },
    });
  return { type: 'container', style: { width: W, height: H, backgroundColor: '#101418', position: 'relative' }, children };
}
const frames = +(process.argv[2] ?? 30),
  conc = +(process.argv[3] ?? 1);
await r.render(tree(0), { width: W, height: H, format: 'raw' });
const t0 = performance.now();
for (let f = 0; f < frames; f += conc)
  await Promise.all(Array.from({ length: Math.min(conc, frames - f) }, (_, k) => r.render(tree(f + k), { width: W, height: H, format: 'raw' })));
const ms = performance.now() - t0;
console.log(
  JSON.stringify({
    engine: 'takumi (Rust, CSS-like tree, CPU)',
    concurrent: conc,
    frames,
    msPerFrame: +(ms / frames).toFixed(1),
    fps: +((frames / ms) * 1000).toFixed(1),
  }),
);
fs.writeFileSync(process.env.OUT + '/out-takumi.png', await r.render(tree(30), { width: W, height: H, format: 'png' }));
