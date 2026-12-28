// A folder on the timeline, moved, trimmed and cut at random (core/tsx-time.ts, issue #1847), against what a folder is:
// nothing but the layers in it. The model is each layer's own first and last frame (past the film's end too) and what
// its keyframes give on each;
// an edit of a folder is that edit of its layers, whatever folders are in it, and leaves every other layer as it was.
// FOLDER_TIME_SEED and FOLDER_TIME_SEEDS choose the walks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beyondFolder } from '../core/tsx-folders.ts';
import { folderAt, timeEdit, windowOf, type TimeEdit } from '../core/tsx-time.ts';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const FPS = 10;
const LONG = 12;
const first = Number(process.env.FOLDER_TIME_SEED ?? 1);
const seeds = Number(process.env.FOLDER_TIME_SEEDS ?? 300);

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
type Random = ReturnType<typeof random>;

/** Folders in folders of layers, each layer for a while of its own and as wide as the seconds since it started. */
function randomFilm(r: Random): string {
  let n = 0;
  const layer = () => {
    const from = r.up(60) / FPS;
    const long = (3 + r.up(40)) / FPS;
    return `<Rect id="layer${n++}" start={${from}} duration={${long}} w={[{ at: 0, value: 0 }, { at: ${long}, value: ${long} }]} h={9} />`;
  };
  const folder = (deep: number): string =>
    `<Group id="folder${n++}"${r.chance(0.3) ? ' locked={false}' : ''}>${Array.from({ length: 1 + r.up(3) }, () => (deep && r.chance(0.4) ? folder(deep - 1) : layer())).join('')}</Group>`;
  const body = Array.from({ length: 3 }, () => (r.chance(0.7) ? folder(2) : layer())).join('') + folder(1);
  return `export default (<Composition id="film" width={200} height={140} fps={${FPS}} duration={${LONG}}>${body}</Composition>);`;
}

type Layer = { id: string; path: string; from: number; to: number; wide: (t: number) => number };
const frames = (s: number) => Math.round(s * FPS);

function layersOf(tree: TsxTree): Layer[] {
  const out: Layer[] = [];
  const walk = (el: TsxEl, path: string[]) => {
    if (el.tag === 'Group' || el.tag === 'Composition') {
      for (const c of el.children) walk(c, [...path, c.id]);
      return;
    }
    const w = windowOf(tree, path);
    assert.ok(!('why' in w));
    const v = valueOf(el.attrs.w!, 30);
    const stops =
      v.kind === 'keys' ? v.stops.map((s) => [s.at, s.value as number] as const) : v.kind === 'number' ? [[0, v.n] as const] : assert.fail(el.attrs.w);
    const wide = (t: number) => {
      const at = t - w.start;
      const k = stops.findIndex((s) => s[0] > at);
      if (k < 0) return stops.at(-1)![1];
      if (k === 0) return stops[0]![1];
      const [a, b] = [stops[k - 1]!, stops[k]!];
      return a[1] + ((b[1] - a[1]) * (at - a[0])) / (b[0] - a[0]);
    };
    const long = valueOf(el.attrs.duration!, 30);
    assert.ok(long.kind === 'number');
    // a layer cut in two is one film still: its second half has the name of the first
    out.push({ id: el.id, path: path.join('/'), from: frames(w.start), to: frames(w.start + long.n), wide });
  };
  walk(tree.root[0]!, [tree.root[0]!.id]);
  return out;
}

/** What is seen on each frame: each layer there, and how wide. */
const seen = (tree: TsxTree) => {
  const all = layersOf(tree);
  return Array.from({ length: LONG * FPS }, (_, f) =>
    all
      .filter((l) => l.from <= f && f < l.to)
      .map((l) => `${l.id} ${l.wide(f / FPS).toFixed(3)}`)
      .sort()
      .join(', '),
  );
};

const foldersOf = (tree: TsxTree) => {
  const out: string[] = [];
  const walk = (el: TsxEl, path: string[]) => {
    if (el.tag === 'Group') out.push(path.join('/'));
    for (const c of el.children) walk(c, [...path, c.id]);
  };
  walk(tree.root[0]!, [tree.root[0]!.id]);
  return out;
};

