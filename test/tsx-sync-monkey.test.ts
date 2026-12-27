// Live sync of compositions in TSX under random edits (docs/decisions/tsx-format.md#recommend): every TSX file of the
// engine's format in the repository, synced between several copies while each changes it at random and at once:
// attributes set, elements added (several copies under one id, under one parent or another), elements removed (by
// another copy too) and made again under their id, reordered, comments, imports and strings at the top of the file
// (`'use client';`) added and taken away, the whole file written in another layout (as an agent or a person does), the file left not
// parsing for a while and edited meanwhile, then fixed; sockets dropping, and with every third seed three in ten of a copy's writes going unreported (UNHEARD=0.3).
// At the end every copy has the same bytes,
// each file in its canonical layout, nothing held back, every element added and kept is there, and the last value its
// copy gave it is too. Seeded, so a failing seed replays (SEED=7 runs that one alone): SEEDS=60 COPIES=4 STEPS=60 DROPS=1 for a longer run; FILES=3
// files per seed, taken in turn so the default seeds cover every file. formal/tsx/Tsx.tla checks the same for every
// order in a small model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync } from '../ops/live-sync.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { freeId, printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { memoryRoom, project, rng, settle, snapshot, tick, virtualClock, wait } from './live-room.ts';

virtualClock();

const REPO = path.resolve(import.meta.dirname, '..');
function engineTsx(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.tsx')) out.push(p);
    }
  };
  walk(path.join(REPO, 'engine/fixture'));
  walk(path.join(REPO, 'engine/library'));
  return out.sort();
}

const ALL = engineTsx();
const PER = Number(process.env.FILES ?? 3);
const SEEDS = Number(process.env.SEEDS ?? Math.ceil(ALL.length / PER));
const COPIES = Number(process.env.COPIES ?? 3);
const STEPS = Number(process.env.STEPS ?? 30);

const USE = "'use client';";
let headed = 0;

const els = (t: TsxTree): TsxEl[] => {
  const out: TsxEl[] = [];
  const walk = (e: TsxEl) => {
    out.push(e);
    e.children.forEach(walk);
  };
  t.root.forEach(walk);
  return out;
};
/** The file in another layout, as another editor or an agent writes it: tags indented otherwise, blank lines. */
function relayout(text: string, r: () => number): string {
  const deep = r() < 0.5;
  return text
    .split('\n')
    .map((l) => {
      const m = /^(\s*)(<.*)$/.exec(l);
      if (!m) return l;
      return (deep ? m[1]! + m[1]! : m[1]!.slice(0, m[1]!.length >> 1)) + m[2]! + (r() < 0.2 ? '\n' : '');
    })
    .join('\n');
}

