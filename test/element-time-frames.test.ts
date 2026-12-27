// An element's `start` and `duration` are written in seconds or in whole frames at the composition's fps
// (docs/motion-spec.md#timing-in-a-moga-tsx-composition). Everything that reads them reads both, and an edit writes back
// what the author wrote: frames stay frames (#3115). The same film written both ways, edited the same way at random, is
// the same film. ELEMENT_TIME_SEED and ELEMENT_TIME_SEEDS choose the walks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { framesSeconds } from '../core/rate.ts';
import { captionHolders } from '../core/tsx-captions.ts';
import { freezeFrame } from '../core/tsx-freeze.ts';
import { inSeconds } from '../core/tsx-retime.ts';
import { setSpeed } from '../core/tsx-speed.ts';
import { folderAt, timeEdit, windowOf, type TimeEdit } from '../core/tsx-time.ts';
import { clipSpan } from '../core/tsx-tracks.ts';
import { fpsOf, printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { tsxWorld } from '../core/tsx-world.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxPlaceOf, tsxWhere } from '../ops/tsx-where.ts';
import { tmpProject } from './helpers.ts';

const film = (body: string, fps = 30, more = '') =>
  `export default (\n  <Composition id="film" width={320} height={180} fps={${fps}} duration={8}${more}>\n    ${body}\n  </Composition>\n);\n`;

function found(els: TsxEl[], id: string): TsxEl {
  const walk = (all: TsxEl[]): TsxEl | undefined => all.map((e) => (e.id === id ? e : walk(e.children))).find(Boolean);
  return walk(els) ?? assert.fail(`no ${id}`);
}
const timesOf = (tree: TsxTree, id: string) => {
  const { start, duration } = found(tree.root, id).attrs;
  return [start, duration];
};
const edited = (src: string, e: TimeEdit) => {
  const r = timeEdit(parseTsx(src), e);
  assert.ok(r.ok, r.ok ? '' : r.why);
  return r.tree;
};

test('an element timed in frames is where it is drawn, for all that read it', () => {
  const src = film('<Group id="lines">\n      <Text id="r" text="Hello" start="30f" duration="45f" />\n    </Group>');
  const tree = parseTsx(src);
  assert.deepEqual(windowOf(tree, ['film', 'lines', 'r']), { start: 1, end: 2.5, parentStart: 0 });
  assert.deepEqual(windowOf(tree, ['film', 'lines']), { start: 1, end: 2.5, parentStart: 0 });
  assert.deepEqual(clipSpan(tree, found(tree.root, 'r')), { from: 30, to: 75 });
  assert.deepEqual(captionHolders(tree), [{ path: 'lines', lines: [{ text: 'Hello', start: 1, end: 2.5 }] }]);
  const at = tsxWorld(() => tree, 'compositions/film.tsx')!.element('lines/r')!;
  assert.deepEqual([at.start, at.end], [1, 2.5]);
});

test("a component's frames count in the fps of the film that places it", (t) => {
  const dir = tmpProject('launch');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'compositions', 'film'));
  fs.writeFileSync(
    path.join(dir, 'compositions/film/card.tsx'),
    'export default () => (\n  <Group id="card">\n    <Rect id="dot" start="25f" duration="50f" w={9} h={9} fill="#ffffff" />\n  </Group>\n);\n',
  );
  const src = `import Card from './film/card.tsx';\n\n` + film('<Card id="c" start="25f" duration="100f" />', 25);
  fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), src);
  const place = tsxPlaceOf(tsxWhere(createContext(dir).project, 'film')!, 'c/dot')!;
  assert.deepEqual([place.start, place.end], [2, 4]);
  const world = tsxWorld((rel) => parseTsx(fs.readFileSync(path.join(dir, rel), 'utf8')), 'compositions/film.tsx')!.element('c/dot')!;
  assert.deepEqual([world.start, world.end], [2, 4]);
});

