// The preview's right button under a monkey (#2490): a menu that opens as the button is let go is about what is under
// the pointer then. The canvas (preview.tsx), what is hovered (element-hover.ts) and what the menu picks
// (preview-menu.ts) are the Studio's own; the stage answers at once, on a clock of the walk's own. The pointer moves
// over three cards, shakes under a held right button, carries it on to another card and lets go, with the film playing
// at times. After each menu: it is about the card under the pointer, or, for a press that did not leave where it
// began, the card pressed.
//
// Replay: SEED=7 STEPS=80 node scripts/tests.ts fast test/right-press-monkey.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seeded } from './monkey/frame-supply.ts';
import { noop, run, signal } from './studio-module.ts';

const STEPS = Number(process.env.STEPS ?? 80);
const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: 100 }, (_, i) => 1 + i);
const SLOP = 6;
/** Three cards side by side with ground between them. */
const cardAt = (x: number) => (x % 100 < 60 ? `card${Math.floor(x / 100)}` : null);

function walk(seed: number, hit: Set<string>) {
  const rnd = seeded(seed);
  const trail: string[] = [];
  let now = 1000;
  let timers: { at: number; f: () => void }[] = [];
  const clock = {
    performance: { now: () => now },
    setTimeout: (f: () => void, ms: number) => (timers.push({ at: now + ms, f }), timers.at(-1)),
    clearTimeout: (t: unknown) => (timers = timers.filter((x) => x !== t)),
  };
  const wait = (ms: number) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.f();
  };
  const hover = run('element-hover.ts', {}, [], [], clock);
  const playing = signal(false);
  let picked: string | null = null;
  const menu = run('preview-menu.ts', {
    ...hover,
    selection: signal(null),
    picksOf: () => [],
    timeline: () => ({ tracks: [{ parts: [0, 1, 2].map((n) => ({ scene: '', layer: `card${n}` })) }] }),
    pickLayer: (_: string, layer: string) => (picked = layer),
  });
  const seen: Record<string, any>[] = [];
  const { Canvas } = run(
    'preview.tsx',
    {
      ...hover,
      ...menu,
      DRAG_SLOP: SLOP,
      playing,
      frameCursor: signal(null),
      middleHeld: signal(false),
      cameraTool: () => 'select',
      frameEffectDrop: () => ({}),
      frameOwner: () => ({ take: () => 1, done: noop }),
      post: (m: { x: number; seq: number }) => {
        const layer = cardAt(m.x);
        hover.showHover(m.seq, layer && { layer, box: { x: 0, y: 0, w: 60, h: 60 } });
      },
    },
    ['Canvas'],
    seen,
    clock,
  );
  Canvas({ width: 1920, height: 1080 });
  const canvas = seen.find((p) => p.testID === 'inspector')!;
  const opens = seen.find((p) => p.onOpenChange)!;
  let x = 30;
  const moveTo = (to: number, pressedButton: 'right' | null) => {
    x = Math.max(0, Math.min(299, to));
    canvas.onMouseMove({ position: { x, y: 10 }, pagePosition: { x, y: 10 }, pressedButton });
    wait(60);
  };
  moveTo(x, null);
  for (let i = 0; i < STEPS; i++) {
    if (rnd() < 0.5) {
      moveTo(Math.floor(rnd() * 300), null);
      trail.push(`to ${x}`);
      continue;
    }
    if (rnd() < 0.1) {
      playing.set(true);
      hover.clearHover();
      wait(100);
      playing.set(false);
      hover.hoverAgain();
      wait(60);
      trail.push('played');
      hit.add('played');
    }
    // the right button goes down here
    const from = x;
    let far = 0;
    for (let k = Math.floor(rnd() * 5); k > 0; k--) {
      moveTo(rnd() < 0.5 ? from + Math.floor(rnd() * 5) - 2 : Math.floor(rnd() * 300), 'right');
      far = Math.max(far, Math.abs(x - from));
    }
    picked = null;
    // NSH tells of the release before the menu opens (the web), or of the menu alone (the desktop)
    if (rnd() < 0.5) canvas.onMouseUp({ position: { x, y: 10 } });
    opens.onOpenChange(true);
    trail.push(`right from ${from} to ${x}`);
    const want = far >= SLOP * 2 ? cardAt(x) : cardAt(from);
    // about the slop, and shaking on a card's edge, either is right
    const either = far >= SLOP * 2 ? [want] : [want, cardAt(x)];
    if (far >= SLOP * 2 && cardAt(from) !== cardAt(x)) hit.add('carried on');
    if (far && far < SLOP) hit.add('shook');
    assert.ok(either.includes(picked), `SEED=${seed} STEPS=${STEPS}: the menu is about ${picked}, not ${either}\n  ${trail.join('\n  ')}`);
    moveTo(x, null);
  }
}

test(`the right-click menu is about what is under the pointer as it opens, ${SEEDS.length} walks from seed ${SEEDS[0]}`, () => {
  const hit = new Set<string>();
  for (const seed of SEEDS) walk(seed, hit);
  if (!process.env.SEED) assert.deepEqual([...hit].sort(), ['carried on', 'played', 'shook']);
});
