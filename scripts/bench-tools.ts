// How long MOGA itself takes to answer each tool an agent calls, after the model has called it: the backend's share of
// a turn, apart from the model's latency and speed. Each case calls the operation through registry.run, as `moga mcp`
// does, on a fresh copy of a real project, a few times over, and reports the median and the slowest.
//   node scripts/bench-tools.ts                 every case, writes out/bench/tools.json
//   node scripts/bench-tools.ts --runs 9        more runs per case (default 7)
//   node scripts/bench-tools.ts --only lint     the cases whose name contains "lint"
//   node scripts/bench-tools.ts --no-browser    leave out the cases that start Chromium (still, lint with render)
//   node scripts/bench-tools.ts --compare out/bench/tools-before.json   print the change against an earlier report
// The projects: the Tobs teaser (examples/tobs, 4 short parts) and the sample's promo (examples/sample moga-promo:
// 94 s at 60 fps nesting 20 compositions), the largest real composition MOGA ships.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const RUNS = Number(arg('--runs') ?? 7);
const ONLY = arg('--only');
const BROWSER = !process.argv.includes('--no-browser');
const BEFORE = arg('--compare');

/** `edit` first changes the composition (not timed), so the call meets a document it has not seen: what an agent
 * gets right after each edit, when nothing kept from the last call still holds. */
type Case = { name: string; tool: string; input: (i: number) => Record<string, unknown>; browser?: boolean; edit?: boolean };
type Project = { key: string; src: string; composition: string; cases: (c: Context) => Case[] };

/** The first element of a composition that is not a nested one, with the part it is in. */
function firstElement(ctx: Context, composition: string): { scene: string; layer: string; t: number } {
  const doc = ctx.project.get('compositions', composition) as any;
  for (const s of doc.scenes ?? []) for (const l of s.layers ?? []) if (l.type !== 'composition') return { scene: s.id, layer: l.id, t: (s.start + s.end) / 2 };
  const s = doc.scenes[0];
  return { scene: s.id, layer: s.layers[0].id, t: (s.start + s.end) / 2 };
}

function cases(ctx: Context, composition: string): Case[] {
  const { scene, layer, t } = firstElement(ctx, composition);
  edits.set(ctx, (i) => registry.run('set_props', { composition, scene, layer, props: { opacity: i % 2 ? 0.97 : 0.99 } }, ctx));
  const c = { composition };
  return [
    { name: 'get_composition', tool: 'get_composition', input: () => ({ name: composition }) },
    { name: 'get_composition layer', tool: 'get_composition', input: () => ({ name: composition, layer }) },
    { name: 'layers_at', tool: 'layers_at', input: () => ({ ...c, t }) },
    { name: 'timeline', tool: 'timeline', input: () => c },
    { name: 'motion', tool: 'motion', input: () => c },
    { name: 'trail', tool: 'trail', input: () => c },
    { name: 'list_assets', tool: 'list_assets', input: () => ({}) },
    { name: 'list_motion', tool: 'list_motion', input: () => ({}) },
    { name: 'list_tokens color', tool: 'list_tokens', input: () => ({ type: 'color' }) },
    { name: 'browse', tool: 'browse', input: () => ({}) },
    { name: 'browse q', tool: 'browse', input: () => ({ q: 'title', deep: true }) },
    { name: 'lookup composition', tool: 'lookup', input: () => ({ ref: `composition:${composition}` }) },
    { name: 'lookup rule', tool: 'lookup', input: () => ({ ref: 'rule:layout/collision' }) },
    { name: 'list_notes', tool: 'list_notes', input: () => c },
    { name: 'lint static', tool: 'lint', input: () => ({ ...c, render: false }) },
    { name: 'lint', tool: 'lint', input: () => c, browser: true },
    { name: 'still 1 frame', tool: 'still', input: (i) => ({ ...c, t: [t + (i % 2) / 30] }), browser: true },
    // the same reads right after an edit
    { name: 'edit → get_composition', tool: 'get_composition', input: () => ({ name: composition }), edit: true },
    { name: 'edit → layers_at', tool: 'layers_at', input: () => ({ ...c, t }), edit: true },
    { name: 'edit → motion', tool: 'motion', input: () => c, edit: true },
    { name: 'edit → lint static', tool: 'lint', input: () => ({ ...c, render: false }), edit: true },
    { name: 'edit → lint', tool: 'lint', input: () => c, browser: true, edit: true },
    { name: 'edit → still', tool: 'still', input: () => ({ ...c, t: [t] }), browser: true, edit: true },
    { name: 'set_props', tool: 'set_props', input: (i) => ({ ...c, scene, layer, props: { opacity: i % 2 ? 0.98 : 1 } }) },
    { name: 'set_motion', tool: 'set_motion', input: (i) => ({ ...c, scene, layer, motion: [{ use: 'rise', at: i % 2 ? 0.2 : 0.3 }] }) },
    {
      name: 'patch_composition',
      tool: 'patch_composition',
      input: (i) => ({ name: composition, patch: [{ op: 'replace', path: '/meta/title', value: `bench ${i}` }] }),
    },
    { name: 'pending_changes', tool: 'pending_changes', input: () => ({}) },
  ];
}

