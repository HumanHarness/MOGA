import { MG } from '../project.ts';
import { trackOf } from '../library.ts';
import { groupOf } from '../element-search.ts';
import type { TimelineTrack } from '../../core/timeline-rpc.ts';
import { soundTracks } from '../sound-tracks.ts';
import { readProjectComponents } from '../components.ts';
import type { Compiled, Doc } from '../../core/types.ts';

/** Display tracks and their parts in the composition timeline, front to back. */
export function timelineTracks(dir: string, c: Compiled, raw: Doc | null) {
  const own = new Set(readProjectComponents(dir).components.map((x) => x.tag));
  const tracks = new Map<string, TimelineTrack>();
  for (const g of c.groups)
    for (const l of g.layers) {
      const rawLayer = raw ? MG.findElement(raw, l.id)?.el : undefined;
      const key = rawLayer ? trackOf(rawLayer) : l.id;
      const nested = l.type === 'composition' && typeof l.props.composition === 'string' ? l.props.composition : null;
      const tag = l.type === 'component' && typeof l.props.tag === 'string' && own.has(l.props.tag) ? l.props.tag : undefined;
      const t = tracks.get(key) || {
        track: key,
        asset: l.use ?? null,
        composition: nested,
        type: l.type,
        ...(tag ? { component: tag } : {}),
        ...groupOf(rawLayer),
        parts: [],
      };
      t.parts.push({ in: g.id, element: l.id, ...(l.name !== undefined ? { name: l.name } : {}), start: +l.start.toFixed(3), end: +l.end.toFixed(3) });
      tracks.set(key, t);
    }
  return [...[...tracks.values()].reverse(), ...soundTracks(c)];
}
