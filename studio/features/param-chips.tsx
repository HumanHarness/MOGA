// The column wraps every property. The play bar has a bounded shortlist and
// a searchable list, without narrowing the overview of all keyframes.
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import { Popover } from 'nsh/base';
import { playing, playhead, composition } from '../store';
import { colorOf, tokenTitle } from './choices';
import { chipTitles, nearestProperties, readout } from './key-strip';
import { revealParam } from './tsx-nodes';
import { computed, List, Scroll, signal, Text, untracked, View, type InputRef, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { PARAM_LOOK } from '../ui/param-look';
import { pressKey } from './key-edit';
import {
  filtered,
  focusParam,
  focusedParam,
  liveValue,
  momentOf,
  stopHere,
  toggleKey,
  keyed,
  keysFocus,
  lookOf,
  params,
  chipLimit,
  setParamsView,
  type Param,
  type Params,
} from './params';

export function focusValue(name: string, t: number) {
  focusParam(name);
  revealParam(focusedParam());
  pressKey(name, t);
}

export function KeyChips(props: { p: Params; pinned?: (name: string) => JSX.Element }) {
  const chips = () => [
    <View>
      <Chip
        label={tr('preview.params_all')}
        count={String(props.p.keys.length)}
        selected={!filtered()}
        size="sm"
        onPress={() => focusParam(null)}
        testID="param-filter-all"
      />
    </View>,
    ...keyed(props.p).map((x) => (
      <View>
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
          testID={`param-filter-${x.name}`}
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
    <View class="flex-row flex-wrap gap-(--space-1) px-(--space-2)" testID="param-filters">
      {wrapped()}
    </View>
  );
}

function pick(name: string) {
  focusParam(filtered() === name ? null : name);
  revealParam(focusedParam());
}

function MoreProperties(props: { tracks: Param[]; hidden: number }) {
  let search: InputRef | undefined;
  const open = signal(false);
  const query = signal('');
  const matches = computed(() => {
    const q = query().trim().toLowerCase();
    return !q ? props.tracks : props.tracks.filter((x) => x.label.toLowerCase().includes(q) || x.name.toLowerCase().includes(q));
  });
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => {
        open.set(next);
        query.set('');
      }}
      placement="top"
      align="end"
      popupClass="w-72 gap-(--space-2) rounded-(--radius) bg-surface-container-highest p-(--space-3) shadow-lg"
      trigger={
        <View
          class="h-8 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) hover:bg-accent"
          testID="key-chip-options"
          accessibilityLabel={tr('preview.nearby_keys')}
          tooltip={<Hint>{tr('preview.nearby_keys')}</Hint>}
        >
          <If when={props.hidden > 0}>
            <Text class={LABEL}>+{props.hidden}</Text>
          </If>
          <Icon name="chevron-down" size={16} tone="muted-foreground" />
        </View>
      }
    >
      <View class="flex-row items-center gap-(--space-2)">
        <Text class={LABEL + ' flex-1'}>{tr('preview.nearby_keys')}</Text>
        {[3, 5, 8].map((n) => (
          <Chip
            label={String(n)}
            size="sm"
            selected={chipLimit() === n}
            testID={'key-limit-' + n}
            onPress={() => {
              setParamsView({ chipLimit: n });
              search?.focus();
            }}
          />
        ))}
      </View>
      <TextField
        inputRef={(r) => (search = r)}
        autoFocus
        icon="search"
        label={tr('preview.keys_chips')}
        placeholder={tr('preview.keys_chips')}
        value={query()}
        onChange={query.set}
        testID="key-chip-search"
      />
      <List class="h-48" each={matches()} keyExtractor={(x: Param) => x.name} estimatedItemSize={36}>
        {(x: () => Param) => (
          <View
            class="h-9 flex-row items-center gap-(--space-2) px-(--space-2) rounded-(--radius-sm) hover:bg-accent"
            role="button"
            focusable
            accessibilityLabel={x().name}
            testID={'key-option-' + x().name}
            onPress={() => {
              pick(x().name);
              open.set(false);
              query.set('');
            }}
          >
            <Icon name="diamond-filled" size={14} tone={PARAM_LOOK[lookOf(params()!, x().name)].ink} />
            <Text class={LABEL + ' flex-1 truncate'}>{x().label}</Text>
            <Text class="text-(length:--type-label-medium) text-foreground tabular-nums">{x().stops!.length}</Text>
          </View>
        )}
      </List>
    </Popover>
  );
}
const LABEL = 'text-(length:--type-label-medium) text-foreground tabular-nums';

function Readout(props: { p: Params; x: Param }) {
  const here = computed(() => !!stopHere(props.p, props.x));
  const value = computed(() => readout(liveValue(), props.x.type, props.x.unit));
  const title = () => (props.x.type === 'color' && value().startsWith('{') ? tokenTitle(value()) : value());
  return (
    <View
      class="min-w-0 max-w-1/2 flex-row items-center gap-(--space-2) rounded-(--radius-full) pl-(--space-3) bg-surface-container-high"
      testID="playbar-property"
      accessibilityLabel={props.x.label}
      accessibilityValue={{ text: title() }}
    >
      <If when={props.x.type === 'color' && typeof liveValue() === 'string'}>
        <View testID="playbar-color" class="h-4 w-4 rounded-(--radius-xs)" style={{ backgroundColor: colorOf(value(), composition()) }} />
      </If>
      <Text
        class={LABEL + ' shrink truncate text-right' + (props.x.type === 'number' ? ' min-w-8' : ' min-w-0')}
        testID="playbar-value"
        tooltip={<Hint>{props.x.label + ' · ' + title()}</Hint>}
      >
        {title()}
      </Text>
      <IconButton
        size="sm"
        testID="playbar-toggle-key"
        icon={here() ? 'diamond-filled' : 'diamond-plus'}
        tone={PARAM_LOOK[lookOf(props.p, props.x.name)].ink}
        label={here() ? tr('preview.params_key_remove') : tr('preview.params_key_add')}
        disabled={liveValue() == null || playhead() < props.p.start || playhead() > props.p.end || (props.x.node?.offset ?? 0) > momentOf(props.p)}
        onPress={() => {
          playing.set(false);
          void toggleKey(props.p, props.x);
        }}
      />
    </View>
  );
}

function Strip(props: { p: Params }) {
  const tracks = computed(() => keyed(props.p));
  const count = computed(() => tracks().length + (focusedParam() && !focusedParam()?.stops?.length ? 1 : 0));
  const titles = computed(() => chipTitles(props.p.params.filter((x) => x.keyable)));
  // Drop the clock subscription while playing. Scrubbing only changes views
  // when the membership actually changes, never for a distance swap.
  const visible = computed<Param[]>((previous) => {
    const selected = focusedParam();
    const limit = chipLimit();
    const t = count() <= limit ? 0 : (playing() ? untracked(playhead) : playhead()) - props.p.start;
    const next = nearestProperties(tracks(), t, limit, selected);
    return previous && previous.length === next.length && next.every((x, i) => previous[i] === x) ? previous : next;
  });
  const chip = (x: () => Param) => (
    <Chip
      label={titles().get(x().name) ?? x().label}
      hint={x().label}
      count={String(x().stops?.length ?? 0)}
      icon={x().stops?.length ? 'diamond-filled' : 'diamond'}
      ink={PARAM_LOOK[lookOf(props.p, x().name)].ink}
      look={filtered() === x().name ? PARAM_LOOK[lookOf(props.p, x().name)] : undefined}
      size="sm"
      onPress={() => pick(x().name)}
      testID={x().stops?.length ? 'key-chip-' + x().name : 'key-resting-' + x().name}
    />
  );
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <Chip
        label={tr('preview.params_all')}
        count={String(props.p.keys.length)}
        selected={!filtered()}
        size="sm"
        onPress={() => focusParam(null)}
        testID="key-chip-all"
      />
      <If when={focusedParam()}>{(x) => <View class="max-w-1/3">{chip(x)}</View>}</If>
      <Scroll
        horizontal
        class="flex-1 min-w-0"
        contentClass="flex-row items-center gap-(--space-1)"
        accessibilityLabel={tr('preview.keys_chips')}
        testID="key-chips"
      >
        <Each of={filtered() ? visible().slice(1) : visible()} key={(x: Param) => x.name}>
          {chip}
        </Each>
      </Scroll>
      <If when={count() > 3}>
        <MoreProperties tracks={tracks()} hidden={count() - visible().length} />
      </If>
      <If when={focusedParam()}>{(x) => <Readout p={props.p} x={x()} />}</If>
    </View>
  );
}

export function KeyChipLine() {
  return (
    <If when={params() && keysFocus() && (focusedParam() || params()!.keys.length > 0)}>
      <Strip p={params()!} />
    </If>
  );
}
