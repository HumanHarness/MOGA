// How an operation on a composition reaches its TSX file: which file its input names, an edit that would leave it not
// compiling or change a locked track put back, and a composition still in JSON refused (it is converted when its
// project opens). Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { compileTsx } from '../tsx-compile.ts';
import { inlineShared } from '../../core/tsx-shared.ts';
import { coded } from '../../core/error-code.ts';
import { parseTsx } from '../tsx-parse.ts';
import { isTrackTree, lanes, trackName } from '../../core/tsx-tracks.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { JSON_NOT_DRAWN } from '../tsx-target.ts';
import { tsxOf } from './tsx-read.ts';

/** The TSX file of the composition named, or why there is none. */
export function tsxFile(ctx: Context, composition: string | undefined): string {
  if (!composition) throw new Error('name a composition');
  const rel = tsxOf(ctx, { composition });
  if (rel) return rel;
  ctx.project.get('compositions', composition); // throws when there is none, naming those there are
  throw new Error(JSON_NOT_DRAWN);
}

type Run<I, R> = (ctx: Context, rel: string, i: I) => R | Promise<R>;
type Named = { composition?: string; name?: string };
const composition = (i: Named) => i.composition;

/** An operation's run that reads the TSX composition its input names (its `composition`, unless `named` says). */
export function readTsx<I extends object, R>(run: Run<I, R>, named: (i: Named) => string | undefined = composition) {
  return async (ctx: Context, i: any): Promise<Awaited<R>> => await run(ctx, tsxFile(ctx, named(i)), i as I);
}

/** An operation's run that edits the TSX composition its input names, checked. */
export function editTsx<I extends object, R>(run: Run<I, R>, named: (i: Named) => string | undefined = composition) {
  return async (ctx: Context, i: any): Promise<Awaited<R>> => {
    const rel = tsxFile(ctx, named(i));
    return await checked(ctx, rel, () => run(ctx, rel, i as I));
  };
}

const errorsIn = async (dir: string, rel: string) =>
  (await compileTsx(dir, rel)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.line}:${d.column} ${d.message}`);

/** What an edit changed on a locked track of a track composition, in words, or null (timeline.md §3, I7: no operation
 * changes an element on a locked track). A track is followed by its id, or by its place when it was renamed. */
function lockedChange(before: string, after: string): string | null {
  let was, now;
  try {
    [was, now] = [parseTsx(before), parseTsx(after)];
  } catch {
    return null;
  }
  if (!isTrackTree(was) || !was.root[0] || !now.root[0]) return null;
  // the order attributes are read in is not something the file keeps (core/tsx-tree.ts prints them sorted)
  const same = (els: TsxEl[]): string =>
    JSON.stringify(els.map((e) => [e.id, e.tag, Object.entries(e.attrs).sort(([x], [y]) => (x < y ? -1 : 1)), same(e.children)]));
  const tracksOf = (t: typeof was) => t.root[0]!.children.filter((c) => c.tag === 'Track');
  const [a, b] = [tracksOf(was), tracksOf(now)];
  const ls = lanes(was);
  for (const [k, t] of a.entries()) {
    if (!ls[k]?.locked) continue;
    const n = b.find((x) => x.id === t.id) ?? b[k];
    // a file's const that a clip there names is part of it: a write into it through another clip changes this one too
    if (!n || same(inlineShared(now, n).children) !== same(inlineShared(was, t).children))
      return `${trackName(ls[k]!)} is locked, and this would change what is on it: unlock it first (set_track locked false)`;
  }
  return null;
}

/** An edit of a TSX composition that leaves it with an error it did not have is refused: the file goes back as it
 * was (or goes, when the edit made it), and the error says what the compiler found, so an agent fixes its input instead
 * of breaking the file. One that changes what is on a locked track is refused too (I7). One that takes the file away
 * (delete, rename) is not checked. */
export async function checked<T>(ctx: Context, rel: string, edit: () => T | Promise<T>): Promise<T> {
  const file = path.join(ctx.project.dir, rel);
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const had = new Set(before === null ? [] : await errorsIn(ctx.project.dir, rel));
  const undo = () => (before === null ? fs.rmSync(file, { force: true }) : fs.writeFileSync(file, before));
  let out: T;
  try {
    out = await edit();
  } catch (e) {
    // a step that failed part way leaves nothing behind
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== before) undo();
    throw e;
  }
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') === before) return out;
  const locked = before === null ? null : lockedChange(before, fs.readFileSync(file, 'utf8'));
  if (locked) {
    undo();
    const id = /^`([^`]+)`/.exec(locked)?.[1] ?? '';
    throw coded('element/locked', { id }, locked);
  }
  const added = (await errorsIn(ctx.project.dir, rel)).filter((e) => !had.has(e));
  if (added.length) {
    undo();
    throw coded('project/compile', { name: rel }, `${rel} would not compile after this, so nothing was changed: ${added.join('; ')}`);
  }
  return out;
}
