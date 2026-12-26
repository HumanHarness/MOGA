// The transform box on the frame (docs/decisions/timeline.md §7.19, TB35): elements moved, scaled and turned on the frame, or
// their anchor moved, in one change and one undo. A value with keyframes gets one at the moment shown; one without
// changes where it rests. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxTransformElements } from './tsx-transform.ts';

export const TIMELINE_TRANSFORM_OPERATIONS: Operation[] = [
  rpcOperation('transform_elements', {
    fr: 'FR1',
    description:
      "Move, scale or turn elements on the frame as the transform box does, in one change: at (composition seconds) is the moment shown. Each element's position moves by move (frame pixels); scale (a factor), stretch (a TSX composition's: factors along each element's own x and y, its scaleX and scaleY) and rotate (degrees, clockwise) go around pivot (frame pixels; default each element's own anchor), so its position swings around it too; spaces: each element's map from the space its x and y are in to the frame (a camera's at its depth), which move and pivot are worked out in. Or, for one element, anchor puts its anchor at a new place in its own pixels and moves its position to match, so nothing moves on the frame (size: a text's drawn size, as its anchor follows its centre). A value with keyframes gets one at that moment (the one there takes it); one without changes where it rests. Elements inside a group, or not drawn at that moment, or moved by a motion preset or a path, are refused. Or shift (a TSX composition's element in depth, as the preview's axis handles drag it): px added to each element's own x, y and z where they are written, a value with keyframes keyed at that moment, one worked out in the file refused; it goes alone. Or rotate as { x, y, z } (the same, as its rotation rings turn it): degrees added to its own rotateX, rotateY and rotate; it goes alone. Or each: by element, its own move, scale, stretch, rotate and pivot in place of the shared ones (the Studio fits each picked element to the frame by its own size). base: the version it was worked out on (an element changed since is refused, nothing written).",
    mutates: true,
    run: editTsx(tsxTransformElements),
  }),
];
