// MOGA rules, render level (DP3): checks that need real layout (text boxes, safe area, contrast against
// what is actually behind). Not part of the stage: the checker injects this script into a stage page.
// Loaded as a module next to runtime.ts (same core.ts instance), so it shares the stage's window contract.
import { layerProps, scenesAt, contrast, isColor, resolve, easeSpec } from '../core/core.ts';
import type { CompiledLayer, Compiled, Issue } from '../core/types.ts';
import './protocol.ts';

type Box = { x: number; y: number; w: number; h: number };
type Placed = { l: CompiledLayer; box: Box; where: { scene: string; layer: string; t: number } };

// Props whose change moves or reveals a layer: while one of them is still settling, overlap is part of a move.
const GEOMETRY = /^(x|y|w|h|scale|rotate|opacity)$/;
function moving(l: CompiledLayer, lt: number, C: Compiled): boolean {
  return l.anim.some((seg) => {
    if (!GEOMETRY.test(seg.prop) || lt < seg.at) return false;
    const e = easeSpec(seg, C.tokens);
    return e ? lt < seg.at + e.settle : false;
  });
}
const contains = (a: Box, b: Box, tol = 1) => b.x >= a.x - tol && b.y >= a.y - tol && b.x + b.w <= a.x + a.w + tol && b.y + b.h <= a.y + a.h + tol;

// Every pair of layers at rest: partial overlap is a collision, a sliver of a gap is crowding.
function spacing(placed: Placed[], px: number): Issue[] {
  const out: Issue[] = [];
  for (let i = 0; i < placed.length; i++)
    for (let j = 0; j < i; j++) {
      const a = placed[i],
        b = placed[j];
      if (contains(a.box, b.box) || contains(b.box, a.box)) continue;
      const ix = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x);
      const iy = Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
      const allowed = (k: 'overlap' | 'crowded') => a.l.allow?.[k] || b.l.allow?.[k];
      if (ix > 2 && iy > 2) {
        // text on text has its own rule
        if (a.l.type === 'text' && b.l.type === 'text') continue;
        if (allowed('overlap')) continue;
        out.push({
          rule: 'layout/collision',
          severity: 'error',
          ...a.where,
          box: a.box,
          message: `overlaps "${b.l.id}" by ${Math.round(Math.min(ix, iy))}px while both are at rest`,
          fix: `Move them apart, or if the overlap is meant, add "allow": { "overlap": "<why>" } to one of them.`,
        });
        continue;
      }
      // side by side: they share a row (or a column) and the gap between them is a sliver
      const gap = ix > 0 && iy <= 0 ? -iy : iy > 0 && ix <= 0 ? -ix : Infinity;
      if (gap < 8 * px) {
        if (allowed('crowded') || allowed('overlap')) continue;
        out.push({
          rule: 'layout/crowded',
          severity: 'warn',
          ...a.where,
          box: a.box,
          message: `${Math.max(0, gap).toFixed(0)}px from "${b.l.id}"`,
          fix: `Leave at least ${Math.round(8 * px)}px between them, group them in one component, or add "allow": { "crowded": "<why>" }.`,
        });
      }
    }
  return out;
}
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
        texts: { id: string; box: Box }[] = [],
        placed: Placed[] = [];
      for (const l of scene.layers) {
        const e = stage.querySelector<HTMLElement>(`[data-scene="${scene.id}"] [data-layer="${l.id}"]`);
        if (!e || e.style.display === 'none') continue;
        const r = e.getBoundingClientRect();
        const box = { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k };
        // with a scene camera, a layer can be elsewhere in the world: off the frame it is not on screen
        if (box.x >= W || box.y >= H || box.x + box.w <= 0 || box.y + box.h <= 0) continue;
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
        if (p.opacity > 0.5 && box.w > 1 && box.h > 1 && !moving(l, lt, C)) placed.push({ l, box, where });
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
      out.push(...spacing(placed, H / 1080));
    }
    return out;
  };
}