test('an edit keeps how a time was written', () => {
  const frames = film('<Rect id="r" start="30f" duration="45f" w={9} h={9} />');
  assert.deepEqual(timesOf(edited(frames, { edit: 'move', elements: ['r'], by: 0.5 }), 'r'), ['"45f"', '"45f"']);
  assert.deepEqual(timesOf(edited(frames, { edit: 'trim', elements: ['r'], edge: 'tail', by: -0.5 }), 'r'), ['"30f"', '"30f"']);
  const cut = edited(frames, { edit: 'split', element: 'r', at: 1.5, id: 'two' });
  assert.deepEqual(
    [timesOf(cut, 'r'), timesOf(cut, 'two')],
    [
      ['"30f"', '"15f"'],
      ['"45f"', '"30f"'],
    ],
  );
  const seconds = film('<Rect id="r" start={1} duration={1.5} w={9} h={9} />');
  assert.deepEqual(timesOf(edited(seconds, { edit: 'move', elements: ['r'], by: 0.5 }), 'r'), ['{1.5}', '{1.5}']);
  // a start it had none of is written as its duration is
  const one = film('<Rect id="r" duration="45f" w={9} h={9} />');
  assert.deepEqual(timesOf(edited(one, { edit: 'move', elements: ['r'], by: 0.5 }), 'r'), ['"15f"', '"45f"']);
  // at a rate over 1001 a frame late in the film is still that frame
  const late = film('<Rect id="r" start="30f" duration="45f" w={9} h={9} />', 29.97).replace('duration={8}', 'duration={900}');
  assert.deepEqual(timesOf(edited(late, { edit: 'move', elements: ['r'], by: 20000 / 29.97 }), 'r'), ['"20030f"', '"45f"']);
  // frames cannot say a time between two of them: it is kept exact rather than moved onto one
  assert.deepEqual(timesOf(edited(frames, { edit: 'move', elements: ['r'], by: 0.01 }), 'r'), ['{1.01}', '"45f"']);
});

test('edit_elements writes frames back, and a copy into a film of another rate lasts as long', async (t) => {
  const dir = tmpProject('launch');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name: string) => path.join(dir, 'compositions', `${name}.tsx`);
  const moving = '<Rect id="r" start="30f" duration="45f" w={9} h={9} x={[{ at: 0, value: 0 }, { at: "30f", value: 90 }]} />';
  fs.writeFileSync(file('film'), film(moving));
  fs.writeFileSync(file('other'), film('<Rect id="under" w={9} h={9} />', 60));
  const ctx = createContext(dir);
  await registry.run('paste_elements', { composition: 'other', from: 'film', elements: ['r'], at: 1 }, ctx);
  const pasted = parseTsx(fs.readFileSync(file('other'), 'utf8'));
  assert.deepEqual(windowOf(pasted, ['film', 'r']), { start: 1, end: 2.5, parentStart: 0 });
  assert.match(found(pasted.root, 'r').attrs.x!, /at: 1,/);
  await registry.run('edit_elements', { composition: 'film', elements: [{ element: 'r', start: 2, end: 3 }] }, ctx);
  assert.deepEqual(timesOf(parseTsx(fs.readFileSync(file('film'), 'utf8')), 'r'), ['"60f"', '"30f"']);
});

const first = Number(process.env.ELEMENT_TIME_SEED ?? 1);
const seeds = Number(process.env.ELEMENT_TIME_SEEDS ?? 200);

function random(seed: number) {
  let s = (seed * 0x9e3779b1) | 1;
  const next = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
  return { of: <T>(xs: T[]): T => xs[Math.floor(next() * xs.length)]!, chance: (p: number) => next() < p, up: (n: number) => Math.floor(next() * n) };
}

/** One random film twice: every time in it in seconds, and in frames. */
function films(r: ReturnType<typeof random>, fps: number): [seconds: string, frames: string] {
  let n = 0;
  type Both = [string, string];
  const time = (f: number): Both => [`{${framesSeconds(f, fps)}}`, `"${f}f"`];
  const at = (f: number): Both => [`${framesSeconds(f, fps)}`, `"${f}f"`];
  const both = (make: (k: 0 | 1) => string): Both => [make(0), make(1)];
  const layer = (): Both => {
    const id = n++;
    const [start, long, key] = [time(r.up(90)), time(4 + r.up(80)), at(2 + r.up(40))];
    const [timed, tag] = [r.chance(0.8), r.of(['Rect', 'Video', 'Layer'])];
    // one of the two at least, so there is a way of writing to keep
    const ended = !timed || r.chance(0.8);
    const inner = both((k) => `<Rect id="in${id}" w={9} h={9} y={[{ at: 0, value: 0 }, { at: ${key[k]}, value: 0.1 }]} />`);
    const head = both(
      (k) =>
        `<${tag} id="e${id}"${timed ? ` start=${start[k]}` : ''}${ended ? ` duration=${long[k]}` : ''} x={[{ at: 0, value: 0 }, { at: ${key[k]}, value: 0.1 }]}`,
    );
    return both((k) => (tag === 'Layer' ? `${head[k]}>${inner[k]}</Layer>` : `${head[k]}${tag === 'Video' ? ' src="media/a.mp4"' : ' w={9} h={9}'} />`));
  };
  const folder = (): Both => {
    const [id, held] = [n++, Array.from({ length: 1 + r.up(3) }, layer)];
    return both((k) => `<Group id="g${id}">${held.map((h) => h[k]).join('')}</Group>`);
  };
  const all = Array.from({ length: 4 }, () => (r.chance(0.3) ? folder() : layer()));
  // it ends on a whole frame, as what runs to its end is trimmed from there
  return both((k) => film(all.map((h) => h[k]).join(''), fps).replace('duration={8}', `duration=${time(240)[k]}`));
}

