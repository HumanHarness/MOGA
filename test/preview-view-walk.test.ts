// The preview's canvas (studio/features/preview-view.ts, #1778) under random sequences of what a person does to it: a
// pinch or Ctrl/⌘ + wheel about the pointer, a wheel, Shift + wheel or two fingers that move it, Space or middle drags,
// the zoom buttons' stops, 适合 (back to whole), and the panel resized or another film shown. After every step: the zoom
// stays in range, part of the frame stays in view, the mask the stage draws is the frame's part inside the body, the
// stage is told the whole frame in the mask's points, the view kept is stable, and a zoom about the pointer keeps the
// frame point under it unless the canvas met the edge it may not pass. Seeded: a failing seed replays alone (SEED=7);
// SEEDS=200 STEPS=200 for a longer run. Replaces what formal/stage/PanelCamera.tla checked before the canvas (#1803).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  frame,
  KEEP,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  previewWheel,
  stepZoom,
  WHOLE,
  zoomAt,
  type Size,
  type View,
  type ZoomWheel,
} from '../studio/features/preview-view.ts';

const SEEDS = Number(process.env.SEEDS ?? 40);
const STEPS = Number(process.env.STEPS ?? 120);
const ONLY = process.env.SEED === undefined ? null : Number(process.env.SEED);
const EPS = 1e-6;

const random = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
};

const FILMS: Size[] = [
  { width: 1920, height: 1080 },
  { width: 1080, height: 1920 },
  { width: 1080, height: 1080 },
  { width: 3840, height: 1600 },
  { width: 0, height: 0 },
];

function wheel(r: () => number): ZoomWheel {
  const big = r() < 0.5;
  const d = () => (r() < 0.3 ? 0 : Math.round((r() * 2 - 1) * (big ? 240 : 6)));
  return {
    delta: { x: d(), y: d() },
    deltaMode: r() < 0.3 ? 'lines' : 'pixels',
    modifiers: { shift: r() < 0.25, alt: r() < 0.1, control: r() < 0.2, platform: r() < 0.1 },
  } as ZoomWheel;
}

/** What `frame` must say of any room, film and view. */
function holds(room: Size, film: Size, view: View, what: string) {
  const f = frame(room, film, view);
  const { image, mask, stage } = f;
  assert.ok(Number.isFinite(f.view.zoom) && f.view.zoom >= MIN_ZOOM - EPS && f.view.zoom <= MAX_ZOOM + EPS, `${what}: zoom ${f.view.zoom}`);
  assert.ok([image.x, image.y, image.width, image.height].every(Number.isFinite), `${what}: image ${JSON.stringify(image)}`);
  // part of the frame stays inside the body on each axis
  for (const [lo, size, span] of [
    [image.x, image.width, room.width],
    [image.y, image.height, room.height],
  ] as const) {
    const keep = Math.min(KEEP, size, span);
    const inside = Math.min(lo + size, span) - Math.max(lo, 0);
    assert.ok(inside >= keep - EPS, `${what}: only ${inside} points of the frame in view, ${keep} kept (${JSON.stringify(f)})`);
  }
  // the mask is whole points, inside the body, and is the frame's part there (to the rounding of its edges)
  assert.ok([mask.left, mask.top, mask.width, mask.height].every(Number.isInteger), `${what}: mask not whole points ${JSON.stringify(mask)}`);
  assert.ok(mask.left >= 0 && mask.top >= 0 && mask.width >= 0 && mask.height >= 0, `${what}: mask ${JSON.stringify(mask)}`);
  assert.ok(mask.left + mask.width <= room.width + EPS && mask.top + mask.height <= room.height + EPS, `${what}: mask past the body`);
  assert.ok(Math.abs(Math.max(mask.left, image.x) - mask.left) <= 0.5 + EPS || mask.width === 0, `${what}: mask left ${mask.left} for image at ${image.x}`);
  assert.ok(
    Math.abs(Math.min(mask.left + mask.width, image.x + image.width) - (mask.left + mask.width)) <= 0.5 + EPS || mask.width === 0,
    `${what}: mask right`,
  );
  // the stage is told the whole frame in the mask's points
  assert.ok(Math.abs(stage.x + mask.left - image.x) < EPS && Math.abs(stage.y + mask.top - image.y) < EPS, `${what}: stage offset`);
  assert.ok(Math.abs(stage.width - image.width) < EPS && Math.abs(stage.height - image.height) < EPS, `${what}: stage size`);
  // the view kept is a fixed point
  const again = frame(room, film, f.view).view;
  assert.ok(
    Math.abs(again.zoom - f.view.zoom) < EPS && Math.abs(again.pan.x - f.view.pan.x) < 1e-4 && Math.abs(again.pan.y - f.view.pan.y) < 1e-4,
    `${what}: the kept view moves when kept again (${JSON.stringify(f.view)} → ${JSON.stringify(again)})`,
  );
  return f;
}

