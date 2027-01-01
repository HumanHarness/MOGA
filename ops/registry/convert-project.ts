// convert_project: a project still in JSON (MOGA 0.x, compositions/<name>.json) written as TSX, once (issue #1327,
// docs/decisions/gpu-engine.md: "A converter turns a project of today's JSON into the TSX format once"). Each JSON
// composition goes through engine/convert.ts, and what it writes for a folder of its own is placed in the project:
// the files in compositions/, the engine library's components it imports as packages (@moga/<pack>, kept in
// packages/), the pages of the project's own components in pages/<tag>/, and the files it names as project paths. The
// JSON files (and, once no composition is left in JSON, the JSON assets) are kept aside in archive/json/, and the whole is one change of the history, so undo puts it back. A
// composition the result would not compile for changes nothing: the error says which and why.
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { MG, REPO, type Project } from '../project.ts';
import { tokensNamed } from '../../core/own-tokens.ts';
import { flatRefs, kitTokens, tokensNeeded } from '../token-carry.ts';
import { ownFile, readOwn } from '../tokens.ts';
import { sitesTokens } from '../sites.ts';
import { withoutTokens } from '../taste.ts';
import { carried, collectText, saidIn } from '../../core/i18n.ts';
import { sortedKeys } from '../../core/json-tables.ts';
import type { Doc, TokenTree } from '../../core/types.ts';
import { packSource, importSource, rewriting } from '../source-packages.ts';
import type { PackageRecord } from '../packages.ts';
import { compileTsx } from '../tsx-compile.ts';
import { convertComposition, convertible } from '../../engine/convert-core.ts';
import { nodeHost } from '../../engine/convert-host.ts';
import { feedbackShape, idOfPath, pathOf, type FeedbackShape, type Look } from '../../core/feedback-targets.ts';
import { printTree, type TsxEl } from '../../core/tsx-tree.ts';
import { withMeta } from '../tsx-meta.ts';
import { lookIn } from '../feedback.ts';
import { parseTsx } from '../tsx-parse.ts';
import { ahead, behind, formatOf, FORMAT } from '../../core/format-version.ts';
import { movedLayers, movedTarget, upgradeProject } from '../../core/project-format.ts';
import { formatFile, type Files } from '../../core/sync-patch.ts';
import { upgrade } from '../../core/tsx-upgrade.ts';
import { formatFiles, pageFilesIn } from '../format-files.ts';
import { withDomains } from '../../core/page-domains-named.ts';
import { readOnlyWhy, remoteWrites } from '../live-sync.ts';
import { writeFileAtomic } from '../write-atomic.ts';

const LIBRARY = path.join(REPO, 'engine/library');
/** Where the JSON files go, from the project. */
export const KEPT = 'archive/json';

export type Converted = {
  converted: { composition: string; files: string[]; missing: string[] }[];
  /** compositions left in JSON: a TSX file of that name is already there */
  skipped: { composition: string; why: string }[];
  packages: string[];
  pages: string[];
  /** where the JSON files are now */
  kept?: string;
  /** what to know of the conversion: what it does not carry over, and what it moved */
  notes: string[];
  /** the TSX files already here, written in the format of today from the one moga.json said (core/tsx-upgrade.ts) */
  migrated?: { from: string; to: string; files: string[] };
};

/** Whether the project's TSX files are written in a format before today's (moga.json `format`, 1.0 when it says none). */
export function formatBehind(dir: string): boolean {
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { format?: unknown };
  return behind(config.format);
}

/**
 * The project's TSX files (its compositions, its components and the source packages in packages/) moved to today's
 * format, and the notes on them pointing at the paths their elements have now; then moga.json says today's format
 * (core/project-format.ts). Nothing is written when the project says today's format already, or a newer one.
 */
