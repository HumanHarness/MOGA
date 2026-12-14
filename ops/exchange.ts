// Moving work between projects (FR1): a composition or an asset copied from another project, or from a bundle on disk,
// with the assets its layers use and the media files it points at. A copy is the project's own from then on: changing
// it never touches the original, and the original changing never moves it. It remembers where it came from
// ({ project, name, version }), so a library can say what was taken from where, and what of its own others use.
//   bundle  <dir>/<name>.moga/  moga-bundle.json { kind, name, from }, compositions/ or assets/, assets/, media/,
//           locales/<lang>.json (the translations of its strings), tokens.json (the project tokens it names),
//           TASTE.md (the motion presets it names that MOGA's default style lacks), components/<tag>/ (the project's
//           components its layers draw)
// What travels with an item: the assets its layers use, the components they draw (components/<tag>/, with its package
// record when it came from one; one already here stays as it is), the media files it points at, the translations of its
// readable strings and the project tokens it names ({brand.*}, {site.<name>.*}, a taste's own) that MOGA does not
// define, and the motion presets its taste defines (carried in a copied composition's own motion map). Translations
// and tokens already here win; what is missing is added.
// An asset of the same name that is already here and the same is shared; one that differs is copied under a new
// name (<name>-2, …) and the copied layers point at it, so nothing of this project changes by importing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { idOf, listProjects } from './projects.ts';
import { Project as ProjectClass } from './project.ts';
import { head } from './history.ts';
import { MG, REPO, type Project } from './project.ts';
import { mergeTaste, readTaste, type TasteMerge } from './taste.ts';
import { componentsDir } from './components.ts';
import { folderHash, records, setRecord } from './packages.ts';
import { collectText } from '../core/i18n.ts';
import { resolveMedia } from './media-ids.ts';
import type { Asset, Doc, Layer, MotionPreset, Origin, TokenTree } from '../core/types.ts';

export type Kind = 'compositions' | 'assets';
export type ImportResult = {
  kind: Kind;
  name: string;
  from: Origin;
  /** Assets copied in (renamed: [from, to]), and the ones that were here already and the same. */
  assets: { copied: string[]; renamed: [string, string][]; shared: string[] };
  /** The project components its layers draw that were copied in (components/<tag>/). */
  components: string[];
  media: string[];
  /** Translations added here, per language (one already here is kept). */
  strings: Record<string, number>;
  /** Motion presets of the original's taste the copy carries in its own motion map (a composition). */
  presets: string[];
  /** Project tokens added to this project's own tokens. */
  tokens: string[];
  /** What came over but may not read the same here. */
  warnings: string[];
};

/** How a TSX composition is copied (ops/tsx-exchange.ts, which reads TSX with live sync's reader): given here by the
 * operation registry (ops/registry/tsx-ops.ts), so this file reads no TSX itself. */
export type TsxExchange = {
  is: (dir: string, name: string) => boolean;
  copyInto: (src: Project, dst: Project, name: string, o: { as?: string; from?: Origin }) => ImportResult;
  exportBundle: (p: Project, name: string, out: string, copy: boolean) => ReturnType<typeof exportBundle>;
  origin: (p: Project, name: string) => Origin | undefined;
  follow: (p: Project, name: string, v: string | undefined) => void;
  pushBack: (here: Project, origin: Project, name: string) => { project: string; name: string };
};
let tsx: TsxExchange | null = null;
export const useTsxExchange = (x: TsxExchange) => {
  tsx = x;
};
const tsxIn = (kind: Kind, dir: string, name: string) => (kind === 'compositions' && tsx?.is(dir, name) ? tsx : null);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const strip = <T extends { from?: Origin }>(x: T) => {
  const { from: _f, ...rest } = x;
  return rest;
};

