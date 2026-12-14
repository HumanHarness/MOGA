// What a person does with a composition written in TSX, as the model the TSX panels' monkey walks (scripts/ui-fuzz.ts
// --nodes; docs/decisions/nodes.md §9, "Monkey (Studio level, web target)", TB15): the library opens a TSX composition,
// the tab column (layout A) or the properties panel (layout B) its layers or its code, the graph view its composition or one layer's boxes, and every press,
// drag, scrub and zoom goes through the panels as a hand does it. Like scripts/ui-perf/model.ts, each action says
// when it can be taken, draws its own parameters, and runs from them alone, so a run kept as its steps replays exactly.
// Nothing deletes or undoes (the project's history is the example's own): the project stays as large as it started,
// so its costs compare across checkpoints.
import type { CDPSession, Page } from 'playwright';
import { ACTION as STUDIO, boxOf, heldDrag, type Action } from './model.ts';

const tid = (id: string) => `[data-testid="${id}"]`;
/** The testIDs on screen that start with `prefix`, at most `max` of them, in the page's order. */
async function visible(page: Page, prefix: string, max = 400): Promise<string[]> {
  return page.$$eval(
    `[data-testid^="${prefix}"]`,
    (es, max) =>
      es
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
        })
        .slice(0, max)
        .map((e) => e.getAttribute('data-testid')!),
    max,
  );
}
const centre = async (page: Page, id: string) => {
  const b = await boxOf(page, id);
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
};
/** The graph's canvas: `graph-surface`, or `graph-surface-<layer>` (and `-hand`, `-cutting`) while a layer shows. */
async function surface(page: Page) {
  const l = page.locator('[data-testid^="graph-surface"]').first();
  if (!(await l.isVisible().catch(() => false))) return null;
  return l.boundingBox().catch(() => null);
}
const press = (page: Page, id: string) => page.locator(tid(id)).first().click({ timeout: 2000 });

/** The rail's buttons this model goes between: the library opens compositions, the rest are the panels that show one. */
const RAIL = ['rail-library', 'rail-preview', 'rail-properties', 'rail-timeline'] as const;
/** A graph box's own testID (graph-node-<id>), not one of the parts inside it. */
const BOX = /^graph-node-[^]+$/;

