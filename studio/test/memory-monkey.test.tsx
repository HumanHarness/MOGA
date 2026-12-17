// Memory under a gesture monkey (#1861): for one kind of gesture at a time, a few hundred seeded random steps, then
// what the Studio holds after a collection (the JS heap, its objects, the core's nodes, the process' resident memory),
// against what it held after a warm-up of the same kind. A kind that keeps memory per step shows as growth that a
// second, equal run adds again.
// Headless, against a running `moga serve` on its default port with the demo seeded with `--tracks`
// (node scripts/studio-seed.ts --tracks): MOGA_MONKEY_KIND=select MOGA_MONKEY_STEPS=300 nsh test test/memory-monkey.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const KINDS = 'select,drag,wheel,undo,playhead'.split(',');
const STEPS = 100;
let seed = 1861;
const IDS = false;
const report: string[] = [];
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const pick = <T,>(xs: T[]): T => xs[Math.floor(random() * xs.length)]!;

type Node = { testID?: string; hidden: boolean; clipped: boolean; frame: { width: number; height: number }; children: Node[] };
function ids(nodes: Node[], prefix: RegExp, out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.testID && prefix.test(n.testID) && !n.hidden && !n.clipped && n.frame.width > 2 && n.frame.height > 2) out.push(n.testID);
    ids(n.children, prefix, out);
  }
  return out;
}
const mb = (b: number) => Math.round(b / 1e4) / 100;

test('memory per kind of gesture', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    platform: 'macos',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'cut');
  await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
  await app.press('id:palette-row-composition:cut');
  await app.wait(1000);
  if (!app.shows('id:timeline-row-v1')) await app.press('id:rail-timeline');
  if (IDS) {
    const all: string[] = [];
    const walk = (ns: Node[]) =>
      ns.forEach(
        (n) => (
          n.testID && all.push(`${n.testID}${n.hidden ? '(h)' : ''}${n.clipped ? '(c)' : ''} ${Math.round(n.frame.width)}x${Math.round(n.frame.height)}`),
          walk(n.children)
        ),
      );
    walk(app.layoutTree() as Node[]);
    throw new Error('IDS\n' + all.filter((x) => /^(timeline|tab)/.test(x)).join('\n'));
  }
  await app.waitFor('id:timeline-row-v1', { timeout: 10000 });
  await app.wait(2000);
  const memory = () => (app as any).memory() as { jsHeap: number; jsObjects: number; nodes: number; nodeIds: number; rss: number };

  const one: Record<string, () => Promise<void>> = {
    idle: async () => {
      await app.wait(50);
    },
    playhead: async () => {
      await app.clear('id:clock');
      await app.type('id:clock', (random() * 8).toFixed(2));
      await app.submit('id:clock');
    },
    select: async () => {
      const clips = ids(app.layoutTree() as Node[], /^timeline-name-/);
      if (clips.length) await app.press(`id:${pick(clips)}`);
      if (random() < 0.3) await app.keyboard.press('escape');
    },
    drag: async () => {
      const clips = ids(app.layoutTree() as Node[], /^timeline-clip-/);
      if (!clips.length) return;
      await app.dragAndHold(`id:${pick(clips)}`, { x: (random() - 0.5) * 80, y: 0 });
      await app.drop();
      await app.wait(100);
      await app.keyboard.press('mod+z');
    },
    wheel: async () => {
      const at = pick(ids(app.layoutTree() as Node[], /^(timeline-lanes|preview-below)$/));
      if (at) await app.wheel(`id:${at}`, { x: (random() - 0.5) * 200, y: (random() - 0.5) * 200 });
    },
    undo: async () => {
      await app.keyboard.press(random() < 0.5 ? 'mod+z' : 'mod+shift+z');
    },
  };

  for (const kind of KINDS) {
    const step = one[kind];
    if (!step) throw new Error(`no kind ${kind}`);
    const run = async () => {
      for (let i = 0; i < STEPS; i++) {
        try {
          const t = performance.now();
          await step();
          const took = performance.now() - t;
          if (took > 3000) report.push(`${kind} step ${i} took ${Math.round(took)} ms`);
          if (i % 10 === 0) console.log(`[monkey] ${kind} ${i} ${Math.round(took)}ms`);
        } catch (e) {
          // a target gone between finding it and pressing it: the next step picks again
          if (!/not found|no view|no pressable|hidden/i.test(String(e))) throw e;
        }
      }
      await app.wait(1500);
      return memory();
    };
    const start = memory();
    const warm = await run();
    const first = await run();
    const second = await run();
    const row = (m: ReturnType<typeof memory>) => `heap ${mb(m.jsHeap)} MB, objects ${m.jsObjects}, nodes ${m.nodes}/${m.nodeIds}, rss ${mb(m.rss)} MB`;
    report.push(`[memory] ${kind} start   ${row(start)}`);
    report.push(`[memory] ${kind} warm    ${row(warm)}`);
    report.push(`[memory] ${kind} run 1   ${row(first)}`);
    report.push(`[memory] ${kind} run 2   ${row(second)}`);
    report.push(
      `[memory] ${kind} per ${STEPS} steps: heap ${mb(second.jsHeap - first.jsHeap)} MB, objects ${second.jsObjects - first.jsObjects}, nodes ${second.nodes - first.nodes}, rss ${mb(second.rss - first.rss)} MB`,
    );
  }
  throw new Error(`REPORT\n${report.join('\n')}`);
}, 3600000);
