// Which operations answer a TSX composition (compositions/<name>.tsx) their own way, from the engine's compiler and as
// tree edits of the file, and how: each wraps the operation's run, so one that names a TSX composition goes here and any
// other runs as before (docs/decisions/gpu-engine.md, 1.0 item 1). New operations of a TSX composition only are written
// as operations of their own (ops/registry/tsx.ts). Part of the operation registry (DP6).
import type { RpcInput, RpcName, RpcResults } from '../../core/operation-rpc.ts';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import fs from 'node:fs';
import path from 'node:path';
import { compileTsx } from '../tsx-compile.ts';
import { useTsxExchange } from '../exchange.ts';
import { TSX_EXCHANGE } from '../tsx-exchange.ts';
import { tsxElementParams, tsxElementsAt, tsxItem, tsxLint, tsxOf, tsxTimeline, tsxTimelineRows, tsxUsedIn } from './tsx-read.ts';
import {
  tsxDeleteElements,
  tsxDeleteKeyframes,
  tsxEaseKeyframes,
  tsxMoveElements,
  tsxMoveKeyframes,
  tsxSplitElement,
  tsxTrimElements,
} from './tsx-timeline.ts';
import { tsxSetParam, tsxSetProps } from './tsx-elements.ts';
import { tsxEditElements } from './tsx-edit-elements.ts';
import { tsxAddElements } from './tsx-add.ts';
import { tsxNestElements } from './tsx-nest.ts';
import { tsxTransformElements } from './tsx-transform.ts';
import { tsxSetLayers } from './tsx-layers.ts';
import { byName, tsxDeleteComposition, tsxGetComposition, tsxRenameComposition, tsxSetFormat } from './tsx-compositions.ts';
import { tsxAddAdjustment, tsxAddCode, tsxAddSound } from './tsx-add-more.ts';
import { newTsxOf, putTsxOf, tsxNewComposition, tsxPutComposition } from './tsx-new.ts';
import { tsxPasteElements, tsxPasteKeyframes, tsxSlipElements } from './tsx-paste.ts';
import { tsxGroupElements, tsxMoveElement, tsxSetKeyframe, tsxUngroupElements } from './tsx-arrange.ts';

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
  move_elements: { run: tsxMoveElements },
  trim_elements: { run: tsxTrimElements },
  split_element: { run: tsxSplitElement },
  delete_elements: { run: tsxDeleteElements },
  move_keyframes: { run: tsxMoveKeyframes },
  delete_keyframes: { run: tsxDeleteKeyframes },
  ease_keyframes: { run: tsxEaseKeyframes },
  add_elements: { run: tsxAddElements },
  paste_elements: { run: tsxPasteElements },
  paste_keyframes: { run: tsxPasteKeyframes },
  slip_elements: { run: tsxSlipElements },
  transform_elements: { run: tsxTransformElements },
  set_layers: { run: tsxSetLayers },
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
    run: (_ctx, rel) => {
      throw new Error(`${rel} is in TSX and the library's templates are in JSON: nest a TSX composition with add_elements { composition } instead`);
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

/** An edit of a TSX composition that leaves it with an error it did not have is refused: the file goes back as it
 * was (or goes, when the edit made it), and the error says what the compiler found, so an agent fixes its input instead
 * of breaking the file. One that takes the file away (delete, rename) is not checked. */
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
  const added = (await errorsIn(ctx.project.dir, rel)).filter((e) => !had.has(e));
  if (added.length) {
    undo();
    throw new Error(`${rel} would not compile after this, so nothing was changed: ${added.join('; ')}`);
  }
  return out;
}
