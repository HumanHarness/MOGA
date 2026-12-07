// The values with keyframes as chips: 全部 and one per value, in its colour with how many it has; a press picks the one
// whose keyframes the play bar's row shows alone (keyFilter). In the column's list they wrap, the picked value's control
// pinned on a line of its own after its chip; over the play bar's keyframe row they are one line that scrolls sideways,
// so a value is picked without opening the column. A press on the keyframe row's moment at the playhead picks its value
// too (focusValue, param-keys.tsx).
import { Scroll, View, type JSX, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { PARAM_LOOK } from '../ui/param-look';
import { pressKey } from './key-edit';
import { layerFocus } from './layer-focus';
import { filtered, keyFilter, keyed, lookOf, params, type Params } from './params';

/** Each chip of the line over the row, by its value's name ('' for 全部): revealed when its value is picked from the
 * row, so the picked one is in sight. */
const chipRefs = new Map<string, ViewRef>();

/** With no value picked, a press on the moment the playhead stands on: picks that value (`name`, the one the row
 * follows there) and picks out its keyframe at `t`, as a first press would with it picked; a press again opens its
 * value (pressKey). */
export function focusValue(name: string, t: number) {
  keyFilter.set(name);
  pressKey(name, t);
  chipRefs.get(name)?.reveal({ horizontal: 'nearest' });
}

/** A chip for all the values' keyframes, and one per value with keyframes, in its colour with how many it has: the
 * play bar's row shows the picked one's alone. In the column's list they wrap; over the play bar's keyframe row
 * (`line`) they are one line that scrolls sideways. In the column, the picked value's control is pinned on a line of
 * its own right after its chip (`pinned`), the chips after it wrapping on below. */
export function KeyChips(props: { p: Params; line?: boolean; pinned?: (name: string) => JSX.Element }) {
  const keep = (name: string) => (props.line ? (r: ViewRef) => void chipRefs.set(name, r) : undefined);
  const chips = () => [
    <View ref={keep('')}>
      <Chip
        label={tr('preview.params_all')}
        count={String(props.p.keys.length)}
        selected={!filtered()}
        size="sm"
        onPress={() => keyFilter.set(null)}
        testID={props.line ? 'key-chip-all' : 'param-filter-all'}
      />
    </View>,
    ...keyed(props.p).map((x) => (
      <View ref={keep(x.name)}>
        <Chip
          label={x.label}
          count={String(x.stops!.length)}
          icon="diamond-filled"
          ink={PARAM_LOOK[lookOf(props.p, x.name)].ink}
          look={filtered() === x.name ? PARAM_LOOK[lookOf(props.p, x.name)] : undefined}
          size="sm"
          onPress={() => keyFilter.set(filtered() === x.name ? null : x.name)}
          testID={props.line ? `key-chip-${x.name}` : `param-filter-${x.name}`}
        />
      </View>
    )),
  ];
  /** The chips, and in the column the picked value's control on its own line after its chip. */
  const wrapped = () => {
    const all = chips();
    const at = props.pinned && filtered() ? keyed(props.p).findIndex((x) => x.name === filtered()) : -1;
    if (at < 0) return all;
    return [...all.slice(0, at + 2), <View class="w-full">{props.pinned!(filtered()!)}</View>, ...all.slice(at + 2)];
  };
  return (
    <If
      when={props.line}
      else={
        <View class="flex-row flex-wrap gap-(--space-1) px-(--space-2)" testID="param-filters">
          {wrapped()}
        </View>
      }
    >
      <Scroll horizontal class="grow-0" contentClass="flex-row gap-(--space-1)" accessibilityLabel={tr('preview.keys_chips')} testID="key-chips">
        {chips()}
      </Scroll>
    </If>
  );
}

/** The line of chips over the play bar's keyframe row, in an element's tab with keyframes. */
export function KeyChipLine() {
  return (
    <If when={params() && layerFocus() && keyed(params()!).length > 0}>
      <KeyChips p={params()!} line />
    </If>
  );
}
