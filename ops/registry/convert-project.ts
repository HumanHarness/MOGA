// convert_project: a project still in JSON (MOGA 0.x, compositions/<name>.json) written as TSX, once (issue #1327,
// docs/decisions/gpu-engine.md: "A converter turns a project of today's JSON into the TSX format once"). Each JSON
// composition goes through engine/convert.ts, and what it writes for a folder of its own is placed in the project:
// the files in compositions/, the engine library's components it imports as packages (@moga/<pack>, kept in
// packages/), the pages of the project's own components in pages/<tag>/, and the files it names as project paths. The
// JSON files are kept aside in archive/json/, and the whole is one change of the history, so undo puts it back. A
// composition the result would not compile for changes nothing: the error says which and why.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { REPO } from '../project.ts';
import { packSource, importSource } from '../source-packages.ts';
import { compileTsx } from '../tsx-compile.ts';
import { feedbackShape, idOfPath, pathOf, type FeedbackShape, type Look } from '../../core/feedback-targets.ts';
import { printTree, type TsxEl } from '../../core/tsx-tree.ts';
import { withMeta } from '../tsx-meta.ts';
import { lookIn } from '../feedback.ts';
import { parseTsx } from '../tsx-parse.ts';

const CONVERT = path.join(REPO, 'engine/convert.ts');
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
};

/** Each element id of a converted composition and its path from under the root (`intro/intro-look/kicker`), the
 * first where an id repeats; a clock group (`<id>@time`) is passed through, as the paths of notes pass it. */
