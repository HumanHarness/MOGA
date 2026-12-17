// One transform value shared by several picked layers, held under the hand in the tab column's header
// (tsx-layers-header.tsx; issue 1243): the `layers` adapter of held-value.ts. A drag holds the amount added to each
// layer, a number typed the number each is set to; drawn in the row and tuned on the stage for every layer at once,
// written once as one set_tsx_attrs, and tuned on the stage until the stage has loaded what was written.
import { scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { tuneAll, untune } from './preview-stage';
import { editTsx } from './tsx-open';
import { addedTo, addSets, setSets, type Shared } from './tsx-layers';

/** What is held on each shared value, by attribute: an amount added (a drag) or a number set (typed). */
export const layersDrafts = scoped<Record<string, { mode: 'add' | 'set'; v: number }>>({});

function layersHeld(s: () => Shared, mode: 'add' | 'set'): Adapter {
  const attr = s().attr;
  const forget = () =>
    layersDrafts.update((x) => {
      const { [attr]: _, ...rest } = x;
      return rest;
    });
  const each = (v: number) => (mode === 'add' ? addedTo(s(), v) : s().values.map((x) => ({ layer: x.layer, n: v })));
  return {
    key: `layers:${mode}:${attr}`,
    frame: 'tuned',
    // nothing added, or every layer at the number already: letting go there writes nothing
    doc: () => (mode === 'add' ? 0 : s().same ? s().values[0]!.n : Number.NaN),
    draw: (v) => {
      layersDrafts.update((d) => ({ ...d, [attr]: { mode, v: v as number } }));
      tuneAll(Object.fromEntries(each(v as number).map((x) => [x.layer, { [attr]: x.n }])));
    },
    write: (v) => {
      const sets = mode === 'add' ? addSets(s(), v as number) : setSets(s(), v as number);
      return sets.length ? editTsx({ sets }) : Promise.resolve(true);
    },
    settle: (written) => untune(written),
    drop: (v) => {
      if (layersDrafts()[attr]?.v === v) forget();
    },
    undraw: () => {
      forget();
      void untune();
    },
  };
}

/** The amount a drag has added so far: drawn, nothing written. */
export const holdLayers = (s: () => Shared, by: number) => held().hold(layersHeld(s, 'add'), by);
/** The drag let go at `by`: written once, when it moved. */
export function addLayers(s: () => Shared, by: number) {
  holdLayers(s, by);
  return held().commit(layersHeld(s, 'add').key);
}
/** A number typed: each layer set to it, written once. */
export function setLayers(s: () => Shared, n: number) {
  held().hold(layersHeld(s, 'set'), n);
  return held().commit(layersHeld(s, 'set').key);
}
