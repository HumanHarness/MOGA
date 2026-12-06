// The listening volume: how loud the Studio plays while a person watches, muted or turned down, never what a render
// mixes. One level for the whole app, remembered: the stage that plays its own sound (the desktop) is told it in a
// "volume" message (runtime/host.ts), the sounds a stage hands the app (an iPad: stage-sound.ts) and a sound played
// from the library (listen.ts) go through it here. Beside the preview's loop button, a speaker that opens the slider
// and the mute button.
import { computed, effect, signal, Storage, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { Slider } from '../ui/scrub';
import { setHandedVolume } from './stage-sound';
import { setListenVolume } from './listen';

/** The level set on the slider, 0–1, and whether it is muted (the level stays, for unmuting). */
export const volume = signal(1);
export const muted = signal(false);
/** What is heard: 0 muted, else the level. */
export const heardVolume = computed(() => (muted() ? 0 : volume()));

void Storage.getItem('moga.volume').then((v) => {
  const n = Number(v);
  if (v !== null && v !== undefined && v !== '' && Number.isFinite(n)) volume.set(Math.max(0, Math.min(1, n)));
});
void Storage.getItem('moga.muted').then((v) => v === '1' && muted.set(true));

export function setVolume(v: number) {
  volume.set(Math.max(0, Math.min(1, v)));
  // turning it up is wanting to hear it
  if (v > 0) muted.set(false);
  void Storage.setItem('moga.volume', String(volume()));
  void Storage.setItem('moga.muted', muted() ? '1' : '0');
}

/** Mutes, or unmutes to the level it had (all the way up when that was nothing). */
export function toggleMute() {
  if (heardVolume() > 0) muted.set(true);
  else {
    muted.set(false);
    if (volume() === 0) volume.set(1);
  }
  void Storage.setItem('moga.volume', String(volume()));
  void Storage.setItem('moga.muted', muted() ? '1' : '0');
}

effect(() => {
  const v = heardVolume();
  setHandedVolume(v);
  setListenVolume(v);
});

/** The speaker in the preview's tool row: it shows how loud it is heard, and pressed it opens the level over it, a
 * slider with the mute button beside it, so the row keeps one button's width (an iPad's narrow preview included). */
export function VolumeControl() {
  const open = signal(false);
  const icon = () => (heardVolume() === 0 ? 'volume-x' : heardVolume() < 0.5 ? 'volume-1' : 'volume-2');
  const pct = () => `${Math.round(heardVolume() * 100)}%`;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => open.set(o)}
      placement="top"
      align="center"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius) bg-surface-container-highest px-(--space-2) py-(--space-1) shadow-lg"
      trigger={
        <View tooltip={<Hint off={open()}>{tr('preview.volume_hint')}</Hint>} testID="volume">
          <IconButton
            icon={icon()}
            label={`${tr('preview.volume')} ${pct()}`}
            variant={open() ? 'tonal' : 'standard'}
            onPress={() => open.set(!open())}
            testID="volume-open"
          />
        </View>
      }
    >
      <View class="flex-row items-center gap-(--space-2)" testID="volume-popup">
        <IconButton
          icon={heardVolume() === 0 ? 'volume-x' : 'volume-2'}
          label={heardVolume() === 0 ? tr('preview.unmute') : tr('preview.mute')}
          onPress={toggleMute}
          testID="volume-mute"
        />
        <View class="w-40">
          <Slider
            value={heardVolume()}
            min={0}
            max={1}
            step={0.01}
            onChange={setVolume}
            label={tr('preview.volume')}
            text={pct()}
            size="sm"
            testID="volume-slider"
            handleTestID="volume-handle"
          />
        </View>
        <Text
          class="w-10 text-right tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground"
          testID="volume-pct"
        >
          {pct()}
        </Text>
      </View>
    </Popover>
  );
}