for (let seed = 1; seed <= SEEDS; seed++) {
  if (process.env.SEED && Number(process.env.SEED) !== seed) continue;
  const files = Array.from({ length: PER }, (_, i) => ALL[((seed - 1) * PER + i) % ALL.length]!);
  const names = files.map((f, i) => `compositions/${i}-${path.basename(f)}`);
  test(`seed ${seed} (${files.map((f) => path.relative(REPO, f)).join(', ')}): copies end the same and canonical, nothing added and kept is lost`, async () => {
    const r = rng(seed);
    const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
    const drops = !!process.env.DROPS || seed % 4 === 0;
    // a watcher that loses events, as a Mac's does in a burst: the write still goes, by its file's stamp (ops/live-stamps.ts)
    const unheard = process.env.UNHEARD ? Number(process.env.UNHEARD) : seed % 3 === 0 ? 0.3 : 0;
    const loud = rng(seed + 1000);
    const room = memoryRoom();
    const start: Record<string, unknown> = { 'moga.json': { name: 'P' } };
    names.forEach((n, i) => (start[n] = fs.readFileSync(files[i]!, 'utf8')));
    const copies: LiveSync[] = [];
    for (let i = 0; i < COPIES; i++) {
      const c = new LiveSync(project(i === 0 ? start : { 'moga.json': { name: 'empty' } }), 'room-tsx', {
        token: () => 'good',
        connect: () => room.connect('good'),
        gather: 0,
      });
      c.start();
      await settle();
      copies.push(c);
    }
    /** element marker (attr k) -> the copy that added it and keeps it, and the last value (attr v) it gave it */
    const kept = new Map<string, { copy: number; v: string }>();
    /** per copy and file: the tree the person is typing into while the file does not parse */
    const typing = new Map<string, TsxTree>();
    let n = 0;
    const put = (k: number, f: string, text: string) => {
      const p = path.join(copies[k]!.dir, f);
      fs.writeFileSync(p, text);
      if (loud() >= unheard) copies[k]!.noteWrite(p);
    };
    for (let step = 0; step < STEPS; step++) {
      if (drops && r() < 0.05) room.drop();
      const k = Math.floor(r() * COPIES);
      const c = copies[k]!;
      const f = pick(names);
      const key = `${k} ${f}`;
      const p = path.join(c.dir, f);
      if (!fs.existsSync(p)) continue;
      const broken = typing.get(key);
      let t: TsxTree;
      try {
        t = broken ?? parseTsx(fs.readFileSync(p, 'utf8'));
      } catch {
        continue; // written by sync mid-way through another edit: the next step reads it
      }
      const all = els(t);
      const op = r();
      let layout: 'canon' | 'other' = 'canon';
      if (op < 0.2) {
        const e = pick(all);
        e.attrs[pick(['x', 'y', 'opacity', 'note'])] = `{${Math.floor(r() * 100)}}`;
      } else if (op < 0.4) {
        // an element added, often under the id every agent picks first, under the root or another element
        // (not under an element another copy added, which that copy may remove with what is in it: a removal wins)
        const parent = r() < 0.6 ? t.root[0]! : pick(all.filter((e) => !e.attrs.k));
        const mark = `n${seed}_${++n}`;
        // as an agent names it: `title`, or the next free one where this file has a title already
        const id = r() < 0.6 ? freeId('title', new Set(all.map((e) => e.id))) : mark;
        const v = String(Math.floor(r() * 100));
        parent.children.push({ id, tag: 'Text', attrs: { k: `"${mark}"`, v: `{${v}}`, text: `"${mark}"` }, children: [] });
        kept.set(mark, { copy: k, v });
      } else if (op < 0.5) {
        // a value of an element this copy added and keeps
        const mine = all.filter((e) => kept.get(e.attrs.k?.slice(1, -1) ?? '')?.copy === k);
        if (mine.length) {
          const e = pick(mine);
          const v = String(Math.floor(r() * 100));
          e.attrs.v = `{${v}}`;
          kept.get(e.attrs.k!.slice(1, -1))!.v = v;
        }
      } else if (op < 0.58) {
        // an element added removed, often by its own copy, else by another (which then often makes another under its
        // id: a removal that reaches the room late must not take the new one)
        const anyone = r() < 0.4;
        const mine = all.filter((e) => e.attrs.k && (anyone || kept.get(e.attrs.k.slice(1, -1))?.copy === k));
        if (mine.length) {
          const e = pick(mine);
          for (const x of all) x.children = x.children.filter((y) => y !== e);
          t.root = t.root.filter((y) => y !== e);
          kept.delete(e.attrs.k!.slice(1, -1));
        }
      } else if (op < 0.66) {
        const e = pick(all.filter((x) => x.children.length > 1).concat(t.root[0]!));
        e.children.reverse();
      } else if (op < 0.72) {
        const e = pick(all);
        e.lead = [...(e.lead ?? []), `note ${step}`];
      } else if (op < 0.82) {
        layout = 'other';
      } else if (op < 0.9 && !broken) {
        typing.set(key, t); // starts typing: the file stops parsing
      } else if (broken) {
        typing.delete(key); // done typing: the file parses again
      } else if (op < 0.95) {
        // an import below the ones there, or taken away again
        const id = 'import:./extra.tsx';
        t.tops = t.tops.some((x) => x.id === id) ? t.tops.filter((x) => x.id !== id) : [...t.tops, { id, src: "import Extra from './extra.tsx';" }];
      } else {
        // a string above everything, as a directive is, or the first one taken away again
        const led = t.tops[0]?.src === USE;
        t.tops = led ? t.tops.slice(1) : [{ id: '', src: USE }, ...t.tops];
        let k = 0;
        for (const x of t.tops) if (!x.id || x.id.startsWith('stmt:')) x.id = `stmt:${++k}`;
        headed++;
        // it leads the file as written, above any import
        assert.equal(printTree(t).startsWith(USE), !led, `${f}: ${USE} ${led ? 'taken away' : 'added'}`);
      }
      if (process.env.TRACE)
        console.log(step, k, f, op.toFixed(2), typing.has(key) ? 'typing' : '', [...kept].map(([m, x]) => `${m}@${x.copy}=${x.v}`).join(' '));
      const text = printTree(t);
      if (typing.has(key)) put(k, f, `${text}\n<Text id="half`);
      else put(k, f, layout === 'other' ? relayout(text, r) : text);
      const wait = Math.floor(r() * 4);
      for (let i = 0; i < wait; i++) await tick();
    }
    // everyone finishes typing
    for (const [key, t] of typing) {
      const [k, f] = [Number(key.split(' ')[0]), key.slice(key.indexOf(' ') + 1)];
      put(k, f, printTree(t));
    }
    // a dropped socket is joined again, and a write nobody reported found by the look every three seconds
    if (drops || unheard) await wait(4000);
    for (let i = 0; i < 60; i++) await tick();
    for (const c of copies) await c.idle?.();
    await settle();
    for (const c of copies)
      for (const f of c.status().held ?? []) {
        let why = 'it parses';
        try {
          parseTsx(fs.readFileSync(path.join(c.dir, f), 'utf8'));
        } catch (e) {
          why = String((e as Error).message ?? e);
        }
        assert.fail(`${f} is still held on a copy (${why})`);
      }
    const snaps = copies.map((c) => snapshot(c.dir));
    for (const s of snaps.slice(1)) assert.deepEqual(s, snaps[0], 'copies differ');
    const found = new Map<string, string>();
    for (const f of names) {
      const text = snaps[0]![f] as string | undefined;
      assert.ok(text !== undefined, `${f} is gone`);
      const t = parseTsx(text);
      assert.equal(printTree(t), text, `${f} is not in its canonical layout`);
      for (const e of els(t)) if (e.attrs.k) found.set(e.attrs.k.slice(1, -1), e.attrs.v?.slice(1, -1) ?? '');
    }
    if (process.env.TRACE) for (const a of room.applied) console.log('room', a.rev, JSON.stringify(a.changes).slice(0, 400));
    for (const [mark, { v }] of kept) {
      assert.ok(found.has(mark), `element ${mark} added and kept is gone`);
      assert.equal(found.get(mark), v, `element ${mark}: the last value its copy gave it is lost`);
    }
    for (const c of copies) c.stop();
  });
}

