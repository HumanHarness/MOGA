// The step that leaves `<Group>` a timeline folder (core/tsx-folders.ts, issue #1847) draws the same pictures: random
// films of groups in groups (placed, faded, blended, clipped, masked, timed), with layers of one id in several groups, texts
// split into units and repeated layers in them, and one film for each of those forms. Each is converted, every element
// followed to where it went, and drawn by this engine (cd engine && cargo build --release --bin moga-gpu). This engine
// refuses the film as it was, so the pictures are compared by hand, with the engine of format 2.0:
//   git worktree add /tmp/moga-2.0 <the commit before format 3.0>
//   (cd /tmp/moga-2.0/engine && cargo build --release --bin moga-gpu)
//   MOGA_GPU_2=/tmp/moga-2.0/engine/target/release/moga-gpu FOLDER_SEEDS=300 node --test test/tsx-folders-frames.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { beyondFolder } from '../core/tsx-folders.ts';
import { printTree, type TsxEl } from '../core/tsx-tree.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { pointText } from '../core/tsx-point-text.ts';
import { tsxWorld } from '../core/tsx-world.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const bin = engineBinary();
const skip = fs.existsSync(bin) ? false : `no ${bin}`;
const then = process.env.MOGA_GPU_2;
const run = promisify(execFile);

/** A film's frames as pixels. */
async function pictures(engine: string, file: string, frames: { from: number; to: number; step: number }): Promise<Buffer[]> {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-folders-out-'));
  try {
    const args = Object.entries(frames).flatMap(([k, v]) => [`--${k}`, String(v)]);
    await run(engine, ['--source', file, ...args, '--out', out], { maxBuffer: 1 << 28 });
    const names = fs
      .readdirSync(out)
      .filter((n) => n.endsWith('.png'))
      .sort();
    return names.map((n) => PNG.sync.read(fs.readFileSync(path.join(out, n))).data);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

/** How many values of two frames are told apart by eye: more than rounding on an edge leaves. */
const apart = (a: Buffer, b: Buffer) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]!) > 16 ? 1 : 0), 0);

/** Where the frames of two films differ; of the one converted alone, that it is drawn, where no engine draws the other. */
async function compared(name: string, before: string, after: string, frames: { from: number; to: number; step: number }): Promise<string[]> {
  const [a, b] = await Promise.all([then ? pictures(then, before, frames) : [], pictures(bin, after, frames)]);
  assert.equal(b.length, 1 + (frames.to - frames.from) / frames.step, name);
  if (!then) return [];
  assert.equal(b.length, a.length);
  return a.flatMap((x, k) => {
    const off = apart(x, b[k]!);
    return off > 60 ? [`${name}, frame ${frames.from + k * frames.step}: ${off} values`] : [];
  });
}

async function each<T>(all: T[], work: (one: T) => Promise<void>) {
  const left = [...all];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let one = left.shift(); one !== undefined; one = left.shift()) await work(one);
    }),
  );
}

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

/** Keys a film's elements and groups share by name. */
const SHARED = 'const fade = [{ at: 0, value: 0.2 }, { at: 2, value: 0.9 }];\nconst grow = [{ at: 0.5, value: 0.7 }, { at: 3, value: 1.2 }];\n';

