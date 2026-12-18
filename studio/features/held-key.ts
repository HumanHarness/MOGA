// A value tuned in a keyframe row's number or colour field on the timeline panel (timeline-keys.tsx): the `key` adapter of
// held-value.ts. Drawn in its row and on the stage while the hand is on it; written once with set_param, on the
// keyframe at the playhead when the value has keyframes (one goes in there if none is), where it rests when it has
// none (a first keyframe needs the toggle). Design: docs/decisions/timeline.md#keyframe-rows, §6 held gestures.
import { untracked } from 'nsh';
import type { ElementParams } from '../../core/params.ts';
import { rpc } from '../api';
import { here, perScope, scoped } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import { holder, type Adapter } from './held-value';
import { colorOf, tokenList } from './choices';
import { tokenMap } from './curve-maths';
import { tsxParamAt } from './tsx-sample';
import { nowOf } from './param-now';
import { tune, untune } from './preview-stage';
import { keyParams } from './timeline-rows';
import { errorWords } from './error-words';

/** This window's held key-row values. */
export const keyHeld = perScope(() => holder());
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

export function keyAdapter(composition: string, element: string, name: string, at: () => number, tsx = false): Adapter {
  const w = here();
  const k = `${element}:${name}`;
  const undraft = () => {
    const d = { ...untracked(keyDraft) };
    delete d[k];
    keyDraft.set(d);
  };
  return {
    key: `timeline-key:${k}`,
    frame: 'tuned',
    doc: () => {
      const p = untracked(keyParams)[element];
      return p ? valueAt(p, name, at(), tsx) : undefined;
    },
    draw: (v) => {
      keyDraft.set({ ...untracked(keyDraft), [k]: v });
      const x = untracked(keyParams)[element]?.params.find((o) => o.name === name);
      if (x) tune(element, x.prop, v);
    },
    write: (v) => {
      const p = untracked(keyParams)[element];
      const keyed = !!p?.params.find((o) => o.name === name)?.stops?.length;
      return rpc('set_param', { composition, element, name, value: v, ...(keyed && p ? { t: local(p, at()) } : {}) }, w).then(
        () => (w.run(refresh), true),
        (e: unknown) => (w.run(() => tell(errorWords(e))), false),
      );
    },
    settle: (written) => untune(written),
    drop: (v) => {
      if (untracked(keyDraft)[k] === v) undraft();
    },
    undraw: () => {
      undraft();
      void untune();
    },
  };
}
