import { keymap, mount, signal, Text, View } from 'nsh';
import { beginHover, hovered, type HoveredElement } from '../features/element-hover';
import { peek } from '../features/peek';
import { onMessage } from '../features/preview-stage';
import { TabSide } from '../features/tab-column';
import { layoutDragging } from '../ui/collapse';

const box = { x: 0, y: 0, w: 100, h: 100 };
let pending: number | undefined;
let resolveRow: ((value: HoveredElement) => void) | undefined;
const answer = (seq: number | undefined, layer: string) => onMessage(JSON.stringify({ type: 'pick', hover: true, seq, scene: '', layers: [{ layer, box }] }));
keymap.bind(
  {
    f6: () => {
      pending = beginHover();
    },
    f7: () => answer(pending, 'ground'),
    f8: () => answer(beginHover(), 'title'),
    f9: () => resolveRow?.({ layer: 'row', box }),
  },
  { when: 'always' },
);
mount(() => {
  const row = peek(() => new Promise<HoveredElement>((resolve) => (resolveRow = resolve)));
  const held = signal('untested');
  const onLayout = () => {
    if (!layoutDragging()) return;
    answer(pending, 'ground');
    const during = beginHover();
    answer(during, 'title');
    held.set(during === undefined && !hovered() ? 'clear during drag' : 'hovered during drag');
  };
  return (
    <TabSide>
      <View class="flex-1" onLayout={onLayout}>
        <View {...row.hover} class="h-12 w-40" testID="row">
          <Text>Find element</Text>
        </View>
        <Text testID="state">{hovered()?.layer ?? 'clear'}</Text>
        <Text>{held()}</Text>
      </View>
    </TabSide>
  );
});
