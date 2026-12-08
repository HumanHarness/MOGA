// MOGA rules, render level (DP3): checks that need real layout (text boxes, safe area, contrast against
// what is actually behind). Not part of the stage: the checker injects this script into a stage page.
// Loaded as a module next to runtime.ts (same core.ts instance), so it shares the stage's window contract.
import { layerProps, groupsAt, layerLive, contrast, isColor, resolve, easeSpec, nestedTime } from '../core/core.ts';
import type { CompiledLayer, Compiled, Issue } from '../core/types.ts';
import { pressAt } from '../core/lint.ts';
import './protocol.ts';
import { behindText, knownGround } from '../core/ground.ts';

type Box = { x: number; y: number; w: number; h: number };
type Run = { text: string; box: Box; size: number; color: string | null; bg: string | null; spill?: string };
type Placed = { l: CompiledLayer; box: Box; runs: Run[]; where: { layer: string; t: number }; d?: number };

// The smallest readable text at 1080p: an error below SIZE_ERROR, a warning below SIZE_WARN (readable at 720p).
const SIZE_ERROR = 20,
  SIZE_WARN = 24;

// rgb()/rgba() as #rrggbb, or null when transparent-ish or not sRGB
function cssHex(v: string): string | null {
  // color-mix() and friends compute to color(srgb r g b / a) with channels 0–1
  const c = /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (c) v = `rgba(${+c[1] * 255}, ${+c[2] * 255}, ${+c[3] * 255}, ${c[4] ?? 1})`;
  const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  if (a < 0.5) return null;
  return '#' + [m[1], m[2], m[3]].map((x) => Math.round(+x).toString(16).padStart(2, '0')).join('');
}

// Every visible run of text a layer renders (its own text, or the text inside a component), in canvas pixels,
// with its on-screen size normalised to a 1080-pixel-tall frame, its colour and the first opaque surface behind it.
function textRuns(e: HTMLElement, toBox: (r: DOMRect) => Box, k: number, px: number): Run[] {
  const out: Run[] = [];
  const surfaces = [e, ...e.querySelectorAll<HTMLElement>('*')]
    .map((x) => ({ x, r: x.getBoundingClientRect(), fill: cssHex(getComputedStyle(x).backgroundColor) }))
    .filter((q): q is { x: HTMLElement; r: DOMRect; fill: string } => !!q.fill && q.r.width > 0 && q.r.height > 0);
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = (n.textContent || '').trim();
    const parent = n.parentElement;
    if (!text || !parent) continue;
    const cs = getComputedStyle(parent);
    if (cs.visibility !== 'visible' || cs.display === 'none' || parseFloat(cs.opacity) < 0.1) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    // on-screen scale: the nearest box with a layout width, measured against its painted width
    let sized: HTMLElement | null = parent;
    while (sized && !sized.offsetWidth) sized = sized.parentElement;
    const scale = sized ? sized.getBoundingClientRect().width / sized.offsetWidth : 1;
    // the surface behind it: the last painted box in the layer under its centre (not always an ancestor:
    // components often paint their container as a sibling of the label)
    const cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    const under = surfaces.filter((q) => cx >= q.r.left && cx <= q.r.right && cy >= q.r.top && cy <= q.r.bottom).pop();
    const bg = under?.fill ?? null;
    // where it may be drawn: inside the layer's box and every box between that clips (overflow other than visible),
    // and inside the card (a painted box it is drawn in); a run that reaches past one is cut off or hangs off its card.
    // Up and down, more than half a line of slack: a line box is taller than its letters, so a tight mask (a unit rising out of
    // its own clip) or a label notched into an outline is not a spill
    // Only a run partly inside counts: one wholly outside its clip is hidden on purpose (a unit before it rises in)
    const em = r.height * 0.6;
    const meets = (q: DOMRect) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > em && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > em;
    const out1 = (q: DOMRect) => meets(q) && (r.left < q.left - 2 || r.right > q.right + 2 || r.top < q.top - em || r.bottom > q.bottom + em);
    let spill: string | undefined;
    for (let a: HTMLElement | null = parent; a && !spill; a = a === e ? null : a.parentElement) {
      const ac = a === parent ? cs : getComputedStyle(a);
      if ((a === e || ac.overflowX !== 'visible' || ac.overflowY !== 'visible') && out1(a.getBoundingClientRect()))
        spill = a === e ? 'past the element box' : 'cut off by its box';
    }
    const card = surfaces.filter((q) => q.x.contains(parent)).pop();
    if (!spill && card && out1(card.r)) spill = 'off the card it is drawn in';
    out.push({
      text: text.slice(0, 24),
      box: toBox(r),
      size: (parseFloat(cs.fontSize) * scale) / k / px,
      color: cssHex(cs.color),
      bg,
      ...(spill ? { spill } : {}),
    });
  }
  return out;
}

