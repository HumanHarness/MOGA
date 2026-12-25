// Which operations answer a TSX composition (compositions/<name>.tsx) their own way, from the engine's compiler and as
// tree edits of the file, and how: each wraps the operation's run, so one that names a TSX composition goes here and any
// other runs as before (docs/decisions/gpu-engine.md, 1.0 item 1). New operations of a TSX composition only are written
// as operations of their own (ops/registry/tsx.ts). Part of the operation registry (DP6).
import { inlineShared } from '../../core/tsx-shared.ts';
import type { RpcInput, RpcName, RpcResults } from '../../core/operation-rpc.ts';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import fs from 'node:fs';
import path from 'node:path';
import { compileTsx } from '../tsx-compile.ts';
import { coded } from '../../core/error-code.ts';
import { useTsxExchange } from '../exchange.ts';
import { TSX_EXCHANGE } from '../tsx-exchange.ts';
import { tsxElementParams, tsxElementsAt, tsxItem, tsxLint, tsxOf, tsxTimeline, tsxTimelineRows } from './tsx-read.ts';
import { tsxUsedIn } from './tsx-used-in.ts';
import { tsxDeleteKeyframes, tsxEaseKeyframes, tsxMoveKeyframes } from './tsx-timeline.ts';
import { tsxSetParam, tsxSetProps } from './tsx-elements.ts';
import { tsxEditElements } from './tsx-edit-elements.ts';
import { tsxAddElements } from './tsx-add.ts';
import { tsxNestElements } from './tsx-nest.ts';
import { tsxRestore } from './tsx-restore.ts';
import { tsxTransformElements } from './tsx-transform.ts';
import { tsxSetLayers } from './tsx-layers.ts';
import { byName, tsxDeleteComposition, tsxGetComposition, tsxRenameComposition, tsxSetFormat } from './tsx-compositions.ts';
import { tsxAddAdjustment, tsxAddCode, tsxAddSound } from './tsx-add-more.ts';
import { newTsxOf, putTsxOf, tsxNewComposition, tsxPutComposition } from './tsx-new.ts';
import { tsxPasteElements, tsxPasteKeyframes, tsxSlipElements } from './tsx-paste.ts';
import { tsxGroupElements, tsxMoveElement, tsxSetGroup, tsxSetKeyframe, tsxUngroupElements } from './tsx-arrange.ts';
import {
  tsxAddTrack,
  tsxCloseGaps,
  tsxInsertGap,
  tsxDelete,
  tsxDeleteTrack,
  tsxMove,
  tsxMoveTrack,
  tsxSeparateAudio,
  tsxSetTrack,
  tsxSplit,
  tsxTrim,
} from './tsx-tracks.ts';
import { parseTsx } from '../tsx-parse.ts';
import { isTrackTree, lanes, trackName } from '../../core/tsx-tracks.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';

type Route<N extends RpcName> = {
  /** The TSX composition the input names, or null: then the operation runs as before. Default: its `composition`. */
  of?: (ctx: Context, i: RpcInput<N>) => string | null;
  run: (ctx: Context, rel: string, i: RpcInput<N>) => RpcResults[N] | Promise<RpcResults[N]>;
};
type Routes = { [N in RpcName]?: Route<N> };

