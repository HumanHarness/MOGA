// The value of the keyframe picked out on the play bar's keyframe row (key-edit.ts), over it: the value's colour, name
// and the keyframe's moment (新关键帧 on one just added), its control as the value's row has it (a number's slider and
// field, a colour's picker; param-rows.tsx Control, which sets the keyframe at the playhead, where this one is), and
// a button that takes the keyframe away (not a value's only keyframe). Escape or a press outside closes it.
import { Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { stamp } from '../store';
import { Button, IconButton } from '../ui/button';
import { PARAM_LOOK } from '../ui/param-look';
import { deleteFocusedKey, focusedKey, shutNow, valueOpen } from './key-edit';
import { layerFocus } from './layer-focus';
import { Control } from './param-rows';
import { lookOf } from './params';

/** The popover's anchor: as wide and high as a diamond's press target, at `left` on the row. */
export function KeyPopover(props: { left: number; size: number }) {
  const f = () => focusedKey();
  return (
    <If when={f()}>
      {/* the anchor takes no presses: the diamond under it does */}
      <View class="absolute" style={{ left: props.left, top: 2, width: props.size, height: props.size, pointerEvents: 'none' }}>
        <Popover
          open={!!valueOpen()}
          onOpenChange={(e) => {
            if (e.open) return;
            if (e.reason === 'pressOutside') shutNow();
            valueOpen.set(null);
          }}
          placement="top"
          offset={6}
          margin={8}
          popupClass="rounded-(--radius-lg) bg-surface-container-high p-(--space-4) shadow-lg"
          trigger={<View style={{ width: props.size, height: props.size }} />}
        >
          <ValueCard />
        </Popover>
      </View>
    </If>
  );
}

function ValueCard() {
  const f = () => focusedKey();
  const look = () => {
    const k = f();
    return PARAM_LOOK[k ? lookOf(k.p, k.x.name) : 'blue'];
  };
  return (
    <If when={f()}>
      <View class="gap-(--space-3)" style={{ width: 300 }} testID="key-value">
        <View class="h-8 flex-row items-center gap-(--space-2)">
          <View class={`h-2 w-2 rounded-(--radius-full) ${look().solid}`} />
          <Text class="min-w-0 shrink truncate text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">
            {f()!.x.label}
          </Text>
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{stamp(f()!.s.t)}</Text>
          <If when={valueOpen()?.fresh}>
            <View class={`h-6 justify-center rounded-(--radius-full) px-(--space-2) ${look().fill}`} testID="key-value-fresh">
              <Text class={`text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${look().on}`}>{tr('preview.key_new')}</Text>
            </View>
          </If>
          <View class="flex-1" />
          <IconButton icon="x" size="sm" label={tr('preview.key_close')} onPress={() => valueOpen.set(null)} testID="key-value-close" />
        </View>
        <Control p={f()!.p} x={f()!.x} composition={layerFocus()?.composition ?? ''} id={`key-value-${f()!.x.name}`} />
        <View class="flex-row items-center justify-end gap-(--space-2)">
          <Button
            label={tr('preview.key_delete')}
            variant="danger"
            size="sm"
            disabled={(f()!.x.stops?.length ?? 0) < 2}
            onPress={() => void deleteFocusedKey()}
            testID="key-value-delete"
          />
          <Button label={tr('preview.key_done')} variant="tonal" size="sm" onPress={() => valueOpen.set(null)} testID="key-value-done" />
        </View>
      </View>
    </If>
  );
}