test('the edits above put strings at the top of files', { skip: !!process.env.SEED }, () => assert.ok(headed > 0));

test('an element removed and made again under its id stays, though another copy removed the first one while its file did not parse', async () => {
  const room = memoryRoom();
  const start = `export default (\n  <Composition id="c" width={100} height={100} fps={30} duration={1}>\n    <Text id="title" text="old" />\n  </Composition>\n);\n`;
  const f = 'compositions/c.tsx';
  const copies: LiveSync[] = [];
  for (let i = 0; i < 2; i++) {
    const c = new LiveSync(project(i === 0 ? { 'moga.json': { name: 'P' }, [f]: start } : { 'moga.json': { name: 'empty' } }), 'room-born', {
      token: () => 'good',
      connect: () => room.connect('good'),
      gather: 0,
    });
    c.start();
    await settle();
    copies.push(c);
  }
  const [a, b] = copies as [LiveSync, LiveSync];
  const put = (c: LiveSync, text: string) => {
    fs.writeFileSync(path.join(c.dir, f), text);
    c.noteWrite(path.join(c.dir, f));
  };
  const tree = (c: LiveSync) => parseTsx(fs.readFileSync(path.join(c.dir, f), 'utf8'));
  // b starts typing, and removes the title in what it types
  const typing = tree(b);
  typing.root[0]!.children = [];
  put(b, `${printTree(typing)}\n<Text id="half`);
  await settle();
  // meanwhile a removes the title, and makes a new one under its id
  const t = tree(a);
  t.root[0]!.children = [];
  put(a, printTree(t));
  await settle();
  t.root[0]!.children = [{ id: 'title', tag: 'Text', attrs: { text: '"new"' }, children: [] }];
  put(a, printTree(t));
  await settle();
  // b's file parses again: its removal was of the old title, not of the new one
  put(b, printTree(typing));
  for (let i = 0; i < 4; i++) await settle();
  for (const c of copies) assert.deepEqual(c.status().held ?? [], []);
  assert.equal(fs.readFileSync(path.join(a.dir, f), 'utf8'), fs.readFileSync(path.join(b.dir, f), 'utf8'), 'copies differ');
  assert.deepEqual(
    tree(a).root[0]!.children.map((e) => e.attrs.text),
    ['"new"'],
  );
  for (const c of copies) c.stop();
});

