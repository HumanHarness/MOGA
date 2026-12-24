// A sound looked at alone (alone.ts) has no picture: its waveform fills the frame, over the stretch it plays, with a
// line where the playhead is. The stage under it stays, since it is what plays the sound.
import { computed, View } from 'nsh';
import { playhead } from '../store';
import { kindLabel, LOOK } from '../ui/labels';
import { aloneSound } from './alone';
import { WholeWave } from './timeline-wave';
import { pickedClip, rows } from './timeline-rows';

export function AloneSound() {
  const clip = computed(() => {
    const id = aloneSound();
    if (!id) return null;
    for (const r of rows()?.rows ?? []) {
      const c = r.clips.find((x) => pickedClip(id, r.id, x.element));
      if (c) return c;
    }
    return null;
  });
  const look = LOOK[kindLabel('audio') ?? 'pink'];
  return (
    <If when={clip()}>
      {(c) => (
        <View class="absolute inset-0 justify-center bg-surface-container" style={{ pointerEvents: 'none' }} testID="alone-sound">
          <View class="h-1/2">
            <WholeWave clip={c()} look={look} testID="alone-wave" />
            <View
              class="absolute top-0 bottom-0 w-0.5 bg-primary"
              style={{ left: `${Math.min(100, Math.max(0, ((playhead() - c().start) / Math.max(1e-6, c().end - c().start)) * 100))}%` }}
              testID="alone-sound-playhead"
            />
          </View>
        </View>
      )}
    </If>
  );
}
