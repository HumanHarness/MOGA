// What a render paints when it is asked for one element alone, or for no ground (a transparent render). Both are a
// stage doc changed before it is pinned (Project.pin), so the stage, the frame cache and the encoders see an
// ordinary composition and paint it the way they paint any other.
import { resolveSequences } from './sequence.ts';
import type { Doc, Layer } from './types.ts';
import { coded } from './error-code.ts';

/** The doc with only `id` left in it: the element (with all it holds), the groups it sits in (their cameras and
 * transitions, which move it) and nothing else, sound included. Times are kept: a sequence's are written out first,
 * so the element plays when it played in the film. The groups it sits in paint no ground of their own. Throws when
 * the composition has no element `id` (one inside a composition it nests is that composition's). */
export function isolate(doc: Doc, id: string): Doc {
  const out = structuredClone(resolveSequences(doc));
  const keep = (list: Layer[]): Layer[] | null => {
    for (const l of list) {
      if (l.id === id) return [plain(l)];
      if (!l.elements) continue;
      const inner = keep(l.elements);
      if (inner) {
        const { background: _b, ...g } = plain(l);
        return [{ ...g, elements: inner }];
      }
    }
    return null;
  };
  const kept = keep(out.elements ?? []);
  if (!kept)
    throw coded('element/missing', { id }, `element "${id}" not found in this composition (an element inside a composition it nests is that composition's)`);
  delete out.sequence;
  const { sounds: _s, ...meta } = out.meta ?? {};
  return { ...out, meta, elements: kept };
}

// a sequence's times are written as start and end by now: it no longer takes its turn
const plain = (l: Layer): Layer => {
  const { sequence: _q, attach: _a, ...rest } = l;
  return rest;
};

/** The doc with no ground of its own: the composition's background is transparent (its groups keep theirs). */
export const withoutGround = (doc: Doc): Doc => ({ ...doc, meta: { ...doc.meta, background: 'transparent' } });