/** The assets a composition's layers use. */
export function assetsUsed(doc: Doc): string[] {
  const out = new Set<string>();
  for (const { layer: l } of MG.docLayers(doc)) if (l.use) out.add(l.use);
  return [...out];
}
/** The tags of the project's own components that any layer in a document draws. */
export function componentsUsed(p: Project, v: unknown, out = new Set<string>()): string[] {
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const o = x as { type?: unknown; props?: { tag?: unknown } };
      if (o.type === 'component' && typeof o.props?.tag === 'string') out.add(o.props.tag);
      Object.values(x).forEach(walk);
    }
  };
  walk(v);
  return [...out].filter((t) => fs.existsSync(path.join(componentsDir(p.dir), t))).sort();
}
/** Copies components/<tag>/ from one project to another, with its package record, unless one is there already. */
function copyComponent(src: Project, dst: Project, tag: string): 'copied' | 'same' | 'differs' {
  const a = path.join(componentsDir(src.dir), tag),
    b = path.join(componentsDir(dst.dir), tag);
  if (fs.existsSync(b)) return folderHash(src.dir, tag) === folderHash(dst.dir, tag) ? 'same' : 'differs';
  fs.cpSync(a, b, { recursive: true });
  const rec = records(src)[tag];
  if (rec) setRecord(dst, tag, rec);
  return 'copied';
}

/** Paths under media/ that any string in a document points at (`/media/x.webp` as layers write it, or `media/x.webp`). */
export function mediaIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    const m = v.replace(/^\//, '');
    if (m.startsWith('media/') && !m.includes('..')) out.add(m);
  } else if (Array.isArray(v)) v.forEach((x) => mediaIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => mediaIn(x, out));
  return out;
}

/** A name not taken in `kind`: `name`, else name-2, name-3, … */
function free(p: Project, kind: Kind, name: string): string {
  const taken = new Set(p.list(kind));
  if (!taken.has(name)) return name;
  for (let k = 2; ; k++) if (!taken.has(`${name}-${k}`)) return `${name}-${k}`;
}

/** The item with the assets it uses, as one doc: what its strings and token names are read from. */
/** The item with every asset it uses, its files named by path (media ids are the project's own: another project gives
 * the files its own ids when it reads them). */
function itemDoc(p: Project, kind: Kind, name: string): Doc {
  return resolveMedia(p.dir, wholeOf(p, kind, name));
}
/** A composition with every asset it uses, its files named by path. */
export const wholeDoc = (p: Project, name: string): Doc => itemDoc(p, 'compositions', name);
function wholeOf(p: Project, kind: Kind, name: string): Doc {
  if (kind === 'assets') return { assets: { [name]: p.get('assets', name) }, elements: [] } as unknown as Doc;
  const doc = p.get('compositions', name);
  const assets = Object.fromEntries(
    assetsUsed(doc)
      .filter((a) => p.list('assets').includes(a))
      .map((a) => [a, p.get('assets', a)]),
  );
  return { ...doc, assets: { ...assets, ...doc.assets } };
}

/** The translations of the item's strings, per language of `p` that has any. */
function stringsOf(p: Project, doc: Doc): Record<string, Record<string, string>> {
  const used = [...collectText(doc, p.components()).keys()];
  const out: Record<string, Record<string, string>> = {};
  for (const lang of p.langs().filter((l) => l !== p.sourceLang)) {
    const m = p.messages(lang);
    const mine = Object.fromEntries(used.filter((k) => typeof m[k] === 'string').map((k) => [k, m[k]]));
    if (Object.keys(mine).length) out[lang] = mine;
  }
  return out;
}

const refsIn = (v: unknown, out = new Set<string>()): Set<string> => {
  if (typeof v === 'string') for (const m of v.matchAll(/\{([^{}\s]+)\}/g)) out.add(m[1]);
  else if (Array.isArray(v)) v.forEach((x) => refsIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => refsIn(x, out));
  return out;
};
const nodeAt = (tree: TokenTree, ref: string): unknown => ref.split('.').reduce<any>((n, k) => (n && typeof n === 'object' ? n[k] : undefined), tree);
const setAt = (tree: TokenTree, ref: string, v: unknown) => {
  const ks = ref.split('.');
  let n: any = tree;
  for (const k of ks.slice(0, -1)) n = n[k] && typeof n[k] === 'object' ? n[k] : (n[k] = {});
  n[ks.at(-1)!] = v;
};
/** Every token MOGA itself defines (M3 Expressive's and video's): these never travel. */
const kitTokens = () =>
  MG.flattenTokens(
    MG.mergeTokens(
      JSON.parse(fs.readFileSync(path.join(REPO, 'tokens/m3e.json'), 'utf8')),
      JSON.parse(fs.readFileSync(path.join(REPO, 'tokens/tokens.json'), 'utf8')),
    ),
  );
