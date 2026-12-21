// The grid advances each picture by "frame", which pauses normal playback. Its sound follows the Studio's
// wall clock separately, always from the exact document that finished loading in this stage.
import type { Sound } from '../core/types.ts';
import type { SoundMaster } from '../core/sound-track.ts';
import { Sounds, voices, type Mixer } from './sound.ts';

type Sync = { t?: number; at?: number; request?: number; hand?: boolean };
const path = (src: string) => src.replace(/^\/?media\//, '../media/');
const stream = (src: string) => (/^\/?media\//.test(src) ? '../sound?src=' + encodeURIComponent(src) : null);
const absolute = (url: string) => (url.startsWith('data:') ? url : new URL(url, document.baseURI).href);

/** `mixer` mixes a sound at another speed (the stage's engine); one handed to the app is left out: only this page's
 * engine mixes it. */
export function comparisonSound(reply: (m: object) => void, mixer?: Mixer) {
  const player = new Sounds(path, stream, mixer);
  let mix: Sound[] = [];
  let master: SoundMaster = {};
  let generation = 0;
  function stop() {
    generation++;
    player.stop();
  }
  return {
    stop,
    /** Ordinary playback starts the picture only once the first sound window is ready. */
    async play(t: number) {
      stop();
      const play = generation;
      await player.start(mix, t, undefined, master);
      return play === generation;
    },
    /** What plays, and what its composition does to its mix as a whole (docs/decisions/media.md#loudness). */
    load(sounds: Sound[] = [], pinned = false, m: SoundMaster = {}) {
      master = m;
      stop();
      player.clear();
      // JSON's nested files are resolved in the open project even for history. Their contributions
      // (instanceSounds) lack a local element id, so never use them for a pinned version.
      mix = sounds.filter((s) => (!pinned || !!s.id) && (/^\/?media\//.test(s.src) || s.src.startsWith('data:')));
      return mix.length > 0;
    },
    async sync({ t, at, request, hand }: Sync) {
      stop();
      if (!mix.length || t === undefined || at === undefined) return;
      if (hand) {
        const plan = voices(
          mix.filter((s) => !s.map),
          t,
          (src) => absolute(path(src)),
          (src) => {
            const url = stream(src);
            return url && absolute(url);
          },
        );
        reply({ type: 'compare-sound', request, voices: plan, at });
      } else await player.start(mix, t, at, master);
    },
  };
}
