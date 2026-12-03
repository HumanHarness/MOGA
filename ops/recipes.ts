// Recipes (DP1): a build of several elements that an agent calls like a function, with its inputs, instead of placing
// each element, key and timing itself. A strong model (or a person) writes one once, with the craft in it: where a lower
// third sits in the title-safe area, how long a line holds for its words to be read, which entrance staggers after
// which, how fast it leaves. Any model then calls it with a name and a title and gets that craft for free.
//
// A recipe is a module, recipes/<name>.ts in MOGA (built in) or in the project (its own, which win), whose default
// export is a Recipe. Like a project's lint rules (code-rules.ts) it runs with MOGA's own permissions, and
// import_item never copies one from another project.
//
//   export default {
//     mode: 'motion',
//     description: 'A name and a role at the bottom left…',
//     params: { name: { type: 'string' }, role: { type: 'string', optional: true }, hold: { type: 'number', default: 4 } },
//     build({ name, role, hold }, f) {
//       return { dur: 1 + hold, elements: [{ id: 'name', type: 'text', props: { text: name, … }, motion: [{ use: 'rise', at: 0.2 }] }] };
//     },
//   } satisfies Recipe;
//
// use_recipe puts what build returns into a composition (or a group in it) beside what is there, each element's id
// prefixed with the call's id ("<id>-name") and its times counted from at. Calling it again with the same id builds
// those elements again in their place.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Layer } from '../core/types.ts';

/** What kind of chat lists a recipe up front: motion design, editing footage, or both. */
export type RecipeMode = 'motion' | 'edit' | 'any';
export type Param = {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description?: string;
  default?: unknown;
  enum?: unknown[];
  /** For an array: what each item is (a JSON Schema). */
  items?: unknown;
  optional?: boolean;
};
/** What a recipe builds in: the composition's size and frame rate, its beat, and the 90 % title-safe box. */
export type RecipeFrame = {
  width: number;
  height: number;
  fps: number;
  bpm?: number;
  safe: { left: number; top: number; right: number; bottom: number };
  /** How long a line of text needs on screen to be read once at an easy pace (seconds): 0.6 s plus a word or two
   * Chinese characters at a time, never under 1.5 s. */
  readTime(text: string): number;
  /** About how wide a line of text sets (px), erring wide: Latin at about 0.6 em a character, CJK at 1 em. */
  textWidth(text: string, fontSize: number): number;
};
export type Recipe = {
  mode: RecipeMode;
  description: string;
  params: Record<string, Param>;
  /** Its elements, times counted from the call's at; dur is how long the whole build lasts. */
  build(p: Record<string, any>, f: RecipeFrame): { dur: number; elements: Layer[] };
};
type Found = { name: string; recipe: Recipe; source: 'moga' | 'project'; file: string };

const NAME = /^[a-z][a-z0-9-]{0,47}$/;
const loaded = new Map<string, { mtime: number; recipe: Recipe }>();

async function load(file: string): Promise<Recipe> {
  const mtime = fs.statSync(file).mtimeMs;
  const hit = loaded.get(file);
  if (hit && hit.mtime === mtime) return hit.recipe;
  const mod = (await import(`${pathToFileURL(file).href}?v=${mtime}`)) as { default?: Recipe };
  const r = mod.default;
  if (!r || typeof r.build !== 'function' || !r.params || !r.description)
    throw new Error(`${file}: its default export is not a recipe (mode, description, params, build)`);
  loaded.set(file, { mtime, recipe: r });
  return r;
}
const filesIn = (dir: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => /\.(ts|js|mjs)$/.test(f) && NAME.test(f.replace(/\.(ts|js|mjs)$/, '')))
        .map((f) => ({ name: f.replace(/\.(ts|js|mjs)$/, ''), file: path.join(dir, f) }))
    : [];

