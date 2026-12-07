// The value of the keyframe picked out on the play bar's keyframe row (key-edit.ts), over it: the value's colour, name
// and the keyframe's moment (新关键帧 on one just added), its control as the value's row has it (a number's slider and
// field, a colour's picker; param-rows.tsx Control), and under it a row of icon buttons: reset (back to what it held as
// it opened) on the left, delete the keyframe (not a value's only keyframe; a first press turns it red and asks for a
// second within 5 s) and done on the right. The value follows
// the hand on the stage while it is open and is written as it closes: done, Escape, a press outside, or the popover
// going away with its keyframe (key-edit.ts closeValue).
import { cleanup, signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { stamp } from '../store';
import { IconButton } from '../ui/button';
import { PARAM_LOOK } from '../ui/param-look';
import { closeValue, deleteFocusedKey, focusedKey, resetValue, shutNow, tuneValue, valueOpen } from './key-edit';
import { layerFocus } from './layer-focus';
import { Control } from './param-rows';
import { draft, lookOf } from './params';

/** The popover's anchor: as wide and high as a diamond's press target, at `left` on the row. */
export function KeyPopover(props: { left: number; size: number }) {
  const f = () => focusedKey();
  // the keyframe left the playhead (or the row went) with its value open: what was tuned is written, never lost
  cleanup(closeValue);
  return (
    <If when={f()}>
      {/* the anchor takes no presses: the diamond under it does */}
      <View class="absolute" style={{ left: props.left, top: 2, width: props.size, height: props.size, pointerEvents: 'none' }}>
        <Popover
          open={!!valueOpen()}
          onOpenChange={(e) => {
            if (e.open) return;
            if (e.reason === 'pressOutside') shutNow();
            // Escape and a press outside close it as done does
            closeValue();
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

/** How long the trash waits for its second press (ms). */
const CONFIRM_MS = 5000;

function ValueCard() {
  const f = () => focusedKey();
  const look = () => {
    const k = f();
    return PARAM_LOOK[k ? lookOf(k.p, k.x.name) : 'blue'];
  };
  /** The trash pressed once: red, waiting for the press that deletes; it lets go after CONFIRM_MS untouched. */
  const armed = signal(false);
  let wait: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(wait));
  const trash = () => {
    clearTimeout(wait);
    if (armed()) {
      armed.set(false);
      return void deleteFocusedKey();
    }
    armed.set(true);
    wait = setTimeout(() => armed.set(false), CONFIRM_MS);
  };
  /** The value was moved since it opened: reset has something to put back. */
  const tuned = () => {
    const o = valueOpen();
    return !!o && o.name in draft();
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
        </View>
        <Control p={f()!.p} x={f()!.x} composition={layerFocus()?.composition ?? ''} id={`key-value-${f()!.x.name}`} onValue={tuneValue} />
        <View class="flex-row items-center gap-(--space-1)">
          <IconButton icon="rotate-ccw" size="sm" label={tr('preview.key_reset')} disabled={!tuned()} onPress={resetValue} testID="key-value-reset" />
          <View class="flex-1" />
          <IconButton
            icon="trash"
            size="sm"
            variant={armed() ? 'danger' : 'standard'}
            label={armed() ? tr('preview.key_delete_confirm') : tr('preview.key_delete')}
            disabled={(f()!.x.stops?.length ?? 0) < 2}
            onPress={trash}
            testID={armed() ? 'key-value-delete-confirm' : 'key-value-delete'}
          />
          <IconButton icon="check" size="sm" variant="tonal" label={tr('preview.key_done')} onPress={closeValue} testID="key-value-done" />
        </View>
      </View>
    </If>
  );
}
