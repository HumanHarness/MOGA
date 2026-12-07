// What just landed: the versions that came in since the history was last loaded (store.ts loadVersions), kept for
// LANDED_MS, for the stage to show where they changed (features/presence-changed.ts). None on the list's first load.
import type { Commit } from './api';
import { here, perScope, scoped } from './scope';

export const landed = scoped<Commit[]>([]);
/** Long enough for what it changed to load and its mark to show, hold and fade (presence-stage.tsx JustChanged). */
export const LANDED_MS = 4000;
const timer = perScope(() => ({ id: undefined as ReturnType<typeof setTimeout> | undefined }));

/** The list went from `before` to `now`: what is new in it landed. */
export function heardVersions(before: readonly Commit[], now: readonly Commit[]) {
  if (!before.length) return;
  const known = new Set(before.map((c) => c.id));
  const fresh = now.filter((c) => !known.has(c.id));
  // nothing new, or nothing in common (another project's list before): nothing landed here
  if (!fresh.length || fresh.length === now.length) return;
  const s = here();
  landed.set(fresh);
  clearTimeout(timer().id);
  timer().id = setTimeout(() => s.run(() => landed.set([])), LANDED_MS);
}
