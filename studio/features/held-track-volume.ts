// A track's fader held under the hand (timeline-track-volume.tsx): the `trackVolume` adapter of held-value.ts. Drawn as
// a draft on the fader and its reading; written once, as it is let go, with set_track { volume }.
import { untracked } from 'nsh';
import { rpc } from '../api';
import { scoped, type Win } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import { errorWords } from './error-words';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { rows } from './timeline-rows';

/** The level held on each track's fader, by track id, shown at once on the fader. */
export const volumeDrafts = scoped<Record<string, number>>({});

/** One track's fader: its id, and the window it is in (where its write is sent and its rows read again). */
export type TrackVolume = { track: string; w: Win };

/** The one write of a level (a gain, 1 as its clips have it): set_track { volume }, then the rows read again; true once
 * written, false when refused (said). */
function write(t: TrackVolume, volume: number): Promise<boolean> {
  const v = untracked(rows)?.version;
  return rpc('set_track', { composition: untracked(timelineComposition), tracks: [t.track], volume, ...(v ? { base: v } : {}) }, t.w).then(
    async () => {
      await t.w.run(refresh);
      return true;
    },
    (e: unknown) => {
      t.w.run(() => tell(errorWords(e)));
      return false;
    },
  );
}

const forget = (track: string) =>
  volumeDrafts.update((x) => {
    const { [track]: _, ...rest } = x;
    return rest;
  });

export function trackVolumeHeld(t: TrackVolume): Adapter {
  return {
    key: `track-volume:${t.track}`,
    frame: { not: "a track's volume changes what is heard, never the picture: the stage has nothing to tune" },
    doc: () => untracked(rows)?.rows.find((r) => r.id === t.track)?.volume ?? 1,
    draw: (v) => volumeDrafts.update((d) => ({ ...d, [t.track]: v as number })),
    write: (v) => write(t, v as number),
    // the timeline rows are read again after the write (its refresh): the fader shows them from then on
    settle: async (written) => {
      await written;
    },
    drop: (v) => {
      if (untracked(volumeDrafts)[t.track] === v) forget(t.track);
    },
    undraw: () => forget(t.track),
  };
}

/** What a fader shows now: the level held on it, or undefined for the track's own. */
export const volumeDraft = (track: string): number | undefined => volumeDrafts()[track];
/** A level moved under the hand: shown at once, nothing written. */
export const holdTrackVolume = (t: TrackVolume, gain: number) => held().hold(trackVolumeHeld(t), gain);
/** A level set (the fader let go, its reading pressed): written once, when it changed. */
export function setTrackVolume(t: TrackVolume, gain: number) {
  holdTrackVolume(t, gain);
  return held().commit(trackVolumeHeld(t).key);
}
