// A component's or a code element's value held under the hand in the params panel (param-rows.tsx): the `param`
// adapter of held.ts. Drawn as a draft in its row and tuned on the stage; written with set_param where it rests, or on
// its keyframe at the playhead (setParam).
import { untracked } from 'nsh';
import { perScope } from '../scope';
import { holder, type Adapter } from './held-value';
import { draft, params, setParam, stored, undraft, type Param, type Params } from './params';
import { tune, untune } from './preview-stage';

/** This window's held values. */
export const held = perScope(() => holder());

/** The adapter for one value of the element whose params are open. */
export function paramHeld(p: Params, x: Param): Adapter {
  return {
    key: `param:${p.element}:${x.name}`,
    doc: () => {
      const now = untracked(params);
      const y = now?.element === p.element ? now.params.find((o) => o.name === x.name) : undefined;
      return now && y ? stored(now, y) : undefined;
    },
    draw: (v) => {
      draft.set({ ...draft(), [x.name]: v });
      tune(p.element, x.prop, v);
    },
    write: (v) => setParam(x, v),
    settle: (written) => untune(written),
    drop: (v) => {
      if (untracked(draft)[x.name] === v) undraft(x.name);
    },
    undraw: () => {
      undraft(x.name);
      void untune();
    },
  };
}

/** The value moved under the hand: shown at once, nothing written. */
export const holdParam = (p: Params, x: Param, v: unknown) => held().hold(paramHeld(p, x), v);
/** The value set (a slider or a colour let go, a field left, a choice made): written once, when it changed. */
export function setHeldParam(p: Params, x: Param, v: unknown) {
  holdParam(p, x, v);
  return held().commit(paramHeld(p, x).key);
}
