// A person's hands on the Studio, as the model the hands' monkey walks (scripts/ui-fuzz.ts --hands, #1804). Where
// scripts/ui-perf/model.ts uses each part of the window as it is meant to be used, here a press is only a press: with any
// button and any modifier, on the frame, a clip, its ends, a keyframe, the curve or the play bar, and something else may
// happen while it is held (Escape, an undo, another tab, another tool, the wheel, the pointer gone from the window).
// Every step lets go of what it pressed, so after each one the hands are empty, and scripts/ui-perf/hands-check.ts asks
// that the Studio's are too. Each action draws its own parameters and runs from them alone, so a run kept as its steps
// replays exactly.
import type { Page } from 'playwright';
import { boxOf, type Action, type Params, type Rng } from './model.ts';

const BUTTONS = ['left', 'left', 'left', 'left', 'middle', 'right'] as const;
const MODS = ['', '', '', '', 'Shift', 'Control', 'Alt'] as const;
/** What happens while a press is held; '' is nothing, as most presses are. */
const MEANWHILE = ['', '', '', '', 'Escape', 'Control+z', 'Control+Shift+z', 'Alt+1', 'Alt+2', 'Shift+v', 'v', 'q', 'wheel', 'out'] as const;
const KEYS = [
  'Escape',
  'Escape',
  'Control+z',
  'Control+z',
  'Control+z',
  'Control+Shift+z',
  'Control+Shift+z',
  'Shift+v',
  'Shift+v',
  'v',
  'v',
  'q',
  'g',
  'f',
  'h',
  's',
  'c',
  'r',
  'Space',
  'i',
  'o',
  'Home',
  'End',
  'ArrowLeft',
  'ArrowRight',
  'Shift+ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Alt+ArrowLeft',
  'Alt+ArrowRight',
  // the two compositions' tabs
  'Alt+1',
  'Alt+2',
  'Alt+1',
  'Alt+2',
  'Backspace',
  'Delete',
  'Control+d',
  'Control+g',
  'Control+Shift+g',
  'b',
  '[',
  ']',
  'Alt+[',
  'Alt+]',
  'Control+]',
  'Control+[',
  'Control+Home',
] as const;
/** What a hand presses beside the frame: a testID's start, and how it goes on for the parts meant. */
const PARTS = [
  /^timeline-clip-[a-z]+$/,
  /^timeline-(?:head|tail)-[a-z]+$/,
  /^timeline-key-[a-z]+-[a-z]+-\d+$/,
  /^timeline-(?:ruler|playhead-head|range-bar)$/,
  /^timeline-row-/,
  /^timeline-(?:off|keys)-[a-z]+$/,
  /^(?:playbar|playbar-key-\d+|key-chip-.*)$/,
  /^playbar-(?:undo|redo)$/,
  /^motion-key-/,
  /^axis-(?:handle|ring)-/,
  /^curve-(?:plot|toggle)$/,
  /^tsx-layer-[a-z]+$/,
  /^handle-(?:timeline|preview)$/,
];
const PANELS = ['rail-timeline', 'rail-timeline', 'rail-graph', 'rail-chat', 'rail-library'] as const;

/** The testIDs of `PARTS` on screen now, by part. */
async function parts(page: Page): Promise<string[][]> {
  const ids = await page.$$eval('[data-testid]', (es) =>
    es
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
      })
      .map((e) => e.getAttribute('data-testid')!),
  );
  return PARTS.map((p) => [...new Set(ids.filter((id) => p.test(id)))]).filter((x) => x.length);
}

const hand = (r: Rng): Params => ({
  fx: r.frac(0.03, 0.97),
  fy: r.frac(0.03, 0.97),
  dx: r.int(-160, 160),
  dy: r.int(-90, 90),
  moves: r.pick([0, 1, 2, 5, 9]),
  button: r.pick(BUTTONS),
  mod: r.pick(MODS),
  meanwhile: r.pick(MEANWHILE),
  pause: r.pick([0, 0, 16, 60]),
});

async function meanwhile(page: Page, what: string, x: number, y: number) {
  if (!what) return;
  if (what === 'wheel') await page.mouse.wheel(0, 40);
  else if (what === 'out') await page.mouse.move(-20, y);
  else await page.keyboard.press(what);
  // the hand goes on after it, as one that did not notice does
  await page.mouse.move(x + 7, y + 5);
}

/** One press in `id`: down, moved, whatever happens meanwhile, and let go. */
async function press(page: Page, id: string, p: Params) {
  const b = await boxOf(page, id);
  if (!b) return;
  const x = b.x + b.width * +p.fx!;
  const y = b.y + b.height * +p.fy!;
  const button = p.button as 'left' | 'middle' | 'right';
  const n = +p.moves!;
  await page.mouse.move(x, y);
  if (p.mod) await page.keyboard.down(String(p.mod));
  try {
    await page.mouse.down({ button });
    for (let i = 1; i <= n; i++) {
      await page.mouse.move(x + (+p.dx! * i) / n, y + (+p.dy! * i) / n);
      if (+p.pause!) await page.waitForTimeout(+p.pause!);
      if (i === Math.ceil(n / 2)) await meanwhile(page, String(p.meanwhile), x + (+p.dx! * i) / n, y + (+p.dy! * i) / n);
    }
    if (!n) await meanwhile(page, String(p.meanwhile), x, y);
  } finally {
    await page.mouse.up({ button });
    if (p.mod) await page.keyboard.up(String(p.mod));
  }
}

