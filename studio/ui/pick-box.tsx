// A picked component's box on a frame: a tinted box where the stage draws it, its name on a tab above. The preview
// draws the hovered and picked ones; a compare tab draws the changed ones on both sides.
import { Text, View } from 'nsh';
import type { Region } from '../api';
import { LOOK, type Label } from './labels';

const PRIMARY = { box: 'bg-primary/25', boxSoft: 'bg-primary/12', fill: 'bg-primary', fillSoft: 'bg-primary/70', on: 'text-primary-foreground' };

/** `box` in composition pixels, `k` the frame's pixels per composition pixel; `strong` is picked, else hovered. In
 * `label`'s colour when given (the element's kind, or its composition's), as After Effects outlines a layer in its
 * label colour, so elements on top of each other are told apart. */
export function Box(p: { box: Region; name: string; strong: boolean; k: number; label?: Label; testID?: string }) {
  const look = () => (p.label ? LOOK[p.label] : PRIMARY);
  return (
    <View
      class={`absolute rounded-(--radius-sm) ${p.strong ? look().box : look().boxSoft}`}
      style={{ left: p.box.x * p.k, top: p.box.y * p.k, width: p.box.w * p.k, height: p.box.h * p.k, pointerEvents: 'none' }}
      testID={p.testID}
    >
      <View class={`absolute -top-(--space-6) left-0 h-5 justify-center rounded-t-(--radius-sm) px-(--space-2) ${p.strong ? look().fill : look().fillSoft}`}>
        <Text class={`text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${look().on}`}>{p.name}</Text>
      </View>
    </View>
  );
}
