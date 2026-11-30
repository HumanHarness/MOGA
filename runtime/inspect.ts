// MOGA rules, render level (DP3): checks that need real layout (text boxes, safe area, contrast against
// what is actually behind). Not part of the stage: the checker injects this script into a stage page.
// Loaded as a module next to runtime.ts (same core.ts instance), so it shares the stage's window contract.
import { layerProps, scenesAt, contrast, isColor, resolve } from '../core/core.ts';
import type { Issue } from '../core/types.ts';
import './protocol.ts';

type Box = { x: number; y: number; w: number; h: number };
{
  const stage = document.getElementById('stage') as HTMLDivElement;

  // Render-level checks the data linter cannot do: real text boxes, safe area, contrast against what is behind.
  window.MOGA.inspect = function inspect(t: number): Issue[] {
    const C = window.MOGA.compiled,
      theme = window.MOGA.theme;
    window.renderFrame(t);
    const { width: W, height: H } = C.meta,
      sx = W * 0.05,
      sy = H * 0.05;
    const out: Issue[] = [];
    const sr = stage.getBoundingClientRect(),
      k = sr.width / W;
    for (const { scene, lt } of scenesAt(C, t)) {
      const bg = resolve(scene.background || C.meta.background || '{md.sys.color.surface}', C.tokens, theme);
      const rects: { box: Box; fill: string }[] = [],
        texts: { id: string; box: Box }[] = [];
      for (const l of scene.layers) {
        const e = stage.querySelector<HTMLElement>(`[data-scene="${scene.id}"] > [data-layer="${l.id}"]`);
        if (!e || e.style.display === 'none') continue;
        const r = e.getBoundingClientRect();
        const box = { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k };
        const p = layerProps(l, lt, C, theme);
        const where = { scene: scene.id, layer: l.id, t: +t.toFixed(3) };
        if (p.opacity > 0.9 && !l.bleed && (box.x < sx - 1 || box.y < sy - 1 || box.x + box.w > W - sx + 1 || box.y + box.h > H - sy + 1))
          out.push({
            rule: 'layout/safe-area',
            severity: 'warn',
            ...where,
            box,
            message: `box ${box.x.toFixed(0)},${box.y.toFixed(0)} ${box.w.toFixed(0)}×${box.h.toFixed(0)} leaves the title-safe area`,
            fix: 'Move it inward or mark the layer "bleed": true if it is meant to run off-frame.',
          });
        if (l.type === 'text') {
          if (p.w && e.scrollWidth > e.clientWidth + 1)
            out.push({
              rule: 'layout/overflow',
              severity: 'error',
              ...where,
              message: `text needs ${e.scrollWidth}px, box is ${e.clientWidth}px`,
              fix: 'Widen the box, set "wrap": true, or shorten the copy.',
            });
          const cx = box.x + box.w / 2,
            cy = box.y + box.h / 2;
          const under = rects.filter((q) => cx >= q.box.x && cx <= q.box.x + q.box.w && cy >= q.box.y && cy <= q.box.y + q.box.h).pop();
          const behind = under ? under.fill : bg;
          if (isColor(p.color) && isColor(behind) && p.opacity > 0.9) {
            const c = contrast(p.color, behind);
            if (c < 4.5)
              out.push({
                rule: 'a11y/contrast',
                severity: 'warn',
                ...where,
                message: `contrast ${c.toFixed(2)}:1 (${p.color} on ${behind})`,
                fix: 'Use the matching on-* colour token for that surface.',
              });
          }
        }
        if (l.type === 'rect' && isColor(p.fill) && p.opacity > 0.9) rects.push({ box, fill: p.fill });
        if (l.type === 'text' && p.opacity > 0.5) {
          for (const o of texts) {
            const ix = Math.max(0, Math.min(box.x + box.w, o.box.x + o.box.w) - Math.max(box.x, o.box.x));
            const iy = Math.max(0, Math.min(box.y + box.h, o.box.y + o.box.h) - Math.max(box.y, o.box.y));
            if (ix * iy > 0.1 * Math.min(box.w * box.h, o.box.w * o.box.h))
              out.push({
                rule: 'layout/text-overlap',
                severity: 'error',
                ...where,
                message: `text overlaps "${o.id}"`,
                fix: 'Separate them in y, or stagger them in time so they are not both visible.',
              });
          }
          texts.push({ id: l.id, box });
        }
      }
    }
    return out;
  };
}
