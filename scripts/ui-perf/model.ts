// What a person can do in the Studio's project window, as a model the UI fuzzer (scripts/ui-fuzz.ts) walks at random:
// each action says when it can be taken (what must be on screen), draws its own parameters from the run's random
// numbers, and runs from those parameters alone, so a run kept as its list of steps replays exactly. Actions stay
// inside the project window and off the network (no Marketplace, no agent): what is measured is the Studio's own cost.
// A new part of the UI to stress is a new entry in ACTIONS.
import type { Page } from 'playwright';

/** A seeded random number generator (mulberry32): the same seed, the same run. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]!,
    frac: (lo = 0.05, hi = 0.95) => +(lo + next() * (hi - lo)).toFixed(3),
  };
}
export type Rng = ReturnType<typeof rng>;
export type Params = Record<string, number | string | boolean>;
export type Step = { action: string; params: Params };

type Box = { x: number; y: number; width: number; height: number };
const tid = (id: string) => `[data-testid="${id}"]`;
/** The box of the first visible element with this testID, or null. */
export async function boxOf(page: Page, id: string): Promise<Box | null> {
  const l = page.locator(tid(id)).first();
  if (!(await l.isVisible().catch(() => false))) return null;
  return l.boundingBox().catch(() => null);
}
const shows = async (page: Page, id: string) => !!(await boxOf(page, id));

/** A drag held as a person holds it: pressed, moved in `moves` steps of `dx`/`dy` pixels with a pause of `pause` ms
 * after each (a hand that stops for a moment is when work asked for "once the pointer settles" runs), then let go. */
export async function heldDrag(page: Page, from: { x: number; y: number }, p: { moves: number; dx: number; dy?: number; pause: number; back?: boolean }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  let x = from.x;
  let y = from.y;
  for (let i = 0; i < p.moves; i++) {
    // back and forth: half the way out, half the way back
    const sign = p.back && i >= p.moves / 2 ? -1 : 1;
    x += sign * p.dx;
    y += sign * (p.dy ?? 0);
    await page.mouse.move(x, y, { steps: 3 });
    await page.waitForTimeout(p.pause);
  }
  await page.mouse.up();
}

export type Action = {
  name: string;
  /** how often it is drawn, against the others that can be taken */
  weight: number;
  /** a drag held over time: expensive work it starts is held to the drag budget */
  drag?: boolean;
  /** the parameters for this step, or null when it cannot be taken now */
  plan: (page: Page, r: Rng) => Promise<Params | null>;
  run: (page: Page, p: Params) => Promise<void>;
};

const RAIL = ['rail-chat', 'rail-library', 'rail-exports', 'rail-preview'] as const;