const PROJECTS: Project[] = [
  { key: 'tobs', src: 'examples/tobs', composition: 'teaser', cases: (ctx) => cases(ctx, 'teaser') },
  { key: 'sample', src: 'examples/sample', composition: 'moga-promo', cases: (ctx) => cases(ctx, 'moga-promo') },
];

const edits = new Map<Context, (i: number) => Promise<unknown>>();
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const round = (x: number) => Math.round(x * 10) / 10;

type Row = { project: string; case: string; tool: string; first: number; median: number; max: number; error?: string };
const rows: Row[] = [];

for (const p of PROJECTS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-bench-tools-${p.key}-`));
  fs.cpSync(path.join(REPO, p.src), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const ctx = createContext(dir);
  for (const k of p.cases(ctx)) {
    if (ONLY && !k.name.includes(ONLY)) continue;
    if (k.browser && !BROWSER) continue;
    const ms: number[] = [];
    let error: string | undefined;
    // run 0 is the first call in this process (cold caches); the median is over the rest
    for (let i = 0; i <= RUNS; i++) {
      if (k.edit) await edits.get(ctx)!(i);
      const t0 = performance.now();
      try {
        await registry.run(k.tool, k.input(i), ctx);
      } catch (e) {
        error = String((e as Error).message ?? e).slice(0, 200);
        break;
      }
      ms.push(performance.now() - t0);
    }
    const warm = ms.slice(1);
    const row: Row = {
      project: p.key,
      case: k.name,
      tool: k.tool,
      first: round(ms[0] ?? NaN),
      median: round(warm.length ? median(warm) : NaN),
      max: round(warm.length ? Math.max(...warm) : NaN),
      ...(error ? { error } : {}),
    };
    rows.push(row);
    console.log(
      `${p.key.padEnd(7)} ${k.name.padEnd(24)} first ${String(row.first).padStart(8)} ms   median ${String(row.median).padStart(8)} ms   max ${String(row.max).padStart(8)} ms${error ? '   ERROR ' + error : ''}`,
    );
  }
  await ctx.renderer.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
}

const out = path.join(REPO, 'out/bench');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(
  path.join(out, 'tools.json'),
  JSON.stringify({ at: new Date().toISOString(), runs: RUNS, node: process.version, cpus: os.cpus().length, rows }, null, 2) + '\n',
);

if (BEFORE) {
  const before: Row[] = JSON.parse(fs.readFileSync(BEFORE, 'utf8')).rows;
  console.log('\nmedian ms, before → after');
  for (const r of rows) {
    const b = before.find((x) => x.project === r.project && x.case === r.case);
    if (!b) continue;
    const pct = Math.round(((r.median - b.median) / b.median) * 100);
    console.log(`${r.project.padEnd(7)} ${r.case.padEnd(24)} ${String(b.median).padStart(8)} → ${String(r.median).padStart(8)}  ${pct > 0 ? '+' : ''}${pct}%`);
  }
}
process.exit(0);
