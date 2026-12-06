// One sound at a time, wherever it is started: a row in the library, a sound's own tab or a sound's card in the
// Marketplace (its preview on MOGA Hub, by its address). Starting another stops the
// one before, in any window; the tab and the row show the same play state and position because they read the same player.
import { AudioPlayer, signal } from 'nsh';
import { fileUrl } from '../api';

/** The sound playing (its path under media/), or null. */
export const sounding = signal<string | null>(null);
/** Where the sound in hand is, and how long it is (NaN until it knows). */
export const heard = signal({ t: 0, d: NaN });

let player: AudioPlayer | null = null;
/** The listening volume (volume.tsx), which the player in hand plays at. */
let level = 1;
/** Sets how loud the sound in hand (and the next) plays: the listening volume, which a media player caps at 1. */
export function setListenVolume(v: number) {
  level = Math.min(1, v);
  if (player) player.volume = level;
}
/** The sound in hand (playing, or paused at a place): its path, '' for none. */
export const held = signal('');

/** A sound by its key: a path under media/, or a preview's whole address (http…). */
const urlOf = (key: string) => (/^https?:\/\//.test(key) ? key : fileUrl(key));
function load(path: string) {
  if (held() === path && player) return player;
  player?.dispose();
  held.set(path);
  heard.set({ t: 0, d: NaN });
  const p = new AudioPlayer(urlOf(path), { volume: level });
  p.on('load', ({ duration }) => heard.set({ t: heard().t, d: duration }));
  p.on('progress', ({ currentTime, duration }) => heard.set({ t: currentTime, d: duration }));
  p.on('end', () => {
    sounding.set(null);
    heard.set({ t: 0, d: heard().d });
  });
  p.on('error', () => sounding.set(null));
  player = p;
  return p;
}

/** Plays the sound, or pauses it when it is the one playing. */
export function toggleSound(path: string) {
  if (sounding() === path) {
    player?.pause();
    return sounding.set(null);
  }
  const p = load(path);
  sounding.set(path);
  p.play().catch(() => sounding.set(null));
}

/** Moves the sound in hand to `t` seconds (loading it first when it is another). */
export function seekSound(path: string, t: number) {
  const p = load(path);
  p.seek(Math.max(0, t));
  heard.set({ t, d: heard().d });
}

/** Stops whatever plays. */
export function stopSound() {
  player?.pause();
  sounding.set(null);
}
