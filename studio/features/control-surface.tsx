import { Text, View } from 'nsh';

// The two-dimensional counterpart to the M3E slider. Keep the handle in the
// touch surface at both extremes. The halo shows where a gesture is active.
export function PadHandle(props: { width: number; height: number; x: number; y: number; active: boolean }) {
  const left = () => Math.max(0, props.width - 24) * props.x;
  const top = () => Math.max(0, props.height - 24) * props.y;
  return (
    <View class="absolute inset-0" style={{ pointerEvents: 'none' }}>
      <View class="absolute inset-x-0 h-1 bg-primary/10" style={{ top: top() + 10 }} />
      <View class="absolute inset-y-0 w-1 bg-primary/10" style={{ left: left() + 10 }} />
      <View
        class={`absolute size-8 items-center justify-center rounded-(--radius-full) ${props.active ? 'bg-primary/20' : 'bg-transparent'}`}
        style={{ left: left() - 4, top: top() - 4 }}
      >
        <View class="size-5 items-center justify-center rounded-(--radius-full) bg-primary">
          <View class="size-1.5 rounded-(--radius-full) bg-primary-foreground" />
        </View>
      </View>
    </View>
  );
}

// An automatic input is a measurement. No grab handle or focus target.
export function InputLevel(props: { label: string; value: number; live: boolean; testID: string }) {
  return (
    <View class="gap-(--space-1)" testID={props.testID}>
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 truncate text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)">{props.label}</Text>
        <Text class="tabular-nums text-foreground text-(length:--type-label-small) leading-(--type-label-small-line)">
          {props.live ? Math.round(props.value * 100) + '%' : '—'}
        </Text>
      </View>
      <View class="h-1 overflow-hidden rounded-(--radius-full) bg-surface-container-highest">
        <View class="h-1 rounded-(--radius-full) bg-primary" style={{ width: `${props.live ? props.value * 100 : 0}%` }} />
      </View>
    </View>
  );
}
