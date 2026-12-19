// A picked track on a track composition's timeline (docs/decisions/timeline.md §7.1, issue 2168): a press on a track's
// header picks it, drawn on its header, and lets the elements' pick go; a press on a clip lets it go. A second press on
// its name renames it.
import { scoped } from '../scope';
import { selection } from '../store';

export const pickedTrack = scoped<string | null>(null);

/** Picks track `id` alone. */
export function pickTrack(id: string) {
  selection.set(null);
  pickedTrack.set(id);
}
