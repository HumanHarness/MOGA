// A TSX composition (compositions/<name>.tsx) copied between projects, step 4 batch 3 (docs/decisions/gpu-engine.md,
// 1.0 item 1): import_item copies it in with the compositions it imports, the project files it imports (components)
// and the media it names; export_item writes the same into a bundle; update_original writes a copy back over its
// original. Where a copy came from is in its `export const meta` (ops/tsx-meta.ts). ops/exchange.ts sends a TSX
// composition here (TSX_EXCHANGE, which the operation registry gives it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { printTree, type TsxTree } from '../core/tsx-tree.ts';
import { tsxImports as imports } from './tsx-imports.ts';
import { pageMedia } from '../core/media-names.ts';
import { mediaNamed, valueOf } from '../core/tsx-values.ts';
import type { Origin } from '../core/types.ts';
import { head } from './history.ts';
import { idOf } from './projects.ts';
import { folderFiles, setRecord, type PackageRecord } from './packages.ts';
import type { Project } from './project.ts';
import { metaOf, withMeta } from './tsx-meta.ts';
import { parseTsx } from './tsx-parse.ts';
import { hasParts, partsFolder, tsxCompositions, tsxFiles } from './tsx-files.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { behind, FORMAT } from '../core/format-version.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { sortedKeys } from '../core/json-tables.ts';
import { tokensNamed } from '../core/own-tokens.ts';
import { addTokens, flatRefs, kitTokens, tokensNeeded } from './token-carry.ts';
import { MG } from './project.ts';
import type { ImportResult, TsxExchange } from './exchange.ts';

const fileOf = (name: string) => `compositions/${name}.tsx`;
const COMPOSITION = /^compositions\/[^/]+\.tsx$/;
const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
const nameOf = (rel: string) => path.basename(rel, '.tsx');
const posix = (p: string) => p.split(path.sep).join('/');

/** Whether `name` is a TSX composition in the project at `dir`. */
export const isTsxComposition = (dir: string, name: string) => fs.existsSync(path.join(dir, fileOf(name)));

type Read = { rel: string; tree: TsxTree };
const read = (dir: string, rel: string): Read => ({
  rel,
  tree: parseTsx(fs.readFileSync(path.join(dir, rel), 'utf8')),
});

/** The files of the pages a TSX file shows (<Html src>, a page or the folder of its index.html), and the media those
 * pages name. A page in a folder of its own (pages/<name>/) comes with everything beside it: its styles and scripts. */
function pagesNamed(dir: string, tree: TsxTree) {
  const files = new Set<string>();
  const media = new Set<string>();
  const walk = (els: TsxTree['root']) => {
    for (const el of els) {
      walk(el.children);
      const src = el.tag === 'Html' && el.attrs.src !== undefined ? valueOf(el.attrs.src) : null;
      if (src?.kind !== 'text' || /^[a-z]+:/i.test(src.text)) continue;
      const at = path.resolve(dir, src.text.replace(/^\//, ''));
      const page = at.endsWith('.html') ? at : path.join(at, 'index.html');
      const rel = posix(path.relative(dir, page));
      if (rel.startsWith('../') || !fs.existsSync(page)) continue;
      const folder = path.posix.dirname(rel);
      const beside = folder.includes('/')
        ? (fs.readdirSync(path.join(dir, folder), { recursive: true }) as string[]).map((f) => `${folder}/${posix(f)}`)
        : [rel];
      for (const f of beside) if (fs.statSync(path.join(dir, f)).isFile()) files.add(f);
      for (const m of pageMedia(fs.readFileSync(page, 'utf8'))) if (fs.statSync(path.join(dir, m), { throwIfNoEntry: false })?.isFile()) media.add(m);
    }
  };
  walk(tree.root);
  return { files, media };
}

/** A composition, the compositions it imports (each before what imports it), the other project files it imports and
 * the pages it shows, the media files it names, and what it imports from outside the project. With `own`, the
 * compositions it places are only named (`nested`). */
function closure(dir: string, name: string, own = false) {
  const comps: Read[] = [];
  const nested = new Set<string>();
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
      else if (own && im.rel !== fileOf(name) && COMPOSITION.test(im.rel)) nested.add(nameOf(im.rel));
      else if (fs.statSync(im.abs, { throwIfNoEntry: false })?.isFile()) visit(im.rel, [...up, rel]);
      else files.add(im.rel);
    }
    for (const m of mediaNamed(r.tree.root)) media.add(m);
    const pages = pagesNamed(dir, r.tree);
    for (const f of pages.files) files.add(f);
    for (const m of pages.media) media.add(m);
    if (COMPOSITION.test(rel)) comps.push(r);
    else files.add(rel);
  };
  visit(fileOf(name), []);
  return { comps, files: [...files], outside: [...outside], media: [...media], nested: [...nested] };
}