// Props whose change moves or reveals a layer: while one of them is still settling, overlap is part of a move.
const GEOMETRY = /^(x|y|z|w|h|scale|rotate|opacity)$/;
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
      // in a depth space (core/depth.ts) one in front of the other is layered, not colliding: apart by a tenth of the nearer's distance
      if (a.d !== undefined && b.d !== undefined && Math.abs(a.d - b.d) > 0.1 * Math.min(a.d, b.d)) continue;
      const [outer, inner] = contains(a.box, b.box) ? [a, b] : contains(b.box, a.box) ? [b, a] : [null, null];
      if (outer && inner) {
        // text laid inside a component's box must not land on the component's own text
        if (inner.l.type === 'text' && outer.l.type === 'component' && !outer.l.allow?.overlap && !inner.l.allow?.overlap) {
          const hit = outer.runs.find((r) => {
            const ix = Math.min(inner.box.x + inner.box.w, r.box.x + r.box.w) - Math.max(inner.box.x, r.box.x);
            const iy = Math.min(inner.box.y + inner.box.h, r.box.y + r.box.h) - Math.max(inner.box.y, r.box.y);
            return ix > 2 && iy > 2;
          });
          if (hit)
            out.push({
              rule: 'layout/collision',
              severity: 'error',
              ...inner.where,
              box: inner.box,
              message: `sits on "${outer.l.id}"'s own text ("${hit.text}")`,
              fix: `Move it off the component, or put the words in the component's own props.`,
            });
        }
        continue;
      }
      const ix = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x);
      const iy = Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
      // a badge pinned on a layer sits on it by design (layout/badge checks how far it hangs off);
      // so does a pointer over the layer it clicks, and the parts of a card (card) on it and on each other
      if (a.l.on === b.l.id || b.l.on === a.l.id || a.l.clicks === b.l.id || b.l.clicks === a.l.id) continue;
      if ((a.l.card ?? a.l.id) === (b.l.card ?? b.l.id)) continue;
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