const ROUTES: Routes = {
  // read (step 3)
  timeline: { run: tsxTimeline },
  timeline_rows: { run: tsxTimelineRows },
  elements_at: { run: tsxElementsAt },
  element_params: { run: tsxElementParams },
  used_in: { run: tsxUsedIn },
  lint: { run: tsxLint },
  read_item: {
    of: (ctx, i) => (i.kind === 'composition' || i.kind === 'element' ? tsxOf(ctx, { composition: i.name.split('#')[0] }) : null),
    run: (ctx, _rel, i) => tsxItem(ctx, i.kind as 'composition' | 'element', i.name)!,
  },
  // the timeline (step 4, batch 1)
  move_elements: { run: tsxMove },
  trim_elements: { run: tsxTrim },
  split_element: { run: tsxSplit },
  delete_elements: { run: tsxDelete },
  move_keyframes: { run: tsxMoveKeyframes },
  delete_keyframes: { run: tsxDeleteKeyframes },
  ease_keyframes: { run: tsxEaseKeyframes },
  add_elements: { run: tsxAddElements },
  paste_elements: { run: tsxPasteElements },
  paste_keyframes: { run: tsxPasteKeyframes },
  slip_elements: { run: tsxSlipElements },
  transform_elements: { run: tsxTransformElements },
  set_layers: { run: tsxSetLayers },
  // a track composition's tracks (issue 1863)
  add_track: { run: tsxAddTrack },
  move_track: { run: tsxMoveTrack },
  delete_track: { run: tsxDeleteTrack },
  close_gaps: { run: tsxCloseGaps },
  insert_gap: { run: tsxInsertGap },
  set_track: { run: tsxSetTrack },
  separate_audio: { run: tsxSeparateAudio },
  // element edits (step 4, batch 2)
  set_param: { run: tsxSetParam },
  // the composition (step 4, batch 3)
  new_composition: { of: newTsxOf, run: tsxNewComposition },
  put_composition: { of: putTsxOf, run: tsxPutComposition },
  get_composition: { of: byName, run: tsxGetComposition },
  set_format: { run: tsxSetFormat },
  delete_composition: { of: byName, run: tsxDeleteComposition },
  rename: { of: (ctx, i) => (i.kind === 'composition' ? tsxOf(ctx, { composition: i.from }) : null), run: tsxRenameComposition },
  edit_elements: { run: tsxEditElements },
  group_elements: { run: tsxGroupElements },
  nest_elements: { run: tsxNestElements },
  ungroup_elements: { run: tsxUngroupElements },
  set_group: { run: tsxSetGroup },
  restore: { of: (ctx, i) => (i.composition && i.element ? tsxOf(ctx, { composition: i.composition }) : null), run: tsxRestore },
};

/** Operations whose input has no schema of its own in core/operation-rpc.ts. */
type PlainRoute = { of?: (ctx: Context, i: { composition?: string }) => string | null; run: (ctx: Context, rel: string, i: never) => unknown };
const PLAIN: Record<string, PlainRoute> = {
  set_props: { run: tsxSetProps },
  move_element: { run: tsxMoveElement },
  set_keyframe: { run: tsxSetKeyframe },
  add_sound: { run: tsxAddSound },
  add_adjustment: { run: tsxAddAdjustment },
  add_code: { run: tsxAddCode },
  use_template: {
    run: (_ctx, rel, i: { template: string }) => {
      throw new Error(
        `${rel} is in TSX and the library's templates are in JSON: read library/templates/${i.template}.json and write the matching elements in the composition’s TSX file`,
      );
    },
  },
};

// import_item, export_item and update_original copy a TSX composition their own way
useTsxExchange(TSX_EXCHANGE);

/** The operations, each with a route above sending a TSX composition there. */
export function tsxRouted(ops: Operation[]): Operation[] {
  return ops.map((op) => {
    const route = (ROUTES[op.name as RpcName] ?? PLAIN[op.name]) as PlainRoute | undefined;
    if (!route) return op;
    const of = route.of ?? ((ctx: Context, i: { composition?: string }) => tsxOf(ctx, i));
    const run = op.run;
    return {
      ...op,
      run: (ctx, i, prepared) => {
        const rel = of(ctx, i as never);
        if (!rel) return run(ctx, i, prepared);
        return op.mutates ? checked(ctx, rel, () => route.run(ctx, rel, i as never)) : route.run(ctx, rel, i as never);
      },
    };
  });
}

const errorsIn = async (dir: string, rel: string) =>
  (await compileTsx(dir, rel)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.line}:${d.column} ${d.message}`);

/** What an edit changed on a locked track of a track composition, in words, or null (timeline.md §3, I7: no operation
 * changes an element on a locked track). A track is followed by its id, or by its place when it was renamed. */
export function lockedChange(before: string, after: string): string | null {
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