function migrateFormat(dir: string, write: (rel: string, data: string) => void, out: Converted): void {
  const read = (rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');
  const config = JSON.parse(read('moga.json')) as { format?: unknown; packages?: Record<string, PackageRecord> };
  // a project a newer MOGA wrote is drawn by rules this one does not know
  if (ahead(config.format)) throw new Error(newer(formatOf(config.format)));
  if (!behind(config.format)) return;
  const files: Files = { 'moga.json': config };
  for (const rel of formatFiles(dir)) files[rel] = read(rel);
  const notesDir = path.join(dir, 'library/examples');
  for (const n of fs.existsSync(notesDir) ? fs.readdirSync(notesDir).filter((n) => n.endsWith('.json')) : [])
    files[`library/examples/${n}`] = JSON.parse(read(`library/examples/${n}`));
  const now = upgradeProject(files, [], pageFilesIn(dir));
  out.notes.push(...now.notes);
  const packages = rewriting(dir, config.packages);
  for (const rel of now.changed) write(rel, formatFile(rel, now.files[rel]));
  write('moga.json', JSON.stringify({ ...(now.files['moga.json'] as object), ...(config.packages ? { packages: packages() } : {}) }, null, 2) + '\n');
  out.migrated = { from: formatOf(config.format), to: FORMAT, files: now.changed.filter((f) => f.endsWith('.tsx')) };
}

/** A file's tree; undefined for one that does not parse (two siblings with one id), which the engine's check names. */
function treeOf(text: string) {
  try {
    return parseTsx(text);
  } catch {
    return undefined;
  }
}

/** Each element id of a converted composition and its path from under the root (`intro/intro-look/kicker`), the
 * first where an id repeats. */
function pathsOf(text: string): Map<string, { path: string; tag: string }> {
  const out = new Map<string, { path: string; tag: string }>();
  const walk = (els: TsxEl[], at: string[]) => {
    for (const el of els) {
      const here = [...at, el.id];
      if (!out.has(el.id)) out.set(el.id, { path: here.join('/'), tag: el.tag });
      walk(el.children, here);
    }
  };
  walk(parseTsx(text).root[0]?.children ?? [], []);
  return out;
}

/** A note's targets and time with each element named by its path in the converted composition, and its kind as
 * the TSX writes it (its tag): the shape read while the composition was in JSON, so a track or an element's clock is
 * read where it was. */
export function reanchored(shape: FeedbackShape, home: string, paths: Map<string, { path: string; tag: string }>): FeedbackShape {
  const move = (p: string) => {
    const to = paths.get(idOfPath(p));
    return to ? pathOf(home, to.path) : p;
  };
  return {
    ...shape,
    targets: shape.targets.map((g) => {
      if ('element' in g) {
        const to = paths.get(idOfPath(g.element));
        return { ...g, element: move(g.element), ...(to && g.kind ? { kind: to.tag } : {}) };
      }
      return 'keys' in g ? { ...g, keys: move(g.keys) } : 'node' in g ? { ...g, node: move(g.node) } : g;
    }),
  };
}

const posix = (p: string) => p.split(path.sep).join('/');
const inside = (dir: string, file: string) => file.startsWith(dir + path.sep);

/** One converted file's text as it is in the project: library imports by package name, the files it names by their
 * project path, its components' pages in pages/. `from` is the folder the converter wrote it in. */
function placed(text: string, from: string, dir: string, packs: Set<string>, pages: Set<string>): string {
  return (
    text
      // "Converted by …. Do not edit" no longer holds: this is the composition now
      .replace(/^\s*\/\/ Converted by engine\/convert\.ts .*\n/m, '')
      .replace(/"((?:[^"\\\n]|\\.)*)"/g, (whole, s: string) => {
        // a URL is as it is; one letter and a colon is a Windows drive, a file on another one than the project's
        if (!s || s.startsWith('{') || /^[a-z]{2,}:/i.test(s)) return whole;
        const abs = path.resolve(from, s);
        if (inside(LIBRARY, abs)) {
          const [pack, ...rest] = posix(path.relative(LIBRARY, abs)).split('/');
          packs.add(pack!);
          return JSON.stringify(`@moga/${pack}/${rest.join('/')}`);
        }
        const page = /^components\/([^/]+)\//.exec(posix(path.relative(from, abs)));
        if (page && inside(from, abs)) {
          pages.add(page[1]!);
          return JSON.stringify(posix(path.relative(from, abs)).replace(/^components\//, 'pages/'));
        }
        if (inside(dir, abs) && fs.existsSync(abs)) return JSON.stringify(posix(path.relative(dir, abs)));
        return whole;
      })
  );
}

