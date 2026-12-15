import { computed, signal, Storage, Text, View, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { playhead } from '../store';
import { Button, IconButton, Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { NumberField } from '../ui/scrub';
import { iconsOnly, liveWidth, tabsPlace } from './tab-layout';
import { indexSpans, initialRange, readRange, seconds, type Span, type TabRange } from './tab-range';

const key = 'moga.previewRange';
const range = signal(initialRange);
void Storage.getItem(key)
  .then((raw) => {
    if (range() === initialRange) range.set(readRange(raw));
  })
  .catch(() => {});
function setRange(edit: Partial<TabRange>, save = true) {
  const next = { ...range(), ...edit };
  range.set(next);
  if (save) void Storage.setItem(key, JSON.stringify(next)).catch(() => {});
}

export function nearbyRows<T>(
  all: () => T[],
  span: (item: T) => Span | undefined,
  format: () => { duration: number; fps: number } | null,
  available: () => boolean,
) {
  // Changing the window reuses the same element times until the source changes.
  const intervals = computed(() => new Map(all().map((item) => [item, span(item)] as const)));
  const index = computed(() => {
    if (!available() || iconsOnly() || !range().enabled) return null;
    const f = format();
    return f && f.fps > 0 && f.duration > 0 ? indexSpans(all(), (item) => intervals().get(item), range(), f.fps, f.duration) : null;
  });
  const boundary = computed(() => index()?.boundary(playhead()) ?? 0);
  return computed(() => index()?.visible(boundary()) ?? all());
}

const caption = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground';
function Seconds(props: { side: 'before' | 'after' }) {
  const label = () => (props.side === 'before' ? tr('preview.range_before') : tr('preview.range_after'));
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class={'flex-1 ' + caption}>{label()}</Text>
      <NumberField
        label={label()}
        value={range()[props.side]}
        min={0}
        max={3600}
        step={0.1}
        onChange={(value) => setRange({ enabled: true, [props.side]: seconds(value) }, false)}
        onEnd={(value) => setRange({ enabled: true, [props.side]: seconds(value) })}
        testID={'range-' + props.side}
      />
    </View>
  );
}

export function RangeHeader(props: { action?: JSX.Element; count: number; total: number; tracks: boolean; outside?: string; locate: () => void }) {
  const open = signal(false);
  const active = () => range().enabled;
  const label = () => tr('preview.range_near');
  const toggle = () => setRange({ enabled: !active() });
  const preset = (n: number) => {
    setRange({ enabled: true, before: n, after: n });
    open.set(false);
  };
  return (
    <If when={!iconsOnly()}>
      <View class="gap-(--space-1)" testID="range-header">
        <View class="flex-row items-center gap-(--space-1) pl-(--space-2)">
          <Text class={'flex-1 tabular-nums truncate ' + caption}>
            {props.tracks ? tr('preview.range_tracks') : tr('preview.tsx_layers')} {active() ? props.count + ' / ' + props.total : props.total}
          </Text>
          {props.action}
          <If
            when={liveWidth() >= (props.action ? 260 : 218)}
            else={<IconButton icon="clock" size="sm" selected={active()} label={label()} onPress={toggle} testID="range-toggle" />}
          >
            <Button icon="clock" size="sm" variant={active() ? 'tonal' : 'text'} label={label()} onPress={toggle} testID="range-toggle" />
          </If>
          <Popover
            open={open()}
            onOpenChange={({ open: o }) => open.set(o)}
            placement={tabsPlace() === 'right' ? 'left' : 'right'}
            align="start"
            offset={tabsPlace() === 'right' ? liveWidth() - 40 : 12}
            popupClass="w-72 gap-(--space-3) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
            trigger={
              <View
                testID="range-options"
                accessibilityLabel={tr('preview.range_options')}
                tooltip={<Hint>{tr('preview.range_options')}</Hint>}
                class="h-8 w-8 items-center justify-center rounded-(--radius-full) hover:bg-accent"
              >
                <Icon name="chevron-down" size={16} tone="muted-foreground" />
              </View>
            }
          >
            <Text class={caption}>{tr('preview.range_options')}</Text>
            <View class="flex-row flex-wrap gap-(--space-1)">
              <Button variant="tonal" size="sm" label={tr('preview.range_current')} onPress={() => preset(0)} testID="range-current" />
              {[2, 5].map((n) => (
                <Button variant="tonal" size="sm" label={tr('preview.range_preset', { n })} onPress={() => preset(n)} testID={'range-preset-' + n} />
              ))}
            </View>
            <Seconds side="before" />
            <Seconds side="after" />
          </Popover>
        </View>
        <If when={active() && !!props.outside}>
          <View class="flex-row items-center gap-(--space-1) pl-(--space-2)">
            <Text class={'flex-1 tabular-nums truncate ' + caption}>{tr('preview.range_away', { name: props.outside ?? '' })}</Text>
            <IconButton
              icon="crosshair"
              size="sm"
              label={tr('preview.element_seek_start', { name: props.outside ?? '' })}
              onPress={props.locate}
              testID="range-locate"
            />
          </View>
        </If>
        <If when={active() && props.count === 0 && props.total > 0}>
          <Button variant="text" size="sm" label={tr('preview.range_all')} onPress={toggle} testID="range-all" />
        </If>
      </View>
    </If>
  );
}

export function RangeBand(props: { from: number; to: number; width: number; fps: number }) {
  const position = computed(() => {
    const { before, after } = range();
    const scale = props.width / Math.max(1 / props.fps, props.to - props.from);
    const px = (seconds: number) => Math.max(0, Math.min(props.width, (playhead() + Math.round(seconds * props.fps) / props.fps - props.from) * scale));
    const left = Math.max(0, Math.min(props.width - 2, px(-before)));
    return { left, width: Math.max(2, px(after) - left) };
  });
  return (
    <If when={range().enabled && !iconsOnly() && props.width > 0}>
      <View testID="range-band" class="absolute top-0 h-1 rounded-(--radius-full) bg-secondary-container" style={position()} />
    </If>
  );
}