function pathsOf(text: string): Map<string, { path: string; tag: string }> {
  const out = new Map<string, { path: string; tag: string }>();
  const walk = (els: TsxEl[], at: string[]) => {
    for (const el of els) {
      const here = el.id.endsWith('@time') ? at : [...at, el.id];
      if (!el.id.endsWith('@time') && !out.has(el.id)) out.set(el.id, { path: here.join('/'), tag: el.tag });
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
        if (!s || s.startsWith('{') || /^[a-z]+:/i.test(s)) return whole;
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

/** The project's JSON compositions as TSX (see the top of this file). */
export async function convertProject(ctx: Context, i: { theme?: 'light' | 'dark' }): Promise<Converted> {
  const dir = ctx.project.dir;
  const out: Converted = { converted: [], skipped: [], packages: [], pages: [], notes: [] };
  const names = ctx.project.list('compositions').filter((n) => {
    if (!fs.existsSync(path.join(dir, 'compositions', `${n}.tsx`))) return true;
    out.skipped.push({ composition: n, why: `compositions/${n}.tsx is already there` });
    return false;
  });
  if (!names.length) return out;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-'));
  // every file written here, with what it held before (null: it was not there), to put back if anything fails
  const before = new Map<string, Buffer | null>();
  const write = (rel: string, data: string | Buffer) => {
    const file = path.join(dir, rel);
    if (!before.has(rel)) before.set(rel, fs.existsSync(file) ? fs.readFileSync(file) : null);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  const config = fs.readFileSync(path.join(dir, 'moga.json'));
  const newPackages: string[] = [];
  const undo = () => {
    fs.writeFileSync(path.join(dir, 'moga.json'), config);
    for (const p of newPackages) fs.rmSync(path.join(dir, 'packages', p), { recursive: true, force: true });
    for (const [rel, was] of before) {
      const file = path.join(dir, rel);
      if (was === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, was);
    }
  };
  try {
    const packs = new Set<string>();
    const pages = new Set<string>();
    const files = new Map<string, { text: string; owner: string }>();
    for (const name of names) {
      const into = path.join(tmp, name);
      const r = spawnSync(process.execPath, [CONVERT, dir, name, '--out', into, '--live-components', ...(i.theme ? ['--theme', i.theme] : [])], {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      });
      if (r.status)
        throw new Error(
          `${name} could not be converted: ${
            (r.stderr || r.stdout)
              .trim()
              .split('\n')
              .find((l) => /Error/.test(l)) ?? `exit ${r.status}`
          }`,
        );
      const report = JSON.parse(fs.readFileSync(path.join(into, 'convert.json'), 'utf8')) as { missing: { why: string }[] | Record<string, unknown> };
      const missing = Array.isArray(report.missing) ? [...new Set(report.missing.map((m) => m.why))] : Object.keys(report.missing);
      const made: string[] = [];
      for (const f of fs.readdirSync(into).filter((f) => f.endsWith('.tsx'))) {
        let text = placed(fs.readFileSync(path.join(into, f), 'utf8'), into, dir, packs, pages);
        // its title, label, icon and description, as the library shows them, in its meta
        if (f === `${name}.tsx`) {
          const m = (ctx.project.get('compositions', name) as { meta?: Record<string, unknown> }).meta ?? {};
          const keep = Object.fromEntries(['title', 'label', 'icon', 'description'].filter((k) => typeof m[k] === 'string' && m[k]).map((k) => [k, m[k]]));
          if (Object.keys(keep).length) text = printTree(withMeta(parseTsx(text), keep));
        }
        // a nested composition converted with each film that holds it: its own conversion's copy wins
        const had = files.get(f);
        if (!had || f === `${name}.tsx`) files.set(f, { text, owner: name });
        made.push(`compositions/${f}`);
      }
      for (const tag of fs.existsSync(path.join(into, 'components')) ? fs.readdirSync(path.join(into, 'components')) : [])
        for (const f of fs.readdirSync(path.join(into, 'components', tag))) write(`pages/${tag}/${f}`, fs.readFileSync(path.join(into, 'components', tag, f)));
      out.converted.push({ composition: name, files: made, missing });
    }
    // the notes on them, read while they are in JSON and anchored by path in the TSX (#1231)
    const notesDir = path.join(dir, 'library/examples');
    const notes: { rel: string; record: Record<string, unknown>; shape: FeedbackShape }[] = [];
    const looks = new Map<string, Look>();
    for (const n of fs.existsSync(notesDir) ? fs.readdirSync(notesDir).filter((n) => n.endsWith('.json')) : []) {
      const record = JSON.parse(fs.readFileSync(path.join(notesDir, n), 'utf8')) as Record<string, unknown> & { composition?: string };
      if (!record.composition || !names.includes(record.composition) || record.scope === 'asset' || record.scope === 'reference') continue;
      if (!looks.has(record.composition)) looks.set(record.composition, lookIn(ctx.project, record.composition));
      notes.push({ rel: `library/examples/${n}`, record, shape: feedbackShape(record, looks.get(record.composition)) });
    }
    for (const [f, { text }] of files) {
      if (fs.existsSync(path.join(dir, 'compositions', f)) && !names.includes(f.slice(0, -4)))
        throw new Error(`compositions/${f} is already there: rename it, then convert again`);
      write(`compositions/${f}`, text);
    }
    for (const pack of [...packs].sort()) {
      const folder = path.join(LIBRARY, pack);
      const skip = fs.readdirSync(folder).filter((f) => fs.statSync(path.join(folder, f)).isDirectory());
      const { bytes } = packSource(folder, { name: `@moga/${pack}`, version: '1.0.0', title: pack, description: `MOGA's ${pack} components` }, { skip });
      if (!fs.existsSync(path.join(dir, 'packages', `@moga/${pack}`))) newPackages.push(`@moga/${pack}`);
      const r = importSource(ctx.project, bytes);
      out.packages.push(r.name);
    }
    out.pages = [...pages].sort().map((t) => `pages/${t}/`);
    const errors: string[] = [];
    for (const f of files.keys()) {
      const s = await compileTsx(dir, `compositions/${f}`);
      for (const d of s.diagnostics.filter((d) => d.severity === 'error')) errors.push(`compositions/${f}:${d.line}:${d.column} ${d.message}`);
    }
    if (errors.length) throw new Error(`the converted project would not compile, so nothing was changed: ${errors.slice(0, 5).join('; ')}`);
    for (const n of notes) {
      const home = n.record.composition as string;
      const text = files.get(`${home}.tsx`)?.text;
      if (!text) continue;
      const { targets, time } = reanchored(n.shape, home, pathsOf(text));
      write(n.rel, JSON.stringify({ ...n.record, targets, time }, null, 2) + '\n');
    }
    out.notes.push(...(notes.length ? [`${notes.length} note${notes.length === 1 ? '' : 's'} anchored to the elements by their paths in the TSX`] : []));
    // the JSON kept aside, out of compositions/, so every operation reads the TSX
    for (const name of names) {
      const from = path.join(dir, 'compositions', `${name}.json`);
      write(`${KEPT}/compositions/${name}.json`, fs.readFileSync(from));
      before.set(`compositions/${name}.json`, fs.readFileSync(from));
      fs.rmSync(from);
    }
    out.kept = `${KEPT}/compositions/`;
    if (fs.existsSync(path.join(dir, 'locales')))
      out.notes.push('translations (locales/) are not carried into the TSX yet: the films are in their own language');
    if (out.converted.some((c) => c.missing.length)) out.notes.push('missing lists what the engine does not draw yet, by composition');
    return out;
  } catch (e) {
    undo();
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export const CONVERT_PROJECT: Operation = {
  name: 'convert_project',
  fr: 'FR4',
  mutates: true,
  description:
    "Convert a project still in JSON (compositions/<name>.json, MOGA 0.x) to TSX, once: each composition becomes compositions/<name>.tsx (a nested one a file of its own), MOGA's library components it uses come in as packages (@moga/<pack>), its own components as pages (pages/<tag>/). The JSON files are kept in archive/json/, and undo puts everything back. Answers what was converted, what the engine does not draw yet (missing), and what is not carried over. A composition with a TSX file of its name already is left as it is.",
  input: {
    type: 'object',
    properties: { theme: { type: 'string', enum: ['light', 'dark'], description: 'The theme to convert in (default: each composition’s own, else light)' } },
  },
  run: (ctx, i) => convertProject(ctx, i as { theme?: 'light' | 'dark' }),
};

const converting = new Map<string, Promise<void>>();

/** Before the first operation on a project a program opened (Context.opened): a project still in JSON is converted
 * once, through `run` (so it is one change of the history); one that cannot be is left as it is, and said in the log.
 * Every call waits for the same conversion. */
export function convertOnOpen(ctx: Context, run: (name: string, input: unknown, ctx: Context) => Promise<unknown>, said: (m: string) => void): Promise<void> {
  if (!ctx.opened) return Promise.resolve();
  const dir = ctx.project.dir;
  let p = converting.get(dir);
  if (!p) {
    p = (async () => {
      if (!ctx.project.list('compositions').some((n) => !fs.existsSync(path.join(dir, 'compositions', `${n}.tsx`)))) return;
      try {
        // MOGA's own change, not the agent's or the person's: no one is asked to review it
        const r = (await run(
          'convert_project',
          {},
          { ...ctx, opened: false, surface: undefined, by: undefined, client: undefined, session: undefined },
        )) as Converted;
        said(`converted to TSX: ${r.converted.map((c) => c.composition).join(', ')}; the JSON is kept in ${r.kept}`);
      } catch (e) {
        said(`left in JSON, as it could not be converted: ${(e as Error).message}`);
      }
    })();
    converting.set(dir, p);
  }
  return p;
}