/**
 * The token nodes from `p` that `v` names and `known` lacks, with the ones those alias in turn: a project's own
 * colours ({brand.*}), a site's ({site.<name>.*}), a taste's.
 */
function tokensNeeded(p: Project, v: unknown, known: Record<string, unknown>): TokenTree {
  const tree = p.tokens();
  const out: TokenTree = {};
  const todo = [...refsIn(v)];
  const seen = new Set<string>();
  while (todo.length) {
    const ref = todo.pop()!;
    if (seen.has(ref) || ref in known) continue;
    seen.add(ref);
    const node = nodeAt(tree, ref);
    if (!node || typeof node !== 'object' || !('$value' in node)) continue;
    setAt(out, ref, node);
    todo.push(...refsIn(node));
  }
  return out;
}
/** The motion presets a document names (layers', the camera's and its assets' motion lists). */
function presetsUsed(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => presetsUsed(x, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      if (k === 'motion' && Array.isArray(x)) for (const m of x) if (m && typeof m.use === 'string') out.add(m.use);
      presetsUsed(x, out);
    }
  return out;
}
/** The presets the item names that `theirs` (a taste) defines and `mine` lacks or defines otherwise; the doc's own travel with it. */
function presetsToBring(whole: Doc, theirs: Record<string, MotionPreset>, mine: Record<string, MotionPreset>): Record<string, MotionPreset> {
  const out: Record<string, MotionPreset> = {};
  for (const n of presetsUsed(whole)) if (!whole.motion?.[n] && theirs[n] && !same(theirs[n], mine[n])) out[n] = theirs[n];
  return out;
}
const flatRefs = (tree: TokenTree): string[] => Object.keys(MG.flattenTokens(tree));

/** Adds token nodes to the project's own tokens file (moga.json "tokens"; tokens.json when it has none). */
function addTokens(p: Project, add: TokenTree): void {
  if (!flatRefs(add).length) return;
  if (!p.config.tokens) {
    p.config.tokens = 'tokens.json';
    const f = path.join(p.dir, 'moga.json');
    const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
    fs.writeFileSync(f, JSON.stringify({ ...cfg, tokens: p.config.tokens }, null, 2) + '\n');
  }
  const f = path.resolve(p.dir, p.config.tokens);
  const own = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(MG.mergeTokens(own, add), null, 2) + '\n');
}

/** Copies one composition or asset from `src` (a project, or an unpacked bundle laid out like one) into `dst`. */
export function copyInto(src: Project, dst: Project, kind: Kind, name: string, o: { as?: string; from?: Origin } = {}): ImportResult {
  const t = tsxIn(kind, src.dir, name);
  if (t) return t.copyInto(src, dst, name, o);
  const names = new Map<string, string>();
  const dependencies = kind === 'compositions' ? compositionDependencies(src, name) : [];
  const copies = dependencies.map((child) => {
    const copy = copyDefinition(src, dst, kind, child, {}, names);
    names.set(child, copy.name);
    return copy;
  });
  const result = copyDefinition(src, dst, kind, name, o, names);
  for (const child of copies) {
    for (const key of ['components', 'media', 'tokens', 'presets', 'warnings'] as const) result[key] = [...new Set([...result[key], ...child[key]])];
    for (const key of ['copied', 'shared'] as const) result.assets[key] = [...new Set([...result.assets[key], ...child.assets[key]])];
    result.assets.renamed.push(...child.assets.renamed);
    for (const [lang, n] of Object.entries(child.strings)) result.strings[lang] = (result.strings[lang] ?? 0) + n;
  }
  return result;
}

