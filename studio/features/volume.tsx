// The listening volume: how loud the Studio plays while a person watches, muted, turned down or up to 150%, never what
// a render mixes. One level for the whole app, remembered: the stage that plays its own sound (the desktop) is told it
// in a "volume" message (runtime/engine-stage.ts), the sounds a stage hands the app (an iPad: stage-sound.ts) and a sound
// played from the library (listen.ts, which a media player caps at 100%) go through it here. In the preview's play
// row, beside the loop button: one chip, its speaker and how loud, dragged sideways for the level and pressed to mute
// or go back to 100%.
import { computed, effect, signal, Storage, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Chip } from '../ui/chip';
import { setHandedVolume } from './stage-sound';
import { setListenVolume } from './listen';

/** The loudest the preview plays: half again as loud as the film, for a quiet mix heard on a laptop's speakers. */
export const MAX_VOLUME = 1.5;
/** The level set on the chip, 0–`MAX_VOLUME`, and whether it is muted (the level stays while muted). */
export const volume = signal(1);
export const muted = signal(false);
/** What is heard: 0 muted, else the level. */
export const heardVolume = computed(() => (muted() ? 0 : volume()));

const clamp = (v: number) => Math.max(0, Math.min(MAX_VOLUME, v));
void Storage.getItem('moga.volume').then((v) => {
  const n = Number(v);
  if (v !== null && v !== undefined && v !== '' && Number.isFinite(n)) volume.set(clamp(n));
});
void Storage.getItem('moga.muted').then((v) => v === '1' && muted.set(true));

const keep = () => {
  void Storage.setItem('moga.volume', String(volume()));
  void Storage.setItem('moga.muted', muted() ? '1' : '0');
};

/** Sets the level; turned all the way down it is muted (and comes back at 100%), turned up it is heard. */
export function setVolume(v: number) {
  const level = clamp(v);
  muted.set(level === 0);
  volume.set(level === 0 ? 1 : level);
  keep();
}

/** Mutes; muted, plays at 100% again, whatever the level was before. */
export function toggleMute() {
  if (heardVolume() > 0) muted.set(true);
  else {
    muted.set(false);
    volume.set(1);
  }
  keep();
}

effect(() => {
  const v = heardVolume();
  setHandedVolume(v);
  setListenVolume(v);
});

const icon = () => (heardVolume() === 0 ? 'volume-x' : heardVolume() < 0.5 ? 'volume-1' : 'volume-2');
const pct = () => `${Math.round(heardVolume() * 100)}%`;

/** The speaker chip in the preview's play row: its icon (crossed out when muted) and how loud, in percent, lit while it
 * plays louder than the film. Held and dragged sideways it sets the level, 1% a point; a tap mutes, or unmutes at 100%.
 * Without room for `words`, its speaker alone. */
export function VolumeControl(props: { words: boolean }) {
  return (
    <View class="shrink-0" tooltip={<Hint>{tr('preview.volume_chip_hint')}</Hint>}>
      <Chip
        label={props.words ? pct() : ''}
        icon={icon()}
        size="md"
        selected={heardVolume() > 1}
        hint={`${tr('preview.volume')} ${pct()}`}
        onPress={toggleMute}
        scrub={{ value: heardVolume(), min: 0, max: MAX_VOLUME, step: 0.01, onChange: setVolume }}
        testID="volume"
      />
    </View>
  );
}
