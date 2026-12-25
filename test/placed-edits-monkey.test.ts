// An element placed in a composition is edited where it is placed (docs/decisions/studio.md#only-compositions-open): its
// own sound, a page's size, a component's parameters, a nested composition's scale and time. Whatever is set, keyed or
// undone, in any order, only that element of the composition's file changes, and never what it is made from: the video,
// the page, the component's file, the source composition. An edit of the source leaves every placement as written.
// SEED=7 replays one seed; STEPS=200 for a longer run.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { REPO } from './helpers.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-placed-'));
process.env.MOGA_HOME = path.join(home, 'home');
after(() => fs.rmSync(home, { recursive: true, force: true }));

// Git keeps no .mp4: the fixture's clip, a picture with a sound of its own, is made here
const CLIP = path.join(home, 'clip.mp4');
const MAKE = '-v error -f lavfi -i testsrc=size=320x180:rate=30:duration=6 -f lavfi -i sine=duration=6 -pix_fmt yuv420p -threads 1';
before(() => execFileSync('ffmpeg', [...MAKE.split(' '), CLIP]));

const FILE = 'compositions/kinds.tsx';
const SOURCE = 'compositions/intro.tsx';
/** What is set on each element: a value from 0 to 1 as its source. */
const num = (from: number, to: number) => (r: number) => `{${Math.round((from + r * (to - from)) * 100) / 100}}`;
const keyed = (from: number, to: number) => (r: number) => `{[{ at: 0, value: ${num(from, to)(r).slice(1, -1)} }, { at: 1, value: ${to} }]}`;
const EDITS: [element: string, attr: string, value: (r: number) => string][] = [
  ['closeup', 'volume', num(0, 1)],
  ['closeup', 'volume', keyed(0, 1)],
  ['closeup', 'speed', num(0.5, 2)],
  ['music', 'volume', num(0, 1)],
  ['spinner', 'w', num(100, 600)],
  ['spinner', 'opacity', keyed(0, 1)],
  ['nameplate', 'size', num(20, 120)],
  ['nameplate', 'label', (r) => `"Ada ${Math.floor(r * 90)}"`],
  ['intro-02', 'scale', num(0.1, 1)],
  ['intro-02', 'opacity', keyed(0, 1)],
  ['intro-02', 'speed', num(0.5, 2)],
];

const STEPS = Number(process.env.STEPS ?? 40);
for (const seed of process.env.SEED ? [Number(process.env.SEED)] : [1, 2, 3])
  test(`edits of what is placed never reach what it is made from (seed ${seed})`, async () => {
    const dir = fs.mkdtempSync(path.join(home, 'project-'));
    fs.cpSync(path.join(REPO, 'engine/fixture/projects/kinds'), dir, { recursive: true });
    fs.copyFileSync(CLIP, path.join(dir, 'media/clip.mp4'));
    const ctx = createContext(dir);
    after(() => ctx.renderer.close());
    const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
    const read = (file: string) => fs.readFileSync(path.join(dir, file));
    const others = ['media/clip.mp4', 'media/music.mp3', 'pages/spinner.html', 'media/picture.png', 'compositions/parts/badge.tsx'];
    const kept = new Map(others.map((f) => [f, read(f)]));
    const elements = () => new Map(parseTsx(read(FILE).toString()).root[0]!.children.map((e) => [e.id, JSON.stringify(e)]));
    let state = seed * 2654435761;
    const random = () => {
      state = (Math.imul(state ^ (state >>> 15), 2246822519) + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const did: string[] = [];
    /** Each edit not undone: the file it wrote and that file before it. */
    const done: { file: string; before: string }[] = [];
    for (let step = 0; step < STEPS; step++) {
      const placed = read(FILE).toString();
      const source = read(SOURCE).toString();
      const was = elements();
      const what = random();
      if (what < 0.25 && done.length) {
        const last = done.pop()!;
        await run('undo', {});
        did.push('undo');
        assert.equal(read(last.file).toString(), last.before, did.join(', '));
        assert.equal(read(last.file === FILE ? SOURCE : FILE).toString(), last.file === FILE ? source : placed, did.join(', '));
      } else if (what < 0.4) {
        // the source itself: every placement stays as written
        const value = num(100, 400)(random());
        await run('set_tsx_attr', { path: SOURCE, element: 'planet', attr: 'w', value });
        did.push('source w ' + value);
        assert.equal(read(FILE).toString(), placed, did.join(', '));
        if (read(SOURCE).toString() !== source) done.push({ file: SOURCE, before: source });
      } else {
        const [element, attr, make] = EDITS[Math.floor(random() * EDITS.length)]!;
        const value = make(random());
        await run('set_tsx_attr', { path: FILE, element, attr, value });
        did.push(`${element} ${attr} ${value}`);
        assert.equal(read(SOURCE).toString(), source, did.join(', '));
        const now = elements();
        assert.deepEqual([...now.keys()], [...was.keys()], did.join(', '));
        for (const [id, e] of now) if (id !== element) assert.equal(e, was.get(id), did.join(', '));
        if (read(FILE).toString() !== placed) {
          assert.notEqual(now.get(element), was.get(element), did.join(', '));
          done.push({ file: FILE, before: placed });
        }
      }
      for (const [f, bytes] of kept) assert.ok(read(f).equals(bytes), f + ' after ' + did.join(', '));
    }
  });
