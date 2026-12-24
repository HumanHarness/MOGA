// A track composition's clip says by where it is pressed what a drag does (docs/decisions/timeline.md#halves): its upper
// half moves it over what it lands on (overwrite, as Avid's red Lift/Overwrite arrow) and its edges there trim it alone;
// its lower half moves it as a plain drag, which stops against the clip it runs into, and its edges there ripple
// (#2461). Ctrl/⌘ held inserts it where it lands, from either half; onto the magnetic main track it always inserts. The
// gap a move leaves closes only on the magnetic main track (timeline-panel.tsx). The half under the pointer takes a tint
// of its colour before the press, red for over and amber for the plain move, and at its end a mark of the same colour
// with its icon, so it reads on a clip of any colour. Ctrl/⌘ held turns an edge's trim into the other half's, a lane too
// low for two halves keeps the plain drag, and the person turns the halves off in Settings › 快捷键.
import { computed, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { presetNow } from '../key-store';
import { scoped } from '../scope';
import type { IconName } from '../ui/icon';
import { toolNow } from './timeline-tools';
import { Switch } from '../ui/switch';

/** Which half of a clip a drag started in: `over` (upper: overwrite, trim alone), `in` (lower: plain move, ripple trim). */
export type Half = 'over' | 'in';

/** The lowest lane (points) whose clips are split into halves: lower, one half would be a few points tall. */
export const HALF_MIN = 28;

/** The person's own choice, kept on this device; null follows the track keys' preset. */
const own = signal<boolean | null>(null);
void Storage.getItem('moga.timeline.halves').then((v) => {
  if (own() === null && (v === 'on' || v === 'off')) own.set(v === 'on');
});

const byPreset = () => {
  const preset = presetNow('tracks');
  return preset === 'moga' || preset === 'jianying';
};

/** Whether a track composition's clips take the halves now. */
export const halvesOn = computed(() => own() ?? byPreset());

export function setHalves(on: boolean) {
  own.set(on);
  void Storage.setItem('moga.timeline.halves', on ? 'on' : 'off').catch(() => {});
}

/** Whether a clip on a lane that high takes the halves now: with them on, the Select tool, and not a group's bar. */
export const clipHalves = (lane: number | undefined, folder: boolean) => halvesOn() && toolNow() === 'select' && (lane ?? 0) >= HALF_MIN && !folder;

/** The half an edge's trim does: the one pressed, or the other with Ctrl/⌘ held. */
export const halfOf = (pressed: Half, toggled: boolean): Half => (toggled ? (pressed === 'over' ? 'in' : 'over') : pressed);

/** How a body drag lands: whether it inserts (Ctrl/⌘ held, or onto the magnetic main track), and else the half it does
 * (null: none was pressed): the upper half overwrites, the lower half or none moves it plainly, stopping at neighbours. */
export function landing(pressed: Half | null, toggled: boolean, magnet: boolean): { half: Half | null; insert: boolean } {
  const insert = toggled || magnet;
  return { half: insert ? null : pressed, insert };
}

/** How a half shows under the pointer: its tint over the clip, and its mark (a fill and an icon). */
export const HALF_LOOK: Record<Half, { hover: string; mark: string; icon: IconName }> = {
  over: { hover: 'hover:bg-label-red/30', mark: 'bg-label-red', icon: 'replace' },
  in: { hover: 'hover:bg-label-amber/30', mark: 'bg-label-amber', icon: 'move-horizontal' },
};

/** The clip half under the pointer, for its mark. */
export const pointedHalf = scoped<{ element: string; half: Half } | null>(null);

/** Settings › 快捷键, under the track keys' preset: the halves on or off. */
export function HalvesSwitch() {
  return (
    <View class="flex-row items-center gap-(--space-3)">
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('timeline.halves')}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('timeline.halves_body')}</Text>
      </View>
      <Switch checked={halvesOn()} onChange={setHalves} label={tr('timeline.halves')} testID="timeline-halves" />
    </View>
  );
}
