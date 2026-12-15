// The values with keyframes as chips: 全部 and one per value, in its colour with how many it has; a press picks the one
// whose keyframes the play bar's row shows alone (keyFilter). In the column's list they wrap, the picked value's control
// pinned on a line of its own after its chip; over the play bar's keyframe row they are one line that scrolls sideways,
// so a value is picked without opening the column. A press on the keyframe row's moment at the playhead picks its value
// too (focusValue, param-keys.tsx).
import { IconButton } from '../ui/button';
import { revealParam } from './tsx-nodes';
import { Scroll, Text, View, type JSX, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { PARAM_LOOK } from '../ui/param-look';
import { pressKey } from './key-edit';
import { filtered, focusParam, focusedParam, shown, momentOf, stopHere, toggleKey, keyed, keysFocus, lookOf, params, type Params } from './params';

/** Each chip of the line over the row, by its value's name ('' for 全部): revealed when its value is picked from the
 * row, so the picked one is in sight. */
const chipRefs = new Map<string, ViewRef>();

/** With no value picked, a press on the moment the playhead stands on: picks that value (`name`, the one the row
 * follows there) and picks out its keyframe at `t`, as a first press would with it picked; a press again opens its
 * value (pressKey). */
export function focusValue(name: string, t: number) {
  focusParam(name);
  revealParam(focusedParam());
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
        onPress={() => focusParam(null)}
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
          onPress={() => {
            focusParam(filtered() === x.name ? null : x.name);
            revealParam(focusedParam());
          }}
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
      <Scroll horizontal class="flex-1 min-w-0" contentClass="flex-row gap-(--space-1)" accessibilityLabel={tr('preview.keys_chips')} testID="key-chips">
        {chips()}
      </Scroll>
    </If>
  );
}

/** The line of chips over the play bar's keyframe row, in an element's tab with keyframes. */
export function KeyChipLine() {
  const title = () => {
    const x = focusedParam()!;
    const value = shown(params()!, x);
    const label = params()?.tsx ? x.name : params()!.element + ' · ' + x.label;
    return label + '   ' + (typeof value === 'number' ? +value.toFixed(3) : String(value));
  };
  return (
    <If when={params() && keysFocus() && (focusedParam() || keyed(params()!).length > 0)}>
      <View class="flex-row items-center gap-(--space-2)">
        <KeyChips p={params()!} line />
        <If when={focusedParam()}>
          {(x) => (
            <View
              class="min-w-0 max-w-1/2 flex-row items-center gap-(--space-1) rounded-(--radius-full) pl-(--space-3) bg-surface-container-high"
              testID="playbar-property"
            >
              <Text class="min-w-0 shrink truncate text-(length:--type-label-medium) text-foreground tabular-nums">{title()}</Text>
              <IconButton
                size="sm"
                testID="playbar-toggle-key"
                icon={stopHere(params()!, x()) ? 'diamond-filled' : 'diamond-plus'}
                tone={PARAM_LOOK[lookOf(params()!, x().name)].ink}
                label={stopHere(params()!, x()) ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
                disabled={shown(params()!, x()) == null || (x().node?.offset ?? 0) > momentOf(params()!)}
                onPress={() => void toggleKey(params()!, x())}
              />
            </View>
          )}
        </If>
      </View>
    </If>
  );
}
