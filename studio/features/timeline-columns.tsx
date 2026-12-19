// Which switch columns the timeline's row headers show (#1827), picked one by one in the bottom bar: a button for the
// columns at the left of the row (visible, solo, lock, sound, a track's sync) and one for those at its right (3D,
// motion blur, parent); each opens a list to tick the columns to show. A layer composition shows visible and sound by
// default, a track composition every track switch; each kind keeps its own picks, on this device.
// Design: docs/decisions/timeline.md §7.8, §7.12.
import { signal, Storage, Text, View } from 'nsh';
import { Button as Press, Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { spot } from '../ui/spot';
import { rows } from './timeline-rows';

export type Column = 'off' | 'solo' | 'locked' | 'muted' | 'sync' | 'depth' | 'blur' | 'parent';

/** What shows until the person picks, kept apart for each kind of composition: a layer composition shows visible and
 * sound (After Effects' default, as most people use no other); a track composition every track switch, always in
 * view as Resolve and Premiere have them (lock, visible, solo, mute, sync), since an editor reaches for them all. */
const KINDS = {
  layers: { key: 'moga.timeline.columns', start: { off: true, solo: false, locked: false, muted: true, sync: true, depth: false, blur: false, parent: false } },
  tracks: {
    key: 'moga.timeline.columns.tracks',
    start: { off: true, solo: true, locked: true, muted: true, sync: true, depth: false, blur: false, parent: false },
  },
} satisfies Record<string, { key: string; start: Record<Column, boolean> }>;
type Kind = keyof typeof KINDS;

const picked = { layers: signal<Record<Column, boolean>>(KINDS.layers.start), tracks: signal<Record<Column, boolean>>(KINDS.tracks.start) };
for (const kind of Object.keys(KINDS) as Kind[])
  void Storage.getItem(KINDS[kind].key)
    .then((v) => {
      if (!v) return;
      const kept = JSON.parse(v) as Partial<Record<Column, unknown>>;
      picked[kind].set({ ...KINDS[kind].start, ...Object.fromEntries(Object.entries(kept).filter((e) => typeof e[1] === 'boolean')) });
    })
    .catch(() => {
      /* a broken entry: the defaults */
    });

const kindNow = (): Kind => (rows()?.layout === 'tracks' ? 'tracks' : 'layers');
/** Whether column `k` shows, on the kind of composition the timeline shows. */
export const columnShown = (k: Column) => picked[kindNow()]()[k];
/** Shows or hides column `k` on this kind of composition, on this device. */
export function showColumn(k: Column, on: boolean) {
  const kind = kindNow();
  const next = { ...picked[kind](), [k]: on };
  picked[kind].set(next);
  void Storage.setItem(KINDS[kind].key, JSON.stringify(next));
}

/** A column as the lists name it: its switch's icon and its name. */
export const COLUMNS: Record<Column, { icon: IconName; label: () => string }> = {
  off: { icon: 'eye', label: () => tr('timeline.col_visible') },
  solo: { icon: 'circle-dot', label: () => tr('timeline.col_solo') },
  locked: { icon: 'lock', label: () => tr('timeline.col_lock') },
  muted: { icon: 'volume-2', label: () => tr('timeline.col_sound') },
  sync: { icon: 'link', label: () => tr('timeline.col_sync') },
  depth: { icon: 'box', label: () => tr('timeline.col_depth') },
  blur: { icon: 'motion-blur', label: () => tr('timeline.col_blur') },
  parent: { icon: 'link', label: () => tr('timeline.col_parent') },
};

/** One column in a list: a tick box, its icon and its name; pressed, it shows or hides the column and the list stays
 * open for the next. */
function Choice(props: { k: Column }) {
  const on = () => columnShown(props.k);
  const c = COLUMNS[props.k];
  return (
    <Press
      class="flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-surface-container-highest"
      onPress={() => showColumn(props.k, !on())}
      accessibilityLabel={c.label()}
      role="checkbox"
      accessibilityState={{ checked: on() }}
      testID={`timeline-column-${props.k}`}
    >
      <View
        class={`items-center justify-center rounded-(--radius-xs) ${on() ? 'bg-primary' : 'bg-surface-container-highest'}`}
        style={{ width: 16, height: 16 }}
      >
        <If when={on()}>
          <Icon name="check" size={12} tone="primary-foreground" />
        </If>
      </View>
      <Icon name={c.icon} size={14} tone="muted-foreground" />
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground">{c.label()}</Text>
    </Press>
  );
}

/** A bottom-bar button with its icon and name; pressed, the list of its columns to tick. */
export function ColumnPicker(props: { side: 'states' | 'props'; icon: IconName; label: string }) {
  const open = signal(false);
  const list = (): Column[] =>
    props.side === 'states' ? ['off', 'solo', 'locked', 'muted', ...(rows()?.layout === 'tracks' ? (['sync'] as const) : [])] : ['depth', 'blur', 'parent'];
  const count = () => list().filter(columnShown).length;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => open.set(o)}
      placement="top"
      align="start"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={
        <Press
          ref={spot(`timeline-columns-${props.side}`, () => () => open.set(true))}
          class="h-7 flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) hover:bg-surface-container-high"
          selected={open()}
          accessibilityLabel={props.label}
          tooltip={<Hint>{props.label}</Hint>}
          testID={`timeline-columns-${props.side}`}
        >
          <Icon name={props.icon} size={14} tone="muted-foreground" />
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) tabular-nums text-muted-foreground">
            {props.label} {count()}/{list().length}
          </Text>
          <Icon name="chevron-up" size={12} tone="muted-foreground" />
        </Press>
      }
    >
      <View class="w-48 gap-(--space-1) p-(--space-2)" testID={`timeline-columns-${props.side}-list`}>
        {list().map((k) => (
          <Choice k={k} />
        ))}
      </View>
    </Popover>
  );
}