/** The JSON assets kept aside (archive/json/assets/), once no composition is left in JSON: the TSX holds what they
 * drew and nothing in TSX names an asset, so left in assets/ they would only open as tabs of their own. */
function assetsAside(dir: string, write: (rel: string, data: Buffer) => void, before: Map<string, Buffer | null>) {
  const assets = path.join(dir, 'assets');
  const compositions = path.join(dir, 'compositions');
  if (!fs.existsSync(assets) || (fs.existsSync(compositions) && fs.readdirSync(compositions).some((f) => f.endsWith('.json')))) return;
  for (const f of fs.readdirSync(assets).filter((f) => f.endsWith('.json'))) {
    const from = path.join(assets, f);
    write(`${KEPT}/assets/${f}`, fs.readFileSync(from));
    before.set(`assets/${f}`, fs.readFileSync(from));
    fs.rmSync(from);
  }
}

/** A pack of the engine's own components (engine/library/<pack>), as a converted project imports it. */
export const libraryPackage = (pack: string) =>
  packSource(
    path.join(LIBRARY, pack),
    { name: `@moga/${pack}`, version: '1.0.0', title: pack, description: `MOGA's ${pack} components` },
    { skip: ['generate'] },
  );

/** The project's JSON compositions as TSX (see the top of this file), or `only` one of them and what it nests. */
export async function convertProject(
  ctx: Pick<Context, 'project'>,
  i: { theme?: 'light' | 'dark'; only?: string },
  previews?: Map<string, Doc>,
  previewSource?: Pick<Context, 'project' | 'previewStyles'>,
): Promise<Converted> {
  const dir = ctx.project.dir;
  const source = previewSource?.project ?? ctx.project;
  const out: Converted = { converted: [], skipped: [], packages: [], pages: [], notes: [] };
  // Opening a package only converts synthetic placements, never any compositions carried by a bundle.
  const names = previews
    ? [...previews.keys()]
    : ctx.project.list('compositions').filter((n) => {
        if (i.only !== undefined && n !== i.only) return false;
        if (!fs.existsSync(path.join(dir, 'compositions', `${n}.tsx`))) return true;
        out.skipped.push({ composition: n, why: `compositions/${n}.tsx is already there` });
        return false;
      });
  // every file written here, with what it held before (null: it was not there), to put back if anything fails
  const before = new Map<string, Buffer | null>();
  const write = (rel: string, data: string | Buffer) => {
    const file = path.join(dir, rel);
    if (!before.has(rel)) before.set(rel, fs.existsSync(file) ? fs.readFileSync(file) : null);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // recorded as this operation's own (ops/history.ts keep): the packages it adds later write moga.json again
    writeFileAtomic(file, data);
  };
  const config = fs.readFileSync(path.join(dir, 'moga.json'));
  // what is in TSX already, in today's format: what this conversion writes is
  if (!previews) migrateFormat(dir, write, out);
  // a project converted before the assets went aside too: only they are left
  if (!names.length) {
    if (!previews) assetsAside(dir, write, before);
    return out;
  }
  const newPackages: string[] = [];
  const tokensAt = ctx.project.config.tokens;
  const undo = () => {
    fs.writeFileSync(path.join(dir, 'moga.json'), config);
    ctx.project.config.tokens = tokensAt;
    for (const p of newPackages) fs.rmSync(path.join(dir, 'packages', p), { recursive: true, force: true });
    for (const [rel, was] of before) {
      const file = path.join(dir, rel);
      if (was === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, was);
    }
  };
  // a preview is of another project, and leaves none of its tokens here
  const own = previews ? undefined : ownTokens(ctx.project);
  try {
    const packs = new Set<string>();
    const pages = new Set<string>();
    const hosted = new Map<string, Set<string>>();
    const files = new Map<string, { text: string; owner: string }>();
    for (const name of names) {
      // written for the project's own folder, so the paths in it are project paths: its pages (pages/<composition>-<id>/)
      // and baked frames (out/baked/) where they are named; a component's page goes to pages/<tag>/
      const preview = previews?.get(name);
      const host = nodeHost(source.dir, REPO);
      // The converter also asks for the raw props when preserving a custom component as a page.
      const raw = posix(path.resolve(source.dir, 'compositions', name + '.json'));
      const r = await convertComposition({
        compiled: convertible(preview ?? ctx.project.stageDoc(name), preview ? source.tokens() : ctx.project.tokens()),
        composition: name,
        dir: posix(source.dir),
        out: posix(dir),
        repo: posix(REPO),
        cwd: posix(dir),
        from: name,
        host: preview ? { ...host, read: (file) => (file === raw ? new TextEncoder().encode(JSON.stringify(preview)) : host.read(file)) } : host,
        pageStyles: await previewSource?.previewStyles?.(),
        hosted,
        ...(own ? { own: { ...sitesTokens(dir), ...own } } : {}),
        ...(i.theme ? { theme: i.theme } : {}),
      }).catch((e: unknown) => {
        throw new Error(`${name} could not be converted: ${e instanceof Error ? e.message : String(e)}`);
      });
      if (preview && r.missing.length) throw new Error(`cannot preserve component preview ${name}: ${r.missing[0]!.why}`);
      const made: string[] = [];
      for (const [file, data] of r.files) {
        const rel = posix(path.relative(dir, path.resolve(file)));
        const page = /^components\/([^/]+)\/(.+)$/.exec(rel);
        if (/^[^/]+\.tsx$/.test(rel)) {
          let text = placed(typeof data === 'string' ? data : new TextDecoder().decode(data), dir, dir, packs, pages);
          // its title, label, icon and description, as the library shows them, in its meta
          if (rel === `${name}.tsx`) {
            const m = ((preview ?? ctx.project.get('compositions', name)) as { meta?: Record<string, unknown> }).meta ?? {};
            const keep = Object.fromEntries(['title', 'label', 'icon', 'description'].filter((k) => typeof m[k] === 'string' && m[k]).map((k) => [k, m[k]]));
            if (Object.keys(keep).length) text = printTree(withMeta(parseTsx(text), keep));
          }
          // a nested composition converted with each film that holds it: its own conversion's copy wins
          if (!files.has(rel) || rel === `${name}.tsx`) files.set(rel, { text, owner: name });
          made.push(`compositions/${rel}`);
        } else if (page) {
          pages.add(page[1]!);
          write(`pages/${page[1]}/${page[2]}`, typeof data === 'string' ? data : Buffer.from(data));
        } else write(rel, typeof data === 'string' ? data : Buffer.from(data));
      }
      out.converted.push({ composition: name, files: made, missing: [...new Set(r.missing.map((m) => m.why))] });
    }
    // the notes on them, read while they are in JSON and anchored by path in the TSX (#1231)
    const notesDir = path.join(dir, 'library/examples');
    const notes: { rel: string; record: Record<string, unknown>; shape: FeedbackShape }[] = [];
    const looks = new Map<string, Look>();
    for (const n of !previews && fs.existsSync(notesDir) ? fs.readdirSync(notesDir).filter((n) => n.endsWith('.json')) : []) {
      const record = JSON.parse(fs.readFileSync(path.join(notesDir, n), 'utf8')) as Record<string, unknown> & { composition?: string };
      if (!record.composition || !names.includes(record.composition) || record.scope === 'asset' || record.scope === 'reference') continue;
      if (!looks.has(record.composition)) looks.set(record.composition, lookIn(ctx.project, record.composition));
      notes.push({ rel: `library/examples/${n}`, record, shape: feedbackShape(record, looks.get(record.composition)) });
    }
    // the converter writes groups that place, fade and mask (format 2.0): today's leaves them folders
    const there = formatFiles(dir);
    const now = upgrade(
      [...files].flatMap(([f, { text }]) => {
        const tree = treeOf(text);
        return tree ? [{ path: `compositions/${f}`, tree }] : [];
      }),
      '2.0',
      there,
    );
    out.notes.push(...now.notes);
    const asConverted = new Map([...files].map(([f, { text }]) => [f, text]));
    // what was written for a file comes before it
    let made: string[] = [];
    for (const { path: rel, tree } of now.files) {
      const was = files.get(path.posix.relative('compositions', rel));
      if (!was) {
        write(rel, printTree(tree));
        made.push(rel);
        continue;
      }
      if (JSON.stringify(treeOf(was.text)) !== JSON.stringify(tree)) was.text = printTree(tree);
      out.converted.find((c) => c.composition === was.owner)!.files.push(...made);
      made = [];
    }
    for (const [f, { text }] of files) {
      if (fs.existsSync(path.join(dir, 'compositions', f)) && !names.includes(f.slice(0, -4)))
        throw new Error(`compositions/${f} is already there: rename it, then convert again`);
      write(`compositions/${f}`, text);
    }
    for (const pack of [...packs].sort()) {
      const { bytes } = libraryPackage(pack);
      if (!fs.existsSync(path.join(dir, 'packages', `@moga/${pack}`))) newPackages.push(`@moga/${pack}`);
      const r = importSource(ctx.project, bytes);
      out.packages.push(r.name);
    }
    if (own) carryTokens(ctx.project, own, [...files.values()].map((f) => tokensNamed(f.text)).flat(), write);
    out.pages = [...pages].sort().map((t) => `pages/${t}/`);
    const errors: string[] = [];
    const words = new Set<string>();
    for (const f of files.keys()) {
      const s = await compileTsx(dir, `compositions/${f}`);
      for (const w of s.words ?? []) words.add(w.source);
      for (const d of s.diagnostics.filter((d) => d.severity === 'error')) errors.push(`compositions/${f}:${d.line}:${d.column} ${d.message}`);
    }
    if (errors.length) throw new Error(`the converted project would not compile, so nothing was changed: ${errors.slice(0, 5).join('; ')}`);
    if (previews) return out;
    for (const n of notes) {
      const home = n.record.composition as string;
      const text = asConverted.get(`${home}.tsx`);
      if (!text) continue;
      const { targets, time } = reanchored(n.shape, home, pathsOf(text));
      const rel = `compositions/${home}.tsx`;
      const said = { ...n.record, ...movedLayers(n.record, now, rel), targets: targets.map((g) => movedTarget(g, now, rel)), time };
      write(n.rel, JSON.stringify(said, null, 2) + '\n');
    }
    out.notes.push(...(notes.length ? [`${notes.length} note${notes.length === 1 ? '' : 's'} anchored to the elements by their paths in the TSX`] : []));
    out.notes.push(...translations(ctx.project, names, words, write));
    // the JSON kept aside, out of compositions/, so every operation reads the TSX
    for (const name of names) {
      const from = path.join(dir, 'compositions', `${name}.json`);
      write(`${KEPT}/compositions/${name}.json`, fs.readFileSync(from));
      before.set(`compositions/${name}.json`, fs.readFileSync(from));
      fs.rmSync(from);
    }
    out.kept = `${KEPT}/compositions/`;
    assetsAside(dir, write, before);
    // the pages its own components became read from the web what those did
    const said = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as object;
    const trees = formatFiles(dir).flatMap((f) => (f.endsWith('.tsx') ? (treeOf(fs.readFileSync(path.join(dir, f), 'utf8')) ?? []) : []));
    const named = withDomains(said, trees, pageFilesIn(dir));
    if (named !== said) write('moga.json', JSON.stringify(named, null, 2) + '\n');
    if (out.converted.some((c) => c.missing.length)) out.notes.push('missing lists what the engine does not draw yet, by composition');
    return out;
  } catch (e) {
    undo();
    throw e;
  }
}

