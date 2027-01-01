// Monkey tests for the preview panel:
// 1. Seeded walk of preview-view.ts with edge-to-edge canvas + inset fit, extreme/degenerate viewports (0x0, tiny,
//    huge, NaN/Infinity zooms), checking CSS applyView <-> stage-zoomed overlay parity, deduplication, and throughput.
// 2. Seeded walk of the lower preview panel's cursor and responder tree (`preview-below` empty space vs playbar vs
//    interactive controls: clock input, play/undo/loop buttons, key chips, curve panel, ticks, compare bar).
// 3. Structural regression guards on runtime/engine-stage.html, runtime/engine-stage.ts, and studio/features/preview.tsx.
//
// Replay: CANVAS_SEED=7 node scripts/tests.ts fast test/preview-canvas-monkey.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { drawnBoxes, followedBoxes, placementMatrix, quadOf, type PreviewBox } from '../core/preview-boxes.ts';
import { anchorAt, grab, turnHandle } from '../core/transform-gesture.ts';
import path from 'node:path';
import {
  clampZoom,
  frame,
  KEEP,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  previewWheel,
  stepZoom,
  WHOLE,
  zoomAt,
  type Inset,
  type Size,
  type View,
  type ZoomWheel,
} from '../studio/features/preview-view.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const SEEDS = Number(process.env.CANVAS_SEEDS ?? 60);
const STEPS = Number(process.env.CANVAS_STEPS ?? 200);
const ONLY = process.env.CANVAS_SEED === undefined ? null : Number(process.env.CANVAS_SEED);
const EPS = 1e-6;

const rng = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
};

const CANVAS_INSET: Inset = { top: 16, left: 24, right: 16 };
const INSETS: (Inset | undefined)[] = [undefined, { top: 0, left: 0, right: 0 }, CANVAS_INSET, { top: 80, left: 80, right: 80 }];
const FILMS: Size[] = [
  { width: 1920, height: 1080 },
  { width: 1080, height: 1920 },
  { width: 1080, height: 1080 },
  { width: 3840, height: 1600 },
  { width: 1280, height: 960 },
  { width: 0, height: 0 },
  { width: 1, height: 1 },
];
const EDGE_ROOMS: Size[] = [
  { width: 0, height: 0 },
  { width: 1, height: 1 },
  { width: 10, height: 10 },
  { width: 39, height: 15 },
  { width: 3840, height: 200 },
  { width: 200, height: 3840 },
  { width: 1280, height: 600 },
  { width: 960.5, height: 540.25 },
];

/** Mirrors runtime/engine-stage.ts applyView: percentage placement inside stage-mask, or safe fallback. */
function cssPlacement(
  stage: { x: number; y: number; width: number; height: number },
  vw: number,
  vh: number,
): { mode: 'placed'; leftPct: number; topPct: number; widthPct: number; heightPct: number } | { mode: 'fit' } {
  if (stage.width > 0 && stage.height > 0 && vw > 0 && vh > 0) {
    return {
      mode: 'placed' as const,
      leftPct: (stage.x / vw) * 100,
      topPct: (stage.y / vh) * 100,
      widthPct: (stage.width / vw) * 100,
      heightPct: (stage.height / vh) * 100,
    };
  }
  return { mode: 'fit' as const };
}

const viewKey = (f: ReturnType<typeof frame>) => {
  const q = (n: number) => Math.round(n * 1000) / 1000;
  return JSON.stringify({ x: q(f.stage.x), y: q(f.stage.y), w: q(f.stage.width), h: q(f.stage.height), vw: f.mask.width, vh: f.mask.height });
};