/** The window as the walk starts: both compositions open in tabs, the first in front, and the timeline beside the frame. */
export async function layOut(page: Page) {
  await page.getByTestId('rail-library').first().click();
  await page.getByTestId('open-composition-second').first().click({ timeout: 20_000 });
  await page.getByTestId('tab-tsx-compositions/second.tsx').waitFor({ timeout: 20_000 });
  await page.getByTestId('rail-library').first().click();
  await page.getByTestId('rail-timeline').first().click();
  await page.getByTestId('timeline-clip-card').waitFor({ timeout: 20_000 });
  await page.getByTestId('tab-tsx-compositions/main.tsx').click();
  await page.waitForTimeout(1500);
}

export const HAND_ACTIONS: Action[] = [
  {
    name: 'hand-frame',
    weight: 10,
    plan: async (page, r) => ((await boxOf(page, 'stage-frame')) ? hand(r) : null),
    run: (page, p) => press(page, 'stage-frame', p),
  },
  {
    // the picked element's box is where most of the frame's handles are: its edges, its corners, just outside them
    name: 'hand-box',
    weight: 6,
    plan: async (page, r) => {
      const id =
        (await page
          .locator('[data-testid^="picked-box-"]')
          .first()
          .getAttribute('data-testid', { timeout: 200 })
          .catch(() => null)) ?? null;
      return id ? { ...hand(r), id, fx: r.pick([0, 0.5, 1, 1.05]), fy: r.pick([-0.1, 0, 0.5, 1]), button: 'left' } : null;
    },
    run: (page, p) => press(page, String(p.id), p),
  },
  {
    name: 'hand-part',
    weight: 10,
    plan: async (page, r) => {
      const all = await parts(page);
      return all.length ? { ...hand(r), id: r.pick(r.pick(all)), dy: r.int(-30, 30) } : null;
    },
    run: (page, p) => press(page, String(p.id), p),
  },
  {
    // two presses on one spot: on a text its field opens, and it closes one of the ways a field closes
    name: 'hand-twice',
    weight: 4,
    plan: async (page, r) =>
      (await boxOf(page, 'stage-frame'))
        ? {
            fx: r.next() < 0.7 ? 640 / 960 : r.frac(),
            fy: r.next() < 0.7 ? 90 / 540 : r.frac(),
            words: r.pick(['', 'a', '改字', 'two words']),
            end: r.pick(['Escape', 'Control+Enter', 'press', 'Alt+1', 'Alt+2', 'Control+z', 'none']),
          }
        : null,
    run: async (page, p) => {
      const b = await boxOf(page, 'stage-frame');
      if (!b) return;
      await page.mouse.dblclick(b.x + b.width * +p.fx!, b.y + b.height * +p.fy!);
      const field = await page
        .getByTestId('text-edit-field')
        .waitFor({ timeout: 700 })
        .then(
          () => true,
          () => false,
        );
      if (field && p.words) await page.keyboard.insertText(String(p.words));
      if (p.end === 'press') await page.mouse.click(b.x + 4, b.y + b.height - 4);
      else if (p.end !== 'none') await page.keyboard.press(String(p.end));
      // a field left open is finished here: the next step's keys are keys, not words
      if (
        await page
          .getByTestId('text-edit-field')
          .isVisible()
          .catch(() => false)
      )
        await page.keyboard.press('Control+Enter');
    },
  },
  {
    // the wheel, with a press right after it at times: Alt + wheel dollies the camera until the wheel has rested
    name: 'hand-wheel',
    weight: 5,
    plan: async (page, r) => {
      const id = r.pick(['stage-frame', 'stage-frame', 'timeline-panel']);
      return (await boxOf(page, id))
        ? { ...hand(r), id, wx: r.pick([0, 0, 30, -30]), wy: r.pick([0, 40, -40, 120]), notches: r.int(1, 6), press: r.next() < 0.4 }
        : null;
    },
    run: async (page, p) => {
      const b = await boxOf(page, String(p.id));
      if (!b) return;
      await page.mouse.move(b.x + b.width * +p.fx!, b.y + b.height * +p.fy!);
      if (p.mod) await page.keyboard.down(String(p.mod));
      for (let i = 0; i < +p.notches!; i++) await page.mouse.wheel(+p.wx!, +p.wy!);
      if (p.mod) await page.keyboard.up(String(p.mod));
      if (p.press) await press(page, String(p.id), p);
    },
  },
  {
    name: 'hand-key',
    weight: 10,
    plan: async (_page, r) => ({ key: r.pick(KEYS) }),
    run: (page, p) => page.keyboard.press(String(p.key)),
  },
  {
    name: 'hand-panel',
    weight: 2,
    plan: async (page, r) => {
      const id = r.pick(PANELS);
      return (await boxOf(page, id)) ? { id } : null;
    },
    run: (page, p) => page.getByTestId(String(p.id)).first().click({ timeout: 2000 }),
  },
  {
    // words in the message box or the note's, never sent (no agent runs): keys meant for the frame stay words there
    name: 'hand-words',
    weight: 2,
    plan: async (page, r) => {
      const id = r.pick(['toolbar-draft', 'composer']);
      return (await boxOf(page, id)) ? { id, words: r.pick(['v', '改一下', 'bqg']), end: r.pick(['Escape', 'Control+z', 'none']) } : null;
    },
    run: async (page, p) => {
      await page.getByTestId(String(p.id)).first().click({ timeout: 2000 });
      await page.keyboard.insertText(String(p.words));
      if (p.end !== 'none') await page.keyboard.press(String(p.end));
    },
  },
];
