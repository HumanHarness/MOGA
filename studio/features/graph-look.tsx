// A step looked at alone (只看这一步, held-mapping.ts lookStep) as the graph and the preview show it: a chip in the
// graph's header names the layer and the step, with × to see the whole picture again, and every box its picture does not
// use is dimmed (core/node-edits.ts lookShown), so the look reads on the graph after the node is no longer picked. The
// preview says the same over its frame, since a look is two holds at once (the layer alone, and it only up to the step)
// and the preview is where the picture that is missing would puzzle.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { lookShown } from '../../core/node-edits.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { endLook, lookingAt } from './held-mapping';

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';

/** What the look shows of a layer, worked out once per layer and step however many boxes ask (a layer of 200 nodes). */
let last: { el: TsxEl; node: string; shown: Set<string> | null } | null = null;
/** Whether a box of this layer is dimmed: a step of it is looked at and its picture does not use the box. */
export function lookDimmed(el: TsxEl, id: string): boolean {
  const l = lookingAt();
  if (!l || l.layer !== el.id) return false;
  if (last?.el !== el || last.node !== l.node) last = { el, node: l.node, shown: lookShown(el, l.node) };
  return !!last.shown && !last.shown.has(id);
}

export function LookChip() {
  return (
    <View class="h-7 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-tertiary-container pl-(--space-3) pr-(--space-1)" testID="graph-look">
      <Text class={`${LABEL} text-on-tertiary-container`}>{tr('graph.look_chip', { layer: lookingAt()?.layer ?? '', node: lookingAt()?.node ?? '' })}</Text>
      <IconButton icon="x" label={tr('preview.see_all')} size="sm" onPress={endLook} testID="graph-look-end" />
    </View>
  );
}

/** Over the preview's frame while a step is looked at: what the picture holds back, and the way out. */
export function LookNote() {
  return (
    <If when={lookingAt()}>
      <View
        class="mx-(--space-7) mb-(--space-2) flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-tertiary-container px-(--space-4) py-(--space-2)"
        testID="preview-look"
      >
        <Icon name="scan-eye" size={16} tone="on-tertiary-container" />
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-on-tertiary-container">
          {tr('preview.look_note', { layer: lookingAt()?.layer ?? '', node: lookingAt()?.node ?? '' })}
        </Text>
        <Button label={tr('preview.see_all')} variant="text" size="sm" onPress={endLook} testID="preview-look-end" />
      </View>
    </If>
  );
}