/** Converts one composition of a project, for what brings a package in (ops/bundle-compositions.ts); `ready` loads the
 * converter where it is not there from the start (the web version). */
export const convertItem = (ready?: () => Promise<unknown>) => async (project: Project, only: string) => {
  await ready?.();
  return convertProject({ project }, { only });
};

/** The project's own tokens as the stage reads them: its tokens file's, then those of its style and its TASTE.md. */
const ownTokens = (p: Project): TokenTree => MG.mergeTokens(readOwn(p), p.taste().tokens);

/** Puts `own` in the project's tokens file, the one place the engine reads them, and takes them out of TASTE.md, where
 * they would go on winning over the file. Of its kept sites' colours, those `named` in what was converted go too. */
function carryTokens(p: Project, own: TokenTree, named: string[], write: (rel: string, data: string) => void): void {
  const sites = tokensNeeded(
    p,
    named.map((n) => `{${n}}`),
    { ...kitTokens(), ...MG.flattenTokens(own) },
  );
  const all = MG.mergeTokens(sites, own);
  if (!flatRefs(all).length) return;
  const rel = ownFile(p);
  if (JSON.stringify(all) !== JSON.stringify(readOwn(p))) write(rel, JSON.stringify(all, null, 2) + '\n');
  if (!p.config.tokens) {
    const config = JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8')) as Record<string, unknown>;
    write('moga.json', JSON.stringify({ ...config, tokens: rel }, null, 2) + '\n');
    p.config.tokens = rel;
  }
  const taste = withoutTokens(p.dir);
  if (taste !== undefined) write('TASTE.md', taste);
}

