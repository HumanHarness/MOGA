// A TSX composition (compositions/<name>.tsx) copied between projects, step 4 batch 3 (docs/decisions/gpu-engine.md,
// 1.0 item 1): import_item copies it in with the compositions it imports, the project files it imports (components)
// and the media it names; export_item writes the same into a bundle; update_original writes a copy back over its
// original. Where a copy came from is in its `export const meta` (ops/tsx-meta.ts). ops/exchange.ts sends a TSX
// composition here (TSX_EXCHANGE, which the operation registry gives it).
import fs from 'node:fs';
import path from 'node:path';
import { printTree, type TsxTree } from '../core/tsx-tree.ts';
import { tsxImports as imports } from './tsx-imports.ts';
import { mediaNamed } from '../core/tsx-values.ts';
import type { Origin } from '../core/types.ts';
import { head } from './history.ts';
import { idOf } from './projects.ts';
import type { Project } from './project.ts';
import { metaOf, withMeta } from './tsx-meta.ts';
import { parseTsx } from './tsx-parse.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { behind, formatOf, FORMAT, migrateFrom } from '../core/tsx-migrate.ts';
import { inFormat, movedText } from './format-files.ts';
import type { ImportResult, TsxExchange } from './exchange.ts';

const fileOf = (name: string) => `compositions/${name}.tsx`;
const nameOf = (rel: string) => path.basename(rel, '.tsx');
const posix = (p: string) => p.split(path.sep).join('/');

/** Whether `name` is a TSX composition in the project at `dir`. */
export const isTsxComposition = (dir: string, name: string) => fs.existsSync(path.join(dir, fileOf(name)));

type Read = { rel: string; tree: TsxTree };
const read = (dir: string, rel: string): Read => ({
  rel,
  tree: parseTsx(fs.readFileSync(path.join(dir, rel), 'utf8')),
});

/** A composition, the compositions it imports (each before what imports it), the other project files it imports, the
 * media files it names, and what it imports from outside the project. */
function closure(dir: string, name: string) {
  const comps: Read[] = [];
  const files = new Set<string>();
  const outside = new Set<string>();
  const media = new Set<string>();
  const seen = new Set<string>();
  const visit = (rel: string, up: string[]) => {
    if (up.includes(rel)) throw new Error(`${rel} imports itself`);
    if (seen.has(rel)) return;
    seen.add(rel);
    const r = read(dir, rel);
    for (const im of imports(dir, r)) {
      if (!im.inside) outside.add(im.abs);
      else if (fs.statSync(im.abs, { throwIfNoEntry: false })?.isFile()) visit(im.rel, [...up, rel]);
      else files.add(im.rel);
    }
    for (const m of mediaNamed(r.tree.root)) media.add(m);
    if (/^compositions\/[^/]+\.tsx$/.test(rel)) comps.push(r);
    else files.add(rel);
  };
  visit(fileOf(name), []);
  return { comps, files: [...files], outside: [...outside], media: [...media] };
}

