// The converter checked over the space of the JSON format (engine/space.ts, #1345), not over sample projects.
//
// Differential check (no GPU, no browser): each element under test is written beside copies of itself that each lack
// one of its features, in one composition, and the composition is converted once. A feature whose element converts to
// exactly what its copy without it converts to, with nothing more said in convert.json `missing`, was dropped silently:
// the picture changes in the stage and the TSX does not know. Every such drop is reported by feature and kind, with
// the seed and features of the smallest element it showed on.
//
//   node engine/space-check.ts [--seed 1] [--mode single|pairwise|random] [--n 20] [--stage] [--json] [--keep dir]
//   node engine/space-check.ts --mode all --stage --write-known
//
// --stage paints each drop on the stage to keep only the features it draws. --write-known writes what is known today
// (engine/space-known.json: each feature and kind dropped, and each the stage does not draw either) for
// test/convert-space.test.ts, which fails on a drop not in it and on one in it that no longer happens.
//
// single: each feature alone on each kind (with what it needs). pairwise: every two features of a kind together at
// least once. random: --n random sets of features per kind and context.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import type { Layer } from '../core/types.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { CONTEXTS, TYPES, element, featuresOf, pairwise, presetsFor, random, rng, type Context, type Feature, type Kind } from './space.ts';

const CONVERT = path.join(import.meta.dirname, 'convert.ts');

/** A project the cases live in: the test component, a picture, a nested composition. */
export function spaceProject(dir: string) {
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'space', lang: 'en' }));
  const comp = path.join(dir, 'components/space-dot');
  fs.mkdirSync(comp, { recursive: true });
  fs.writeFileSync(
    path.join(comp, 'schema.json'),
    JSON.stringify({
      properties: {
        tone: { type: 'string', format: 'color', default: '#3366cc' },
        level: { type: 'number', default: 0.5, 'x-m3e-animatable': true },
      },
    }),
  );
  fs.writeFileSync(
    path.join(comp, 'component.js'),
    `export default class extends HTMLElement {
  renderAt(t, p) {
    this.style.cssText = 'display:block;width:100%;height:100%';
    this.innerHTML = '<div style="width:' + Math.round(p.level * 100) + '%;height:100%;border-radius:50%;background:' + p.tone + '"></div>';
  }
}
`,
  );
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const png = new PNG({ width: 64, height: 40 });
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      png.data[i] = x * 4;
      png.data[i + 1] = y * 6;
      png.data[i + 2] = 160;
      png.data[i + 3] = 255;
    }
  fs.writeFileSync(path.join(dir, 'media/picture.png'), PNG.sync.write(png));
  fs.writeFileSync(path.join(dir, 'media/warm.cube'), 'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n');
  const inner = {
    version: 2,
    meta: {
      width: 320,
      height: 180,
      fps: 30,
      duration: 1,
      theme: 'light',
      background: '#eeeeee',
    },
    elements: [
      {
        id: 'box',
        type: 'shape',
        props: { x: 160, y: 90, w: 120, h: 80, fill: '#aa3355' },
        anim: [{ prop: 'rotate', from: 0, to: 90, at: 0, dur: 1 }],
      },
    ],
  };
  fs.writeFileSync(path.join(dir, 'compositions/inner.json'), JSON.stringify(inner));
  fs.mkdirSync(path.join(dir, 'sites/space/html'), { recursive: true });
  const block = (bg: string) => `<div style="height:100px;background:${bg}"></div>`;
  fs.writeFileSync(
    path.join(dir, 'sites/space/html/piece.html'),
    `<div style="width:480px;background:#bb4477"><div>${block('#bb4477')}${block('#44bb77')}${block('#4477bb')}</div></div>`,
  );
}

export type Case = { kind: Kind; ctx: Context; features: Feature[] };
/** A drop: a feature the stage draws that the converted element does not show, and does not report. */
export type Drop = {
  feature: string;
  kind: Kind;
  ctx: Context;
  with: string[];
};

/** The composition (and the one nested in it) holding a batch of cases, each beside its copies without a feature. */
/** The card the card feature puts an element on: it travels, turns, scales, fades and tilts, so every part of a card's
 * motion reaches what is on it (core/depth.ts onCard). */
