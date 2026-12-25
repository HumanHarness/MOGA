// Each stage stays loaded as the person enlarges a picture or switches versions.
import { previewFormat } from './preview-format';
import { batch, computed, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped, scopedComputed, bind } from '../scope';
import { playhead, playing } from '../store';
import { Icon } from '../ui/icon';
import { heardVolume } from './volume';
import { Chip } from '../ui/chip';
import { UseBranch } from './branch-controls';
import { scrubCursor } from '../ui/cursors';
import type { ComparisonSource } from '../../core/history.ts';
import { openCompare } from './review';
import { target } from './diff-status';
import { clock } from './compare-words';
import { gridSpan, localTime, type GridMode } from './version-grid-time';
import type { Wheel } from './wheel-scrub';

export const grid = () => target()?.grid;
const letter = (i: number) => 'ABCD'[i]!;
export const gridLengths = [scoped(Infinity), scoped(Infinity), scoped(Infinity), scoped(Infinity)];
export const gridActive = scoped(0);
export const gridMode = scoped<GridMode>('time');
const focus = scoped<number | null>(null);
const saved = scoped<number[]>([]);
const anchors = scoped<number[]>([]);
const lengths = () => (grid() ?? []).map((_, i) => gridLengths[i]!());
const span = scopedComputed(() => gridSpan(lengths(), anchors(), gridMode(), gridActive()));
export const gridDuration = () => span().duration;
export const gridAudible = (i: number) => gridMode() !== 'progress' && gridActive() === i;

export const gridHasSound = [scoped(false), scoped(false), scoped(false), scoped(false)];
const canHear = (i: number) => gridHasSound[i]!() && gridTime(i) >= 0 && gridTime(i) < gridLengths[i]!() && heardVolume() > 0;
export function resetGrid() {
  for (const hasSound of gridHasSound) hasSound.set(false);
  focus.set(null);
  gridMode.set('time');
  gridActive.set(0);
  saved.set([]);
  anchors.set([]);
  for (const length of gridLengths) length.set(Infinity);
}
export function gridTime(i: number) {
  if (gridMode() === 'solo' && gridActive() !== i) return saved()[i] ?? 0;
  return localTime(gridMode(), playhead(), span().starts[i] ?? 0, gridLengths[i]!(), gridDuration());
}
const positionOf = (i: number) => Math.max(0, Math.min(gridLengths[i]!(), gridTime(i)));
const positions = () => (grid() ?? []).map((_, i) => positionOf(i));

export function selectGrid(i: number) {
  if (i === gridActive()) return;
  batch(() => {
    if (gridMode() === 'solo') {
      const at = positions();
      saved.set(at);
      playhead.set(at[i] ?? 0);
    }
    gridActive.set(i);
    if (focus() !== null) focus.set(i);
  });
}
function enlarge(i: number) {
  const back = focus() === i;
  selectGrid(i);
  focus.set(back ? null : i);
}

function choose(mode: GridMode) {
  if (mode === gridMode()) return;
  const at = positions();
  const active = gridActive();
  const t = at[active] ?? 0;
  batch(() => {
    playing.set(false);
    if (mode === 'solo') saved.set(at);
    // Aligning uses the separate playheads as temporary marks. No composition or history entry changes.
    if (mode === 'event') anchors.set(at);
    gridMode.set(mode);
    if (mode === 'event') playhead.set(Math.max(0, ...at));
    else if (mode === 'progress') playhead.set((t / gridLengths[active]!()) * gridDuration());
    else playhead.set(t);
  });
}

/** A comparison lives on the first composition's tab. Its sources stay in the order the agent gave them. */
export function openComparison(sources: ComparisonSource[], t = 0) {
  if (sources.length < 2 || sources.length > 4) return;
  const views = sources.map(({ composition, version, title, branch }) => ({
    composition,
    branch,
    id: version,
    title: [title ?? branch, composition, branch ? version.slice(0, 8) : version === 'now' ? tr('history.now') : version].filter(Boolean).join(' · '),
  }));
  resetGrid();
  openCompare({ grid: views, from: views[0]!.id, to: views.at(-1)!.id, composition: views[0]!.composition, title: tr('tool.diff') });
  playhead.set(t);
}

