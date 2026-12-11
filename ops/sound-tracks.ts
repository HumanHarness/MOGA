// The timeline's sound tracks: an audio element is heard, not drawn, so the compiler puts it beside the layers
// (meta.sounds, each with its element's id), and the timeline lists each as a track of its own under the picture. A
// video element's own sound is there too, but it is drawn with its video, not as a track.
import { duration } from '../core/core.ts';
import type { Compiled } from '../core/types.ts';

export function soundTracks(c: Compiled) {
  return (c.meta.sounds ?? [])
    .filter((x) => x.id && !x.video)
    .map((x) => {
      const layer = c.audioLayers?.find((l) => l.id === x.id);
      const at = x.at ?? 0;
      const end = x.dur !== undefined && Number.isFinite(x.dur) ? at + x.dur : duration(c);
      return {
        track: x.id!,
        asset: null,
        composition: null,
        type: 'audio',
        parts: [{ in: layer?.group ?? '', element: x.id!, ...(!layer ? { sound: true } : {}), start: +at.toFixed(3), end: +end.toFixed(3) }],
      };
    });
}
