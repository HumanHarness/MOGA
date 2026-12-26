// The converter's monkey walks (issue #1360, docs/decisions/tsx-format.md#versions): random edits of a JSON film
// (test/monkey/fixture.ts, the values in test/monkey/domain.ts), and after each one the film converted to TSX
// (engine/convert.ts) and held to the converter's invariants. The space check (test/convert-space.test.ts) draws
// documents from the format's dimensions; a walk reaches the documents editing made, which nobody thinks to draw:
// elements copied, grouped, timed and keyed in turn. MOGA itself edits JSON no more, so the walk changes the document.
//
// After every step:
// - the conversion runs to its end, and every file it writes compiles in the engine (ops/tsx-compile.ts);
// - every element of the film is either in what it wrote or reported in convert.json's missing, by id;
// - the same project files give the same bytes (so undo and redo give back the conversion of what they restore).
// The first step that breaks one is the shortest walk that fails: its trail is printed. Longer walks by hand:
// CONVERT_MONKEY_STEPS=200 CONVERT_MONKEY_SEEDS=4,5 node --test test/convert-monkey.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compileTsx } from '../ops/tsx-compile.ts';
import { Project } from '../ops/project.ts';
import type { Doc, Layer } from '../core/types.ts';
import { seedComponent } from './helpers.ts';
import { propsOf, propType } from '../core/props.ts';
import { DOMAIN } from './monkey/domain.ts';
import { ASSETS, CHIPS, child, DOT, film, other, PAINTS, PIECES, SCHEMAS, SITES } from './monkey/fixture.ts';
import { pick, random, type Rand } from './monkey/random.ts';

const ROOT = 'film';

const STEPS = Number(process.env.CONVERT_MONKEY_STEPS ?? 30);
const SEEDS = (process.env.CONVERT_MONKEY_SEEDS ?? '3').split(',').map(Number);
const CONVERT = path.join(import.meta.dirname, '../engine/convert.ts');

/** A JSON project holding the fixture. */
function jsonFilm() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-'));
  const put = (f: string, data: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof data === 'string' ? data : JSON.stringify(data));
  };
  put('moga.json', { name: 'monkey' });
  for (const f of ['clip.mp4', 'clip2.mp4', 'pic.png', 'pic2.png']) put(`media/${f}`, f);
  put('media/lib/paint.js', PAINTS[0]!);
  PIECES.forEach((p, k) => put(`sites/demo/html/${k ? `piece${k + 1}` : 'piece'}.html`, p));
  put('sites/demo/img/dot.png', 'pic2.png');
  for (const [name, site] of Object.entries(SITES)) put(`sites/${name}/site.json`, site);
  seedComponent(dir, { tag: 'mk-chip', code: CHIPS[0], schema: SCHEMAS[0] });
  seedComponent(dir, { tag: 'mk-dot', code: DOT, schema: SCHEMAS[1] });
  for (const [name, versions] of Object.entries(ASSETS)) put(`assets/${name}.json`, versions[0]);
  put('compositions/child.json', child);
  put('compositions/other.json', other);
  put(`compositions/${ROOT}.json`, film);
  return { dir, put };
}

/** One random edit of the document, in place: what it did, or null when the element it picked cannot take it. */
function edit(r: Rand, doc: Doc, n: number): string | null {
  const lists: Layer[][] = [];
  const walk = (els: Layer[]) => {
    lists.push(els);
    for (const e of els) if (e.elements) walk(e.elements);
  };
  walk(doc.elements!);
  const list = pick(r, lists);
  if (!list.length) return null;
  const at = Math.floor(r() * list.length);
  const el = list[at]!;
  const values = Object.entries(DOMAIN).filter(
    (d): d is [string, readonly unknown[]] => Array.isArray(d[1]) && propsOf(propType(el.type, !!el.elements)).includes(d[0]),
  );
  const kind = pick(r, ['prop', 'prop', 'prop', 'key', 'key', 'time', 'order', 'copy', 'group', 'delete', 'use', 'ground'] as const);
  const props = (el.props ??= {}) as Record<string, unknown>;
  if (kind === 'prop' || kind === 'key') {
    if (!values.length) return null;
    const [prop, xs] = pick(r, values);
    if (kind === 'prop') {
      props[prop] = pick(r, xs);
      return `${el.id} ${prop} = ${JSON.stringify(props[prop])}`;
    }
    const numbers = xs.filter((v) => typeof v === 'number');
    if (numbers.length < 2) return null;
    const stop = {
      prop,
      at: pick(r, [0, 0.25, 0.5]),
      from: pick(r, numbers),
      to: pick(r, numbers),
      dur: pick(r, [0.5, 1]),
      ease: pick(r, ['linear', 'out(3)']),
    };
    el.anim = [...(el.anim ?? []).filter((s) => s.prop !== prop), stop] as Layer['anim'];
    return `${el.id} keys ${JSON.stringify(stop)}`;
  }
  if (kind === 'time') {
    // a sequence's parts are timed by their length
    if (el.dur !== undefined) el.dur = pick(r, [0.5, 0.75, 1]);
    else {
      el.start = pick(r, [0, 0.5, 1]);
      el.end = pick(r, [2, 2.5, 3]);
    }
    return `${el.id} timed ${el.start}-${el.end} ${el.dur ?? ''}`;
  }
  if (kind === 'order') {
    list.splice(at, 1);
    list.splice(Math.floor(r() * (list.length + 1)), 0, el);
    return `${el.id} moved to ${list.indexOf(el)}`;
  }
  if (kind === 'use') {
    if (!el.use) return null;
    el.use = pick(
      r,
      Object.keys(ASSETS).filter((a) => ASSETS[a]![0]!.type === el.type),
    );
    return `${el.id} uses ${el.use}`;
  }
  if (kind === 'ground') {
    doc.meta!.background = pick(r, ['#ffffff', 'transparent', '{brand.a}']);
    return `ground ${doc.meta!.background}`;
  }
  // what a sequence's caption is attached to stays where it is
  if (el.dur !== undefined || list.some((e) => e.attach)) return null;
  if (kind === 'copy') {
    const copy = JSON.parse(JSON.stringify(el), (k, v: unknown) => (k === 'id' ? `${v as string}-${n}` : v)) as Layer;
    if (JSON.stringify(copy).includes('"attach"')) return null;
    list.splice(at + 1, 0, copy);
    return `${copy.id} copied from ${el.id}`;
  }
  if (kind === 'group') {
    const { start, end, ...rest } = el;
    list[at] = { id: `group-${n}`, type: 'composition', ...(start !== undefined && { start }), ...(end !== undefined && { end }), elements: [rest] };
    return `group-${n} around ${el.id}`;
  }
  if (list.length < 3) return null;
  list.splice(at, 1);
  return `${el.id} deleted`;
}

