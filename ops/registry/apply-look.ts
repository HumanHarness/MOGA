// apply_look (#2438): one text's look, and the effects written on it, given to more texts at once, the way a slide
// transition is set on one slide and applied to the rest. A look is every attribute of the text but its own words, its
// clock, its switches and its parent; its effects are attributes too (split, stagger, unit keyframes counted from its own start), so
// the same move fits each line. The scopes: the texts named, the texts beside it on its track (or in its group, in a
// layer composition), every track of texts in its composition, every text in the project. One write: when any target
// can't take it, nothing is written; a locked text is passed over, and the answer names it. Part of the operation registry (DP6).
import path from 'node:path';
import { refused } from '../../core/error-code.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { editTree, type TsxEdit } from '../../core/tsx-edits.ts';
import { resolvedSource, sharedOf } from '../../core/tsx-shared.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { readTsx, tsxCompositions, writeTsxTree } from '../tsx-nodes.ts';
import { fileOf } from './tsx-camera.ts';
import { ok } from './tsx-elements.ts';
import { checked } from './tsx-ops.ts';
import { LAYER_SWITCHES, switchOf } from '../../core/tsx-tracks.ts';

/** What a text keeps as its own: its words, its clock, its name, its switches and the layer it is parented to. The rest
 * is its look. */
const OWN = new Set<string>(['text', 'start', 'duration', 'speed', 'offset', 'time', 'name', 'parent', 'matte', 'matteMode', ...LAYER_SWITCHES]);
const SCOPES = ['elements', 'track', 'tracks', 'project'] as const;
type Scope = (typeof SCOPES)[number];

const isText = (e: TsxEl) => e.tag === 'Text';
/** A track (or a layer composition's group) of texts only: captions, or any lines laid out in time. */
const ofTexts = (e: TsxEl) => e.children.length > 0 && e.children.every(isText);

/** Every text under these elements, by its path of ids. */
function texts(els: TsxEl[], at: string[] = []): string[][] {
  return els.flatMap((e) => [...(isText(e) ? [[...at, e.id]] : []), ...texts(e.children, [...at, e.id])]);
}

/** The paths of the texts in a scope, in the source's composition (or, for project, in another one's tree). */
function targets(tree: TsxTree, scope: Scope, source: { path: string[] }, named: string[]): string[][] {
  if (scope === 'elements')
    return named.map((n) => {
      const f = findElement(tree, n);
      if ('why' in f) throw refused(f);
      if (!isText(f.el)) throw new Error(`\`${n}\` is a ${f.el.tag}, not a text`);
      return f.path;
    });
  if (scope === 'track') {
    const parent = source.path.slice(0, -1);
    const f = parent.length ? findElement(tree, parent.join('/')) : null;
    const siblings = f && !('why' in f) ? f.el.children : tree.root;
    return siblings.filter(isText).map((e) => [...parent, e.id]);
  }
  if (scope === 'tracks') {
    const out: string[][] = [];
    const walk = (els: TsxEl[], at: string[]) => {
      for (const e of els) {
        if (ofTexts(e)) out.push(...e.children.map((t) => [...at, e.id, t.id]));
        else walk(e.children, [...at, e.id]);
      }
    };
    walk(tree.root, []);
    return out;
  }
  return texts(tree.root);
}

/** The edits that make the text at `to` look like `from`: each of the look's attributes it is given set (or taken away
 * where the source has none). A shared value the source names (`opacity={fade}`) stays shared in its own file and is
 * written out in another, whose const of that name is another value. One the target names is let go first: setting it
 * would write the const, and so change texts outside the scope. */
function lookEdits(source: { tree: TsxTree; el: TsxEl }, target: { tree: TsxTree; el: TsxEl }, toPath: string[], attrs: string[] | undefined): TsxEdit[] {
  const { el: from } = source;
  const { el: to } = target;
  const names = attrs ?? [...new Set([...Object.keys(from.attrs), ...Object.keys(to.attrs)])].filter((a) => !OWN.has(a));
  const element = toPath.join('/');
  return names.flatMap((attr) => {
    const drawn = resolvedSource(source.tree, from.attrs[attr]);
    if (resolvedSource(target.tree, to.attrs[attr]) === drawn) return [];
    const value = (source.tree === target.tree ? from.attrs[attr] : drawn) ?? null;
    const set = { edit: 'attr' as const, element, attr, value };
    return value !== null && sharedOf(target.tree, to.attrs[attr]) ? [{ ...set, value: null }, set] : [set];
  });
}