type Edited = { tree: TsxTree } | { why: string };

/** The same edit of either film, at whole frames. */
function randomEdit(r: ReturnType<typeof random>, tree: TsxTree, fps: number): (t: TsxTree) => Edited {
  const paths: string[][] = [];
  const walk = (els: TsxEl[], up: string[], layer: boolean) => {
    for (const e of els) {
      if (!layer) paths.push([...up, e.id]);
      walk(e.children, [...up, e.id], layer || e.tag === 'Layer');
    }
  };
  walk(tree.root[0]!.children, ['film'], false);
  const ids = r.of(paths);
  const element = ids.join('/');
  const [by, at, to] = [(r.up(41) - 20) / fps, r.up(170) / fps, (1 + r.up(60)) / fps];
  const timed = (e: TimeEdit) => (t: TsxTree) => timeEdit(t, e);
  const el = found(tree.root, ids.at(-1)!);
  if (el.tag === 'Group' && r.chance(0.3)) return (t) => folderAt(t, ids, at, at + to);
  if (el.tag === 'Video' && r.chance(0.4)) {
    const speed = r.of([0.5, 2]);
    return r.chance(0.5) ? (t) => setSpeed(t, element, speed) : (t) => freezeFrame(t, element, at, to);
  }
  return r.of([
    timed({ edit: 'move', elements: [element], by }),
    timed({ edit: 'trim', elements: [element], edge: 'head', by }),
    timed({ edit: 'trim', elements: [element], edge: 'tail', by }),
    timed({ edit: 'split', element, at }),
  ]);
}

const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;
/** The film with every time in seconds: its text without its numbers, and those. */
const drawn = (tree: TsxTree) => {
  const src = printTree({ ...tree, root: tree.root.map((e) => inSeconds(e, fpsOf(tree))) })
    .replace(/\s+/g, ' ')
    .replaceAll('} >', '}>');
  return { text: src.replace(NUMBER, '#'), numbers: src.match(NUMBER)!.map(Number) };
};

test('a film written in frames, edited at random, is the film written in seconds edited so', () => {
  let taken = 0;
  for (let seed = first; seed < first + seeds; seed++) {
    const r = random(seed);
    const fps = r.of([24, 25, 29.97, 30, 60]);
    let [seconds, frames] = films(r, fps).map((src) => parseTsx(src)) as [TsxTree, TsxTree];
    for (let step = 0; step < 6; step++) {
      const edit = randomEdit(r, seconds, fps);
      const [a, b] = [edit(seconds), edit(frames)];
      const say = () => `seed ${seed}, step ${step}, ${fps} fps\n${printTree(frames)}\n${'tree' in b ? printTree(b.tree) : b.why}`;
      assert.equal('tree' in b, 'tree' in a, say());
      if (!('tree' in a) || !('tree' in b)) continue;
      taken++;
      [seconds, frames] = [a.tree, b.tree];
      const [x, y] = [drawn(seconds), drawn(frames)];
      assert.equal(y.text, x.text, say());
      for (const [k, n] of x.numbers.entries()) assert.ok(Math.abs(n - y.numbers[k]!) < 5e-5, `${n} ≠ ${y.numbers[k]}: ${say()}`);
      // every edit was at whole frames, so every time is still in frames
      if (!/speed=/.test(printTree(frames))) assert.doesNotMatch(printTree(frames), /<(?!Composition)\w+ [^>]*?\b(start|duration)=\{/, say());
    }
  }
  assert.ok(taken > seeds, `${taken} edits taken`);
});