const cardHost = (): Layer => ({
  id: 'card-host',
  type: 'shape',
  props: { x: 640, y: 360, w: 300, h: 200, fill: '#dddddd' },
  anim: [
    { prop: 'tiltY', from: 0, to: 60, at: 0, dur: 1 },
    { prop: 'x', from: 600, to: 680, at: 0, dur: 1 },
    { prop: 'rotate', from: 0, to: 20, at: 0, dur: 1 },
    { prop: 'scale', from: 1, to: 1.2, at: 0, dur: 1 },
    { prop: 'opacity', from: 1, to: 0.6, at: 0, dur: 1 },
  ],
});

function compositions(name: string, ctx: Context, cases: Case[]) {
  const els: Layer[] = [];
  cases.forEach((c, i) => {
    els.push(element(`e${i}`, c.kind, c.features));
    c.features.forEach((_, j) =>
      els.push(
        element(
          `e${i}-${j}`,
          c.kind,
          c.features.filter((__, k) => k !== j),
        ),
      ),
    );
  });
  if (cases.some((c) => c.features.some((f) => f.field === 'card'))) els.unshift(cardHost());
  const meta = {
    width: 1280,
    height: 720,
    fps: ctx.fps,
    duration: 1,
    theme: ctx.theme,
    background: '#ffffff',
  };
  const doc = (elements: Layer[], extra: object = {}) => ({
    version: 2,
    meta,
    motion: presetsFor(elements),
    elements,
    ...extra,
  });
  if (ctx.holder === 'nested')
    return {
      [name]: doc([
        {
          id: 'holder',
          type: 'composition',
          props: { composition: `${name}-in`, x: 640, y: 360, w: 1280, h: 720 },
        },
      ]),
      [`${name}-in`]: doc(els),
    };
  if (ctx.holder === 'camera')
    return {
      [name]: doc(els, { camera: { props: { x: 660, y: 370, zoom: 1.1 } } }),
    };
  if (ctx.holder === 'depth')
    return {
      [name]: doc(els, {
        camera: { props: { x: 640, y: 360, lens: 1200, z: 0 } },
      }),
    };
  return { [name]: doc(els) };
}

/** Each element's converted subtree by its id (wrappers `<id>@…` included), ids made the same so copies compare. */
function blocks(tsx: string): Map<string, string> {
  const out = new Map<string, string>();
  const norm = (el: TsxEl, id: string): unknown => ({
    tag: el.tag,
    id: el.id.split(id).join('E'),
    attrs: Object.fromEntries(Object.entries(el.attrs).map(([k, v]) => [k, v.split(`"${id}`).join('"E')])),
    children: el.children.map((c) => norm(c, id)),
  });
  const walk = (els: TsxEl[]) => {
    for (const el of els) {
      const m = /^(e\d+(?:-\d+)?)(@|$)/.exec(el.id);
      if (m) {
        const id = m[1]!;
        out.set(id, (out.get(id) ?? '') + JSON.stringify(norm(el, id)));
      } else walk(el.children);
    }
  };
  walk(parseTsx(tsx).root);
  return out;
}

