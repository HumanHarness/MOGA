import { batch } from 'nsh';
import { base, rpc, timelineOf } from './api';
import { perScope, scoped, scopedComputed } from './scope';

/** Project inputs changed. A local parameter edit also invalidates the values immediately, before the watcher. */
export const revision = scoped(0);
/** What the visible stage and its bake depend on. Project panels still follow every revision. */
export const previewRevision = scoped(0);
export function reviseProject(redraw = true) {
  batch(() => {
    revision.update((n) => n + 1);
    if (redraw) previewRevision.update((n) => n + 1);
  });
}
export const paramWrites = scoped(0);
export const paramsVersion = scopedComputed(() => JSON.stringify([base(), revision(), paramWrites()]));
const requests = perScope(() => ({ latest: 0 }));

/** Only the latest timeline in this window can supply its rows. Tag the values with the version requested so an
 * earlier read cannot answer an edit, including one made while the server was sending the timeline. */
export function readTimeline(target: { composition: string } | { media: string } | { reference: string } | null) {
  const own = requests();
  const request = ++own.latest;
  const project = base();
  return {
    current: () => own.latest === request && base() === project,
    result: target ? rpc('timeline', target).then(timelineOf) : Promise.resolve(null),
  };
}
