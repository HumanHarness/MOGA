import { signal, Storage, View, Text } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { initialPropertiesPanel } from '../panels';
import { Hint, IconButton, Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { iconsOnly, setTabs, TAB_WIDTH } from './tab-layout';
import { readChoice, type LayoutChoice, type Position } from './preview-layout';

export const PROPERTIES = 'properties';
const key = 'moga.preview.properties';
const saved = signal<LayoutChoice | null>(null);
void Storage.getItem(key)
  .then((raw) => {
    if (raw && !saved()) saved.set(readChoice(raw, initialPropertiesPanel()));
  })
  .catch(() => {});
const choice = () => saved() ?? readChoice(null, initialPropertiesPanel());
export const inColumn = () => (choice().enabled ? choice().position : null);
export const bottomShare = () => choice().bottom;
export function setChoice(update: Partial<LayoutChoice>) {
  const next = { ...choice(), ...update };
  saved.set(next);
  void Storage.setItem(key, JSON.stringify(next)).catch(() => {});
  if (update.enabled && iconsOnly()) setTabs({ width: TAB_WIDTH });
}
export function PropertyTools() {
  const open = signal(false);
  const select = (position: Position) => {
    setChoice({ enabled: true, position });
    open.set(false);
  };
  const label = () => tr('preview.property_place');
  return (
    <View class="flex-row items-center">
      <IconButton
        icon="sliders-horizontal"
        size="sm"
        selected={!!inColumn()}
        label={tr('preview.property_show')}
        onPress={() => setChoice({ enabled: !inColumn() })}
        testID="preview-properties"
      />
      <Popover
        open={open()}
        onOpenChange={({ open: o }) => open.set(o)}
        placement="bottom"
        align="end"
        offset={6}
        popupClass="gap-(--space-2) rounded-(--radius) bg-surface-container-highest p-(--space-3) shadow-lg"
        trigger={
          <View
            testID="preview-properties-position"
            accessibilityLabel={label()}
            tooltip={<Hint>{label()}</Hint>}
            class="h-8 w-7 items-center justify-center rounded-(--radius-full) hover:bg-accent"
          >
            <Icon name="chevron-down" size={16} tone="muted-foreground" />
          </View>
        }
      >
        <Text class="px-(--space-2) text-muted-foreground text-(length:--type-label-medium) leading-(--type-label-medium-line)">{label()}</Text>
        <Button
          icon="rows-3"
          variant={inColumn() === 'inline' ? 'tonal' : 'text'}
          label={tr('preview.property_inline')}
          onPress={() => select('inline')}
          testID="position-inline"
        />
        <Button
          icon="panel-bottom"
          variant={inColumn() === 'bottom' ? 'tonal' : 'text'}
          label={tr('preview.property_bottom')}
          onPress={() => select('bottom')}
          testID="position-bottom"
        />
      </Popover>
    </View>
  );
}