function compositionDependencies(p: Project, root: string) {
  const done = new Set<string>(),
    visiting = new Set<string>(),
    files = new Set(p.list('compositions'));
  function visit(name: string) {
    if (done.has(name) || !files.has(name)) return;
    if (visiting.has(name)) throw new Error(`composition "${name}" nests itself`);
    visiting.add(name);
    MG.nestedNames(wholeOf(p, 'compositions', name)).forEach(visit);
    visiting.delete(name);
    done.add(name);
  }
  visit(root);
  done.delete(root);
  return [...done];
}

function copyDefinition(src: Project, dst: Project, kind: Kind, name: string, o: { as?: string; from?: Origin }, names: Map<string, string>): ImportResult {
  if (path.resolve(src.dir) === path.resolve(dst.dir)) throw new Error(`"${name}" is in this project already`);
  const from: Origin = o.from ?? { project: idOf(src.dir), projectName: src.name, name, version: head(src)?.id };
  const result: ImportResult = {
    kind,
    name: '',
    from,
    assets: { copied: [], renamed: [], shared: [] },
    components: [],
    media: [],
    strings: {},
    presets: [],
    tokens: [],
    warnings: [],
  };
  const whole = itemDoc(src, kind, name);
  // the assets first, so the composition can point at whatever name each one ends up with
  const rename = new Map<string, string>();
  const wanted = kind === 'compositions' ? assetsUsed(src.get('compositions', name)) : [];
  for (const a of wanted) {
    if (!src.list('assets').includes(a)) continue;
    const theirs = src.get('assets', a);
    if (dst.list('assets').includes(a) && same(strip(dst.get('assets', a)), strip(theirs))) {
      result.assets.shared.push(a);
      continue;
    }
    const to = free(dst, 'assets', a);
    dst.put('assets', to, { ...theirs, from: { ...from, name: a } } satisfies Asset);
    if (to === a) result.assets.copied.push(a);
    else {
      result.assets.renamed.push([a, to]);
      rename.set(a, to);
    }
  }
  const target = free(dst, kind, o.as || name);
  // motion presets its taste defines and this project's does not (or defines otherwise): a composition carries them
  // in its own motion map, which wins over the taste; an asset has none, so the person adds them to TASTE.md
  const bring = presetsToBring(whole, src.taste().motion, dst.taste().motion);
  result.presets = Object.keys(bring);
  if (result.presets.length) whole.motion = { ...bring, ...whole.motion };
  if (kind === 'compositions') {
    const doc = resolveMedia(src.dir, structuredClone(src.get('compositions', name)));
    if (result.presets.length) doc.motion = { ...bring, ...doc.motion };
    for (const { layer: l } of MG.docLayers(doc, false)) {
      if (l.use && rename.has(l.use)) l.use = rename.get(l.use);
      const child = l.props?.composition;
      if (l.type === 'composition' && typeof child === 'string' && names.has(child)) l.props = { ...l.props, composition: names.get(child)! };
    }
    // its notes are a conversation about the original (the original project's library), not about this copy
    doc.meta = { ...doc.meta, from };
    dst.put('compositions', target, doc);
  } else {
    const a = resolveMedia(src.dir, src.get('assets', name));
    dst.put('assets', target, { ...a, from });
    for (const n of result.presets)
      result.warnings.push(`动效预设「${n}」这个工程${dst.taste().motion[n] ? '的定义不同' : '没有'}：要它动得和原来一样，把它加进 TASTE.md 的 motion.presets`);
  }
  // the components its layers draw: one of the same tag here already stays (it may be this project's own version)
  for (const tag of componentsUsed(src, whole)) {
    const r = copyComponent(src, dst, tag);
    if (r === 'copied') result.components.push(tag);
    else if (r === 'differs') result.warnings.push(`组件 <${tag}> 这个工程里已有一个不同的版本，保留了这里的：画面可能和原来不一样`);
  }
  // the media of the item and of every asset it uses (shared ones too: their files may not be here)
  result.media = [...mediaIn(whole)];
  // translations of its strings: one already here stays
  if (src.sourceLang !== dst.sourceLang)
    result.warnings.push(`它的文字是 ${src.sourceLang} 写的，这个工程的源语言是 ${dst.sourceLang}：译文按原文对应，可能要重新翻译`);
  for (const [lang, m] of Object.entries(stringsOf(src, whole))) {
    if (lang === dst.sourceLang) continue;
    const here = dst.messages(lang);
    const add = Object.entries(m).filter(([k]) => !(k in here));
    for (const [k, v] of Object.entries(m)) if (k in here && here[k] !== v) result.warnings.push(`${lang}「${k}」这里已有译文「${here[k]}」，保留了这里的`);
    if (add.length) {
      dst.putMessages(lang, { ...here, ...Object.fromEntries(add) });
      result.strings[lang] = add.length;
    }
  }
  // project tokens it names that are not defined here
  const add = tokensNeeded(src, whole, MG.flattenTokens(dst.tokens()));
  addTokens(dst, add);
  result.tokens = flatRefs(add);
  const here = MG.flattenTokens(dst.tokens());
  for (const ref of refsIn(whole))
    if (!(ref in here) && /^[a-z]/i.test(ref) && ref.includes('.')) result.warnings.push(`{${ref}} 在这里没有定义，原工程里也找不到`);
  // media: copied when it is not here; one of the same path that differs is a conflict the person settles
  for (const m of result.media) {
    const a = path.join(src.dir, m),
      b = path.join(dst.dir, m);
    if (!fs.existsSync(a)) continue;
    if (fs.existsSync(b) && fs.statSync(a).size !== fs.statSync(b).size)
      throw new Error(`${m} is here already and differs from the one in "${from.projectName ?? from.project}"`);
    if (!fs.existsSync(b)) {
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.copyFileSync(a, b);
    }
  }
  result.name = target;
  return result;
}