/** Whether a centre on one axis sits on the edge `kept` holds it to. */
function atEdge(lo: number, size: number, span: number) {
  const keep = Math.min(KEEP, size, span);
  return Math.abs(lo + size - keep) < 1e-4 || Math.abs(lo - (span - keep)) < 1e-4;
}

for (let seed = 1; seed <= SEEDS; seed++) {
  if (ONLY !== null && seed !== ONLY) continue;
  test(`seed ${seed}: the canvas keeps the frame in view, its mask and stage agree, and a zoom stays about the pointer`, () => {
    const r = random(seed);
    const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
    let room: Size = { width: 400 + Math.round(r() * 1200), height: 300 + Math.round(r() * 700) };
    let film = pick(FILMS);
    let view: View = WHOLE;
    holds(room, film, view, `seed ${seed} start`);
    for (let k = 0; k < STEPS; k++) {
      const at = { x: r() * room.width, y: r() * room.height };
      const kind = pick(['pinch', 'wheel', 'drag', 'step', 'fit', 'resize', 'film', 'zero']);
      const what = `seed ${seed} step ${k}: ${kind}`;
      const before = frame(room, film, view);
      if (kind === 'pinch') {
        const z = before.view.zoom * Math.exp((r() * 2 - 1) * 1.5);
        view = zoomAt(room, film, view, z, at);
        const after = holds(room, film, view, `${what} to ${z} at ${JSON.stringify(at)}`);
        // the frame point under the pointer stays under it, unless the canvas met its edge on that axis
        const u = (at.x - before.image.x) / before.image.width,
          v = (at.y - before.image.y) / before.image.height;
        const px = after.image.x + u * after.image.width,
          py = after.image.y + v * after.image.height;
        if (Math.abs(px - at.x) > 1e-4)
          assert.ok(atEdge(after.image.x, after.image.width, room.width), `${what}: the point under the pointer moved across by ${px - at.x}`);
        if (Math.abs(py - at.y) > 1e-4)
          assert.ok(atEdge(after.image.y, after.image.height, room.height), `${what}: the point under the pointer moved down by ${py - at.y}`);
      } else if (kind === 'wheel') {
        const m = previewWheel(wheel(r));
        if (m && 'zoom' in m) view = zoomAt(room, film, view, before.view.zoom * m.zoom, at);
        else if (m) view = panBy(room, film, view, m.pan.x, m.pan.y);
      } else if (kind === 'drag') {
        const [dx, dy] = [(r() * 2 - 1) * room.width, (r() * 2 - 1) * room.height];
        view = panBy(room, film, view, dx, dy);
        const after = holds(room, film, view, what);
        // a drag the edges do not stop moves the frame by as much
        const moved = { x: after.image.x - before.image.x, y: after.image.y - before.image.y };
        if (Math.abs(moved.x - dx) > 1e-4) assert.ok(atEdge(after.image.x, after.image.width, room.width), `${what}: moved ${moved.x} of ${dx} across`);
        if (Math.abs(moved.y - dy) > 1e-4) assert.ok(atEdge(after.image.y, after.image.height, room.height), `${what}: moved ${moved.y} of ${dy} down`);
      } else if (kind === 'step') view = zoomAt(room, film, view, stepZoom(before.view.zoom, r() < 0.5 ? 1 : -1));
      else if (kind === 'fit') view = WHOLE;
      else if (kind === 'resize')
        room = { width: Math.max(1, Math.round(room.width * (0.4 + r() * 1.2))), height: Math.max(1, Math.round(room.height * (0.4 + r() * 1.2))) };
      else if (kind === 'film') film = pick(FILMS);
      else {
        // a move of nothing is nothing
        const same = panBy(room, film, view, 0, 0);
        assert.deepEqual(same, frame(room, film, view).view, `${what}: a move of 0 changed the view`);
      }
      holds(room, film, view, what);
    }
  });
}
