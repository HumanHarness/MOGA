// A node's value in a composition written in TSX held under the hand in the tab column (tsx-nodes.tsx): the `tsx`
// adapter of held-value.ts. Drawn as a draft in its row and tuned on the stage; written once, as it is let go, with
// write_tsx_nodes (tsx-open.ts editTsx), and tuned on the stage until the stage has loaded what was written.
import { instanceAttrs } from '../../core/tsx-inputs.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { untracked } from 'nsh';
import { scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { tune, untune } from './preview-stage';
import { editTsx, tsxState } from './tsx-open';

/** What is held on each value, by layer/node/attr, shown at once in its row. */
export const tsxDrafts = scoped<Record<string, unknown>>({});

/** One value of one node: where it is, what the field holds for its source (a number at the playhead, a colour), and
 * how a value held on it is written as source (a number, or a keyframe set at the playhead in the keyframes it has). */
export type TsxValueAt = {
  write?: (v: unknown) => Promise<boolean>;
  guard?: { expected: string | null };
  layer: string;
  node: string;
  attr: string;
  read: (src: string | undefined) => unknown;
  source: (v: unknown) => string;
};

const keyOf = (at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>) => `${at.layer}/${at.node}/${at.attr}`;

export function tsxHeld(at: TsxValueAt): Adapter {
  const key = keyOf(at);
  const tree = untracked(tsxState).tree;
  const tuneId = tree && 'why' in findElement(tree, at.node) ? at.layer + '/' + at.node : at.node;
  const forget = () =>
    tsxDrafts.update((x) => {
      const { [key]: _, ...rest } = x;
      return rest;
    });
  return {
    key: `tsx:${key}`,
    frame: 'tuned',
    // the value as the file has it: letting go at it writes nothing
    doc: () => {
      if (!at.layer) {
        const tree = untracked(tsxState).tree;
        const found = tree && findElement(tree, at.node);
        return at.read(found && 'el' in found ? instanceAttrs(found.el, tree ?? undefined)[at.attr] : undefined);
      }
      const find = (els: NonNullable<ReturnType<typeof tsxState>['tree']>['root']): string | undefined => {
        for (const e of els) {
          if (e.tag === 'Layer' && e.id === at.layer) return e.children.find((c) => c.id === at.node)?.attrs[at.attr];
          const inner = find(e.children);
          if (inner !== undefined) return inner;
        }
        return undefined;
      };
      return at.read(find(untracked(tsxState).tree?.root ?? []));
    },
    draw: (v) => {
      tsxDrafts.update((d) => ({ ...d, [key]: v }));
      tune(tuneId, at.attr, v);
    },
    write:
      at.write ??
      ((v) =>
        editTsx(
          !at.layer
            ? { set: { ...(at.guard ? { guard: 'control' as const, expected: at.guard.expected } : {}), element: at.node, attr: at.attr, value: at.source(v) } }
            : { layer: at.layer, edit: { edit: 'value', node: at.node, attr: at.attr, value: at.source(v) } },
        )),
    settle: (written) => untune(written),
    drop: (v) => {
      if (untracked(tsxDrafts)[key] === v) forget();
    },
    undraw: () => {
      forget();
      void untune();
    },
  };
}

/** What a value shows now: what is held on it, or undefined for the file's own. */
export const tsxDraft = (at: Pick<TsxValueAt, 'layer' | 'node' | 'attr'>) => tsxDrafts()[keyOf(at)];
/** A value moved under the hand: shown at once, nothing written. */
export const holdTsx = (at: TsxValueAt, v: unknown) => held().hold(tsxHeld(at), v);
/** A value set (a drag let go, a colour picked, a switch turned): written once, when it changed. */
export function setTsx(at: TsxValueAt, v: unknown) {
  holdTsx(at, v);
  return held().commit(tsxHeld(at).key);
}
