import { Text, View, signal } from 'nsh';
import { Button, Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { Icon } from '../ui/icon';
import { Hint } from '../ui/button';

const shapes = [
  { tag: 'Rect', label: 'preview.rectangle', icon: 'square' },
  { tag: 'Ellipse', label: 'preview.ellipse', icon: 'circle' },
  { tag: 'Polygon', label: 'preview.polygon', icon: 'hexagon' },
  { tag: 'Star', label: 'preview.star', icon: 'star' },
] as const;
export type Shape = (typeof shapes)[number]['tag'];
const choice = scoped<(typeof shapes)[number]>(shapes[0]);
export const shapeTag = () => choice().tag;
export const shapeIcon = () => choice().icon;
export const shapeLabel = () => tr(choice().label);

export function ShapeMenu(props: { onSelect: () => void }) {
  const open = signal(false);
  return (
    <Popover
      open={open()}
      onOpenChange={(e) => open.set(e.open)}
      placement="bottom"
      offset={6}
      popupClass="gap-(--space-1) rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
      trigger={
        <View
          testID="shape-menu"
          accessibilityLabel={tr('preview.shape')}
          tooltip={<Hint off={open()}>{tr('preview.shape')}</Hint>}
          class="w-5 items-center justify-center rounded-(--radius-full) hover:bg-accent"
        >
          <Icon name="chevron-down" size={14} tone="muted-foreground" />
        </View>
      }
    >
      {shapes.map((item) => (
        <Button
          testID={'shape-' + item.tag}
          accessibilityLabel={tr(item.label)}
          onPress={() => {
            choice.set(item);
            props.onSelect();
            open.set(false);
          }}
          class={`h-9 flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) ${item.tag === shapeTag() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        >
          <Icon name={item.icon} size={16} />
          <Text class="text-(length:--type-label-large) text-foreground">{tr(item.label)}</Text>
        </Button>
      ))}
    </Popover>
  );
}
