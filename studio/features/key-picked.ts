// The keyframes picked on the timeline panel's keyframe rows, by key-pick.ts's ids: on its own, so what only reads the
// pick (the pick toolbar, the words, feedback) need not load the drag that moves them (held-picked.ts).
import { scoped } from '../scope';

export const keyPicked = scoped<ReadonlySet<string>>(new Set());