/** A film of groups in groups, some with values they share. */
function randomFilm(seed: number): string {
  const r = random(seed);
  let n = 0;
  // the same few ids in every group, each once beside its siblings
  const named = (ids: Set<string>, id: string) => {
    const free = [id, `${id}-b`, `${id}-c`, `${id}-d`].find((x) => !ids.has(x)) ?? `${id}${n++}`;
    ids.add(free);
    return free;
  };
  const colour = () => `"#${(0x101010 + r.up(0xefefef)).toString(16).padStart(6, '0')}"`;
  const at = () => `x={${r.up(120) - 60}} y={${r.up(80) - 40}}`;
  const turn = () =>
    (r.chance(0.25) ? ` rotate={${r.up(90)}}` : '') + (r.chance(0.25) ? ` scale={${r.of(['[{ at: 0, value: 0.6 }, { at: 3, value: 1.1 }]', 'grow'])}}` : '');
  const time = () => (r.chance(0.25) ? ` start={${r.up(2)}} duration={${1 + r.up(2)}}` : '');
  const shape = (ids: Set<string>, copies = false): string => {
    const kind = r.of(['shape', 'shape', 'shape', 'label', 'units', 'repeat']);
    if (kind === 'label') {
      const label = named(ids, 'label');
      const words = r.of(['"Ab"', '"Wide"', '"M"', '{"Two\\nlines"}']);
      return `<Text id="${label}" text=${words} ${r.of(['', 'align="left"', 'align="right"'])} size={${16 + r.up(16)}} ${at()} color=${colour()} /><Rect id="${named(ids, 'plate')}" w={(t) => size("${label}").w + 6} h={8} ${at()} fill=${colour()} />`;
    }
    if (kind === 'units')
      return `<Units id="${named(ids, 'units')}" split=${r.of(['"chars"', '"words"'])}><Text id="said" text="Ab cd" size={${16 + r.up(16)}} ${at()} color=${colour()} /><Text id="unit" y={(t, p) => ${r.up(12)} * sin(t * 3 + p.i)} opacity={(t, p) => 1 - p.i / 9} /></Units>`;
    // a repeat holds no other, and what it holds reads which copy it is
    if (kind === 'repeat' && !copies) {
      const inside = new Set<string>();
      const plate = `<Rect id="${named(inside, 'plate')}" w={14} h={(t) => 8 + i * 5 + t} fill=${colour()} />`;
      const held = r.chance(0.5)
        ? `<Group id="${named(inside, 'card')}" ${at()} rotate={(t) => i * 15 + t * 9} opacity={0.7}>${plate}${shape(new Set(['plate']), true)}</Group>`
        : plate;
      return `<Repeat id="${named(ids, 'copies')}" count={3} columns={${r.of([1, 3])}} gap={${20 + r.up(12)}} ${at()}>${held}</Repeat>`;
    }
    const id = named(ids, r.of(['plate', 'photo']));
    const fade = r.chance(0.3) ? ` opacity={${r.of([0.3, 0.6, 'fade'])}}` : '';
    return r.chance(0.5)
      ? `<Rect id="${id}" w={${20 + r.up(60)}} h={${20 + r.up(50)}} ${at()} fill=${colour()}${fade}${turn()}${time()} />`
      : `<Ellipse id="${id}" w={(t) => ${20 + r.up(50)} + t * 9} h={${20 + r.up(50)}} ${at()} fill=${colour()}${fade}${turn()}${time()} />`;
  };
  const group = (deep: number, ids: Set<string>): string => {
    const id = named(ids, 'card');
    const own = new Set<string>();
    const held = 1 + (r.chance(0.3) ? 0 : r.up(3));
    const says = [
      r.chance(0.5) && at(),
      r.chance(0.3) && `opacity={${r.of(['0.5', '(t) => 1 - t / 5', 'fade'])}}`,
      r.chance(0.2) && r.of(['rotate={(t) => t * 20}', 'rotate={30}']),
      r.chance(0.2) && r.of(['scale={0.8}', 'scale={(t) => 0.6 + t / 9}', 'scale={grow}']),
      r.chance(0.2) && `blend=${r.of(['"screen"', '"lighten"', '"multiply"'])}`,
      r.chance(0.2) && 'clip={true} w={70} h={60}',
      held > 1 && r.chance(0.35) && `mask=${r.of(['"alpha"', '"luma"', '"inverse"'])}`,
      time().trim(),
      r.chance(0.1) && 'off={true}',
      r.chance(0.1) && r.of(['time={(t) => min(t, 1)}', 'offset={0.5}', 'speed={2}']),
    ].filter(Boolean);
    const inside = Array.from({ length: held }, () => (deep > 0 && r.chance(0.45) ? group(deep - 1, own) : shape(own)));
    return `<Group id="${id}" ${says.join(' ')}>${inside.join('')}</Group>`;
  };
  const top = new Set<string>();
  const body = Array.from({ length: 2 }, () => group(2, top)).join('') + shape(top);
  return `${SHARED}export default (<Composition id="film" width={200} height={140} fps={10} duration={4} background="#445566"><Group id="middle" x={100} y={70}>${body}</Group></Composition>);`;
}

const SEEDS = Array.from({ length: Number(process.env.FOLDER_SEEDS ?? 40) }, (_, i) => Number(process.env.FOLDER_SEED ?? 1) + i);