/** A project file another file imports, with the folder it sits in when that is a component's (components/<tag>/). */
const unitOf = (rel: string) => (/^components\/[^/]+\//.test(rel) ? rel.split('/').slice(0, 2).join('/') : rel);

/** A file or folder of a project (a component, components/<tag>/) as it comes into another: each file under it from
 * the unit, with forward slashes, and its bytes, those the format describes moved from format `from` to today's
 * (ops/format-files.ts). */
function unitFiles(dir: string, unit: string, from: string): Map<string, Buffer> {
  const at = path.join(dir, unit);
  const subs = fs.statSync(at).isDirectory()
    ? (fs.readdirSync(at, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(at, f)).isFile()).sort()
    : [''];
  return new Map(
    subs.map((sub) => {
      const bytes = fs.readFileSync(path.join(at, sub));
      const rel = [unit, ...sub.split(path.sep)].filter(Boolean).join('/');
      if (!behind(from) || !inFormat(rel)) return [sub.split(path.sep).join('/'), bytes];
      const text = bytes.toString('utf8');
      const moved = movedText(text, from).text;
      return [sub.split(path.sep).join('/'), moved === text ? bytes : Buffer.from(moved)];
    }),
  );
}

function same(a: string, b: string): boolean {
  const sa = fs.statSync(a, { throwIfNoEntry: false }),
    sb = fs.statSync(b, { throwIfNoEntry: false });
  if (!sa || !sb) return false;
  if (sa.isDirectory() !== sb.isDirectory()) return false;
  if (!sa.isDirectory()) return sa.size === sb.size && fs.readFileSync(a).equals(fs.readFileSync(b));
  const la = fs.readdirSync(a).sort(),
    lb = fs.readdirSync(b).sort();
  return la.join('\0') === lb.join('\0') && la.every((f) => same(path.join(a, f), path.join(b, f)));
}

/** The tree with its root named `name`, its imports of compositions renamed (`names`: old file → new), what it
 * imports from outside the project pointing at the same files from `to`, and its meta's `from` set. */
function retarget(srcDir: string, r: Read, toDir: string, name: string, names: Map<string, string>, from: Origin | undefined): TsxTree {
  const ims = new Map(imports(srcDir, r).map((im) => [im.top.id, im]));
  const tops = r.tree.tops.map((top) => {
    const im = ims.get(top.id);
    if (!im || im.spec.startsWith('@')) return top;
    const target = im.inside ? (names.get(im.rel) ?? im.rel) : null;
    let spec = target ? posix(path.relative('compositions', target)) : posix(path.relative(path.join(toDir, 'compositions'), im.abs));
    if (!spec.startsWith('.')) spec = `./${spec}`;
    return spec === im.spec
      ? top
      : {
          ...top,
          id: 'import:' + spec,
          src: top.src.replace(/(["'])(?:\\.|(?!\1).)*\1(?=\s*;?\s*$)/, () => JSON.stringify(spec)),
        };
  });
  const root = r.tree.root.map((e) => (e.tag === 'Composition' ? { ...e, id: name } : e));
  return withMeta({ ...r.tree, tops, root }, { from });
}

/** import_item of a TSX composition: copied from the project (or unpacked bundle) at `src` into `dst`. */
export function tsxCopyInto(src: Project, dst: Project, name: string, o: { as?: string; from?: Origin } = {}): ImportResult {
  if (path.resolve(src.dir) === path.resolve(dst.dir)) throw new Error(`"${name}" is in this project already`);
  const origin = (n: string): Origin =>
    (n === name && o.from) || {
      project: idOf(src.dir),
      projectName: src.name,
      name: n,
      version: head(src)?.id,
    };
  const result: ImportResult = {
    kind: 'compositions',
    name: '',
    from: origin(name),
    assets: { copied: [], renamed: [], shared: [] },
    components: [],
    media: [],
    strings: {},
    presets: [],
    tokens: [],
    warnings: [],
  };
  const { comps: written, files, outside, media } = closure(src.dir, name);
  // a project or bundle of a format before today's comes in written in today's (core/tsx-migrate.ts)
  const said = (
    JSON.parse(fs.readFileSync(path.join(src.dir, 'moga.json'), 'utf8')) as {
      format?: unknown;
    }
  ).format;
  const from = formatOf(said);
  const comps = behind(from) ? written.map((r) => ({ ...r, tree: migrateFrom(r.tree, from).tree })) : written;
  const taken = (n: string) => dst.list('compositions').includes(n) || fs.existsSync(path.join(dst.dir, fileOf(n)));
  const free = (n: string) => {
    if (!taken(n)) return n;
    for (let k = 2; ; k++) if (!taken(`${n}-${k}`)) return `${n}-${k}`;
  };
  // each imported composition keeps its name, or shares one here that is the same; the composition itself is a copy
  const names = new Map<string, string>();
  const writes: [string, string][] = [];
  for (const r of comps) {
    const own = nameOf(r.rel);
    const isRoot = r.rel === fileOf(name);
    const here = path.join(dst.dir, r.rel);
    if (!isRoot && fs.existsSync(here)) {
      const theirs = withMeta(parseTsx(fs.readFileSync(here, 'utf8')), {
        from: undefined,
      });
      if (printTree(theirs) === printTree(retarget(src.dir, r, dst.dir, own, names, undefined))) continue;
    }
    const to = free(isRoot ? o.as || own : own);
    if (to !== own) names.set(r.rel, fileOf(to));
    writes.push([fileOf(to), printTree(retarget(src.dir, r, dst.dir, to, names, origin(own)))]);
    if (isRoot) result.name = to;
  }
  for (const unit of new Set(files.map(unitOf))) {
    const b = path.join(dst.dir, unit);
    if (!fs.existsSync(path.join(src.dir, unit))) {
      result.warnings.push(`${unit} 在原工程里找不到`);
      continue;
    }
    // a component comes in written in today's format too, and is compared here as it would come in
    const got = unitFiles(src.dir, unit, from);
    if (!fs.existsSync(b)) {
      for (const [sub, bytes] of got) {
        const f = sub ? path.join(b, sub) : b;
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, bytes);
      }
      result.components.push(unit);
    } else {
      const here = unitFiles(dst.dir, unit, FORMAT);
      const differs = here.size !== got.size || [...got].some(([sub, bytes]) => !here.get(sub)?.equals(bytes));
      if (differs) result.warnings.push(`${unit} 这个工程里已有一个不同的版本，保留了这里的：画面可能和原来不一样`);
    }
  }
  for (const f of outside) if (!fs.existsSync(f)) result.warnings.push(`它引用的 ${f} 不在这台电脑上`);
  for (const m of media) {
    const a = path.join(src.dir, m),
      b = path.join(dst.dir, m);
    if (!fs.statSync(a, { throwIfNoEntry: false })?.isFile()) {
      result.warnings.push(m + ' 在原工程里找不到');
      continue;
    }
    result.media.push(m);
    if (fs.existsSync(b) && !same(a, b))
      throw new Error(`${m} is here already and differs from the one in "${result.from.projectName ?? result.from.project}"`);
    if (!fs.existsSync(b)) {
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.copyFileSync(a, b);
    }
  }
  fs.mkdirSync(path.join(dst.dir, 'compositions'), { recursive: true });
  for (const [rel, text] of writes) writeFileAtomic(path.join(dst.dir, rel), text);
  return result;
}

/** export_item of a TSX composition: the composition and what it imports, laid out as a small project in `out`. */
export function tsxExportBundle(p: Project, name: string, out: string, copy: boolean) {
  const { comps, files, outside, media } = closure(p.dir, name);
  const from: Origin = {
    project: idOf(p.dir),
    projectName: p.name,
    name,
    version: head(p)?.id,
  };
  for (const r of comps) {
    const f = path.join(out, r.rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, printTree(retarget(p.dir, r, out, nameOf(r.rel), new Map(), metaOf(r.tree).from)));
  }
  const missing = media.filter((m) => !fs.statSync(path.join(p.dir, m), { throwIfNoEntry: false })?.isFile());
  if (copy) {
    for (const m of media.filter((x) => !missing.includes(x))) {
      fs.mkdirSync(path.dirname(path.join(out, m)), { recursive: true });
      fs.copyFileSync(path.join(p.dir, m), path.join(out, m));
    }
    for (const f of new Set(files.map(unitOf))) if (fs.existsSync(path.join(p.dir, f))) fs.cpSync(path.join(p.dir, f), path.join(out, f), { recursive: true });
  }
  const write = (f: string, v: unknown) => fs.writeFileSync(path.join(out, f), JSON.stringify(v, null, 2) + '\n');
  write('moga.json', { name: p.name, lang: p.sourceLang, format: FORMAT });
  write('moga-bundle.json', { kind: 'compositions', name, from });
  return {
    bundle: out,
    files: comps.length + (copy ? media.length - missing.length + files.length : 0),
    components: files.map(unitOf),
    media: media.filter((m) => !missing.includes(m)),
    languages: [],
    presets: [],
    tokens: [],
    ...(outside.length ? { outside } : {}),
    ...(missing.length ? { missing } : {}),
  };
}

/** Where a TSX composition was copied from. */
export const tsxOrigin = (p: Project, name: string): Origin | undefined => metaOf(read(p.dir, fileOf(name)).tree).from;

/** The copy now follows the original's version `v`. */
export function tsxFollow(p: Project, name: string, v: string | undefined) {
  const r = read(p.dir, fileOf(name));
  const from = metaOf(r.tree).from!;
  writeFileAtomic(path.join(p.dir, r.rel), printTree(withMeta(r.tree, { from: { ...from, version: v } })));
}

/** update_original of a TSX composition: the copy written over its original, under the original's name, with no
 * origin of its own; what it imports from the copy's project points at the same files from there. */
export function tsxPushBack(here: Project, origin: Project, name: string): { project: string; name: string } {
  const r = read(here.dir, fileOf(name));
  const from = metaOf(r.tree).from;
  if (!from) throw new Error(`"${name}" was not copied from another project: there is no original to change`);
  // compositions it imports that are copies of the original project's go back to their names there
  const names = new Map<string, string>();
  for (const im of imports(here.dir, r)) {
    if (!im.inside || !im.rel.startsWith('compositions/') || !fs.existsSync(im.abs)) continue;
    const f = metaOf(read(here.dir, im.rel).tree).from;
    names.set(im.rel, f?.project === from.project ? fileOf(f.name) : im.rel);
  }
  const tree = retarget(here.dir, r, origin.dir, from.name, names, undefined);
  writeFileAtomic(path.join(origin.dir, fileOf(from.name)), printTree(tree));
  return { project: from.project, name: from.name };
}

export const TSX_EXCHANGE: TsxExchange = {
  is: isTsxComposition,
  copyInto: tsxCopyInto,
  exportBundle: tsxExportBundle,
  origin: tsxOrigin,
  follow: tsxFollow,
  pushBack: tsxPushBack,
};
