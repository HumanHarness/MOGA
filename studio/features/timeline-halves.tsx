// A track composition's clip says by where it is pressed what a drag does, as Avid's Smart Tool does
// (docs/decisions/timeline.md#halves): its upper half moves it over what it lands on (overwrite, the gap it leaves stays)
// and its edges there trim it alone; its lower half takes it out and splices it in where it lands (insert, the gap it
// leaves closes) and its edges there ripple. The half under the pointer takes a tint of its colour before the press,
// red for over and amber for in as Avid's red and yellow arrows, and at its end a mark of the same colour with its icon
// (replace, insert between), so it reads on a clip of any colour. Ctrl/⌘ held turns a drag into the other half's, a lane
// too low for two halves keeps the plain drag, and the person turns the halves off in Settings › 快捷键. Without them,
// or under another editor's keys (剪映's, the default, Premiere's, Resolve's, Final Cut Pro's), a drag stops against its neighbours and Ctrl/⌘ inserts or
// ripples, as before.
import { computed, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { chosen } from '../key-store';
import { presetOf } from '../key-presets';
import { scoped } from '../scope';
import type { IconName } from '../ui/icon';
import { toolNow } from './timeline-tools';
import { Switch } from '../ui/switch';

/** Which half of a clip a drag started in: `over` (upper: overwrite, trim alone), `in` (lower: insert, ripple). */
export type Half = 'over' | 'in';

/** The lowest lane (points) whose clips are split into halves: lower, one half would be a few points tall. */
export const HALF_MIN = 28;

/** The person's own choice, kept on this device; null follows the track keys' preset (on under MOGA's). */
const own = signal<boolean | null>(null);
void Storage.getItem('moga.timeline.halves').then((v) => {
  if (v === 'on' || v === 'off') own.set(v === 'on');
});

/** Whether the track keys' preset takes the halves: MOGA's, chosen or (none chosen) the scope's default (presetOf). */
const byPreset = () => presetOf('tracks', chosen()) === 'moga';

/** Whether a track composition's clips take the halves now. */
export const halvesOn = computed(() => own() ?? byPreset());

export function setHalves(on: boolean) {
  const preset = byPreset();
  own.set(on === preset ? null : on);
  void (on === preset ? Storage.removeItem('moga.timeline.halves') : Storage.setItem('moga.timeline.halves', on ? 'on' : 'off')).catch(() => {});
}

/** Whether a clip on a lane that high takes the halves now: with them on, the Select tool, and not a group's bar. */
export const clipHalves = (lane: number | undefined, folder: boolean) => halvesOn() && toolNow() === 'select' && (lane ?? 0) >= HALF_MIN && !folder;

/** The half a drag does: the one pressed, or the other with Ctrl/⌘ held. */
export const halfOf = (pressed: Half, toggled: boolean): Half => (toggled ? (pressed === 'over' ? 'in' : 'over') : pressed);

/** How a body drag lands: the half it does (null: none was pressed), and whether it inserts: in the lower half, else
 * with Ctrl/⌘ held when no half was pressed, and always onto the magnetic main track. */
export function landing(pressed: Half | null, toggled: boolean, magnet: boolean): { half: Half | null; insert: boolean } {
  const half = pressed ? halfOf(pressed, toggled) : null;
  return { half, insert: (half ? half === 'in' : toggled) || magnet };
}

/** How a half shows under the pointer: its tint over the clip, and its mark (a fill and an icon). */
export const HALF_LOOK: Record<Half, { hover: string; mark: string; icon: IconName }> = {
  over: { hover: 'hover:bg-label-red/30', mark: 'bg-label-red', icon: 'replace' },
  in: { hover: 'hover:bg-label-amber/30', mark: 'bg-label-amber', icon: 'between-horizontal-start' },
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