export function GridBar() {
  return (
    <>
      <UseBranch item={grid()?.[gridActive()]} slot={letter(gridActive())} ready={Number.isFinite(gridLengths[gridActive()]!())} />
      <If when={focus() !== null}>
        <Chip size="md" label={tr('compare.grid')} icon="layout-grid" onPress={() => focus.set(null)} testID="grid-all" />
      </If>
      <Chip size="md" label={tr('compare.seconds')} selected={gridMode() === 'time'} onPress={() => choose('time')} testID="grid-time" />
      <Chip
        size="md"
        label={tr('compare.separate')}
        hint={tr('compare.separate_hint')}
        selected={gridMode() === 'solo'}
        onPress={() => choose('solo')}
        testID="grid-solo"
      />
      <If when={gridMode() === 'solo' || gridMode() === 'event'}>
        <Chip
          size="md"
          icon="diamond"
          label={tr('compare.align_positions')}
          selected={gridMode() === 'event'}
          onPress={() => choose('event')}
          testID="grid-event"
        />
      </If>
      <If when={new Set(lengths().filter(Number.isFinite)).size > 1}>
        <Chip
          size="md"
          icon="volume-x"
          label={tr('compare.progress')}
          selected={gridMode() === 'progress'}
          onPress={() => choose('progress')}
          testID="grid-progress"
        />
      </If>
    </>
  );
}

// In seconds and aligned playback all rows share an axis. Independent rows and matched
// progress use their entire width so even a short version can be positioned precisely.
const rowHeight = 26;
function GridRow(props: { index: number; title: string }) {
  const i = props.index;
  const width = signal(0);
  const held = signal(false);
  const active = () => gridActive() === i;
  const length = () => gridLengths[i]!();
  const axis = () => (gridMode() === 'solo' ? length() : gridDuration());
  const px = (t: number) => (axis() > 0 ? (width() * t) / axis() : 0);
  const start = () => span().starts[i] ?? 0;
  const seek = (x: number) => {
    if (!Number.isFinite(length()) || width() <= 0) return;
    playing.set(false);
    selectGrid(i);
    playhead.set(axis() * Math.max(0, Math.min(1, x / width())));
  };
  const label = () => (gridTime(i) < 0 ? '−' + clock(-gridTime(i)) : gridTime(i) >= length() ? tr('compare.ended') : clock(gridTime(i)));
  return (
    <View class="flex-row items-center gap-(--space-3)" style={{ height: rowHeight }} testID={`grid-row-${i}`}>
      <Chip size="sm" label={letter(i)} hint={props.title} selected={active()} onPress={() => enlarge(i)} testID={`grid-focus-${i}`} />
      <View
        class="flex-1 justify-center h-full"
        onLayout={(e) => width.set(e.bounds.size.width)}
        style={{ cursor: scrubCursor(held()) }}
        accessibilityLabel={props.title}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          held.set(true);
          seek(e.locationX);
        }}
        onResponderMove={(e) => seek(e.locationX)}
        onResponderRelease={() => held.set(false)}
        onResponderTerminate={() => held.set(false)}
        testID={`grid-seek-${i}`}
      >
        <View class="h-2 rounded-(--radius-full) bg-surface-container-high" />
        <If when={Number.isFinite(length())}>
          <View
            class={`absolute h-2 rounded-(--radius-full) ${active() ? 'bg-primary/40' : 'bg-muted-foreground/30'}`}
            style={{ left: px(start()), width: gridMode() === 'progress' ? width() : px(length()) }}
            testID={`grid-span-${i}`}
          />
          <If when={gridMode() === 'event'}>
            <View class="absolute h-2 w-2 rotate-45 bg-tertiary" style={{ left: px(span().anchor) - 4 }} testID={`grid-anchor-${i}`} />
          </If>
          <View
            class={`absolute h-4 w-1 rounded-(--radius-full) ${active() ? 'bg-primary' : 'bg-foreground'}`}
            style={{ left: px(gridMode() === 'solo' ? positionOf(i) : Math.min(playhead(), gridDuration())) - 2 }}
            testID={`grid-head-${i}`}
          />
        </If>
      </View>
      <Text class="w-14 text-right text-(length:--type-label-small) tabular-nums text-foreground" testID={`grid-clock-${i}`}>
        {Number.isFinite(length()) ? label() : '—'}
      </Text>
      <Text class="w-14 text-right text-(length:--type-label-small) tabular-nums text-muted-foreground">
        {Number.isFinite(length()) ? '/ ' + clock(length()) : ''}
      </Text>
    </View>
  );
}