// continuity/handoff: what a frame shows of every drawn layer at any depth (inside nested compositions too), with the
// opacity it reaches the screen at. Grounds (a layer over most of the frame) are left out: everything sits on them.
type Seen = { el: Element; box: Box; op: number; name: string; scene: Element | null; swapping: boolean };
function drawn(e: Element) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const walk = (n: Element, depth: number) => {
    if (depth > 12) return;
    const r = n.getBoundingClientRect();
    if (r.width >= 1 && r.height >= 1) {
      x0 = Math.min(x0, r.left);
      y0 = Math.min(y0, r.top);
      x1 = Math.max(x1, r.right);
      y1 = Math.max(y1, r.bottom);
    }
    for (const c of [...n.children, ...(n.shadowRoot ? n.shadowRoot.children : [])]) walk(c, depth + 1);
  };
  walk(e, 0);
  return x1 > x0 ? { left: x0, top: y0, width: x1 - x0, height: y1 - y0 } : { left: 0, top: 0, width: 0, height: 0 };
}
function seenLayers(stage: HTMLElement, W: number, H: number, swaps = new Set<string>()): Seen[] {
  const sr = stage.getBoundingClientRect(),
    k = sr.width / W;
  const out: Seen[] = [];
  for (const e of stage.querySelectorAll<HTMLElement>('.layer')) {
    if (e.classList.contains('composition') || e.classList.contains('group')) continue;
    // a component's element can be laid out as a point with its drawing inside it (its shadow root too): then what
    // it draws is the box
    let r: { left: number; top: number; width: number; height: number } = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) r = drawn(e);
    // text: its glyphs, not the width it may wrap to
    if (e.classList.contains('text')) {
      const range = document.createRange();
      range.selectNodeContents(e);
      const g = range.getBoundingClientRect();
      if (g.width >= 1 && g.height >= 1) r = g;
    }
    // what a clipping box around it (a scene sliding out under a push, a nested composition's frame) cuts away is not seen
    let L = r.left,
      T = r.top,
      R = r.left + r.width,
      B = r.top + r.height;
    for (let n = e.parentElement; n && n !== stage.parentElement; n = n.parentElement) {
      const o = getComputedStyle(n).overflow;
      if (o === 'visible') continue;
      const c = n.getBoundingClientRect();
      L = Math.max(L, c.left);
      T = Math.max(T, c.top);
      R = Math.min(R, c.right);
      B = Math.min(B, c.bottom);
    }
    if (R - L < 1 || B - T < 1) continue;
    r = { left: L, top: T, width: R - L, height: B - T };
    const box = { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k };
    const x0 = Math.max(0, box.x),
      y0 = Math.max(0, box.y),
      x1 = Math.min(W, box.x + box.w),
      y1 = Math.min(H, box.y + box.h);
    const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    if (area < 1 || area > 0.6 * W * H) continue;
    let op = 1;
    for (let n: HTMLElement | null = e; n && n !== stage; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') op = 0;
      op *= parseFloat(cs.opacity) || 0;
      if (op < 0.01) break;
    }
    // the outermost named layer it is drawn in, so a finding points at something the author can open
    let name = '';
    for (let n: HTMLElement | null = e; n && n !== stage; n = n.parentElement) if (n.dataset.layer) name = n.dataset.layer;
    // the group it is in, and whether that group is in its transition (moving, fading, clipped or blurred as a whole)
    const scene = e.closest('.scene') as HTMLElement | null;
    const st = scene?.style;
    const swapping =
      (!!scene?.dataset.group && swaps.has(scene.dataset.group)) ||
      (!!st && ((st.opacity !== '' && st.opacity !== '1') || !!st.transform || !!st.clipPath || !!st.filter));
    out.push({ el: e, box, op, name, scene, swapping });
  }
  return out;
}
// SEEN: plainly there; FAINT: a ghost of it already shows; LOOK: how soon after a layer counts as gone (s)
const SEEN = 0.2,
  FAINT = 0.05,
  SHIFT = 0.02,
  LOOK = 0.25;
{
  const stage = document.getElementById('stage') as HTMLDivElement;

  // Render-level checks the data linter cannot do: real text boxes, safe area, contrast against what is behind.
  // What a component draws: the union of its parts that show and have no parts of their own (a word, a bar, a plate)
  function drawnBox(e: HTMLElement, toBox: (r: DOMRect) => Box): Box | null {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const c of e.querySelectorAll<HTMLElement>('*')) {
      if (c.childElementCount || c.tagName === 'STYLE') continue;
      const r = c.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || Number(getComputedStyle(c).opacity) < 0.05) continue;
      x0 = Math.min(x0, r.left);
      y0 = Math.min(y0, r.top);
      x1 = Math.max(x1, r.right);
      y1 = Math.max(y1, r.bottom);
    }
    return x1 > x0 ? toBox(new DOMRect(x0, y0, x1 - x0, y1 - y0)) : null;
  }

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
    const toBox = (r: DOMRect): Box => ({ x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k });
    type Surface = { box: Box; fill: string };
    const topmost = (list: Surface[], x: number, y: number) =>
      list.filter((q) => x >= q.box.x && x <= q.box.x + q.box.w && y >= q.box.y && y <= q.box.y + q.box.h).pop();
    // the text of a composition element (another composition of the project, drawn in its own root): judged against
    // what is under it at its own level, else what the composition holding it draws there (core/ground.ts behindText)
    const nestedText = (root: HTMLElement, N: Compiled, nt: number, outer: (x: number, y: number) => string | undefined, host: string, depth: number) => {
      for (const { group: g } of groupsAt(N, nt)) {
        const ground = knownGround(g.background, N.meta.background);
        const own: Surface[] = [];
        for (const l of g.layers) {
          if (!layerLive(l, g, nt)) continue;
          const e = [...root.querySelectorAll<HTMLElement>(`[data-nested="${CSS.escape(l.id)}"]`)].find((x) => x.closest('.precomp') === root);
          if (!e || e.style.display === 'none') continue;
          const box = toBox(e.getBoundingClientRect());
          const p = layerProps(l, nt - l.start, N, theme);
          if (p.opacity <= 0.9) continue;
          const at = (x: number, y: number) => behindText(topmost(own, x, y)?.fill, ground && resolve(ground, N.tokens, theme), () => outer(x, y));
          if (l.type === 'text' && isColor(p.color) && !(l.props.split && Number(p['char:opacity'] ?? 1) < 0.1)) {
            const behind = at(box.x + box.w / 2, box.y + box.h / 2);
            const c = isColor(behind) ? contrast(p.color, behind) : 99;
            if (c < 4.5)
              out.push({
                rule: 'a11y/contrast',
                severity: 'warn',
                layer: host,
                t: +t.toFixed(3),
                message: `"${l.id}" inside it: contrast ${c.toFixed(2)}:1 (${p.color} on ${behind})`,
                fix: 'Use the matching on-* colour token for the surface it is drawn on here, or give it a plate of its own.',
              });
          }
          const child = l.type === 'composition' ? N.nested?.[String(l.props.composition)] : undefined;
          const ct = child && nestedTime(p, nt - l.start, child);
          const inner = e.querySelector<HTMLElement>(':scope > .precomp');
          if (child && ct !== null && ct !== undefined && inner && depth < 8) nestedText(inner, child, ct, at, host, depth + 1);
          if (l.type === 'shape' && !p.d && !p.kind && isColor(p.fill)) own.push({ box, fill: p.fill });
          if (l.type === 'video' || l.type === 'image' || l.type === 'composition') own.push({ box, fill: '' });
        }
      }
    };
    for (const { group: scene, lt } of groupsAt(C, t)) {
      // what shows through: the group's own ground, else the composition's (a group over another group shows the
      // one under it, which this does not see); where neither paints one, nothing: contrast is not judged there
      const ground = knownGround(scene.background, C.meta.background);
      const bg = ground && resolve(ground, C.tokens, theme);
      const rects: { box: Box; fill: string }[] = [],
        texts: { id: string; box: Box }[] = [],
        placed: Placed[] = [],
        boxes = new Map<string, { box: Box; still: boolean; seen: boolean; text: number }>();
      for (const l of scene.layers) {
        if (!layerLive(l, scene, t)) continue;
        const e = stage.querySelector<HTMLElement>(`[data-layer="${CSS.escape(l.id)}"]`);
        if (!e || e.style.display === 'none') continue;
        const box = toBox(e.getBoundingClientRect());
        // with a scene camera, a layer can be elsewhere in the world: off the frame it is not on screen
        if (box.x >= W || box.y >= H || box.x + box.w <= 0 || box.y + box.h <= 0) continue;
        // out of focus in a depth space (core/depth.ts), it is scenery, not something to read or lay out
        if (Number(e.dataset.blur || 0) > 2) continue;
        const p = layerProps(l, t - l.start, C, theme);
        // a split line whose first character has not arrived is not on screen yet, whatever the layer's opacity
        if (l.props.split && Number(p['char:opacity'] ?? 1) < 0.1) continue;
        const where = { layer: l.id, t: +t.toFixed(3) };
        // a component placed over the whole frame (a title card, a lower third) is judged by what it draws, not its box
        // (nothing, between its entrance and exit: then there is nothing to check)
        const drawn = l.type === 'component' ? drawnBox(e, toBox) : box;
        if (drawn && p.opacity > 0.9 && !l.bleed && (drawn.x < sx - 1 || drawn.y < sy - 1 || drawn.x + drawn.w > W - sx + 1 || drawn.y + drawn.h > H - sy + 1))
          out.push({
            rule: 'layout/safe-area',
            severity: 'warn',
            ...where,
            box: drawn,
            message: `box ${drawn.x.toFixed(0)},${drawn.y.toFixed(0)} ${drawn.w.toFixed(0)}×${drawn.h.toFixed(0)} leaves the title-safe area`,
            fix: 'Move it inward or mark the layer "bleed": true if it is meant to run off-frame.',
          });
        if (l.type === 'text') {
          if (p.w && !l.allow?.overflow && e.scrollWidth > e.clientWidth + 1)
            out.push({
              rule: 'layout/overflow',
              severity: 'error',
              ...where,
              message: `text needs ${e.scrollWidth}px, box is ${e.clientWidth}px`,
              fix: 'Widen the box, set "wrap": true, or shorten the copy.',
            });
          const cx = box.x + box.w / 2,
            cy = box.y + box.h / 2;
          const behind = behindText(topmost(rects, cx, cy)?.fill, bg, () => undefined);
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
        // a box (a shape with no path) filled with a colour is a surface
        if (l.type === 'shape' && !p.d && !p.kind && isColor(p.fill) && p.opacity > 0.9) rects.push({ box, fill: p.fill });
        // a composition element's own text, over what this group drew under it (a group's inline elements are its own)
        const nested = l.type === 'composition' ? C.nested?.[String(l.props.composition)] : undefined;
        const nt = nested && p.opacity > 0.9 ? nestedTime(p, t - l.start, nested) : null;
        const root = e.querySelector<HTMLElement>(':scope > .precomp');
        if (nested && nt !== null && root)
          nestedText(root, nested, nt, (x, y) => behindText(topmost(rects, x, y)?.fill, bg || undefined, () => undefined), l.id, 1);
        // footage, a picture or a nested composition under text: its colours are not tokens, so contrast against it is not judged from them
        if ((l.type === 'video' || l.type === 'image' || l.type === 'composition') && p.opacity > 0.9) rects.push({ box, fill: '' });
        // a filled M3E shape is a surface too (a number on a cookie badge)
        const shapeFill = l.type === 'component' && p.tag === 'm3e-shape' ? resolve(p.attrs?.color, C.tokens, theme) : undefined;
        if (isColor(shapeFill) && p.opacity > 0.9) rects.push({ box, fill: shapeFill });
        const still = !moving(l, t - l.start, C);

        const runs = (l.type === 'text' || l.type === 'component') && still && p.opacity > 0.9 ? textRuns(e, toBox, k, H / 1080) : [];
        if (p.opacity > 0.5 && box.w > 1 && box.h > 1 && still)
          placed.push({ l, box, runs, where, ...(e.dataset.depth ? { d: Number(e.dataset.depth) } : {}) });
        // largest text it shows, at 1080p: a text layer's own size, or the biggest run inside a component
        const textSize = l.type === 'text' ? ((Number(p.fontSize) || 0) * (Number(p.scale) || 1)) / (H / 1080) : Math.max(0, ...runs.map((r) => r.size));
        boxes.set(l.id, { box, still, seen: p.opacity > 0.5 && box.w > 1 && box.h > 1, text: textSize });
        const smallest = runs.reduce<Run | null>((m, r) => (!m || r.size < m.size ? r : m), null);
        if (smallest && smallest.size < SIZE_WARN - 0.5)
          out.push({
            rule: 'text/too-small',
            severity: smallest.size < SIZE_ERROR - 0.5 ? 'error' : 'warn',
            ...where,
            message: `"${smallest.text}" renders at ${smallest.size.toFixed(0)}px (at 1080p); ${SIZE_WARN}px (16px at 720p) is the floor`,
            fix: l.type === 'component' ? 'Scale the component up (props.scale) or show less of it, closer.' : 'Use a larger type token.',
          });
        // a part still moving inside the component (a word rising out of its mask) is not at rest: the same run a
        // frame earlier somewhere else is part of a move
        const settled = (r: Run) => {
          window.renderFrame(t - 1 / (C.meta.fps || 30));
          const was = textRuns(e, toBox, k, H / 1080).find((q) => q.text === r.text);
          window.renderFrame(t);
          return !!was && Math.abs(was.box.x - r.box.x) + Math.abs(was.box.y - r.box.y) + Math.abs(was.box.w - r.box.w) < 1;
        };
        // opted out: cropped on purpose, or meant to run past its box off the frame ("bleed")
        const spilled =
          l.type === 'component' && !l.allow?.overflow
            ? runs.find((r) => r.spill && !(l.bleed && r.spill === 'past the element box') && settled(r))
            : undefined;
        if (spilled)
          out.push({
            rule: 'layout/overflow',
            severity: 'error',
            ...where,
            message: `"${spilled.text}" inside the component runs ${spilled.spill}`,
            fix: 'Let the text wrap or fit its box inside the component (the responsive-layout guide), give the element a bigger box, or shorten the copy. If the crop is meant, add "allow": { "overflow": "<why>" }.',
          });
        if (l.type === 'component')
          for (const r of runs) {
            const behind = r.bg || (isColor(bg) ? bg : null);
            if (!r.color || !behind) continue;
            const c = contrast(r.color, behind);
            if (c < (r.size >= 36 ? 3 : 4.5)) {
              out.push({
                rule: 'a11y/contrast',
                severity: 'warn',
                ...where,
                message: `"${r.text}" inside the component: contrast ${c.toFixed(2)}:1 (${r.color} on ${behind})`,
                fix: 'Set the component on a surface it is designed for, or use its variant for this background.',
              });
              break;
            }
          }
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
      // a frame that passes every rule can still be mostly empty with small type (L-19); a layer still breathing counts
      const shown = [...boxes.values()].filter((q) => q.seen);
      if (shown.length && lt > (scene.transition?.dur || 0)) {
        const x0 = Math.max(0, Math.min(...shown.map((q) => q.box.x))),
          y0 = Math.max(0, Math.min(...shown.map((q) => q.box.y))),
          x1 = Math.min(W, Math.max(...shown.map((q) => q.box.x + q.box.w))),
          y1 = Math.min(H, Math.max(...shown.map((q) => q.box.y + q.box.h)));
        const fill = (Math.max(0, x1 - x0) * Math.max(0, y1 - y0)) / (W * H);
        const biggest = Math.max(0, ...shown.map((q) => q.text));
        if (fill < 0.2 && biggest < 72)
          out.push({
            rule: 'layout/frame-fill',
            severity: 'review',
            ...(scene.id ? { layer: scene.id } : {}),
            t: +t.toFixed(3),
            message: `what is on screen covers ${(fill * 100).toFixed(0)} % of the frame and its largest text is ${biggest.toFixed(0)}px`,
            fix: 'Bring the subject closer (scale it up, or push the camera in) so it fills the frame, or give the shot a headline of 72px or more.',
          });
      }
      for (const l of scene.layers) {
        const me = boxes.get(l.id);
        if (!me) continue;
        const where = { layer: l.id, t: +t.toFixed(3) };
        // the pointer's hotspot on the frame its target is pressed (L-2)
        const target = l.clicks ? scene.layers.find((x) => x.id === l.clicks) : undefined;
        const pressed = target ? pressAt(target) : null;
        if (target && pressed !== null && Math.abs(t - target.start - pressed) < 0.5 / C.meta.fps) {
          const [fx, fy] = l.hotspot || [0, 0];
          const hx = me.box.x + fx * me.box.w,
            hy = me.box.y + fy * me.box.h;
          const tb = boxes.get(target.id)?.box;
          const dx = tb ? Math.max(tb.x - hx, 0, hx - (tb.x + tb.w)) : Infinity,
            dy = tb ? Math.max(tb.y - hy, 0, hy - (tb.y + tb.h)) : Infinity;
          if (!tb || dx > 0 || dy > 0)
            out.push({
              rule: 'interaction/cursor-target',
              severity: 'error',
              ...where,
              message: tb
                ? `presses ${Math.round(Math.hypot(dx, dy))}px outside "${target.id}" (hotspot ${hx.toFixed(0)},${hy.toFixed(0)})`
                : `"${target.id}" is not on screen when it is pressed`,
              fix: tb
                ? `Land the pointer at ${(tb.x + tb.w / 2).toFixed(0)},${(tb.y + tb.h / 2).toFixed(0)} (the target's centre) before the press, or set its hotspot.`
                : 'Show the target before the press.',
            });
        }
        // a badge pinned on a layer hangs off it by at most half its own size (L-6)
        const base = l.on ? boxes.get(l.on) : undefined;
        if (base && me.still && base.still) {
          const b = base.box,
            m = me.box;
          const over = Math.max(b.x - m.x, m.x + m.w - (b.x + b.w), b.y - m.y, m.y + m.h - (b.y + b.h));
          const limit = Math.max(m.w, m.h) / 2;
          if (over > limit + 1)
            out.push({
              rule: 'layout/badge',
              severity: 'warn',
              ...where,
              box: m,
              message: `hangs ${Math.round(over)}px off "${l.on}" (at most ${Math.round(limit)}px, half its size)`,
              fix: `Centre it on ${l.on}'s corner or edge: its centre inside ${l.on}'s box.`,
            });
        }
      }
    }
    return out;
  };

  // Every time a layer starts, at any depth, in the composition's seconds: where something new can come in.
  window.MOGA.starts = function starts(): number[] {
    const out: number[] = [];
    const walk = (C: Compiled, at: number, depth: number) => {
      for (const g of C.groups)
        for (const l of g.layers) {
          out.push(at + l.start);
          // an entrance keyed later than the layer's start (opacity or scale from nothing) is where it comes in too
          for (const seg of l.anim) if (seg.prop === 'opacity' || seg.prop === 'scale' || seg.prop.startsWith('char:')) out.push(at + l.start + seg.at);
          const child = l.type === 'composition' ? C.nested?.[String(l.props.composition)] : undefined;
          if (child && depth < 8) walk(child, at + l.start, depth + 1);
        }
    };
    walk(window.MOGA.compiled, 0, 0);
    return [...new Set(out.map((t) => +t.toFixed(3)))].sort((a, b) => a - b);
  };

  // Something coming in (more opaque than dt before) whose box covers part of something going (less opaque than dt
  // before), while both can be seen: the old one has not left and the new one is already on top of it.
  window.MOGA.handoff = async function handoff(t: number, dt: number): Promise<Issue[]> {
    const { width: W, height: H } = window.MOGA.compiled.meta;
    const at = async (u: number) => {
      await window.renderFrame(Math.max(0, u));
      return new Map(seenLayers(stage, W, H).map((q) => [q.el, q.op]));
    };
    const before = await at(t - dt),
      after = await at(t + LOOK);
    await window.renderFrame(t);
    // the composition's groups in a transition at t (in or out)
    const swaps = new Set(
      groupsAt(window.MOGA.compiled, t)
        .filter((g) => g.pin < 1 || g.pout > 0)
        .map((g) => g.group.id),
    );
    const now = seenLayers(stage, W, H, swaps);
    // coming: it shows and is more opaque than a moment ago (fading in, or just appeared)
    const coming = now.filter((q) => q.op >= FAINT && q.op > (before.get(q.el) ?? 0) + SHIFT);
    // going: it is plainly there, and fading out or gone a moment later (cut away under what comes)
    const going = now.filter((q) => q.op >= SEEN && (q.op < (before.get(q.el) ?? 0) - SHIFT || (after.get(q.el) ?? 0) < FAINT));
    const allowed = new Set(window.MOGA.compiled.groups.flatMap((g) => g.layers.filter((l) => l.allow?.overlap).map((l) => l.id)));
    const out: Issue[] = [];
    const told = new Set<string>();
    for (const a of coming)
      for (const b of going) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // two groups handing over in a transition (push, fade, zoom…): how they overlap is the transition's to draw
        if (a.scene !== b.scene && (a.swapping || b.swapping)) continue;
        // an overlap that is the point says so on the layer (a wipe over the cut), as for layout/collision
        if (allowed.has(a.name) || allowed.has(b.name)) continue;
        const ix = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x);
        const iy = Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
        if (ix <= 2 || iy <= 2 || ix * iy < 0.25 * Math.min(a.box.w * a.box.h, b.box.w * b.box.h)) continue;
        const key = a.name + '|' + b.name;
        if (told.has(key)) continue;
        told.add(key);
        const what = (q: Seen) => (q.name ? `"${q.name}"` : 'a layer') + ` (${Math.round(q.op * 100)} %)`;
        out.push({
          rule: 'continuity/handoff',
          severity: 'error',
          ...(a.name ? { layer: a.name } : {}),
          t: +t.toFixed(3),
          box: a.box,
          over: { element: b.name, box: b.box },
          message: `${what(a)} comes in over ${what(b)}, which has not left yet`,
          fix: 'Let the old one leave before the new one arrives over it (start it later, or end the old one sooner and quicker), or bring the new one in where nothing is leaving.',
        });
      }
    return out;
  };
}