test('random films of groups are drawn once their groups are folders, each element where it is said to be', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-folders-'));
  const files = new Set<string>();
  const differ: string[] = [];
  let groups = 0;
  try {
    await each(SEEDS, async (seed) => {
      const before = path.join(dir, `before-${seed}.tsx`);
      const after = path.join(dir, `after-${seed}.tsx`);
      const tree = parseTsx(randomFilm(seed));
      const r = upgrade([{ path: `after-${seed}.tsx`, tree }], '2.0');
      assert.deepEqual(r.notes, [], `seed ${seed}`);
      const left = (e: TsxEl): number => beyondFolder(e).length + e.children.reduce((k, c) => k + left(c), 0);
      groups += left(tree.root[0]!);
      for (const { tree: t } of r.files) assert.equal(left(t.root[0]!), 0, `seed ${seed}: ${printTree(t)}`);
      // its texts as this engine stands them where they stood (test/tsx-point-text-frames.test.ts), its groups as written
      fs.writeFileSync(before, printTree(pointText(tree)));
      for (const f of r.files) {
        fs.mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
        fs.writeFileSync(path.join(dir, f.path), printTree(f.tree));
        if (path.join(dir, f.path) !== after) files.add(f.path);
      }
      // a note on any element finds it where it went
      const world = tsxWorld((p) => r.files.find((f) => f.path === p)?.tree, `after-${seed}.tsx`)!;
      const walk = (e: TsxEl, at: string[]) => {
        const ids = [...at, e.id];
        const to = r.moved(`after-${seed}.tsx`, ids);
        const now = world.element(to.ids.join('/'));
        const said = `seed ${seed}: ${ids.join('/')} is at ${to.ids.join('/')}`;
        // a group that is there no more is what draws what it held: around everything drawn in it, however deep
        const around = (g: TsxEl, held: string[]): boolean =>
          g.children.every((c) => {
            const its = [...held, c.id];
            return c.tag === 'Group'
              ? around(c, its)
              : r
                  .moved(`after-${seed}.tsx`, its)
                  .ids.join('/')
                  .startsWith(`${to.ids.join('/')}/`);
          });
        assert.ok(now && (to.ids.at(-1) === e.id || (e.tag === 'Group' && around(e, ids))), said);
        assert.equal(now.kind, to.tag, said);
        if (e.tag !== 'Group') assert.equal(now.kind, e.tag, said);
        e.children.forEach((c) => walk(c, ids));
      };
      tree.root[0]!.children.forEach((c) => walk(c, []));
      const frames = { from: 4, to: 34, step: 10 };
      differ.push(...(await compared(`seed ${seed}`, before, after, frames)));
    });
    assert.deepEqual(differ, []);
    assert.ok(groups > SEEDS.length && files.size > SEEDS.length / 2, `${groups} values on groups, ${files.size} files`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const card = (id: string, x: number, text: string, fill: string) =>
  `<Group id="${id}" x={${x}} opacity={0.6}><Text id="label" text="${text}" size={20} y={-20} color="#ffffff" /><Rect id="plate" w={(t) => size("label").w + t * 4} h={20} y={10} fill="${fill}" /></Group>`;
const units = (id: string, x: number, text: string) =>
  `<Group id="${id}" x={${x}} rotate={(t) => t * 10} opacity={0.6}><Units id="units" split="chars"><Text id="said" text="${text}" size={24} color="#ffd400" /><Text id="unit" y={(t, p) => 9 * sin(t * 4 + p.i)} /></Units><Rect id="plate" w={50} h={4} y={20} fill="#ffffff" /></Group>`;
/** One thing, turned and as large as it says, late in a group that moves, turns, grows and shows for a while. */
const alone = (thing: string) =>
  `<Group id="card" x={[{ at: 0, value: -30 }, { at: 3, value: 30 }]} y={12} rotate={(t) => t * 25} scale={[{ at: 0, value: 0.5 }, { at: 3, value: 1.2 }]} opacity={0.7} start={0.3} duration={2.6}>${thing}</Group>`;
const SAYS = 'rotate={20} scale={0.8} start={0.4} fill="#d04040"';
const FORMS: Record<string, string> = {
  'a rectangle alone in a group': alone(`<Rect id="thing" w={70} h={30} ${SAYS} />`),
  'a star alone in a group': alone(`<Star id="thing" radius={30} inner={0.5} points={5} ${SAYS} />`),
  'a text alone in a group': alone(`<Text id="thing" text="Abcd" size={30} rotate={20} scale={0.8} start={0.4} color="#ffd400" />`),
  'a text at its left edge alone in a group': alone(`<Text id="thing" text="Abcd" size={30} w={60} align="left" rotate={20} scale={0.8} color="#ffd400" />`),
  'a joined shape alone in a group': alone(`<Union id="thing" ${SAYS}><Rect id="a" w={50} h={20} x={-10} /><Ellipse id="b" w={30} h={40} x={20} /></Union>`),
  'a row alone in a group': alone(
    `<Row id="thing" gap={6} rotate={20} scale={0.8} start={0.4}><Rect id="a" w={30} h={20} fill="#d04040" /><Rect id="b" w={20} h={40} fill="#40a0d0" /></Row>`,
  ),
  'a thing turned about its corner alone in a group': alone(`<Rect id="thing" w={70} h={30} anchorX={0} anchorY={0} ${SAYS} />`),
  'a thing wider than it is high by its scale alone in a group': alone(`<Rect id="thing" w={40} h={40} scaleX={1.5} ${SAYS} />`),
  'layers of one id in two groups': card('one', -45, 'Ab', '#d04040') + card('two', 45, 'Wide', '#40a0d0'),
  'a group in each of two groups, by one id': `<Group id="left" x={-45} blend="screen">${card('card', 0, 'M', '#d04040')}</Group><Group id="right" x={45} clip={true} w={60} h={40}>${card('card', 0, 'Ab', '#40a0d0')}</Group>`,
  'a folder in a placed group, each with a layer of one id':
    '<Group id="card" x={10} opacity={0.6} blend="screen"><Ellipse id="plate" w={(t) => 40 + t * 9} h={50} x={-30} fill="#d04040" /><Group id="more"><Rect id="plate" w={40} h={(t) => 30 + t * 5} x={30} fill="#40a0d0" /></Group></Group>',
  'a clipped group blends with what is under it, not what it holds':
    '<Rect id="plate" w={90} h={60} fill="#11b1e1" /><Group id="card" blend="multiply" clip={true} w={70} h={60}><Group id="card" rotate={(t) => t * 20}><Rect id="plate" w={60} h={40} x={20} opacity={0.7} fill="#c08030" /></Group></Group>',
  'units in a group': units('line', 0, 'Ab cd'),
  'units of one id in two groups': units('one', -45, 'Ab') + units('two', 45, 'Wide'),
  'a repeat in a group':
    '<Group id="row" y={-10} scale={0.8} opacity={0.6}><Repeat id="copies" count={4} columns={4} gap={30}><Rect id="plate" w={20} h={(t) => 10 + i * 8 + t * 3} fill="#d04040" /></Repeat></Group>',
  'a group in a repeat, which reads the copy':
    '<Repeat id="copies" count={4} columns={4} gap={36}><Group id="card" y={(t) => i * 6 - t * 4} rotate={(t) => i * 12} opacity={(t) => 1 - i * 0.2}><Rect id="plate" w={24} h={24} fill="#d04040" /><Ellipse id="dot" w={(t) => 6 + i * 3} h={10} fill="#ffffff" /></Group></Repeat>',
  'units in a group in a repeat': `<Repeat id="copies" count={2} columns={1} gap={50}>${units('card', 0, 'Ab')}</Repeat>`,
};

test('units, repeats, lone shapes and layers of one id in several groups are drawn once the groups are folders', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-folder-forms-'));
  const differ: string[] = [];
  try {
    await each(Object.entries(FORMS), async ([name, body]) => {
      const id = `f${Object.keys(FORMS).indexOf(name)}`;
      const tree = parseTsx(
        `export default (<Composition id="film" width={200} height={140} fps={10} duration={4} background="#445566"><Group id="middle" x={100} y={70}>${body}</Group></Composition>);`,
      );
      const r = upgrade([{ path: `after-${id}.tsx`, tree }], '2.0');
      assert.deepEqual(r.notes, [], name);
      const left = (e: TsxEl): number => beyondFolder(e).length + e.children.reduce((k, c) => k + left(c), 0);
      for (const { tree: t } of r.files) assert.equal(left(t.root[0]!), 0, `${name}: ${printTree(t)}`);
      const before = path.join(dir, `before-${id}.tsx`);
      fs.writeFileSync(before, printTree(tree));
      for (const f of r.files) {
        fs.mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
        fs.writeFileSync(path.join(dir, f.path), printTree(f.tree));
      }
      differ.push(...(await compared(name, before, path.join(dir, `after-${id}.tsx`), { from: 4, to: 34, step: 10 })));
    });
    assert.deepEqual(differ, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
