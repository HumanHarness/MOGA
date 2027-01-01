// The preview's clock, at the right of its control row under the play bar: where the playhead is, as a time or a frame number, and a field
// that takes one to go to. Split from preview.tsx.
import { signal, Text, View, type InputRef } from 'nsh';
import { Button as Press, Input } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { duration, playhead, playing, setTimeUnit, stamp, timeUnit } from '../store';
import { frameRate } from './frame-rate';
import { seek } from './feedback';

/** "6.2", "6.2s", "0:06.2" or "1:02" as seconds; null when it is not a time. */
export function parseTime(text: string): number | null {
  const m = text
    .trim()
    .replace(/s$/, '')
    .match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
}

/**
 * The time under the preview as one chip: the left half switches what it counts (a timestamp or frames), the right
 * half shows where the playhead is and takes a time or a frame number to go to, following as it is typed. Without room
 * for `words`, the left half is its icon.
 */
export function Clock(props: { jump: string; onJump: (v: string) => void; words: boolean }) {
  const fps = () => frameRate();
  const d = () => duration();
  const frames = () => timeUnit() === 'frame';
  const editing = signal(false);
  let field: InputRef | undefined;
  const now = () => (frames() ? String(Math.round(playhead() * fps())) : stamp(playhead()));
  const go = (v: string) => {
    const t = frames() ? (/^\d+$/.test(v.trim()) ? Number(v.trim()) / fps() : null) : parseTime(v);
    if (t === null) return;
    playing.set(false);
    seek(Math.min(t, Math.max(0, d() - 1 / fps())));
  };
  return (
    <View class="h-10 flex-row items-center rounded-(--radius) bg-muted" testID="clock-chip">
      <Press
        onPress={() => setTimeUnit(frames() ? 'time' : 'frame')}
        accessibilityLabel={frames() ? tr('preview.in_frames') : tr('preview.in_seconds')}
        class="h-10 flex-row items-center gap-(--space-1) rounded-l-(--radius) pl-(--space-3) pr-(--space-2) hover:bg-accent"
        testID="clock-unit"
      >
        {/* the mark at the size of the unit beside it, not over it */}
        <Icon name={frames() ? 'film' : 'clock'} size={14} tone="muted-foreground" />
        <If when={props.words}>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
            {frames() ? tr('preview.frames_unit') : tr('preview.seconds_unit')}
          </Text>
        </If>
      </Press>
      <Input
        value={editing() ? props.jump : now()}
        onChange={({ value }) => {
          props.onJump(value);
          // the frame follows as it is typed
          go(value);
        }}
        // the time it shows stays in to edit, the caret after it: frame 30, ⌫ and 8 go to 38
        onFocus={() => {
          props.onJump(now());
          editing.set(true);
        }}
        onBlur={() => editing.set(false)}
        onSubmit={() => {
          // Return goes there and gives the keys back to the shortcuts
          props.onJump('');
          editing.set(false);
          field?.blur();
        }}
        ref={(r: InputRef) => (field = r)}
        // only while editing: each new placeholder makes NSH rewrite the field's keyboard attributes, every playhead step
        placeholder={editing() ? now() : ''}
        accessibilityLabel={frames() ? tr('preview.go_frame') : tr('preview.go_time')}
        class={`h-10 ${props.words ? 'w-24' : 'w-20'} px-(--space-2) tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground`}
        testID="clock"
      />
    </View>
  );
}