/** Writes a composition or an asset with everything it needs to <dir>/<name>.moga/, for another project to import. */
export function exportBundle(
  p: Project,
  kind: Kind,
  name: string,
  dir: string,
  /** false: only the documents, translations, tokens and presets, not the media and component files (a bundle item
   * carries those as items of their own: bundle-compositions.ts) */
  copy = true,
): {
  bundle: string;
  files: number;
  components: string[];
  media: string[];
  languages: string[];
  presets: string[];
  tokens: string[];
  /** a TSX composition's imports of files outside its project, which the bundle does not carry */
  outside?: string[];
  missing?: string[];
} {
  const out = path.resolve(dir, `${name}.moga`);
  if (fs.existsSync(out)) throw new Error(`${out} exists already`);
  const t = tsxIn(kind, p.dir, name);
  if (t) return t.exportBundle(p, name, out, copy);
  const doc = p.get(kind as 'compositions', name) as Doc | Asset;
  const from: Origin = { project: idOf(p.dir), projectName: p.name, name, version: head(p)?.id };
  const files: [string, string][] = [];
  // the documents are written with their files' paths: the bundle is read as a small project of its own
  const docs: [string, unknown][] = [[path.join(out, kind, `${name}.json`), doc]];
  const dependencies = copy && kind === 'compositions' ? compositionDependencies(p, name) : [];
  const definitions = dependencies.map((n) => wholeDoc(p, n));
  if (kind === 'compositions') {
    dependencies.forEach((n) => docs.push([path.join(out, kind, `${n}.json`), p.get(kind, n)]));
    for (const a of new Set([doc as Doc, ...definitions].flatMap(assetsUsed)))
      if (p.list('assets').includes(a)) docs.push([path.join(out, 'assets', `${a}.json`), p.get('assets', a)]);
  }
  for (const [f, v] of docs) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(resolveMedia(p.dir, v), null, 2) + '\n');
  }
  const whole = itemDoc(p, kind, name);
  if (dependencies.length) whole.precomps = Object.fromEntries(dependencies.map((n, i) => [n, definitions[i]!]));
  const missing: string[] = [];
  for (const m of mediaIn(whole))
    if (fs.existsSync(path.join(p.dir, m))) files.push([path.join(p.dir, m), path.join(out, m)]);
    else missing.push(m);
  for (const [a, b] of copy ? files : []) {
    fs.mkdirSync(path.dirname(b), { recursive: true });
    fs.copyFileSync(a, b);
  }
  const components = componentsUsed(p, whole);
  for (const tag of copy ? components : []) fs.cpSync(path.join(componentsDir(p.dir), tag), path.join(out, 'components', tag), { recursive: true });
  const packages = Object.fromEntries(Object.entries(records(p)).filter(([t]) => components.includes(t)));
  const write = (f: string, v: unknown) => {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), JSON.stringify(v, null, 2) + '\n');
  };
  // the presets its taste defines beyond MOGA's default style travel as the bundle's own TASTE.md (JSON is YAML)
  const presets = presetsToBring(whole, p.taste().motion, readTaste(out).motion);
  if (Object.keys(presets).length) {
    fs.writeFileSync(
      path.join(out, 'TASTE.md'),
      `---\n${JSON.stringify({ motion: { presets } }, null, 2)}\n---\nThe motion presets this ${kind === 'compositions' ? 'composition' : 'asset'} uses.\n`,
    );
    whole.motion = { ...presets, ...whole.motion };
  }
  const strings = stringsOf(p, whole);
  for (const d of definitions) for (const [lang, entries] of Object.entries(stringsOf(p, d))) Object.assign((strings[lang] ??= {}), entries);
  for (const [lang, m] of Object.entries(strings)) write(`locales/${lang}.json`, m);
  const tokens = tokensNeeded(p, whole, kitTokens());
  const hasTokens = flatRefs(tokens).length > 0;
  if (hasTokens) write('tokens.json', tokens);
  // a bundle reads as a small project, so importing one is copying from a project
  write('moga.json', {
    name: p.name,
    lang: p.sourceLang,
    ...(hasTokens ? { tokens: 'tokens.json' } : {}),
    ...(Object.keys(packages).length ? { packages } : {}),
  });
  write('moga-bundle.json', { kind, name, from });
  return {
    bundle: out,
    files: files.length + docs.length,
    components,
    media: [...mediaIn(whole)].filter((m) => !missing.includes(m)),
    languages: Object.keys(strings),
    presets: Object.keys(presets),
    tokens: flatRefs(tokens),
    ...(missing.length ? { missing } : {}),
  };
}