/** JSON with every object's keys in order: two elements that say the same compare equal. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x,
  );

const run = (args: string[]) =>
  new Promise<{ code: number; err: string }>((res) => {
    const p = spawn(process.execPath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => res({ code: code ?? 1, err }));
  });

/** Converts every batch (at most `jobs` at once) and compares each element with its copies. */
export async function check(batches: { ctx: Context; cases: Case[] }[], o: { keep?: string; jobs?: number } = {}) {
  const dir = o.keep ?? fs.mkdtempSync(path.join(os.tmpdir(), 'moga-space-'));
  spaceProject(dir);
  const named = batches.map((b, i) => ({ ...b, name: `b${i}` }));
  for (const b of named)
    for (const [n, d] of Object.entries(compositions(b.name, b.ctx, b.cases)))
      fs.writeFileSync(path.join(dir, 'compositions', `${n}.json`), JSON.stringify(d, null, 1));
  const drops: Drop[] = [];
  const failed: { batch: string; error: string }[] = [];
  let at = 0;
  const work = async () => {
    while (at < named.length) {
      const b = named[at++]!;
      // a folder named compositions: the engine's compiler reads a composition only from one
      const out = path.join(dir, 'out/space', b.name, 'compositions');
      const r = await run([CONVERT, dir, b.name, '--out', out, '--live-components', '--theme', b.ctx.theme]);
      if (r.code) {
        failed.push({
          batch: b.name,
          error: r.err.split('\n').find((l) => /Error/.test(l)) ?? r.err.slice(-400),
        });
        continue;
      }
      const file = path.join(out, `${b.ctx.holder === 'nested' ? `${b.name}-in` : b.name}.tsx`);
      // the output must compile in the engine: an error there is a failure of the conversion, whatever it drew
      const { compileTsx } = await import('../ops/tsx-compile.ts');
      for (const f of fs.readdirSync(out).filter((f) => f.endsWith('.tsx'))) {
        const errs = (await compileTsx(dir, path.relative(dir, path.join(out, f)))).diagnostics.filter((d) => d.severity === 'error');
        for (const d of errs.slice(0, 3)) failed.push({ batch: b.name, error: `${f}:${d.line}:${d.column} ${d.message}` });
      }
      const got = blocks(fs.readFileSync(file, 'utf8'));
      const report = JSON.parse(fs.readFileSync(path.join(out, 'convert.json'), 'utf8')).missing as { id: string; why: string }[];
      const missing = (id: string) =>
        report
          .filter((m) => m.id === id)
          .map((m) => m.why)
          .sort()
          .join(';');
      b.cases.forEach((c, i) => {
        const mine = canon(element('e', c.kind, c.features));
        c.features.forEach((f, j) => {
          // another feature needs this one's value: without it the element is the same
          if (
            canon(
              element(
                'e',
                c.kind,
                c.features.filter((_, k) => k !== j),
              ),
            ) === mine
          )
            return;
          // an element not drawn at all is reported whole (its features with it)
          const whole = /(^|;)\w+ element(;|$)/.test(missing(`e${i}`));
          if (!whole && got.get(`e${i}`) === got.get(`e${i}-${j}`) && missing(`e${i}`) === missing(`e${i}-${j}`))
            drops.push({
              feature: f.name,
              kind: c.kind,
              ctx: b.ctx,
              with: c.features.filter((_, k) => k !== j).map((x) => x.name),
            });
        });
      });
    }
  };
  await Promise.all(Array.from({ length: o.jobs ?? Math.max(1, os.availableParallelism() - 1) }, work));
  if (!o.keep) fs.rmSync(dir, { recursive: true, force: true });
  return {
    drops,
    failed,
    elements: batches.reduce((s, b) => s + b.cases.length, 0),
  };
}

/**
 * Whether the stage draws a drop's feature at all where it was dropped: the element with it and without it, each alone
 * in a composition of the same context, painted by the stage (moga still) at its first, middle and last frames, and
 * what it plays (the sounds core hands the stage's mixer). A feature the stage neither shows nor plays differently is
 * no drop, only a value of the generator that shows nothing there (inert).
 */