/** A project file another file imports or shows, with the folder it sits in when that is a component's, a page's or an
 * installed package's (components/<tag>/, pages/<name>/, packages/@<scope>/<name>/): a package reads its own fonts and
 * pages from there. */
const unitOf = (rel: string) => /^(?:(?:components|pages)\/[^/]+|packages\/@[^/]+\/[^/]+)(?=\/)/.exec(rel)?.[0] ?? rel;

/** The records of the packages among these units in moga.json (`packages`), by the name each is kept under. */
const recordsOf = (p: Project, units: Iterable<string>): Record<string, PackageRecord> => {
  const all = (p.config as { packages?: Record<string, PackageRecord> }).packages ?? {};
  return Object.fromEntries([...units].map((u) => u.replace(/^(components|packages)\//, '')).flatMap((k) => (all[k] ? [[k, all[k]]] : [])));
};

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

/** Those of `files` that are parts of the composition at `rel` (ops/tsx-files.ts). */
const partsIn = (files: string[], rel: string) => files.filter((f) => f.startsWith(`${partsFolder(rel)}/`) && f.endsWith('.tsx'));

/** A composition going to `now` in the project at `to`, with its parts going with it: each file's path there and its
 * text. */
function carried(srcDir: string, r: Read, parts: Read[], toDir: string, now: string, names: Map<string, string>, from: Origin | undefined): [string, string][] {
  const there = new Map(names);
  for (const f of parts) there.set(f.rel, partsFolder(now) + f.rel.slice(partsFolder(r.rel).length));
  return [
    [now, printTree(retarget(srcDir, r, toDir, now, there, from))],
    ...parts.map((f): [string, string] => [there.get(f.rel)!, printTree(retarget(srcDir, f, toDir, there.get(f.rel)!, there, undefined))]),
  ];
}

const write = (dir: string, files: [string, string][]) => {
  for (const [rel, text] of files) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileAtomic(path.join(dir, rel), text);
  }
};

/** The tree of a file going to `now`: a composition's root named after it, its imports of compositions and parts where
 * they are there (`names`: old file → new), what it imports from outside the project pointing at the same files from
 * `toDir`, and its meta's `from` set. */
function retarget(srcDir: string, r: Read, toDir: string, now: string, names: Map<string, string>, from: Origin | undefined): TsxTree {
  const name = nameOf(now);
  const folder = path.posix.dirname(now);
  const ims = new Map(imports(srcDir, r).map((im) => [im.top.id, im]));
  const tops = r.tree.tops.map((top) => {
    const im = ims.get(top.id);
    if (!im || im.spec.startsWith('@')) return top;
    const target = im.inside ? (names.get(im.rel) ?? im.rel) : null;
    let spec = target ? path.posix.relative(folder, target) : posix(path.relative(path.join(toDir, folder), im.abs));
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
  const tree = { ...r.tree, tops, root };
  return root.some((e) => e.tag === 'Composition') ? withMeta(tree, { from }) : tree;
}

/** What a composition of an earlier format brings, in today's: the compositions, and the components' files in a folder of
 * their own (`tmp`) laid out as in the project. */
function inToday(dir: string, comps: Read[], files: string[], said: unknown) {
  const parts = files.filter((f) => f.endsWith('.tsx') && fs.existsSync(path.join(dir, f))).map((f) => read(dir, f));
  const folders = new Set(['components', ...[...comps, ...parts].map((f) => path.posix.dirname(f.rel))]);
  const beside = [...folders]
    .filter((d) => fs.existsSync(path.join(dir, d)))
    .flatMap((d) => (fs.readdirSync(path.join(dir, d), { recursive: true }) as string[]).map((f) => `${d}/${f.split(path.sep).join('/')}`))
    .filter((f) => f.endsWith('.tsx'));
  const now = upgrade(
    [...comps, ...parts].map((f) => ({ path: f.rel, tree: f.tree })),
    said,
    beside,
  );
  const own = now.files.map((f): Read => ({ rel: f.path, tree: f.tree }));
  const isComp = (f: Read) => path.posix.dirname(f.rel) === 'compositions';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-today-'));
  const units = new Set(files.map(unitOf));
  for (const u of units) if (fs.existsSync(path.join(dir, u))) fs.cpSync(path.join(dir, u), path.join(tmp, u), { recursive: true });
  for (const f of own.filter((f) => !isComp(f))) {
    fs.mkdirSync(path.dirname(path.join(tmp, f.rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, f.rel), printTree(f.tree));
  }
  return { comps: own.filter(isComp), files: [...new Set([...files, ...own.filter((f) => !isComp(f)).map((f) => f.rel)])], tmp, notes: now.notes };
}

/** The tokens these files of the project at `dir` name, as the refs `tokensNeeded` reads. */
const tokensOf = (dir: string, files: string[]) => [
  ...new Set(
    files
      .filter((f) => f.endsWith('.tsx') && fs.existsSync(path.join(dir, f)))
      .flatMap((f) => tokensNamed(fs.readFileSync(path.join(dir, f), 'utf8')))
      .map((name) => `{${name}}`),
  ),
];

/** The translations the project has of what these files say (their attributes' text and the strings in their code), by
 * language. */
function translationsOf(p: Project, files: string[]): Record<string, Record<string, string>> {
  const said = new Set<string>();
  const walk = (els: TsxTree['root']) => {
    for (const el of els) {
      for (const src of Object.values(el.attrs)) {
        const v = valueOf(src);
        if (v.kind === 'text') said.add(v.text);
        else for (const [, text] of src.matchAll(STRING)) said.add(text!);
      }
      walk(el.children);
    }
  };
  for (const f of files) {
    if (!f.endsWith('.tsx') || !fs.existsSync(path.join(p.dir, f))) continue;
    const { tree } = read(p.dir, f);
    walk(tree.root);
    for (const top of tree.tops) for (const [, text] of top.src.matchAll(STRING)) said.add(text!);
  }
  const out: Record<string, Record<string, string>> = {};
  for (const lang of p.langs()) {
    if (!fs.existsSync(p.localeFile(lang))) continue;
    const mine = Object.entries(p.messages(lang)).filter(([source]) => said.has(source));
    if (mine.length) out[lang] = Object.fromEntries(mine);
  }
  return out;
}
const STRING = /["']((?:[^"'\\\n]|\\.)*)["']/g;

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
    name: '',
    from: origin(name),
    components: [],
    media: [],
    strings: {},
    tokens: [],
    warnings: [],
  };
  const { comps: written, files, outside, media } = closure(src.dir, name);
  // a project or bundle of a format before today's comes in written in today's (core/tsx-upgrade.ts)
  const said = (JSON.parse(fs.readFileSync(path.join(src.dir, 'moga.json'), 'utf8')) as { format?: unknown }).format;
  const today = behind(said) ? inToday(src.dir, written, files, said) : { comps: written, files, tmp: undefined, notes: [] };
  const comps = today.comps;
  result.warnings.push(...today.notes);
  const taken = (n: string) => dst.list('compositions').includes(n) || fs.existsSync(path.join(dst.dir, fileOf(n))) || hasParts(dst.dir, fileOf(n));
  const free = (n: string) => {
    if (!taken(n)) return n;
    for (let k = 2; ; k++) if (!taken(`${n}-${k}`)) return `${n}-${k}`;
  };
  // each imported composition keeps its name, or shares one here that is the same; the composition itself is a copy
  const names = new Map<string, string>();
  const writes: [string, string][] = [];
  const parts = new Set<string>();
  for (const r of comps) {
    const own = nameOf(r.rel);
    const isRoot = r.rel === fileOf(name);
    const its = partsIn(today.files, r.rel).map((f) => read(today.tmp ?? src.dir, f));
    for (const f of its) parts.add(f.rel);
    const here = (f: string) => {
      const file = path.join(dst.dir, f);
      return fs.existsSync(file) ? printTree(withMeta(parseTsx(fs.readFileSync(file, 'utf8')), { from: undefined })) : undefined;
    };
    if (!isRoot && carried(src.dir, r, its, dst.dir, r.rel, names, undefined).every(([f, text]) => here(f) === text)) continue;
    const to = free(isRoot ? o.as || own : own);
    if (to !== own) names.set(r.rel, fileOf(to));
    writes.push(...carried(src.dir, r, its, dst.dir, fileOf(to), names, origin(own)));
    if (isRoot) result.name = to;
  }
  for (const unit of new Set(today.files.filter((f) => !parts.has(f)).map(unitOf))) {
    const now = path.join(today.tmp ?? src.dir, unit);
    const a = fs.existsSync(now) ? now : path.join(src.dir, unit),
      b = path.join(dst.dir, unit);
    if (!fs.existsSync(a)) result.warnings.push(`${unit} 在原工程里找不到`);
    else if (!fs.existsSync(b)) {
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.cpSync(a, b, { recursive: true });
      for (const [k, rec] of Object.entries(recordsOf(src, [unit]))) setRecord(dst, k, rec);
      result.components.push(unit);
    } else if (!same(a, b)) result.warnings.push(`${unit} 这个工程里已有一个不同的版本，保留了这里的：画面可能和原来不一样`);
  }
  if (today.tmp) fs.rmSync(today.tmp, { recursive: true, force: true });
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
  write(dst.dir, writes);
  for (const [lang, theirs] of Object.entries(translationsOf(src, [...written.map((r) => r.rel), ...files]))) {
    if (lang === dst.sourceLang) continue;
    const here = dst.messages(lang);
    const add = Object.entries(theirs).filter(([source]) => !(source in here));
    for (const [source, text] of Object.entries(theirs))
      if (source in here && here[source] !== text) result.warnings.push(`${lang}「${source}」这里已有译文「${here[source]}」，保留了这里的`);
    if (!add.length) continue;
    dst.putMessages(lang, { ...here, ...Object.fromEntries(add) });
    result.strings[lang] = add.length;
  }
  // the project's own tokens it names: one not here comes with it, one here with another value stays as it is here
  const refs = tokensOf(src.dir, [...written.map((r) => r.rel), ...files]);
  const mine = MG.flattenTokens(dst.tokens());
  const theirs = MG.flattenTokens(src.tokens());
  const add = tokensNeeded(src, refs, mine);
  addTokens(dst, add);
  result.tokens = flatRefs(add);
  for (const ref of refs) {
    const [a, b] = [mine[ref.slice(1, -1)], theirs[ref.slice(1, -1)]];
    if (a && b && !isDeepStrictEqual(a, b)) result.warnings.push(`${ref} 在这里的值不同，保留了这里的：画面可能和原来不一样`);
  }
  return result;
}

/** export_item of a TSX composition: the composition and what it imports, laid out as a small project in `out`. */
export function tsxExportBundle(p: Project, name: string, out: string) {
  const { comps, files: all, outside, media } = closure(p.dir, name);
  const from: Origin = {
    project: idOf(p.dir),
    projectName: p.name,
    name,
    version: head(p)?.id,
  };
  const parts = comps.flatMap((r) => partsIn(all, r.rel));
  const files = all.filter((f) => !parts.includes(f));
  for (const r of comps) {
    const its = partsIn(parts, r.rel).map((f) => read(p.dir, f));
    write(out, carried(p.dir, r, its, out, r.rel, new Map(), metaOf(r.tree).from));
  }
  const missing = media.filter((m) => !fs.statSync(path.join(p.dir, m), { throwIfNoEntry: false })?.isFile());
  for (const m of media.filter((x) => !missing.includes(x))) {
    fs.mkdirSync(path.dirname(path.join(out, m)), { recursive: true });
    fs.copyFileSync(path.join(p.dir, m), path.join(out, m));
  }
  for (const f of new Set(files.map(unitOf))) if (fs.existsSync(path.join(p.dir, f))) fs.cpSync(path.join(p.dir, f), path.join(out, f), { recursive: true });
  const tokens = tokensNeeded(p, tokensOf(p.dir, [...comps.map((r) => r.rel), ...all]), kitTokens());
  const named = flatRefs(tokens);
  const packages = recordsOf(p, files.map(unitOf));
  const said = translationsOf(p, [...comps.map((r) => r.rel), ...all]);
  write(out, [
    [
      'moga.json',
      json({
        name: p.name,
        lang: p.sourceLang,
        format: FORMAT,
        ...(named.length ? { tokens: 'tokens.json' } : {}),
        ...(Object.keys(packages).length ? { packages } : {}),
      }),
    ],
    ...(named.length ? [['tokens.json', json(tokens)] as [string, string]] : []),
    ...Object.entries(said).map(([lang, m]): [string, string] => [`locales/${lang}.json`, json(sortedKeys(m))]),
    ['moga-bundle.json', json({ kind: 'compositions', name, from })],
  ]);
  return {
    bundle: out,
    files: comps.length + parts.length + media.length - missing.length + files.length,
    components: [...new Set(files.map(unitOf))],
    media: media.filter((m) => !missing.includes(m)),
    languages: Object.keys(said),
    tokens: named,
    ...(outside.length ? { outside } : {}),
    ...(missing.length ? { missing } : {}),
  };
}

/** One composition on its own, as a Hub package carries it (ops/bundle-compositions.ts): its file and parts without where
 * it was copied from, the components, packages and pages it uses, the project tokens it names and a moga.json that says
 * its format, by path. The same composition gives the same bytes in the project it was made in and in one that
 * imported it. The compositions it places (`nested`) and its media are items of their own. */
function ownFiles(p: Project, name: string) {
  const { comps, files: all, media, nested } = closure(p.dir, name, true);
  const r = comps[0]!;
  const parts = partsIn(all, r.rel);
  const out: Record<string, Uint8Array> = {};
  const text = (rel: string, s: string) => (out[rel] = new TextEncoder().encode(s));
  const its = parts.map((f) => read(p.dir, f));
  for (const [rel, s] of carried(p.dir, r, its, p.dir, r.rel, new Map(), undefined)) text(rel, s);
  const units = new Set(all.filter((f) => !parts.includes(f)).map(unitOf));
  for (const u of units) {
    const at = path.join(p.dir, u);
    const stat = fs.statSync(at, { throwIfNoEntry: false });
    if (stat?.isDirectory()) for (const [f, b] of Object.entries(folderFiles(at))) out[`${u}/${f}`] = b;
    else if (stat) out[u] = new Uint8Array(fs.readFileSync(at));
  }
  const tokens = tokensNeeded(p, tokensOf(p.dir, [r.rel, ...all]), kitTokens());
  const hasTokens = flatRefs(tokens).length > 0;
  if (hasTokens) text('tokens.json', json(tokens));
  for (const [lang, m] of Object.entries(translationsOf(p, [r.rel, ...all]))) text(`locales/${lang}.json`, json(sortedKeys(m)));
  const packages = recordsOf(p, units);
  text('moga.json', json({ format: FORMAT, ...(hasTokens ? { tokens: 'tokens.json' } : {}), ...(Object.keys(packages).length ? { packages } : {}) }));
  const { title, description } = metaOf(r.tree);
  return { files: out, media, nested, said: { ...(title ? { title } : {}), ...(description ? { description } : {}) } };
}

/** This project's compositions that `others` have copies of (import_item), by name, with each copy. */
export function usedElsewhere(p: Project, others: Project[]): Map<string, { project: string; projectName: string; as: string }[]> {
  const id = idOf(p.dir);
  const out = new Map<string, { project: string; projectName: string; as: string }[]>();
  for (const o of others)
    for (const rel of tsxCompositions(o.dir)) {
      const text = fs.readFileSync(path.join(o.dir, rel), 'utf8');
      if (!text.includes(id)) continue;
      const from = metaOf(parseTsx(text)).from;
      if (from?.project !== id) continue;
      out.set(from.name, [...(out.get(from.name) ?? []), { project: idOf(o.dir), projectName: o.name, as: nameOf(rel) }]);
    }
  return out;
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
  const parts = partsIn(tsxFiles(here.dir), r.rel).map((f) => read(here.dir, f));
  for (const im of [r, ...parts].flatMap((f) => imports(here.dir, f))) {
    if (!im.inside || !im.rel.startsWith('compositions/') || parts.some((f) => f.rel === im.rel) || !fs.existsSync(im.abs)) continue;
    const f = metaOf(read(here.dir, im.rel).tree).from;
    names.set(im.rel, f?.project === from.project ? fileOf(f.name) : im.rel);
  }
  const to = fileOf(from.name);
  fs.rmSync(path.join(origin.dir, partsFolder(to)), { recursive: true, force: true });
  write(origin.dir, carried(here.dir, r, parts, origin.dir, to, names, undefined));
  return { project: from.project, name: from.name };
}

export const TSX_EXCHANGE: TsxExchange = {
  is: isTsxComposition,
  copyInto: tsxCopyInto,
  own: ownFiles,
};