/**
 * Writes the project's taste to <dir>/<name>.moga/: its TASTE.md (look, motion presets and limits, the rules learned
 * from feedback with the cases they came from, its prose) and the style package it extends when that is the
 * project's own (styles/<name>/).
 */
export function exportTaste(p: Project, dir: string, name = 'taste'): { bundle: string; presets: string[]; rules: string[]; docs: string[]; style?: string } {
  const src = path.join(p.dir, 'TASTE.md');
  if (!fs.existsSync(src)) throw new Error('this project has no TASTE.md yet: there is no taste to export');
  const out = path.resolve(dir, `${name}.moga`);
  if (fs.existsSync(out)) throw new Error(`${out} exists already`);
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(src, path.join(out, 'TASTE.md'));
  const t = readTaste(p.dir);
  if (!t.style.builtin) fs.cpSync(path.join(p.dir, t.style.dir), path.join(out, 'styles', t.style.name), { recursive: true });
  const docs = ruleDocs(p.dir);
  for (const f of docs) {
    fs.mkdirSync(path.join(out, 'rules'), { recursive: true });
    fs.copyFileSync(path.join(p.dir, 'rules', f), path.join(out, 'rules', f));
  }
  const from: Origin = { project: idOf(p.dir), projectName: p.name, name, version: head(p)?.id };
  fs.writeFileSync(path.join(out, 'moga.json'), JSON.stringify({ name: p.name, lang: p.sourceLang }, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'moga-bundle.json'), JSON.stringify({ kind: 'taste', name, from }, null, 2) + '\n');
  // what it adds over MOGA's default style (a folder with no TASTE.md reads as that style)
  const base = readTaste(path.join(out, 'styles'));
  return {
    bundle: out,
    presets: Object.keys(t.motion).filter((n) => !same(t.motion[n], base.motion[n])),
    rules: t.rules.filter((r) => !base.rules.some((b) => same(b, r))).map((r) => r.id),
    docs,
    ...(t.style.builtin ? {} : { style: t.style.name }),
  };
}