export async function onStage(drops: Drop[], o: { keep?: string } = {}) {
  const dir = o.keep ? path.join(o.keep, 'stage') : fs.mkdtempSync(path.join(os.tmpdir(), 'moga-space-stage-'));
  fs.rmSync(dir, { recursive: true, force: true });
  spaceProject(dir);
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(dir);
  const shown: Drop[] = [],
    inert: Drop[] = [];
  try {
    for (const [k, d] of drops.entries()) {
      const feats = d.with.map((n) => featuresOf(d.kind).find((f) => f.name === n)!);
      const it = featuresOf(d.kind).find((f) => f.name === d.feature)!;
      const pngs: Buffer[][] = [];
      const heard: string[] = [];
      for (const [side, fs_] of [
        ['a', [...feats, it]],
        ['b', feats],
      ] as [string, Feature[]][]) {
        const one: Case = {
          kind: d.kind,
          ctx: {
            ...d.ctx,
            holder: d.ctx.holder === 'nested' ? 'top' : d.ctx.holder,
          },
          features: fs_,
        };
        const comps = compositions(`s${k}${side}`, one.ctx, []);
        const doc = Object.values(comps)[0] as {
          elements: Layer[];
          motion: object;
        };
        doc.elements = [element('e0', d.kind, fs_)];
        if (fs_.some((f) => f.field === 'card')) doc.elements.unshift(cardHost());
        doc.motion = presetsFor(doc.elements);
        fs.writeFileSync(path.join(dir, 'compositions', `s${k}${side}.json`), JSON.stringify(doc));
        const last = Math.round(d.ctx.fps) - 1;
        const files = await ctx.renderer.stills({ composition: `s${k}${side}` } as never, [0, Math.round(last / 2), last], {
          theme: d.ctx.theme,
          outDir: path.join(dir, 'out', `s${k}${side}`),
        });
        pngs.push(files.map((f) => fs.readFileSync(f.file)));
        // what it plays: the sounds core hands the stage's mixer (meta.sounds), which stills cannot hear
        heard.push(JSON.stringify(ctx.project.compiled({ composition: `s${k}${side}` }).meta.sounds ?? []));
      }
      // the same picture when no pixel differs by more than anti-aliasing (any channel by 12/255, as engine/compare.ts
      // counts): Chromium's edges can come out a level or two apart between two paints of one picture
      const alike = (x: Buffer, y: Buffer) => {
        if (x.equals(y)) return true;
        const [a, b] = [PNG.sync.read(x).data, PNG.sync.read(y).data];
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if ((i & 3) !== 3 && Math.abs(a[i]! - b[i]!) >= 12) return false;
        return true;
      };
      const same = heard[0] === heard[1] && pngs[0]!.every((b, i) => alike(b, pngs[1]![i]!));
      (same ? inert : shown).push(d);
    }
  } finally {
    await ctx.renderer.close();
    if (!o.keep) fs.rmSync(dir, { recursive: true, force: true });
  }
  return { shown, inert };
}

/**
 * The second oracle: each feature alone on each kind, drawn by the stage and by the engine from the converted TSX, at
 * the first, middle and last frames. A case passes when the share of pixels that differ by more than anti-aliasing
 * (any channel by 12/255, as engine/compare.ts counts) stays under `tolerance` on every frame. Kinds drawn by a page
 * (code, html, component) need the outside renderer and are left out unless `outside` names it.
 */
export async function pixels(
  o: {
    keep?: string;
    tolerance?: number;
    outside?: string;
    kinds?: Kind[];
    only?: string;
  } = {},
) {
  const dir = o.keep ? path.join(o.keep, 'pixels') : fs.mkdtempSync(path.join(os.tmpdir(), 'moga-space-pixels-'));
  fs.rmSync(dir, { recursive: true, force: true });
  spaceProject(dir);
  const bin = path.join(import.meta.dirname, 'target/release/moga-gpu');
  if (!fs.existsSync(bin)) throw new Error('build the engine first: cargo build --release --manifest-path engine/Cargo.toml');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(dir);
  const pages: Kind[] = ['code', 'html', 'component', 'audio'];
  const kinds = o.kinds ?? TYPES.filter((k) => o.outside || !pages.includes(k));
  const ctxt: Context = { fps: 30, theme: 'light', holder: 'top' };
  const rows: { kind: Kind; feature: string; off: number[]; why?: string }[] = [];
  const read = (f: string) => PNG.sync.read(fs.readFileSync(f));
  try {
    for (const kind of kinds)
      for (const f of [{ name: '(none)' } as Feature, ...featuresOf(kind)]) {
        if (o.only && !f.name.startsWith(o.only)) continue;
        const name = `px-${rows.length}`;
        const features = f.name === '(none)' ? [] : [f];
        const doc = Object.values(compositions(name, ctxt, []))[0] as {
          elements: Layer[];
          motion: object;
        };
        doc.elements = [element('e0', kind, features)];
        if (f.field === 'card') doc.elements.unshift(cardHost());
        doc.motion = presetsFor(doc.elements);
        fs.writeFileSync(path.join(dir, 'compositions', `${name}.json`), JSON.stringify(doc));
        const ns = [0, 15, 29];
        const conv = path.join(dir, 'out/conv', name);
        const c = await run([CONVERT, dir, name, '--out', conv, '--live-components']);
        if (c.code) {
          rows.push({
            kind,
            feature: f.name,
            off: [1],
            why: `convert: ${c.err.split('\n').find((l) => /Error/.test(l))}`,
          });
          continue;
        }
        const gpu = path.join(dir, 'out/gpu', name);
        // lavapipe now and then dies on a busy machine with no word: once more before it counts
        const draw = () =>
          new Promise<{ code: number; err: string }>((res) => {
            const p = spawn(
              bin,
              ['--source', path.join(conv, `${name}.tsx`), '--from', '0', '--to', '29', '--out', gpu, ...(o.outside ? ['--outside', o.outside] : [])],
              { stdio: ['ignore', 'pipe', 'pipe'] },
            );
            let err = '';
            p.stderr.on('data', (d) => (err += d));
            // a source the engine refuses: its diagnostics come on stdout, as JSON
            p.stdout.on('data', (d) => (err += d));
            p.on('close', (code, signal) => res({ code: code ?? 1, err: err || String(signal ?? '') }));
          });
        let g = await draw();
        if (g.code) g = await draw();
        if (g.code) {
          rows.push({
            kind,
            feature: f.name,
            off: [1],
            why: `engine: ${/"message": "([^"]*)"/.exec(g.err)?.[1] ?? g.err.trim().split('\n').at(-1)}`,
          });
          continue;
        }
        const stills = await ctx.renderer.stills({ composition: name } as never, ns, { theme: 'light', outDir: path.join(dir, 'out/stage', name) });
        const off = stills.map((s, i) => {
          const a = read(s.file),
            b = read(path.join(gpu, `${String(ns[i]).padStart(5, '0')}.png`));
          let n = 0;
          for (let k = 0; k < a.data.length; k += 4)
            if (Math.max(Math.abs(a.data[k]! - b.data[k]!), Math.abs(a.data[k + 1]! - b.data[k + 1]!), Math.abs(a.data[k + 2]! - b.data[k + 2]!)) >= 12) n++;
          return +(n / (a.data.length / 4)).toFixed(5);
        });
        rows.push({ kind, feature: f.name, off });
      }
  } finally {
    await ctx.renderer.close();
    if (!o.keep) fs.rmSync(dir, { recursive: true, force: true });
  }
  const tol = o.tolerance ?? 0.005;
  return {
    rows,
    failing: rows.filter((r) => r.why || r.off.some((x) => x > tol)),
    tolerance: tol,
  };
}