/** The film converted into a fresh compositions/ folder of `dir` (the engine's compiler reads a composition only from
 * one): its files' text by name, and the ids it reported missing. */
function converted(project: string, dir: string) {
  const out = path.join(dir, 'compositions');
  fs.rmSync(out, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [CONVERT, project, ROOT, '--out', out], { encoding: 'utf8' });
  if (r.status !== 0) return { error: (r.stderr || r.stdout).trim().split('\n').slice(-4).join('\n') };
  const files = Object.fromEntries(
    (fs.readdirSync(out, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .sort()
      .map((f) => [f.split(path.sep).join('/'), fs.readFileSync(path.join(out, f), 'utf8')]),
  );
  const missing = (JSON.parse(fs.readFileSync(path.join(out, 'convert.json'), 'utf8')) as { missing: { id: string }[] }).missing.map((m) => m.id);
  return { files, missing };
}

for (const seed of SEEDS)
  test(`convert monkey ${seed}: after each of ${STEPS} random edits the film converts, compiles, keeps every element and is the same for the same files`, async () => {
    const p = jsonFilm();
    const doc = structuredClone(film);
    // a step in six takes the last one back, as an undo does
    const undo: string[] = [];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-monkey-'));
    const trail: string[] = [];
    const seen = new Map<string, string>();
    try {
      const r = random(seed);
      for (let i = 0; i <= STEPS; i++) {
        if (i === 0) trail.push('the project as made');
        else if (undo.length && r() < 1 / 6) {
          const last = JSON.parse(undo.pop()!) as Doc;
          doc.meta = last.meta;
          doc.elements = last.elements;
          trail.push('the last edit taken back');
        } else {
          const before = JSON.stringify(doc);
          let did: string | null = null;
          while (!did) did = edit(r, doc, i);
          undo.push(before);
          trail.push(did);
        }
        p.put(`compositions/${ROOT}.json`, doc);
        const at = () => {
          // the project and what it converted to, kept by hand: CONVERT_MONKEY_OUT=/tmp/walk
          if (process.env.CONVERT_MONKEY_OUT) fs.cpSync(p.dir, process.env.CONVERT_MONKEY_OUT, { recursive: true });
          return `${trail.at(-1)}\nthe walk:\n  ${trail.join('\n  ')}`;
        };
        const c = converted(p.dir, dir);
        assert.ok(!('error' in c), `the converter failed after ${at()}\n${'error' in c ? c.error : ''}`);
        if ('error' in c) return;
        for (const f of Object.keys(c.files)) {
          const errors = (await compileTsx(dir, `compositions/${f}`)).diagnostics.filter((d) => d.severity === 'error');
          assert.deepEqual(
            errors.map((e) => e.message),
            [],
            `${f} does not compile after ${at()}`,
          );
        }
        // every element of the film's scenes, by id: written (as itself or as the groups named after it) or reported
        const text = Object.values(c.files).join('\n');
        const ids = new Set([...text.matchAll(/\bid=\{?"([^"]+)"/g)].map((m) => m[1]!.split('@')[0]!));
        const compiled = new Project(p.dir).compiled({ composition: ROOT });
        const lost = compiled.groups
          .flatMap((g) => g.layers.map((l) => l.id))
          .filter((id) => !ids.has(id) && !c.missing.includes(id))
          .sort();
        assert.deepEqual(lost, [], `elements neither written nor reported after ${at()}`);
        const files = JSON.stringify(doc);
        const bytes = JSON.stringify(c.files);
        const before = seen.get(files);
        if (before !== undefined) assert.equal(bytes, before, `the same files converted otherwise after ${at()}`);
        seen.set(files, bytes);
      }
    } finally {
      fs.rmSync(p.dir, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