/** The translations of the compositions `names`, found by their words as the TSX has them (`words`): those a translation
 * is not under already are added to each locales/<lang>.json beside the JSON's own. Answers what a person has to
 * translate again: words the TSX writes otherwise, a sentence drawn in pieces say. */
function translations(p: Project, names: string[], words: Set<string>, write: (rel: string, data: string) => void): string[] {
  const read = new Set(names.flatMap((n) => [...collectText(p.stageDoc(n), p.components()).keys()]));
  const notes: string[] = [];
  for (const lang of p.langs().filter((l) => l !== p.sourceLang)) {
    const messages = p.messages(lang);
    const find = carried(messages);
    const add: Record<string, string> = {};
    const kept = new Set<string>();
    for (const w of words) {
      const got = find(w);
      for (const of of got?.of ?? []) kept.add(of);
      if (got && !saidIn(messages, w)) add[w] = got.translation;
    }
    if (Object.keys(add).length) write(`locales/${lang}.json`, JSON.stringify(sortedKeys({ ...messages, ...add }), null, 2) + '\n');
    const lost = [...read].filter((s) => saidIn(messages, s) && !kept.has(s));
    if (lost.length)
      notes.push(
        `${lang}: ${lost.length} translation${lost.length === 1 ? ' is' : 's are'} of words the TSX writes otherwise (${lost
          .slice(0, 3)
          .map((s) => JSON.stringify(s))
          .join(', ')}${lost.length > 3 ? ', …' : ''}): list_strings { lang: "${lang}", missing: true } names what to translate again`,
      );
  }
  return notes;
}