/** Drops grouped by feature (its prop and way of moving) and kind: what to fix, one dimension at a time. */
export function byFeature(drops: Drop[]) {
  const out = new Map<string, { feature: string; kinds: Set<string>; seen: number; smallest: Drop }>();
  for (const d of drops) {
    const k = d.feature.replace(/~.*/, '');
    const e = out.get(k) ?? {
      feature: k,
      kinds: new Set(),
      seen: 0,
      smallest: d,
    };
    e.kinds.add(d.kind);
    e.seen++;
    if (d.with.length < e.smallest.with.length) e.smallest = d;
    out.set(k, e);
  }
  return [...out.values()].sort((a, b) => b.seen - a.seen);
}

/** Where the known drops are kept (see the top of this file). */
export const KNOWN = path.join(import.meta.dirname, 'space-known.json');
/** A drop as the known list names it: its prop or field (however it moves) on a kind. */
export const knownKey = (d: { feature: string; kind: string }) => `${d.feature.replace(/~.*/, '')} on ${d.kind}`;

/** The batches each mode checks: single features, pairwise sets, or random ones; across the contexts. */
export function batchesFor(mode: string, seed: number, n = 10): { ctx: Context; cases: Case[] }[] {
  if (mode === 'all') return [...batchesFor('single', seed), ...batchesFor('pairwise', seed)];
  const r = rng(seed);
  const ctxs: Context[] = [];
  for (const holder of CONTEXTS.holder)
    ctxs.push({
      fps: r.pick(CONTEXTS.fps),
      theme: r.pick(CONTEXTS.theme),
      holder,
    });
  const out: { ctx: Context; cases: Case[] }[] = [];
  for (const kind of TYPES) {
    if (mode === 'single') {
      const ctx = ctxs[0]!;
      // a feature alone, beside a copy without it
      out.push({
        ctx,
        cases: featuresOf(kind).map((f) => ({ kind, ctx, features: [f] })),
      });
      continue;
    }
    for (const [i, ctx] of ctxs.entries()) {
      const sets = mode === 'pairwise' ? pairwise(kind, seed + i) : random(kind, seed + i, n);
      for (let k = 0; k < sets.length; k += 40)
        out.push({
          ctx,
          cases: sets.slice(k, k + 40).map((features) => ({ kind, ctx, features })),
        });
    }
  }
  return out;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      pixels: { type: 'boolean' },
      only: { type: 'string' },
      kind: { type: 'string' },
      outside: { type: 'string' },
      'write-known': { type: 'boolean' },
      stage: { type: 'boolean' },
      seed: { type: 'string', default: '1' },
      mode: { type: 'string', default: 'single' },
      n: { type: 'string', default: '10' },
      json: { type: 'boolean' },
      keep: { type: 'string' },
    },
  });
  const t = Date.now();
  if (values.pixels) {
    const p = await pixels({
      keep: values.keep && path.resolve(values.keep),
      outside: values.outside,
      only: values.only,
      kinds: values.kind ? (values.kind.split(',') as Kind[]) : undefined,
    });
    if (values.json) console.log(JSON.stringify(p, null, 2));
    else {
      console.log(`${p.rows.length} cases, ${p.failing.length} over ${p.tolerance * 100}% of pixels off, ${((Date.now() - t) / 1000).toFixed(1)} s`);
      for (const r of p.failing)
        console.log(`  ${r.kind.padEnd(12)} ${r.feature.padEnd(22)} ${r.why ?? r.off.map((x) => (x * 100).toFixed(2) + '%').join(' ')}`);
    }
    process.exit(p.failing.length ? 1 : 0);
  }
  const r = await check(batchesFor(values.mode!, Number(values.seed), Number(values.n)), { keep: values.keep && path.resolve(values.keep) });
  let drops = r.drops,
    inert: Drop[] = [];
  if (values.stage) {
    // per prop (however it moves) and kind, the three with the fewest other features, checked on the stage: shown when
    // any of them shows (one of them alone can hide it: a clip box elsewhere, no opacity)
    const by = new Map<string, Drop[]>();
    for (const d of drops) by.set(knownKey(d), [...(by.get(knownKey(d)) ?? []), d]);
    const picked = [...by.values()].flatMap((ds) => ds.sort((a, b) => a.with.length - b.with.length).slice(0, 3));
    const s = await onStage(picked, { keep: values.keep && path.resolve(values.keep) });
    const real = new Set(s.shown.map(knownKey));
    inert = s.inert.filter((d) => !real.has(knownKey(d)));
    drops = drops.filter((d) => real.has(knownKey(d)));
  }
  const grouped = byFeature(drops);
  if (values['write-known']) {
    if (!values.stage) throw new Error('--write-known needs --stage: only the stage says which drops are real');
    const keys = (ds: Drop[]) => [...new Set(ds.map(knownKey))].sort();
    fs.writeFileSync(
      KNOWN,
      JSON.stringify(
        {
          seed: Number(values.seed),
          mode: values.mode,
          dropped: keys(drops),
          inert: keys(inert),
        },
        null,
        2,
      ) + '\n',
    );
  }
  if (values.json)
    console.log(
      JSON.stringify(
        {
          ...r,
          drops,
          inert,
          grouped: grouped.map((g) => ({ ...g, kinds: [...g.kinds] })),
        },
        null,
        2,
      ),
    );
  else {
    console.log(`${r.elements} elements, mode ${values.mode}, seed ${values.seed}, ${((Date.now() - t) / 1000).toFixed(1)} s`);
    for (const f of r.failed) console.log(`conversion failed: ${f.batch}: ${f.error}`);
    console.log(`${grouped.length} features dropped silently:`);
    if (values.stage)
      console.log(
        `${inert.length} drop candidates the stage does not draw either (generator values that show nothing there): ${inert.map((d) => `${d.feature}@${d.kind}`).join(', ')}`,
      );
    for (const g of grouped)
      console.log(
        `  ${g.feature.padEnd(16)} ${String(g.seen).padStart(4)}×  on ${[...g.kinds].join(', ')}  e.g. with [${g.smallest.with.join(', ')}] (${g.smallest.ctx.holder}, ${g.smallest.ctx.fps} fps)`,
      );
  }
  process.exitCode = drops.length || r.failed.length ? 1 : 0;
}
