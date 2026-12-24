// The step that leaves `<Group>` a timeline folder (core/tsx-folders.ts, issue #1847) draws the same pictures: random
// films of groups in groups (placed, faded, blended, clipped, masked, timed), drawn by this engine before and after.
// Needs the engine built (cd engine && cargo build --release --bin moga-gpu).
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
import { tsxWorld } from '../core/tsx-world.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const bin = engineBinary();
const skip = fs.existsSync(bin) ? false : `no ${bin}`;
const run = promisify(execFile);

/** A film's frames as pixels. */
async function pictures(file: string, frames: { from: number; to: number; step: number }): Promise<Buffer[]> {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-folders-out-'));
  try {
    const args = Object.entries(frames).flatMap(([k, v]) => [`--${k}`, String(v)]);
    await run(bin, ['--source', file, ...args, '--out', out], { maxBuffer: 1 << 28 });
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

/** A film of groups in groups. */
function randomFilm(seed: number): string {
  const r = random(seed);
  let n = 0;
  const colour = () => `"#${(0x101010 + r.up(0xefefef)).toString(16).padStart(6, '0')}"`;
  const at = () => `x={${r.up(120) - 60}} y={${r.up(80) - 40}}`;
  const time = () => (r.chance(0.25) ? ` start={${r.up(2)}} duration={${1 + r.up(2)}}` : '');
  const shape = () => {
    const id = `e${n++}`;
    const fade = r.chance(0.3) ? ` opacity={${r.of([0.3, 0.6])}}` : '';
    return r.chance(0.5)
      ? `<Rect id="${id}" w={${20 + r.up(60)}} h={${20 + r.up(50)}} ${at()} fill=${colour()}${fade}${time()} />`
      : `<Ellipse id="${id}" w={(t) => ${20 + r.up(50)} + t * 9} h={${20 + r.up(50)}} ${at()} fill=${colour()}${fade}${time()} />`;
  };
  const group = (deep: number): string => {
    const id = `g${n++}`;
    const held = 1 + r.up(3);
    const says = [
      r.chance(0.5) && at(),
      r.chance(0.3) && `opacity={${r.of(['0.5', '(t) => 1 - t / 5'])}}`,
      r.chance(0.2) && 'rotate={(t) => t * 20}',
      r.chance(0.2) && 'scale={0.8}',
      r.chance(0.2) && `blend=${r.of(['"screen"', '"lighten"', '"multiply"'])}`,
      r.chance(0.2) && 'clip={true} w={70} h={60}',
      held > 1 && r.chance(0.35) && `mask=${r.of(['"alpha"', '"luma"', '"inverse"'])}`,
      time().trim(),
      r.chance(0.1) && 'off={true}',
      r.chance(0.1) && r.of(['time={(t) => min(t, 1)}', 'offset={0.5}', 'speed={2}']),
    ].filter(Boolean);
    const inside = Array.from({ length: held }, () => (deep > 0 && r.chance(0.45) ? group(deep - 1) : shape()));
    return `<Group id="${id}" ${says.join(' ')}>${inside.join('')}</Group>`;
  };
  const body = Array.from({ length: 2 }, () => group(2)).join('') + shape();
  return `export default (<Composition id="film" width={200} height={140} fps={10} duration={4} background="#445566"><Group id="middle" x={100} y={70}>${body}</Group></Composition>);`;
}

const SEEDS = Array.from({ length: Number(process.env.FOLDER_SEEDS ?? 40) }, (_, i) => Number(process.env.FOLDER_SEED ?? 1) + i);

test('random films of groups draw the same pictures once their groups are folders', { skip }, async () => {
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
      fs.writeFileSync(before, printTree(tree));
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
        // (a group in a layer is gone: on the layer)
        assert.ok(
          now && (to.ids.at(-1) === e.id || (e.tag === 'Group' && ids.includes(to.ids.at(-1)!))),
          `seed ${seed}: ${ids.join('/')} is at ${to.ids.join('/')}`,
        );
        assert.equal(now.kind, to.tag);
        if (e.tag !== 'Group') assert.equal(now.kind, e.tag);
        e.children.forEach((c) => walk(c, ids));
      };
      tree.root[0]!.children.forEach((c) => walk(c, []));
      const frames = { from: 4, to: 34, step: 10 };
      const [a, b] = await Promise.all([pictures(before, frames), pictures(after, frames)]);
      assert.equal(b.length, a.length);
      a.forEach((x, k) => {
        const off = apart(x, b[k]!);
        if (off > 60) differ.push(`seed ${seed}, frame ${4 + k * 10}: ${off} values`);
      });
    });
    assert.deepEqual(differ, []);
    assert.ok(groups > SEEDS.length && files.size > SEEDS.length / 2, `${groups} values on groups, ${files.size} files`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
