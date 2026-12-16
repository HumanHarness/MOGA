// A sound's own tab is the preview a video's is: the play bar with its comment row above it, play, volume and loop
// under it. Where a video shows its frame, a sound shows a card, its icon and name, at the frame's size; the sound itself
// plays here in the app (listen.ts) on the playhead's clock, so the play bar, its comment row, volume and loop work on it
// as on a video.
import { untracked, View } from 'nsh';
import { Empty } from '../ui/surface';
import { playhead, playing, stamp, timeline } from '../store';
import { here } from '../scope';
import { focusedAudio } from './layer-focus';
import { soundTab } from './feedback';
import { heard, held, playSound, sounding, stopSound } from './listen';

const clockOf = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Where a video's frame would be: the sound's card, 16:9 in the room the frame has. */
export function SoundFrame(props: { room: { width: number; height: number } }) {
  const name = () => soundTab().split('/').pop() ?? '';
  const w = () => Math.max(0, Math.min(props.room.width, (props.room.height * 16) / 9));
  return (
    <View class="overflow-hidden rounded-(--radius-xl) bg-surface-container" style={{ width: w(), height: (w() * 9) / 16 }} testID="sound-frame">
      <Empty icon="music" title={name()} body={timeline() ? clockOf(timeline()!.duration) : undefined} />
    </View>
  );
}

/** Keep the stage playing the composition's trimmed, animated sound. Only its picture changes. */
export function AudioElementFrame() {
  const clock = () => {
    const part = focusedAudio();
    if (!part) return '';
    const duration = Math.max(0, part.end - part.start);
    return `${stamp(Math.min(duration, playhead() - part.start))} / ${stamp(duration)}`;
  };
  return (
    <View class="absolute inset-0 bg-surface-container-low" testID="audio-element-frame">
      <View class="flex-1 overflow-hidden rounded-(--radius-xl) bg-surface-container">
        <Empty icon="music" title={focusedAudio()?.name || focusedAudio()?.layer || ''} body={clock()} />
      </View>
    </View>
  );
}

/** Play and pause on a sound's tab (preview-stage.ts calls it as playing changes; true when the tab is a sound): play
 * plays the sound from the playhead, and the playhead follows what is heard; pause stops it there. At its end it starts
 * again when the preview loops, else stops at the end, as a video does; another sound started elsewhere (a row in the
 * library) stops this one, and the play button shows it. */
export function soundPlays(on: boolean, own: { timer: ReturnType<typeof setInterval> | undefined }, loop: () => boolean): boolean {
  const p = untracked(soundTab);
  const tl = untracked(timeline);
  if (!p || !tl) return false;
  if (!on) {
    if (untracked(sounding) === p) stopSound();
    return true;
  }
  const ended = () => (loop() ? playSound(p, 0, ended) : (playing.set(false), playhead.set(tl.duration)));
  const at = untracked(playhead);
  playSound(p, at >= tl.duration - 0.05 ? 0 : at, ended);
  const w = here();
  own.timer = setInterval(
    () =>
      w.run(() => {
        // another tab came to the front: the sound stops with the playing
        if (soundTab() !== p) return (stopSound(), playing.set(false));
        if (sounding() === p && held() === p) playhead.set(heard().t);
        else if (sounding()) playing.set(false);
      }),
    1000 / 30,
  );
  return true;
}