export const NODE_ACTIONS: Action[] = [
  {
    name: 'nodes-rail',
    weight: 3,
    plan: async (page, r) => {
      const id = r.pick(RAIL);
      return (await boxOf(page, id)) ? { id } : null;
    },
    run: (page, p) => press(page, String(p.id)),
  },
  {
    // the graph view, where most of the cost is: drawn more often than the other panels
    name: 'open-graph',
    weight: 4,
    // it is the properties panel's other state (issue 1394): its switch on the rail, then 节点图 in its header
    plan: async (page) => ((await boxOf(page, 'graph-pane')) ? null : {}),
    run: async (page) => {
      if (!(await boxOf(page, 'props-view-graph'))) await press(page, 'rail-properties');
      await press(page, 'props-view-graph');
    },
  },
  {
    // back to the rows: the graph stays mounted, hidden, and must cost no more than it did showing
    name: 'props-rows',
    weight: 1,
    plan: async (page) => ((await boxOf(page, 'props-view-props')) && (await boxOf(page, 'graph-pane')) ? {} : null),
    run: (page) => press(page, 'props-view-props'),
  },
  {
    // the library's TSX compositions: the 200-node one most often, the layers fixture for its wires and effects
    name: 'open-tsx',
    weight: 2,
    plan: async (page, r) => {
      const name = r.next() < 0.7 ? 'nodes' : 'layers';
      return (await boxOf(page, `open-composition-${name}`)) ? { name } : null;
    },
    run: (page, p) => press(page, `open-composition-${p.name}`),
  },
  {
    name: 'tsx-view',
    weight: 3,
    plan: async (page, r) => {
      const id = r.pick(['tsx-view-nodes', 'tsx-view-code']);
      return (await boxOf(page, id)) ? { id } : null;
    },
    run: (page, p) => press(page, String(p.id)),
  },
  {
    // layout A (the rows under the preview's tabs) or B (the properties panel at the right): both are walked (TB14)
    name: 'props-layout',
    weight: 2,
    plan: async (page) => {
      const id = (await boxOf(page, 'tsx-props-to-b')) ? 'tsx-props-to-b' : (await boxOf(page, 'tsx-props-to-a')) ? 'tsx-props-to-a' : null;
      return id ? { id } : null;
    },
    run: (page, p) => press(page, String(p.id)),
  },
  {
    // a layer's row or one of its nodes' in the tab column: the shared pick
    name: 'tsx-row',
    weight: 6,
    plan: async (page, r) => {
      const rows = [...(await visible(page, 'tsx-layer-', 40)), ...(await visible(page, 'tsx-node-', 80))].filter((x) => !/-(chip|n|none|clear)$/.test(x));
      return rows.length ? { i: r.int(0, 9999) } : null;
    },
    run: async (page, p) => {
      const rows = [...(await visible(page, 'tsx-layer-', 40)), ...(await visible(page, 'tsx-node-', 80))].filter((x) => !/-(chip|n|none|clear)$/.test(x));
      if (rows.length) await press(page, rows[+p.i! % rows.length]!);
    },
  },
  {
    name: 'code-line',
    weight: 5,
    plan: async (page, r) => ((await boxOf(page, 'tsx-code-lines')) ? { i: r.int(0, 9999) } : null),
    run: async (page, p) => {
      const lines = (await visible(page, 'tsx-code-line-', 200)).filter((x) => /^tsx-code-line-\d+$/.test(x));
      if (lines.length) await press(page, lines[+p.i! % lines.length]!);
    },
  },
  {
    // the composition's graph: a layer's box opens its nodes
    name: 'graph-layer',
    weight: 3,
    plan: async (page, r) => ((await visible(page, 'graph-layer-', 20)).length ? { i: r.int(0, 99) } : null),
    run: async (page, p) => {
      const ls = await visible(page, 'graph-layer-', 20);
      if (ls.length)
        await page
          .locator(tid(ls[+p.i! % ls.length]!))
          .first()
          .dblclick({ timeout: 2000 });
    },
  },
  {
    name: 'graph-box',
    weight: 6,
    plan: async (page, r) => ((await visible(page, 'graph-node-', 1)).length ? { i: r.int(0, 9999) } : null),
    run: async (page, p) => {
      const bs = (await visible(page, 'graph-node-')).filter((x) => BOX.test(x));
      if (bs.length) await press(page, bs[+p.i! % bs.length]!);
    },
  },
  {
    // a box held and moved: place_nodes once, on the release (nodes.md §7, OneWritePerRelease)
    name: 'graph-drag-box',
    weight: 4,
    drag: true,
    plan: async (page, r) =>
      (await visible(page, 'graph-node-', 1)).length
        ? { i: r.int(0, 9999), moves: r.int(4, 14), dx: r.pick([-12, -6, 6, 12]), dy: r.pick([-8, 0, 8]), pause: r.pick([16, 40, 120]) }
        : null,
    run: async (page, p) => {
      const bs = (await visible(page, 'graph-node-')).filter((x) => BOX.test(x));
      const b = bs.length ? await boxOf(page, bs[+p.i! % bs.length]!) : null;
      // by its title, at the top of the box, where a press moves it rather than a port or a value
      if (b) await heldDrag(page, { x: b.x + b.width / 2, y: b.y + 8 }, { moves: +p.moves!, dx: +p.dx!, dy: +p.dy!, pause: +p.pause! });
    },
  },
  {
    // a value on a box scrubbed: a frame a move, one write on the release
    name: 'graph-scrub',
    weight: 4,
    drag: true,
    plan: async (page, r) =>
      (await visible(page, 'graph-value-', 1)).length
        ? { i: r.int(0, 9999), moves: r.int(4, 16), dx: r.pick([-6, -3, 3, 6]), pause: r.pick([16, 33, 80]), back: r.next() < 0.5 }
        : null,
    run: async (page, p) => {
      const vs = await visible(page, 'graph-value-');
      const at = vs.length ? await centre(page, vs[+p.i! % vs.length]!) : null;
      if (at) await heldDrag(page, at, { moves: +p.moves!, dx: +p.dx!, pause: +p.pause!, back: !!p.back });
    },
  },
  {
    // the empty canvas dragged: a marquee over the boxes it crosses
    name: 'graph-marquee',
    weight: 2,
    drag: true,
    plan: async (page, r) => ((await surface(page)) ? { fx: r.frac(0.1, 0.6), fy: r.frac(0.1, 0.6), moves: r.int(3, 10), pause: r.pick([16, 60]) } : null),
    run: async (page, p) => {
      const b = await surface(page);
      if (b) await heldDrag(page, { x: b.x + b.width * +p.fx!, y: b.y + b.height * +p.fy! }, { moves: +p.moves!, dx: 20, dy: 14, pause: +p.pause! });
    },
  },
  {
    name: 'graph-zoom',
    weight: 3,
    plan: async (page, r) => {
      const id = r.pick(['graph-zoom-in', 'graph-zoom-out', 'graph-fit']);
      return (await boxOf(page, id)) ? { id } : null;
    },
    run: (page, p) => press(page, String(p.id)),
  },
  {
    name: 'graph-wheel',
    weight: 2,
    plan: async (page, r) => ((await surface(page)) ? { dy: r.pick([-240, -80, 80, 240]), ctrl: r.next() < 0.5 } : null),
    run: async (page, p) => {
      const b = await surface(page);
      if (!b) return;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      if (p.ctrl) await page.keyboard.down('Control');
      await page.mouse.wheel(0, +p.dy!);
      if (p.ctrl) await page.keyboard.up('Control');
    },
  },
  {
    // back up to the composition's graph
    name: 'graph-crumb',
    weight: 2,
    plan: async (page) => ((await boxOf(page, 'graph-crumb-comp')) ? {} : null),
    run: (page) => press(page, 'graph-crumb-comp'),
  },
  { name: 'escape', weight: 1, plan: async () => ({}), run: async (page) => page.keyboard.press('Escape') },
  STUDIO.wait!,
];

/** The graph view's own cost as the boxes it shows go up and down (nodes.md §9): its DOM elements, and with Chromium its
 * event listeners, counted under its pane. */
export type GraphCost = { boxes: number; dom: number; listeners: number | null };
export async function graphCost(page: Page, cdp: CDPSession | null): Promise<GraphCost | null> {
  const pane = page.locator(tid('graph-pane')).first();
  if (!(await pane.count())) return null;
  const { boxes, dom } = await pane.evaluate((e) => ({
    boxes: [...e.querySelectorAll('[data-testid^="graph-node-"]')].filter((b) => /^graph-node-[^]+$/.test(b.getAttribute('data-testid')!)).length,
    dom: e.querySelectorAll('*').length,
  }));
  let listeners: number | null = null;
  if (cdp) {
    const { result } = await cdp.send('Runtime.evaluate', { expression: `document.querySelector('[data-testid="graph-pane"]')` });
    if (result.objectId) {
      const r = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId, depth: -1, pierce: true });
      listeners = r.listeners.length;
      await cdp.send('Runtime.releaseObject', { objectId: result.objectId });
    }
  }
  return { boxes, dom, listeners };
}
