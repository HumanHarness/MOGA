// A component's file open on its own in the Studio, as the engine draws it: a component is no film, so it is placed in
// one. A part of a composition (ops/tsx-files.ts) is drawn as its composition is: the same rate and look, for as long as
// it is placed there, in the same frame and where its composition puts it. Any other component is drawn as the library
// draws it (component-source.ts).
import fs from 'node:fs';
import path from 'node:path';
import { fpsOf, isTsxPath, timeOf, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { valueAt, valueOf } from '../../core/tsx-values.ts';
import { sourceFiles, type EngineFiles } from '../engine-preview.ts';
import { componentSource } from './component-source.ts';
import { previewTiming } from '../tsx-components.ts';
import { tsxImports } from '../tsx-imports.ts';
import { parseTsx } from '../tsx-parse.ts';

/** The composition a file of the project may be a part of (`teaser/shot/card.tsx` of `teaser.tsx`). */
function filmOf(rel: string): string | undefined {
  const [top, name, ...inside] = rel.split('/');
  return top === 'compositions' && inside.length ? `${top}/${name}.tsx` : undefined;
}

/** What places the file `rel` first, in `at` or in what it places: each element on the way down to it. */
function placed(trees: Map<string, TsxTree>, dir: string, at: string, rel: string, on: string[] = []): TsxEl[] | undefined {
  const tree = trees.get(at);
  if (!tree || on.includes(at)) return undefined;
  const from = new Map(
    tsxImports(dir, { rel: at, tree }).flatMap(({ top, rel: file }) => {
      const name = /^\s*import\s+([\w$]+)/.exec(top.src)?.[1];
      return name ? [[name, file] as const] : [];
    }),
  );
  const look = (els: TsxEl[]): TsxEl[] | undefined => {
    for (const el of els) {
      const file = from.get(el.tag);
      if (file === rel) return [el];
      const inner = look(el.children) ?? (file ? placed(trees, dir, file, rel, [...on, at]) : undefined);
      if (inner) return [el, ...inner];
    }
    return undefined;
  };
  return look(tree.root);
}

/** How long the last of `way` shows in the film, and where its origin is halfway through that. */
function shown(way: TsxEl[]): { duration: number; x: number; y: number } {
  // what each one's frames count in: the composition it is in
  let fps = 30;
  const times = way.map((el) => {
    if (el.tag === 'Composition') fps = fpsOf({ root: [el] });
    return { fps, start: timeOf(el, 'start', fps) ?? 0, duration: timeOf(el, 'duration', fps) ?? Infinity };
  });
  const duration = times.reduce((left, w) => Math.min(w.duration, left - w.start), Infinity);
  let t = duration / 2;
  let [x, y] = [0, 0];
  for (const [i, el] of [...way.entries()].reverse()) {
    const now = (k: string, d: number) => {
      const v = valueOf(el.attrs[k] ?? '', times[i]!.fps);
      const n = v.kind === 'number' ? v.n : v.kind === 'keys' && v.numeric ? valueAt(v.stops, t) : d;
      return typeof n === 'number' ? n : d;
    };
    const scale = now('scale', 1);
    [x, y] = [now('x', 0) + x * scale, now('y', 0) + y * scale];
    t += times[i]!.start;
  }
  return { duration, x: Math.round(x), y: Math.round(y) };
}

/** A TSX file as the preview draws it: a composition as it is, a component in a film that places it. `got`: the file and
 * each it imports (`tsxPreview`); `read`: how files are read when not from disk (an older version, a branch). */
export function onItsOwn<T extends EngineFiles>(dir: string, rel: string, got: T, theme = 'light', read?: (rel: string) => string): T {
  if (!('entry' in got)) return got;
  const tree = parseTsx(got.files[got.entry]!);
  if (!tree.root[0] || tree.root[0].tag === 'Composition') return got;
  const base = path.posix.basename(got.entry);
  const entry = path.posix.join(path.posix.dirname(got.entry), `.preview-${base}`);
  return { ...got, entry, files: { ...got.files, [entry]: inFilm(dir, rel, read) ?? componentSource(`./${base}`, previewTiming(tree), theme) } };
}

/** A part where its composition shows it, alone; undefined for a component no composition holds as its part. */
function inFilm(dir: string, rel: string, read?: (rel: string) => string): string | undefined {
  const file = filmOf(rel);
  if (!file || !(read || fs.existsSync(path.join(dir, file)))) return undefined;
  const from = path.resolve(dir).split(path.sep).join('/');
  const trees = new Map<string, TsxTree>();
  for (const [f, text] of Object.entries(sourceFiles(path.join(dir, file), read && { root: dir, read }).files))
    if (isTsxPath(f)) trees.set(path.posix.relative(from, f), parseTsx(text));
  const film = trees.get(file)?.root[0];
  const way = film && placed(trees, dir, file, rel);
  const at = way && shown(way);
  if (!film || !at || !(at.duration > 0)) return undefined;
  const attrs = Object.entries({ ...film.attrs, id: '"preview"', duration: `{${at.duration}}` }).map(([k, v]) => ` ${k}=${v}`);
  return `import Part from "./${path.posix.basename(rel)}";
export default (<Composition${attrs.join('')}>
  <Part id="part" x={${at.x}} y={${at.y}} />
</Composition>);
`;
}
