// A value tuned in a keyframe row's number or colour field on the timeline panel (timeline-keys.tsx): the `key` adapter of
// held-value.ts. Drawn in its row and on the stage while the hand is on it; written once with set_param, on the
// keyframe at the playhead when the value has keyframes (one goes in there if none is), where it rests when it has
// none (a first keyframe needs the toggle). Design: docs/decisions/timeline.md#keyframe-rows, §6 held gestures.
import { untracked } from 'nsh';
import type { ElementParams } from '../../core/params.ts';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import { picture, type Adapter } from './held-stage';
import { colorOf, tokenList } from './choices';
import { tokenMap } from './curve-maths';
import { tsxParamAt } from './tsx-sample';
import { nowOf } from './param-now';
import { inTurn, keyParams, valuesMoving, valuesNow } from './timeline-rows';
import { errorWords } from './error-words';

/** What each key row draws while its value is held, by `element:name`. */
export const keyDraft = scoped<Record<string, unknown>>({});

/** A value of an element at `t` (composition seconds): its keyframes worked out there, else where it rests. */
export function valueAt(p: ElementParams, name: string, t: number, tsx = false): unknown {
  const x = p.params.find((o) => o.name === name);
  if (!x) return undefined;
  if (!x.stops?.length) return x.value;
  if (tsx)
    return tsxParamAt(
      x,
      t - p.start,
      p.fps,
      () => tokenMap(tokenList(timelineComposition())),
      (s) => colorOf(s, timelineComposition()),
    );
  return nowOf([x], p.tokens ?? {}, p.theme ?? '')(t - p.start)[name];
}

/** The frame-exact moment of `t` (composition seconds) from the element's start. */
const local = (p: ElementParams, t: number) => Math.round((t - p.start) * p.fps) / p.fps;

/** `at`: the moment it is written at, on the composition's clock (none: it is not written). */
export function keyAdapter(composition: string, element: string, name: string, at: () => number | undefined, tsx = false): Adapter {
  const w = here();
  const k = `${element}:${name}`;
  const undraft = () => {
    const d = { ...untracked(keyDraft) };
    delete d[k];
    keyDraft.set(d);
  };
  return picture({
    key: `timeline-key:${k}`,
    doc: () => {
      const p = untracked(keyParams)[element];
      const t = at();
      return p && t !== undefined ? valueAt(p, name, t, tsx) : undefined;
    },
    draw: (v) => {
      keyDraft.set({ ...untracked(keyDraft), [k]: v });
      const x = untracked(keyParams)[element]?.params.find((o) => o.name === name);
      return x ? [element, x.prop, v] : null;
    },
    write: async (v) => {
      const t = at();
      if (t === undefined) return false;
      try {
        // as they are once rows that have a move that changes other clips are shown, which may have moved or trimmed
        // this one (#2434): shown or read then, never written at a guess, nor after a value set since
        return await inTurn(
          `${composition}/${element}:${name}`,
          () => (!valuesMoving(w) && untracked(keyParams)[element]) || valuesNow(composition, element, w),
          async (p) => {
            if (!p) return false;
            const keyed = !!p.params.find((o) => o.name === name)?.stops?.length;
            await rpc('set_param', { composition, element, name, value: v, ...(keyed ? { t: local(p, t) } : {}) }, w);
            return true;
          },
          w,
        );
      } catch (e) {
        w.run(() => tell(errorWords(e)));
        return false;
      }
    },
    // the row keeps the value until it has read it back
    refresh,
    drop: (v) => {
      if (untracked(keyDraft)[k] === v) undraft();
    },
    undraw: () => {
      undraft();
    },
  });
}