export const CONVERT_PROJECT: Operation = {
  name: 'convert_project',
  fr: 'FR4',
  mutates: true,
  description:
    "Convert a project still in JSON (compositions/<name>.json, MOGA 0.x) to TSX, once: each composition becomes compositions/<name>.tsx (a nested one a file of its own), MOGA's library components it uses come in as packages (@moga/<pack>), its own components as pages (pages/<tag>/). Its own design tokens keep their names, and those in TASTE.md move into its tokens file. The JSON files are kept in archive/json/, and undo puts everything back. Answers what was converted, what the engine does not draw yet (missing), and what is not carried over. A composition with a TSX file of its name already is left as it is. TSX files written in a format before today's (moga.json `format`) are moved to today's first (migrated).",
  input: {
    type: 'object',
    properties: { theme: { type: 'string', enum: ['light', 'dark'], description: 'The theme to convert in (default: each composition’s own, else light)' } },
  },
  run: (ctx, i) => convertProject(ctx, i as { theme?: 'light' | 'dark' }),
};

const converting = new Map<string, Promise<void>>();
/** Projects another copy brought JSON (or a moga.json of a format before today's) into since they were last looked at:
 * a copy opened from an older save is converted, then takes the project its room has, which is still in JSON. */
const reopened = new Set<string>();
remoteWrites.add((dir, files) => {
  if (files.some((f) => f === 'moga.json' || /^(?:compositions|assets)\/[^/]+\.json$/.test(f))) reopened.add(path.resolve(dir));
});