/** The project's other settled rule files, rules/<name>.md, written by people beside TASTE.md. */
function ruleDocs(dir: string): string[] {
  const d = path.join(dir, 'rules');
  return fs.existsSync(d)
    ? fs
        .readdirSync(d)
        .filter((f) => f.endsWith('.md') && fs.statSync(path.join(d, f)).isFile())
        .sort()
    : [];
}

/** Brings a taste (a project's folder or a taste bundle) into `dst`: see mergeTaste. Its own style package comes too. */
export function importTaste(src: string, dst: Project, origin: string): TasteMerge & { from: string; docs: string[]; style?: string } {
  const f = path.join(src, 'TASTE.md');
  if (!fs.existsSync(f)) throw new Error(`"${origin}" has no TASTE.md: there is no taste to import`);
  // rule files: one missing here is added; one of the same name here is kept as it is
  const docs: string[] = [];
  const kept: string[] = [];
  for (const d of ruleDocs(src)) {
    const to = path.join(dst.dir, 'rules', d);
    if (fs.existsSync(to)) {
      if (fs.readFileSync(to, 'utf8') !== fs.readFileSync(path.join(src, 'rules', d), 'utf8')) kept.push(d);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(src, 'rules', d), to);
    docs.push(d);
  }
  if (path.resolve(src) === path.resolve(dst.dir)) throw new Error("that is this project's own taste");
  const t = readTaste(src);
  let style: string | undefined;
  if (!t.style.builtin && !fs.existsSync(path.join(dst.dir, 'styles', t.style.name))) {
    fs.cpSync(path.join(src, t.style.dir), path.join(dst.dir, 'styles', t.style.name), { recursive: true });
    style = t.style.name;
  }
  const r = mergeTaste(dst.dir, fs.readFileSync(f, 'utf8'), origin);
  for (const d of kept) r.warnings.push(`rules/${d}：这里已有，和「${origin}」的不同，保留了这里的`);
  return { ...r, from: origin, docs, ...(style ? { style } : {}) };
}

/** What a bundle holds: its kind, name and origin. */
export function readBundle(dir: string): { kind: Kind | 'taste'; name: string; from: Origin } {
  const f = path.join(dir, 'moga-bundle.json');
  if (!fs.existsSync(f)) throw new Error(`${dir} is not a MOGA bundle (no moga-bundle.json; export_item makes one)`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/** A bundle folder as one .zip file, the folder itself at its top (<name>.moga/…), for where a folder can't go: a
 * browser's download, an email. import_item reads it back (unzipBundle). */
export function zipBundle(dir: string): Uint8Array {
  const top = path.basename(dir);
  const files: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) files[[top, ...path.relative(dir, f).split(path.sep)].join('/')] = new Uint8Array(fs.readFileSync(f));
    }
  };
  walk(dir);
  return zipSync(files, { level: 6, mtime: new Date(1980, 0, 2) });
}

/** A zipped bundle (zipBundle) unpacked into a new folder `root` under the system's temp folder; `dir` is the bundle
 * in it, for readBundle and copyInto. The caller removes `root` when done. */
