// A picked component's outline on a frame: a tinted box where the stage draws it, its name on a tab above. The preview
// draws the hovered and picked ones; a compare tab draws the changed ones on both sides.
import { Text, View } from 'nsh';
import type { Region } from '../api';

/** `box` in composition pixels, `k` the frame's pixels per composition pixel; `strong` is picked, else hovered. */
export function Box(p: { box: Region; name: string; strong: boolean; k: number; testID?: string }) {
  return (
    <View
      class={`absolute rounded-(--radius-sm) ${p.strong ? 'bg-primary/25' : 'bg-primary/12'}`}
      style={{ left: p.box.x * p.k, top: p.box.y * p.k, width: p.box.w * p.k, height: p.box.h * p.k, pointerEvents: 'none' }}
      testID={p.testID}
    >
      <View class={`absolute -top-(--space-6) left-0 h-5 justify-center rounded-t-(--radius-sm) px-(--space-2) ${p.strong ? 'bg-primary' : 'bg-primary/70'}`}>
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary-foreground">{p.name}</Text>
      </View>
    </View>
  );
}