const newer = (format: string) => `this project is in format ${format}, newer than this MOGA reads (${FORMAT}): update MOGA to work on it`;

/** Before a command reads or draws a project outside the Studio (the command line: render, look, lint and the rest): a
 * project in an older format is moved to today's first, as opening it does, so nothing is drawn by rules it was not
 * written for; one that may not be written here, or that a newer MOGA wrote, is refused with why. A project still in
 * JSON is left to the commands that read it. */
export async function formatFirst(
  ctx: Context,
  run: (name: string, input: unknown, ctx: Context) => Promise<unknown>,
  said: (m: string) => void,
): Promise<void> {
  const dir = ctx.project.dir;
  const config = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { format?: unknown };
  const from = formatOf(config.format);
  if (ahead(from)) throw new Error(newer(from));
  if (!behind(from) || ctx.project.list('compositions').some((n) => !fs.existsSync(path.join(dir, 'compositions', `${n}.tsx`)))) return;
  // a view of a public link cannot be moved on disk: what is read and drawn from it is moved in memory
  // (ops/engine-preview.ts sourceFiles, ops/tsx-nodes.ts readTsx), so it shows as its owner will see it once moved
  const ro = readOnlyWhy(dir);
  if (ro && (config as { view?: unknown }).view) return said(`format ${from} read as ${FORMAT} in memory: this copy cannot be moved on disk (${ro.why})`);
  if (ro)
    throw new Error(
      `this project is in format ${from}, which this MOGA (${FORMAT}) draws differently, and it cannot be moved to ${FORMAT} here (${ro.why}): its owner opens it once to move it`,
    );
  const r = (await run(
    'convert_project',
    {},
    { ...ctx, opened: false, surface: undefined, by: undefined, client: undefined, session: undefined },
  )) as Converted;
  if (r.migrated?.files.length) said(`moved to format ${r.migrated.to} from ${r.migrated.from}: ${r.migrated.files.join(', ')}`);
}

/** Before the first operation on a project a program opened (Context.opened), and the next one after another copy
 * brought it JSON: a project still in JSON is converted once, through `run` (so it is one change of the history); one
 * that cannot be is left as it is, and said in the log.
 * Every call waits for the same conversion. A project whose files are not read yet (Context.unread) is not judged: its
 * JSON would not be seen, and it would stay in JSON for as long as it is open. */
export function convertOnOpen(ctx: Context, run: (name: string, input: unknown, ctx: Context) => Promise<unknown>, said: (m: string) => void): Promise<void> {
  if (!ctx.opened || ctx.unread?.()) return Promise.resolve();
  const dir = ctx.project.dir;
  let p = converting.get(dir);
  if (!p || reopened.delete(path.resolve(dir))) {
    const before = p;
    p = (async () => {
      await before;
      const json = ctx.project.list('compositions').some((n) => !fs.existsSync(path.join(dir, 'compositions', `${n}.tsx`)));
      // a project converted before its assets went aside with its compositions: they go now; one in TSX of a format
      // before today's is moved to it
      if (!json && !ctx.project.list('assets').length && !formatBehind(dir)) return;
      try {
        await ctx.convertReady?.();
        // MOGA's own change, not the agent's or the person's: no one is asked to review it
        const r = (await run(
          'convert_project',
          {},
          { ...ctx, opened: false, converting: true, surface: undefined, by: undefined, client: undefined, session: undefined, call: undefined },
        )) as Converted;
        if (r.converted.length) said(`converted to TSX: ${r.converted.map((c) => c.composition).join(', ')}; the JSON is kept in ${r.kept}`);
        if (r.migrated?.files.length) said(`moved to format ${r.migrated.to} from ${r.migrated.from}: ${r.migrated.files.join(', ')}`);
      } catch (e) {
        said(`left in JSON, as it could not be converted: ${(e as Error).message}`);
      }
    })();
    converting.set(dir, p);
  }
  return p;
}
