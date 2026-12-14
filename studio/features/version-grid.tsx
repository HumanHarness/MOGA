// The versions chosen in History share the preview playhead. A focus change only moves the frames,
// so each stage stays loaded and the person can switch even in the middle of playback.
import { computed, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped, bind } from '../scope';
import { duration, playhead, timeline } from '../store';
import { Chip } from '../ui/chip';
import type { ComparisonSource } from '../../core/history.ts';
import { openCompare } from './review';
import { target } from './diff-status';
import { clock } from './compare-words';
import type { Wheel } from './wheel-scrub';

export const grid = () => target()?.grid;
const letter = (i: number) => 'ABCD'[i]!;
export const gridLengths = [scoped(Infinity), scoped(Infinity), scoped(Infinity), scoped(Infinity)];
const focus = scoped<number | null>(null);
const progress = scoped(false);
export function resetGrid() {
  focus.set(null);
  progress.set(false);
  for (const length of gridLengths) length.set(Infinity);
}
export function gridTime(i: number) {
  const length = gridLengths[i]!();
  return progress() && Number.isFinite(length) && duration() > 0 ? (playhead() / duration()) * length : playhead();
}

/** A comparison lives on the first composition's tab. Its sources stay in the order the agent gave them. */
export function openComparison(sources: ComparisonSource[], t = 0) {
  if (sources.length < 2 || sources.length > 4) return;
  const views = sources.map(({ composition, version, title }) => ({
    composition,
    id: version,
    title: [title, composition, version === 'now' ? tr('history.now') : version].filter(Boolean).join(' · '),
  }));
  resetGrid();
  openCompare({ grid: views, from: views[0]!.id, to: views.at(-1)!.id, composition: views[0]!.composition, title: tr('tool.diff') });
  playhead.set(t);
}

export function GridBar() {
  const different = () =>
    new Set(
      gridLengths
        .slice(0, grid()?.length)
        .map((length) => length())
        .filter(Number.isFinite),
    ).size > 1;
  return (
    <>
      <Chip size="md" label={tr('compare.grid')} selected={focus() === null} icon="layout-grid" onPress={() => focus.set(null)} testID="grid-all" />
      {(grid() ?? []).map((v, i) => (
        <Chip size="md" label={letter(i)} hint={v.title} selected={focus() === i} onPress={() => focus.set(i)} testID={`grid-focus-${i}`} />
      ))}
      <If when={different()}>
        <Chip size="md" icon="clock" selected={progress()} label={tr('compare.progress')} onPress={() => progress.set(!progress())} testID="grid-progress" />
      </If>
    </>
  );
}

// Choose the layout with the largest frames. Two portrait versions fit side by side,
// two wide ones can stack. Three or four versions normally fill a 2 × 2 grid.
export function gridLayout(room: { width: number; height: number }) {
  const aspect = (timeline()?.width ?? 16) / (timeline()?.height ?? 9);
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
            <Text class="min-w-0 flex-1 truncate text-(length:--type-label-small) text-foreground">{v.title}</Text>
            <Text class="text-(length:--type-label-small) tabular-nums text-muted-foreground" testID={`grid-clock-${i}`}>
              {gridTime(i) >= gridLengths[i]!() ? tr('compare.ended') : clock(gridTime(i))}
            </Text>
          </View>
          {/* Claim the press so changing focus never toggles the playhead in preview-around. */}
          <View
            class="absolute inset-0"
            accessibilityLabel={focus() === i ? tr('compare.grid') : v.title}
            onStartShouldSetResponder={() => true}
            onResponderRelease={() => focus.set(focus() === i ? null : i)}
            onWheel={bind((e) => props.scrub(e, box().width))}
            testID={`grid-cell-${i}`}
          />
        </View>
      ))}
    </View>
  );
}
