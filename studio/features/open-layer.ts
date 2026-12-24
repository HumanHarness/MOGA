// What a double press on an element opens, from the frame, a list or a menu: the composition it names, or the element
// alone ([decision](docs/decisions/studio.md#only-compositions-open)).
import { batch, untracked } from 'nsh';
import { composition, openTab, playhead, timeline } from '../store';
import { aloneId, openAlone } from './alone';
import { seek } from './feedback';
import { openComposition } from './open-composition';
import { pickedClip, rows, rowsOf } from './timeline-rows';
import { tsxOpen } from './tsx-open';

const trackOf = (layer: string) => timeline()?.tracks.find((x) => x.parts.some((p) => p.layer === layer));
/** The composition an element of the TSX file in front nests, as the timeline's rows name it. */
const nestedIn = (layer: string) => {
  if (rowsOf() !== tsxOpen()?.path) return undefined;
  for (const r of rows()?.rows ?? []) {
    const clip = r.clips.find((c) => pickedClip(layer, r.id, c.element));
    if (clip) return clip.composition ?? r.layer?.composition;
  }
  return undefined;
};
/** Whether there is anything to open: not the element already alone in the tab in front. */
export function opensLayer(_scene: string, layer: string) {
  if (tsxOpen()) return aloneId() !== layer;
  return !!timeline()?.compositions?.some((s) => s.id === layer) || !!trackOf(layer)?.composition;
}
export function openLayer(scene: string, layer: string) {
  if (!opensLayer(scene, layer)) return;
  if (tsxOpen()) {
    const nested = untracked(() => nestedIn(layer));
    return nested ? openComposition(nested) : openAlone(layer);
  }
  const track = trackOf(layer);
  if (track?.composition) return openComposition(track.composition);
  const c = composition();
  if (!c) return;
  const t = playhead(),
    g = timeline()?.compositions?.find((g) => g.id === layer);
  batch(() => {
    openTab({ kind: 'doc', name: `layer:${c}#${g?.parent ?? scene}#${layer}` });
    if (g) seek(t >= g.start && t < g.end ? t : g.start);
  });
}