export function unzipBundle(file: string): { root: string; dir: string } {
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  for (const rel of Object.keys(files))
    if (rel.startsWith('/') || rel.split('/').includes('..')) throw new Error(`${file} is not a MOGA bundle: it writes outside its folder (${rel})`);
  fs.mkdirSync(os.tmpdir(), { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const f = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
  }
  // the bundle is the folder at the top that holds moga-bundle.json (or the zip's root, zipped without one)
  const top = fs.readdirSync(root).find((d) => fs.existsSync(path.join(root, d, 'moga-bundle.json')));
  return { root, dir: top ? path.join(root, top) : root };
}

/** The other projects this computer remembers (whose folders are still there). */
export function otherProjects(p: Project): Project[] {
  const here = path.resolve(p.dir);
  return listProjects()
    .filter((e) => !e.missing && path.resolve(e.dir) !== here)
    .map((e) => new ProjectClass(e.dir));
}

type Shared = { kind: 'composition' | 'asset'; name: string; usedBy: { project: string; projectName: string; as: string }[] };
/** This project's compositions and assets that other projects copied, and which projects. */
export function usedElsewhere(p: Project, others = otherProjects(p)): Shared[] {
  const id = idOf(p.dir);
  const out = new Map<string, Shared>();
  for (const o of others)
    for (const kind of ['compositions', 'assets'] as const)
      for (const n of o.list(kind)) {
        let from: Origin | undefined;
        try {
          const x = o.get(kind as 'compositions', n) as Doc & Asset;
          from = kind === 'compositions' ? x.meta?.from : x.from;
        } catch {
          continue;
        }
        if (from?.project !== id) continue;
        const k = `${kind}:${from.name}`;
        const s = out.get(k) ?? { kind: kind === 'compositions' ? 'composition' : 'asset', name: from.name, usedBy: [] };
        s.usedBy.push({ project: idOf(o.dir), projectName: o.name, as: n });
        out.set(k, s);
      }
  return [...out.values()];
}

/**
 * Writes this project's copy back over its original, in the project it came from: the "change the original too" a
 * person chooses. The original project records it as a version of its own (so it can be taken back there), and this
 * copy now follows that version. Assets the copy's layers use are pointed back at the original's names; the assets
 * themselves are not written back.
 */
function originalElements(here: Project, elements: Layer[], original: Layer[]): Layer[] {
  return elements.map((instance) => {
    const was = original.find((e) => e.id === instance.id);
    const name = instance.props?.composition;
    if (!was?.elements || instance.type !== 'composition' || typeof name !== 'string') return instance;
    const doc = here.get('compositions', name);
    const { composition: _ref, ...props } = instance.props!;
    return {
      ...instance,
      props,
      camera: doc.camera,
      background: doc.meta?.background,
      sequence: doc.sequence,
      label: doc.meta?.label,
      icon: doc.meta?.icon,
      elements: originalElements(here, doc.elements ?? [], was.elements),
    };
  });
}

/** Where a copy (import_item) came from, or undefined for one made here. */
export function originOf(p: Project, kind: Kind, name: string): Origin | undefined {
  const t = tsxIn(kind, p.dir, name);
  if (t) return t.origin(p, name);
  const x = p.get(kind as 'compositions', name) as Doc & Asset;
  return kind === 'compositions' ? x.meta?.from : x.from;
}

/** The copy now follows version `v` of its original, the one update_original wrote. */
export function followVersion(p: Project, kind: Kind, name: string, v: string | undefined) {
  const t = tsxIn(kind, p.dir, name);
  if (t) return t.follow(p, name, v);
  const now = p.get(kind as 'compositions', name) as Doc & Asset;
  if (kind === 'compositions') now.meta = { ...now.meta, from: { ...now.meta!.from!, version: v } };
  else now.from = { ...now.from!, version: v };
  p.put(kind, name, now);
}

export function pushBack(here: Project, origin: Project, kind: Kind, name: string): { project: string; name: string } {
  const t = tsxIn(kind, here.dir, name);
  if (t) return t.pushBack(here, origin, name);
  const mine = here.get(kind as 'compositions', name) as Doc & Asset;
  const from = kind === 'compositions' ? mine.meta?.from : mine.from;
  if (!from) throw new Error(`"${name}" was not copied from another project: there is no original to change`);
  const copy = structuredClone(mine);
  if (kind === 'compositions') {
    const old = origin.get('compositions', from.name);
    if (old.elements?.some(MG.isGroup)) copy.elements = originalElements(here, copy.elements ?? [], old.elements);
    // an asset copied under a new name (title-2) is the original's title there
    const back = new Map<string, string>();
    for (const a of here.list('assets')) {
      const f = here.get('assets', a).from;
      if (f?.project === from.project && f.name !== a) back.set(a, f.name);
    }
    for (const { layer: l } of MG.docLayers(copy as Doc, false)) if (l.use && back.has(l.use)) l.use = back.get(l.use);
    // the original keeps its own conversation (its library's notes) and has no origin of its own
    const { from: _f, ...meta } = copy.meta ?? {};
    copy.meta = meta;
    if (!copy.meta || !Object.keys(copy.meta).length) delete copy.meta;
  } else delete copy.from;
  origin.put(kind, from.name, copy);
  return { project: from.project, name: from.name };
}