const at = (tree: TsxTree, p: string[]): TsxEl => {
  const f = findElement(tree, p.join('/'));
  if ('why' in f) throw refused(f);
  return f.el;
};

/** Whether the text at this path, or its track or a group it is in, is locked. */
const locked = (tree: TsxTree, p: string[]) => p.some((_, k) => switchOf(at(tree, p.slice(0, k + 1)), 'locked') === true);

type In = { composition: string; from: string; scope?: Scope; elements?: string[]; attrs?: string[]; dry?: boolean };

async function applyLook(ctx: Context, i: In) {
  const scope = i.scope ?? 'elements';
  if (!SCOPES.includes(scope)) throw new Error(`scope is one of ${SCOPES.join(', ')}`);
  const attrs = i.attrs;
  if (scope === 'project' && !attrs?.length)
    throw new Error('scope project takes attrs: which of the look to give every text in the project (a font, say), so no text is moved');
  const own = attrs?.filter((a) => OWN.has(a));
  if (own?.length) throw new Error(`${own.join(', ')} ${own.length === 1 ? 'is' : 'are'} each text's own, not its look`);
  const dir = ctx.project.dir;
  const rel = fileOf(ctx, i.composition);
  const tree = readTsx(dir, rel).tree;
  const f = findElement(tree, i.from);
  if ('why' in f) throw refused(f);
  if (!isText(f.el)) throw new Error(`\`${i.from}\` is a ${f.el.tag}: apply_look gives a text's look to other texts`);
  const source = f.el;
  if (scope === 'elements' && !i.elements?.length) throw new Error('scope elements takes elements: the texts to give the look to');
  // each composition the scope reaches, and the edits it takes
  const files = scope === 'project' ? tsxCompositions(dir) : [rel];
  const plan = files.map((file) => {
    const t = file === rel ? tree : readTsx(dir, file).tree;
    const all = targets(t, scope, f, i.elements ?? []).filter((p) => !(file === rel && p.join('/') === f.path.join('/')));
    // a locked text is left as it is: named, it is refused; in a wider scope it is passed over and named in the answer
    const shut = all.filter((p) => locked(t, p));
    if (scope === 'elements' && shut.length) throw new Error(`\`${shut[0]!.join('/')}\` is locked: unlock it first`);
    const paths = all.filter((p) => !shut.includes(p));
    const edits = paths.flatMap((p) => lookEdits({ tree, el: source }, { tree: t, el: at(t, p) }, p, attrs));
    const changed = new Set(edits.map((e) => (e as { element: string }).element)).size;
    return { file, tree: t, edits, texts: paths.length, changed, locked: shut.map((p) => p.at(-1)!) };
  });
  const reached = plan.filter((p) => p.texts);
  const answer = {
    texts: reached.reduce((n, p) => n + p.texts, 0),
    changed: reached.reduce((n, p) => n + p.changed, 0),
    compositions: reached.map((p) => ({ composition: path.basename(p.file, '.tsx'), texts: p.texts, changed: p.changed })),
    ...(plan.some((p) => p.locked.length)
      ? { locked: plan.flatMap((p) => p.locked.map((element) => ({ composition: path.basename(p.file, '.tsx'), element }))) }
      : {}),
  };
  if (i.dry) return { ...answer, dry: true as const };
  // one write of every file it changes: each is checked (it still compiles, nothing locked moved), and a later one
  // failing puts back the ones before it
  const write = async (k: number): Promise<void> => {
    const p = plan[k];
    if (!p) return;
    if (!p.edits.length) return write(k + 1);
    await checked(ctx, p.file, async () => {
      let t = p.tree;
      for (const e of p.edits) t = ok(editTree(t, e));
      writeTsxTree(dir, p.file, t);
      await write(k + 1);
    });
  };
  await write(0);
  return answer;
}

export const APPLY_LOOK: Operation = rpcOperation('apply_look', {
  fr: 'FR4',
  description:
    "Give one text's look to more texts, in one write and one undo step: every attribute but its words, clock (start, duration, speed, offset, time), name, switches (off, solo, muted, locked, label) and parent (font, size, colour, place, and its effects: split, stagger and unit keyframes, counted from each text's own start), or only the attrs named. scope: elements (the texts named, the default), track (the texts on its track, or in its group in a layer composition), tracks (every track or group of only texts in its composition: its captions), project (every text in every composition; attrs required, so nothing is moved). dry: how many texts, and in which compositions, without writing. A locked text is refused when named and passed over (listed in locked) in a wider scope; when any text can't take it, nothing is written. Answers how many texts it reached and changed, by composition.",
  mutates: true,
  positional: ['composition', 'from'],
  run: applyLook,
});