// Choose the layout with the largest frames. Two portrait versions fit side by side,
// two wide ones can stack. Three or four versions normally fill a 2 × 2 grid.
export function gridLayout(room: { width: number; height: number }) {
  const aspect = (previewFormat()?.width ?? 16) / (previewFormat()?.height ?? 9);
  const count = focus() === null ? (grid()?.length ?? 1) : 1;
  const gap = 8;
  const columns = Array.from({ length: count }, (_, i) => i + 1);
  return columns
    .map((cols) => {
      const rows = Math.ceil(count / cols);
      const width = Math.max(0, Math.floor(Math.min((room.width - gap * (cols - 1)) / cols, ((room.height - gap * (rows - 1)) / rows - 24) * aspect)));
      const height = Math.floor(width / aspect);
      return { width, height, cols, rows, gap, stride: height + 24 + gap };
    })
    .sort((a, b) => b.width - a.width)[0]!;
}

export function VersionGrid(props: {
  room: { width: number; height: number };
  stage: (id: string, index: number) => JSX.Element;
  scrub: (e: Wheel, width: number) => void;
}) {
  const box = computed(() => gridLayout(props.room));
  const position = (i: number) => {
    const { width, height, cols, rows, gap, stride } = box();
    const slot = focus() === null ? i : 0;
    const hidden = focus() !== null && focus() !== i;
    const row = Math.floor(slot / cols);
    const across = focus() !== null ? 1 : Math.min(cols, (grid()?.length ?? 1) - row * cols);
    const left = Math.floor((props.room.width - across * (width + gap) + gap) / 2) + (slot % cols) * (width + gap);
    const top = Math.floor((props.room.height - rows * stride + gap) / 2) + row * stride;
    return { width, height: height + 24, left: hidden ? -width : left, top };
  };
  return (
    <View class="overflow-hidden" style={{ width: props.room.width, height: props.room.height }} testID="version-grid">
      {(grid() ?? []).map((v, i) => (
        <View class="absolute" style={position(i)}>
          <View class="flex-1 overflow-hidden rounded-(--radius-sm)">{props.stage(v.id, i)}</View>
          <View class="h-6 flex-row items-center gap-(--space-2)">
            <Text class="text-(length:--type-label-medium) font-medium text-primary">{letter(i)}</Text>
            <If when={gridAudible(i)}>
              <View testID={canHear(i) ? `grid-sound-${i}` : `grid-silent-${i}`}>
                <Icon name={canHear(i) ? 'volume-2' : 'volume-x'} size={14} tone={canHear(i) ? 'primary' : 'muted-foreground'} />
              </View>
            </If>
            <Text class="min-w-0 flex-1 truncate text-(length:--type-label-small) text-foreground">{v.title}</Text>
          </View>
          {/* Claim the press so changing focus never toggles the playhead in preview-around. */}
          <View
            class="absolute inset-0"
            accessibilityLabel={focus() === i ? tr('compare.grid') : v.title}
            onStartShouldSetResponder={() => true}
            onResponderRelease={() => enlarge(i)}
            onWheel={bind((e) => props.scrub(e, box().width))}
            testID={`grid-cell-${i}`}
          />
        </View>
      ))}
    </View>
  );
}

// Keep the buttons outside preview-around, where a press on the space around the pictures toggles playback.
export function GridRows() {
  return (
    <View class="pb-(--space-2)">
      {(grid() ?? []).map((v, i) => (
        <GridRow index={i} title={v.title} />
      ))}
    </View>
  );
}