// #3046: a copy adds a second element before it hears that its first went in beside another's, under the id it gave the
// second one. However long lies between, and with the file not parsing meanwhile or not, all three stay.
for (const typing of [false, true])
  for (let gap = 0; gap < 6; gap++)
    test(`a second element added ${gap} ticks after a first whose id another copy took stays${typing ? ', the file not parsing meanwhile' : ''}`, async () => {
      const room = memoryRoom();
      const f = 'compositions/c.tsx';
      const start = `export default (<Composition id="c" width={100} height={100} fps={30} duration={1}></Composition>);`;
      const copies: LiveSync[] = [];
      for (let i = 0; i < 2; i++) {
        const files = i ? { 'moga.json': { name: 'empty' } } : { 'moga.json': { name: 'P' }, [f]: start };
        const c = new LiveSync(project(files), 'room-again', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
        c.start();
        await settle();
        copies.push(c);
      }
      const [a, b] = copies as [LiveSync, LiveSync];
      const put = (c: LiveSync, text: string) => {
        fs.writeFileSync(path.join(c.dir, f), text);
        c.noteWrite(path.join(c.dir, f));
      };
      const tree = (c: LiveSync) => parseTsx(fs.readFileSync(path.join(c.dir, f), 'utf8'));
      const withTitle = (t: TsxTree, w: number): TsxTree => {
        const id = freeId('title', new Set(t.root[0]!.children.map((e) => e.id)));
        t.root[0]!.children.push({ id, tag: 'Rect', attrs: { w: `{${w}}` }, children: [] });
        return t;
      };
      put(a, printTree(withTitle(tree(a), 1)));
      put(b, printTree(withTitle(tree(b), 2)));
      for (let i = 0; i < gap; i++) await tick();
      const text = printTree(withTitle(tree(b), 3));
      if (typing) {
        put(b, `${text}\n<Rect id="half`);
        for (let i = 0; i < 4; i++) await settle();
      }
      put(b, text);
      for (let i = 0; i < 4; i++) await settle();
      assert.equal(fs.readFileSync(path.join(a.dir, f), 'utf8'), fs.readFileSync(path.join(b.dir, f), 'utf8'), 'copies differ');
      assert.deepEqual(
        tree(a)
          .root[0]!.children.map((e) => e.attrs.w)
          .sort(),
        ['{1}', '{2}', '{3}'],
      );
      for (const c of copies) c.stop();
    });