/** Every recipe a project can call: its own (recipes/ in the project) and MOGA's, the project's winning a name. */
export async function recipes(projectDir: string, repo: string): Promise<Found[]> {
  const own = filesIn(path.join(projectDir, 'recipes'));
  const builtIn = filesIn(path.join(repo, 'recipes')).filter((b) => !own.some((o) => o.name === b.name));
  const out: Found[] = [];
  for (const [list, source] of [
    [own, 'project'],
    [builtIn, 'moga'],
  ] as const)
    for (const f of list) out.push({ ...f, source, recipe: await load(f.file) });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** A recipe as a function signature: name(required, optional?, with = default) and what it builds. */
export function signature(name: string, r: Recipe): string {
  const args = Object.entries(r.params).map(([k, p]) => {
    const kind = p.enum ? p.enum.map((x) => JSON.stringify(x)).join('|') : p.type === 'array' ? '[…]' : '';
    if (p.default !== undefined) return `${k}=${JSON.stringify(p.default)}`;
    return `${k}${p.optional ? '?' : ''}${kind ? `: ${kind}` : ''}`;
  });
  return `${name}(${args.join(', ')})`;
}

/** The parameters checked and their defaults filled in; an unknown or missing one is an error that names them all. */
export function bind(name: string, r: Recipe, given: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const unknown = Object.keys(given).filter((k) => !(k in r.params));
  if (unknown.length) throw new Error(`${name} takes no ${unknown.join(', ')}: it takes ${signature(name, r)}`);
  for (const [k, p] of Object.entries(r.params)) {
    const v = given[k] ?? p.default;
    if (v === undefined) {
      if (!p.optional) throw new Error(`${name} needs ${k}: ${signature(name, r)}`);
      continue;
    }
    const type = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
    if (type !== p.type) throw new Error(`${name}: ${k} is a ${p.type}, not ${JSON.stringify(v)}`);
    if (p.enum && !p.enum.includes(v)) throw new Error(`${name}: ${k} is one of ${p.enum.map((x) => JSON.stringify(x)).join(', ')}`);
    out[k] = v;
  }
  return out;
}

/** The frame a recipe builds in. */
export function frameOf(meta: { width: number; height: number; fps: number; bpm?: number }): RecipeFrame {
  const mx = meta.width * 0.05,
    my = meta.height * 0.05;
  return {
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    ...(meta.bpm ? { bpm: meta.bpm } : {}),
    safe: { left: mx, top: my, right: meta.width - mx, bottom: meta.height - my },
    readTime(text: string) {
      const cjk = (text.match(/[぀-ヿ㐀-鿿가-힯]/g) ?? []).length;
      const words = text
        .replace(/[぀-ヿ㐀-鿿가-힯]/g, ' ')
        .split(/\s+/)
        .filter(Boolean).length;
      // about 3 words or 6 characters a second, read once at an easy pace
      return Math.max(1.5, 0.6 + words / 3 + cjk / 6);
    },
    textWidth(text: string, fontSize: number) {
      const cjk = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/g) ?? []).length;
      // generous: a box a little too wide costs nothing, one too narrow overflows
      return Math.ceil((cjk * 1.04 + (text.length - cjk) * 0.62 + 0.2) * fontSize);
    },
  };
}

/** Run a recipe: its elements, ids prefixed with the call's id ("<id>-name") and timed from at, to put into a
 * composition side by side with what is there (a group would be a stretch of the film of its own). */
export function build(
  name: string,
  r: Recipe,
  params: Record<string, unknown>,
  meta: { width: number; height: number; fps: number; bpm?: number },
  id: string,
  at: number,
) {
  const f = frameOf(meta);
  const out = r.build(bind(name, r, params), f);
  // every time on a whole frame, written to the millisecond
  const snap = (s: number) => +(Math.round(s * f.fps) / f.fps).toFixed(3);
  const onFrames = <T extends { at?: unknown; dur?: unknown }>(xs: T[] | undefined): T[] | undefined =>
    xs?.map((x) => ({ ...x, ...(typeof x.at === 'number' ? { at: snap(x.at) } : {}), ...(typeof x.dur === 'number' ? { dur: snap(x.dur) } : {}) }));
  const dur = snap(out.dur);
  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
  const rename = (ls: Layer[], top: boolean): Layer[] =>
    ls.map((l) => ({
      ...l,
      id: `${id}-${l.id}`,
      ...(top ? { start: snap(at + num(l.start, 0)), end: snap(at + Math.min(num(l.end, dur), dur)) } : {}),
      ...(l.motion ? { motion: onFrames(l.motion) } : {}),
      ...(l.anim ? { anim: onFrames(l.anim) } : {}),
      ...(l.clicks ? { clicks: `${id}-${l.clicks}` } : {}),
      ...(l.on ? { on: `${id}-${l.on}` } : {}),
      ...(l.elements ? { elements: rename(l.elements, false) } : {}),
    }));
  return { elements: rename(out.elements, true), dur, end: snap(at + dur) };
}