test('a folder moved, trimmed and cut at random is its layers moved, trimmed and cut', () => {
  const did = { move: 0, trim: 0, split: 0, at: 0, refused: 0 };
  for (let seed = first; seed < first + seeds; seed++) {
    const r = random(seed);
    let tree = parseTsx(randomFilm(r));
    const walked: string[] = [];
    for (let step = 0; step < 8; step++) {
      const folder = r.of(foldersOf(tree));
      const was = layersOf(tree);
      const held = was.filter((l) => l.path.startsWith(`${folder}/`));
      const [from, to] = [Math.min(...held.map((l) => l.from)), Math.max(...held.map((l) => l.to))];
      const by = (r.up(31) - 15) / FPS;
      const kind = r.of(['move', 'trim', 'split'] as const);
      const edge = r.of(['head', 'tail'] as const);
      const at = (from + r.up(to - from + 1)) / FPS;
      const e: TimeEdit =
        kind === 'move'
          ? { edit: 'move', elements: [folder], by }
          : kind === 'trim'
            ? { edit: 'trim', elements: [folder], edge, by }
            : { edit: 'split', element: folder, at };
      walked.push(JSON.stringify(e));
      const said = `seed ${seed}: ${walked.join(' ')}\n${printTree(tree)}`;
      const done = timeEdit(tree, e);
      if (!done.ok) {
        did.refused++;
        continue;
      }
      const now = done.tree;
      did[kind]++;
      const is = layersOf(now);
      for (const f of foldersOf(now)) assert.ok(!('why' in windowOf(now, f.split('/'))), said);
      const groups = (el: TsxEl): TsxEl[] => [...(el.tag === 'Group' ? [el] : []), ...el.children.flatMap(groups)];
      for (const g of groups(now.root[0]!)) assert.deepEqual(beyondFolder(g), [], said);
      if (kind === 'split') {
        assert.deepEqual(seen(now), seen(tree), said);
        // each side of the cut is one folder's: none of the first is after it, none of the second before
        const cut = frames(at);
        for (const l of is.filter((x) => x.path.startsWith(`${folder}/`))) assert.ok(l.to <= cut, `${l.path} ends at ${l.to}: ${said}`);
        assert.equal(
          foldersOf(now).filter((f) => f.split('/').length === folder.split('/').length).length,
          foldersOf(tree).filter((f) => f.split('/').length === folder.split('/').length).length + 1,
          said,
        );
      } else {
        const d = frames(by);
        const goes = (edge === 'head' ? from : to) + d;
        const want = was.map((l) => {
          if (!held.includes(l)) return [l.path, l.from, l.to];
          if (kind === 'move') return [l.path, l.from + d, l.to + d];
          if (edge === 'head') return [l.path, d > 0 ? Math.max(l.from, goes) : l.from === from ? goes : l.from, l.to];
          return [l.path, l.from, d < 0 ? Math.min(l.to, goes) : l.to === to ? goes : l.to];
        });
        assert.deepEqual(
          is.map((l) => [l.path, l.from, l.to]),
          want,
          said,
        );
      }
      tree = parseTsx(printTree(now));
      // put at a time by its start and end: it spans them, no layer in it lasts longer unless it was at the edge
      const w = windowOf(tree, folder.split('/'));
      if ('why' in w) continue;
      const start = r.up(80) / FPS;
      const end = r.chance(0.3) ? start + w.end - w.start : start + (1 + r.up(30)) / FPS;
      const put = folderAt(tree, folder.split('/'), start, end);
      walked.push(`at ${start}-${end}`);
      if (!put.ok) {
        did.refused++;
        continue;
      }
      did.at++;
      const there = windowOf(put.tree, folder.split('/'));
      assert.ok(!('why' in there), said);
      assert.deepEqual(
        [frames(there.start), Math.min(frames(there.end), LONG * FPS)],
        [frames(start), Math.min(frames(end), LONG * FPS)],
        `${walked.join(' ')} ${printTree(tree)}`,
      );
      const others = (t: TsxTree) => layersOf(t).flatMap((l) => (l.path.startsWith(`${folder}/`) ? [] : [[l.path, l.from, l.to]]));
      assert.deepEqual(others(put.tree), others(tree), walked.join(' '));
      if (r.chance(0.3)) tree = parseTsx(printTree(put.tree));
    }
  }
  assert.ok(did.move > seeds && did.trim > seeds / 2 && did.split > seeds / 2 && did.at > seeds / 2, JSON.stringify(did));
  if (process.env.FOLDER_TIME_SEEDS) console.log(did);
});
