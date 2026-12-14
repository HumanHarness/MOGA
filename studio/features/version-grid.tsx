// The versions chosen in History share the preview playhead. A focus change only moves the frames,
// so each stage stays loaded and the person can switch even in the middle of playback.
import { computed, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped, bind } from '../scope';
import { duration, playhead, timeline } from '../store';
import { Icon } from '../ui/icon';
import { heardVolume } from './volume';
import { Chip } from '../ui/chip';
import { target } from './diff-status';
import { clock } from './compare-words';
import type { Wheel } from './wheel-scrub';

export const grid = () => target()?.grid;
const letter = (i: number) => 'ABCD'[i]!;
export const gridLengths = [scoped(Infinity), scoped(Infinity), scoped(Infinity), scoped(Infinity)];
const focus = scoped<number | null>(null);
const progress = scoped(false);
export const gridAudible = (i: number) => !progress() && (focus() ?? 0) === i;
export const gridHasSound = [scoped(false), scoped(false), scoped(false), scoped(false)];
const canHear = (i: number) => gridHasSound[i]!() && gridTime(i) >= 0 && gridTime(i) < gridLengths[i]!() && heardVolume() > 0;
export function resetGrid() {
  for (const hasSound of gridHasSound) hasSound.set(false);
  focus.set(null);
  progress.set(false);
  for (const length of gridLengths) length.set(Infinity);
}
export function gridTime(i: number) {
  const length = gridLengths[i]!();
  return progress() && Number.isFinite(length) && duration() > 0 ? (playhead() / duration()) * length : playhead();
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
            <If when={gridAudible(i)}>
              <View testID={canHear(i) ? `grid-sound-${i}` : `grid-silent-${i}`}>
                <Icon name={canHear(i) ? 'volume-2' : 'volume-x'} size={14} tone={canHear(i) ? 'primary' : 'muted-foreground'} />
              </View>
            </If>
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