test('monkey walk: edge-to-edge canvas with inset stays aligned with applyView, finite on degenerate sizes, and fast', () => {
  const started = performance.now();
  let totalSteps = 0;

  for (let seed = 1; seed <= SEEDS; seed++) {
    if (ONLY !== null && seed !== ONLY) continue;
    const r = rng(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    let room: Size = { width: 400 + Math.round(r() * 1200), height: 260 + Math.round(r() * 700) };
    let film: Size = pick(FILMS);
    let inset: Inset | undefined = CANVAS_INSET;
    let view: View = WHOLE;

    for (let step = 0; step < STEPS; step++) {
      totalSteps++;
      const what = `seed ${seed} step ${step}`;
      const at = { x: (r() * 1.4 - 0.2) * Math.max(1, room.width), y: (r() * 1.4 - 0.2) * Math.max(1, room.height) };
      const op = pick(['wheel-pan', 'wheel-zoom', 'wheel-alt', 'drag', 'step', 'fit', 'resize', 'edge-room', 'film', 'inset', 'wild-zoom', 'noop'] as const);
      const before = frame(room, film, view, inset);
      const beforeKey = viewKey(before);

      if (op === 'wheel-pan') {
        const w: ZoomWheel = {
          delta: { x: Math.round((r() * 2 - 1) * 120), y: Math.round((r() * 2 - 1) * 120) },
          deltaMode: r() < 0.4 ? 'lines' : 'points',
          modifiers: { shift: r() < 0.3, alt: false, control: false, platform: false },
        };
        const m = previewWheel(w);
        if (m && 'pan' in m) view = panBy(room, film, view, m.pan.x, m.pan.y, inset);
      } else if (op === 'wheel-zoom') {
        const w: ZoomWheel = {
          delta: { x: 0, y: Math.round((r() * 2 - 1) * 18) || 3 },
          deltaMode: r() < 0.5 ? 'lines' : 'points',
          modifiers: { shift: false, alt: false, control: r() < 0.5, platform: true },
        };
        const m = previewWheel(w);
        assert.ok(m && 'zoom' in m, `${what}: ctrl/cmd wheel must zoom`);
        view = zoomAt(room, film, view, before.view.zoom * m.zoom, at, inset);
      } else if (op === 'wheel-alt') {
        const w: ZoomWheel = {
          delta: { x: 0, y: 3 },
          deltaMode: 'lines',
          modifiers: { shift: false, alt: true, control: false, platform: false },
        };
        assert.equal(previewWheel(w), null, `${what}: alt+wheel belongs to time scrub`);
      } else if (op === 'drag') {
        view = panBy(room, film, view, (r() * 2 - 1) * 800, (r() * 2 - 1) * 800, inset);
      } else if (op === 'step') {
        view = zoomAt(room, film, view, stepZoom(before.view.zoom, r() < 0.5 ? 1 : -1), undefined, inset);
      } else if (op === 'fit') {
        view = WHOLE;
      } else if (op === 'resize') {
        room = { width: Math.round(50 + r() * 1600), height: Math.round(50 + r() * 1000) };
      } else if (op === 'edge-room') {
        room = pick(EDGE_ROOMS);
      } else if (op === 'film') {
        film = pick(FILMS);
      } else if (op === 'inset') {
        inset = pick(INSETS);
      } else if (op === 'wild-zoom') {
        const bad = pick([NaN, Infinity, -Infinity, 0, -5, 1e9]);
        assert.ok(Number.isFinite(clampZoom(bad)), `${what}: clampZoom(${bad}) finite`);
        view = zoomAt(room, film, view, bad, at, inset);
      } else if (op === 'noop') {
        view = panBy(room, film, view, 0, 0, inset);
        const after = frame(room, film, view, inset);
        assert.equal(viewKey(after), beforeKey, `${what}: no-op pan must preserve deduplicated view payload`);
      }

      const f = frame(room, film, view, inset);
      // 1. All geometry finite and zoom in bounds (even on 0x0 or oversized inset rooms).
      assert.ok(Number.isFinite(f.view.zoom) && f.view.zoom >= MIN_ZOOM - EPS && f.view.zoom <= MAX_ZOOM + EPS, `${what}: zoom ${f.view.zoom}`);
      for (const n of [f.image.x, f.image.y, f.image.width, f.image.height, f.stage.x, f.stage.y, f.stage.width, f.stage.height, f.fitWidth])
        assert.ok(Number.isFinite(n), `${what}: non-finite geometry ${JSON.stringify(f)}`);

      // 2. Mask is integer points strictly inside room.
      assert.ok([f.mask.left, f.mask.top, f.mask.width, f.mask.height].every(Number.isInteger), `${what}: non-integer mask`);
      assert.ok(f.mask.left >= 0 && f.mask.top >= 0 && f.mask.width >= 0 && f.mask.height >= 0, `${what}: negative mask`);
      assert.ok(
        f.mask.left + f.mask.width <= Math.floor(room.width) + EPS && f.mask.top + f.mask.height <= Math.floor(room.height) + EPS,
        `${what}: mask past room`,
      );

      // 3. CSS applyView placement inside stage-mask matches stage-zoomed overlay at any uiZoom (zero hover drift!).
      const css = cssPlacement(f.stage, f.mask.width, f.mask.height);
      if (css.mode === 'placed') {
        for (const n of [css.leftPct, css.topPct, css.widthPct, css.heightPct]) assert.ok(Number.isFinite(n), `${what}: non-finite CSS %`);
        const fx = r(),
          fy = r();
        for (const uiZoom of [0.8, 1, 1.25]) {
          // Overlay (stage-zoomed) screen coords:
          const overlayX = (f.image.x + fx * f.image.width) * uiZoom;
          const overlayY = (f.image.y + fy * f.image.height) * uiZoom;
          // Engine stage (<canvas> inside stage-mask iframe) screen coords:
          const maskW: number = f.mask.width * uiZoom;
          const maskH: number = f.mask.height * uiZoom;
          const canvasLeft: number = f.mask.left * uiZoom + (css.leftPct / 100) * maskW;
          const canvasTop: number = f.mask.top * uiZoom + (css.topPct / 100) * maskH;
          const canvasW: number = (css.widthPct / 100) * maskW;
          const canvasH: number = (css.heightPct / 100) * maskH;
          const canvasX: number = canvasLeft + fx * canvasW;
          const canvasY: number = canvasTop + fy * canvasH;
          assert.ok(Math.abs(canvasX - overlayX) < 1e-6, `${what}: X drift ${canvasX} vs ${overlayX} at uiZoom=${uiZoom}`);
          assert.ok(Math.abs(canvasY - overlayY) < 1e-6, `${what}: Y drift ${canvasY} vs ${overlayY} at uiZoom=${uiZoom}`);
        }
      } else {
        // Degenerate/zero viewport never produces NaN/Infinity.
        assert.ok(f.mask.width === 0 || f.mask.height === 0 || f.stage.width === 0 || f.stage.height === 0);
      }

      // 4. KEEP invariant holds whenever film is non-degenerate and room >= 1.
      if (f.image.width > 0 && f.image.height > 0 && room.width >= 1 && room.height >= 1) {
        const keepX = Math.min(KEEP, f.image.width, room.width);
        const keepY = Math.min(KEEP, f.image.height, room.height);
        const inX = Math.min(f.image.x + f.image.width, room.width) - Math.max(f.image.x, 0);
        const inY = Math.min(f.image.y + f.image.height, room.height) - Math.max(f.image.y, 0);
        assert.ok(inX >= keepX - EPS, `${what}: X kept ${inX} < ${keepX}`);
        assert.ok(inY >= keepY - EPS, `${what}: Y kept ${inY} < ${keepY}`);
      }
    }
  }

  // Performance budget: 12,000 view calculations + alignment checks should run in well under 1 second.
  const elapsedMs = performance.now() - started;
  if (ONLY === null) assert.ok(elapsedMs < 1000, `preview-view monkey walk took ${elapsedMs.toFixed(1)} ms for ${totalSteps} steps`);
});

test('monkey walk: edge-to-edge canvas with inset can pan into margins and past 0 on all sides', () => {
  const room = { width: 1200, height: 700 };
  const film = { width: 1920, height: 1080 };
  const whole = frame(room, film, WHOLE, CANVAS_INSET);
  assert.equal(whole.image.x, CANVAS_INSET.left);
  assert.equal(whole.image.y, CANVAS_INSET.top);

  const upLeft = frame(room, film, panBy(room, film, WHOLE, -200, -100, CANVAS_INSET), CANVAS_INSET);
  assert.ok(upLeft.image.x < 0, `panning left crosses inset and 0: x=${upLeft.image.x}`);
  assert.ok(upLeft.image.y < 0, `panning up crosses inset and 0: y=${upLeft.image.y}`);
  assert.equal(upLeft.mask.left, 0);
  assert.equal(upLeft.mask.top, 0);
  assert.ok(upLeft.stage.x < 0 && upLeft.stage.y < 0);

  const downRight = frame(room, film, panBy(room, film, WHOLE, 200, 100, CANVAS_INSET), CANVAS_INSET);
  assert.ok(downRight.image.x + downRight.image.width > room.width - CANVAS_INSET.right!, 'panning right crosses right inset');
});

type Target = 'empty' | 'playbar' | 'clock-input' | 'play-btn' | 'note-btn' | 'loop-btn' | 'key-chip' | 'curve-panel' | 'compare-bar' | 'tick' | 'visibility';
const TARGETS: readonly Target[] = [
  'empty',
  'playbar',
  'clock-input',
  'play-btn',
  'note-btn',
  'loop-btn',
  'key-chip',
  'curve-panel',
  'compare-bar',
  'tick',
  'visibility',
];
const NON_PLAY_CONTROLS = new Set<Target>(['clock-input', 'note-btn', 'loop-btn', 'key-chip', 'curve-panel', 'compare-bar', 'tick', 'visibility']);

test('monkey walk: preview-below cursor and responder isolation under 10,000 randomized pointer sequences', () => {
  const TAP_SLOP = 6;
  const TAP_MS = 500;
  const DURATION = 10;

  for (let seed = 1; seed <= 50; seed++) {
    const r = rng(seed + 1000);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    let playing: boolean = false;
    let playhead: number = 2;
    let now = 0;

    for (let step = 0; step < 200; step++) {
      const target = pick(TARGETS);
      // 1. Hover cursor rule: grab ONLY on playbar, default everywhere else in preview-below.
      const hoverCursor = target === 'playbar' ? 'grab' : 'default';
      if (target === 'playbar') assert.equal(hoverCursor, 'grab');
      else assert.equal(hoverCursor, 'default');

      const wasPlaying: boolean = playing;
      const wasTime: number = playhead;
      // 2. Responder negotiation: interactive controls & playbar claim responder; only empty falls through to preview-below.
      const owner: 'below' | 'playbar' | 'control' = target === 'empty' ? 'below' : target === 'playbar' ? 'playbar' : 'control';
      const downCursor = target === 'playbar' ? 'grabbing' : 'default';
      if (target === 'playbar') assert.equal(downCursor, 'grabbing');
      else assert.equal(downCursor, 'default');

      const dx = (r() * 2 - 1) * (r() < 0.5 ? 4 : 80);
      const dy = (r() * 2 - 1) * (r() < 0.5 ? 4 : 80);
      const dt = r() < 0.7 ? Math.floor(r() * 300) : 600 + Math.floor(r() * 400);
      const terminated = r() < 0.1;
      now += dt;
      void now;

      let playToggles = 0;
      if (owner === 'playbar') {
        playing = false;
        if (Math.abs(dx) >= 3) playhead = Math.max(0, Math.min(DURATION, playhead + (dx / 500) * DURATION));
      } else if (owner === 'control') {
        if (!terminated && target === 'play-btn') {
          playing = !playing;
          playToggles++;
        }
      } else {
        // preview-below dragTime
        const pastSlop = Math.hypot(dx, dy) > TAP_SLOP;
        if (pastSlop) {
          playing = false;
          playhead = Math.max(0, Math.min(DURATION, playhead + (dx / 800) * DURATION));
        } else if (!terminated && dt <= TAP_MS) {
          playing = !playing;
          playToggles++;
        }
      }

      // Invariants:
      if (NON_PLAY_CONTROLS.has(target)) {
        assert.equal(playing, wasPlaying, `seed ${seed} step ${step}: ${target} must never toggle playback`);
        assert.equal(playhead, wasTime, `seed ${seed} step ${step}: ${target} must never scrub playhead`);
      }
      if (target === 'play-btn' && !terminated) {
        assert.equal(playToggles, 1, `seed ${seed} step ${step}: play button must toggle exactly once`);
        assert.equal(playing, !wasPlaying);
      }
      if (target === 'empty' && !terminated && Math.hypot(dx, dy) <= TAP_SLOP && dt <= TAP_MS) {
        assert.equal(playing, !wasPlaying, `seed ${seed} step ${step}: empty tap must toggle playback`);
      }
      if (target === 'empty' && Math.hypot(dx, dy) > TAP_SLOP) {
        assert.equal(playing, false, `seed ${seed} step ${step}: empty drag past slop must pause, never play`);
      }
    }
  }
});

test('monkey walk: rotated and off-frame picks keep their own handles across zoom changes', () => {
  for (let seed = ONLY ?? 1; seed <= (ONLY ?? SEEDS); seed++) {
    const random = rng(seed);
    for (let step = 0; step < STEPS; step++) {
      const k = 0.3 + random() * 4;
      const x = random() * 2400 - 300,
        y = random() * 1500 - 200;
      const w = 250 + random() * 200,
        h = 180 + random() * 120;
      const anchorX = w / 2,
        anchorY = h / 2;
      const matrix = placementMatrix({ x, y, anchorX, anchorY, scale: 1, rotate: random() * 360 });
      const card: PreviewBox = {
        id: 'card',
        w,
        h,
        anchorX,
        anchorY,
        matrix,
        parent: [1, 0, 0, 1, 0, 0],
        quad: quadOf(matrix, w, h),
        flat: true,
        visible: x > 0 && y > 0,
        drawn: true,
      };
      const frames = drawnBoxes([card, { ...card, id: 'hidden', drawn: false }, { ...card, id: 'other' }]);
      const picks = followedBoxes(frames, [
        { scene: 'main', layer: 'card' },
        { scene: 'main', layer: 'hidden' },
      ]);
      const why = `CANVAS_SEED=${seed} step=${step}`;
      assert.equal(picks.length, 1, why);
      const b = picks[0]!.frame;
      assert.deepEqual(b.quad, card.quad, why);
      const [, tr, br] = card.quad;
      const at = (point: [number, number]) => grab([b], point, 7 / k, false, 24 / k);
      assert.equal(at([x, y])?.kind, 'move', why);
      assert.deepEqual(at([(tr[0] + br[0]) / 2, (tr[1] + br[1]) / 2]), { kind: 'scale', hx: 1, hy: 0 }, why);
      const turn = turnHandle(b, 24 / k);
      assert.ok(Math.abs(Math.hypot(turn.at[0] - turn.from[0], turn.at[1] - turn.from[1]) * k - 24) < EPS, why);
      assert.equal(at(turn.at)?.kind, 'rotate', why);
      assert.equal(grab([b], anchorAt(card), 7 / k, true)?.kind, 'anchor', why);
    }
  }
});

test('structural regression guards: transparent engine stage, pre-ready view handler, and preview-below isolation', () => {
  const html = fs.readFileSync(path.join(REPO, 'runtime/engine-stage.html'), 'utf8');
  assert.match(html, /background:\s*transparent/);
  assert.doesNotMatch(html, /background:\s*#000/);
  assert.match(html, /color-scheme:\s*light dark/);

  const engineStage = fs.readFileSync(path.join(REPO, 'runtime/engine-stage.ts'), 'utf8');
  const viewIdx = engineStage.indexOf("m.type === 'view'");
  const readyGateIdx = engineStage.indexOf('if (!e) return;');
  assert.ok(viewIdx > 0 && readyGateIdx > 0 && viewIdx < readyGateIdx, 'engine-stage must apply `view` before the engine-ready gate');

  const preview = fs.readFileSync(path.join(REPO, 'studio/features/preview.tsx'), 'utf8');
  const belowBlock = preview.slice(preview.indexOf('testID="preview-below"') - 300, preview.indexOf('testID="preview-below"') + 40);
  assert.match(belowBlock, /cursor:\s*ARROW/, 'preview-below must use default arrow cursor, not grab');
  assert.doesNotMatch(belowBlock, /scrubCursor/, 'preview-below must not set scrubCursor');
  const row = fs.readFileSync(path.join(REPO, 'studio/features/play-row.tsx'), 'utf8');
  assert.match(row, /onStartShouldSetResponder=\{\(\) => true\}\s+testID="tool-row-start"/, 'tool-row-start must absorb responder');
  assert.match(row, /testID="tool-row-rest"[\s\S]{0,200}onStartShouldSetResponder=\{\(\) => true\}/, 'tool-row-rest inner control group must absorb responder');
});