export const ACTIONS: Action[] = [
  {
    name: 'pick-on-frame',
    weight: 6,
    plan: async (page, r) => ((await shows(page, 'stage-frame')) ? { fx: r.frac(0.15, 0.85), fy: r.frac(0.15, 0.85) } : null),
    run: async (page, p) => {
      const b = await boxOf(page, 'stage-frame');
      if (b) await page.mouse.click(b.x + b.width * +p.fx!, b.y + b.height * +p.fy!);
    },
  },
  {
    // the case of the preview lag regression: the feedback toolbar's start chip, held and moved, moves the playhead
    name: 'drag-start-handle',
    weight: 5,
    drag: true,
    plan: async (page, r) =>
      (await shows(page, 'toolbar-range-from'))
        ? { moves: r.int(6, 24), dx: r.pick([-6, -3, 3, 6, 9]), pause: r.pick([30, 120, 260, 400]), back: r.next() < 0.5 }
        : null,
    run: async (page, p) => {
      const b = await boxOf(page, 'toolbar-range-from');
      if (b) await heldDrag(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { moves: +p.moves!, dx: +p.dx!, pause: +p.pause!, back: !!p.back });
    },
  },
  {
    name: 'add-end',
    weight: 1,
    plan: async (page) => ((await shows(page, 'toolbar-range-add-end')) ? {} : null),
    run: async (page) => page.locator(tid('toolbar-range-add-end')).first().click({ timeout: 2000 }),
  },
  {
    name: 'drag-end-handle',
    weight: 2,
    drag: true,
    plan: async (page, r) => ((await shows(page, 'toolbar-range-to')) ? { moves: r.int(4, 16), dx: r.pick([-6, 3, 6]), pause: r.pick([60, 260]) } : null),
    run: async (page, p) => {
      const b = await boxOf(page, 'toolbar-range-to');
      if (b) await heldDrag(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { moves: +p.moves!, dx: +p.dx!, pause: +p.pause! });
    },
  },
  {
    name: 'press-card',
    weight: 2,
    plan: async (page, r) => {
      const n = await page.locator(`${tid('toolbar-cards')} [data-testid^="toolbar-card-picture-"]`).count();
      return n ? { i: r.int(0, n - 1) } : null;
    },
    run: async (page, p) =>
      page
        .locator(`${tid('toolbar-cards')} [data-testid^="toolbar-card-picture-"]`)
        .nth(+p.i!)
        .click({ timeout: 2000 }),
  },
  {
    // a pick shows the pick toolbar by the hand; its 批注 opens the words on the pick (docs/decisions/feedback.md#pick-toolbar)
    name: 'comment',
    weight: 2,
    plan: async (page) => ((await shows(page, 'pick-toolbar')) ? {} : null),
    run: async (page) => page.locator(tid('pick-comment')).first().click({ timeout: 2000 }),
  },
  {
    name: 'key',
    weight: 2,
    plan: async (page, r) =>
      (await shows(page, 'selection-toolbar')) || (await shows(page, 'pick-toolbar')) ? { key: r.pick(['f', 'h', 'Escape']) } : { key: 'Escape' },
    run: async (page, p) => page.keyboard.press(String(p.key)),
  },
  {
    name: 'seek',
    weight: 4,
    plan: async (page, r) => ((await shows(page, 'playbar')) ? { fx: r.frac(0.02, 0.98) } : null),
    run: async (page, p) => {
      const b = await boxOf(page, 'playbar');
      if (b) await page.mouse.click(b.x + b.width * +p.fx!, b.y + b.height / 2);
    },
  },
  {
    name: 'scrub',
    weight: 4,
    drag: true,
    plan: async (page, r) =>
      (await shows(page, 'playbar')) ? { fx: r.frac(0.05, 0.6), moves: r.int(8, 40), dx: r.pick([4, 8, 12]), pause: r.pick([16, 50, 200]) } : null,
    run: async (page, p) => {
      const b = await boxOf(page, 'playbar');
      if (b) await heldDrag(page, { x: b.x + b.width * +p.fx!, y: b.y + b.height / 2 }, { moves: +p.moves!, dx: +p.dx!, pause: +p.pause! });
    },
  },
  {
    name: 'play',
    weight: 3,
    plan: async (page, r) => ((await shows(page, 'play')) ? { ms: r.pick([500, 1500, 3000]) } : null),
    run: async (page, p) => {
      await page.locator(tid('play')).first().click({ timeout: 2000 });
      await page.waitForTimeout(+p.ms!);
      // pressed again: paused, so the next step starts from a still preview
      await page.locator(tid('play')).first().click({ timeout: 2000 });
    },
  },
  {
    name: 'resize-panel',
    weight: 2,
    drag: true,
    plan: async (page, r) =>
      (await page.getByLabel('调整面板宽度').count())
        ? { i: r.int(0, 3), moves: r.int(5, 20), dx: r.pick([-12, -6, 6, 12]), pause: r.pick([16, 100]), back: true }
        : null,
    run: async (page, p) => {
      const all = page.getByLabel('调整面板宽度');
      const n = await all.count();
      if (!n) return;
      const b = await all.nth(+p.i! % n).boundingBox();
      if (b) await heldDrag(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { moves: +p.moves!, dx: +p.dx!, pause: +p.pause!, back: true });
    },
  },
  {
    name: 'rail',
    weight: 2,
    plan: async (page, r) => {
      const id = r.pick(RAIL);
      return (await shows(page, id)) ? { id } : null;
    },
    run: async (page, p) =>
      page
        .locator(tid(String(p.id)))
        .first()
        .click({ timeout: 2000 }),
  },
  {
    // up to the composition this one is used in (the sample's preview opens on a chapter card of MOGA 宣传片)
    name: 'used-in',
    weight: 1,
    plan: async (page) => ((await shows(page, 'used-in')) ? {} : null),
    run: async (page) => page.locator(tid('used-in')).first().click({ timeout: 2000 }),
  },
  {
    name: 'wait',
    weight: 1,
    plan: async (_page, r) => ({ ms: r.pick([200, 800, 2000]) }),
    run: async (page, p) => page.waitForTimeout(+p.ms!),
  },
];
export const ACTION = Object.fromEntries(ACTIONS.map((a) => [a.name, a]));

/** The next step: an action drawn by weight among those that can be taken now (of `from`), with its parameters. */
export async function nextStep(page: Page, r: Rng, without: ReadonlySet<string> = new Set(), from: Action[] = ACTIONS): Promise<Step> {
  const actions = from.filter((a) => !without.has(a.name));
  // drawn first, then asked whether it can be taken: what is on screen is only looked at for the one drawn
  for (let tries = 0; tries < 20; tries++) {
    const total = actions.reduce((n, a) => n + a.weight, 0);
    let x = r.next() * total;
    const a = actions.find((a) => (x -= a.weight) < 0) ?? actions.at(-1)!;
    const params = await a.plan(page, r);
    if (params) return { action: a.name, params };
  }
  return { action: 'wait', params: { ms: 200 } };
}
