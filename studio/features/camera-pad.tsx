import { cleanup, computed, keymap, signal, Text, View, type GestureResponderEvent, type WheelEvent, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { canPull, easeTo, preview, type PadTarget, type Sample } from '../../core/tool-panel.ts';
import { here, bind } from '../scope';
import { Button } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { inContent } from '../ui/zoom';
import { PRECISE } from '../ui/cursors';
import { cameraKey, cameraWheel, HOME, type Direction } from './camera-input';
import { held } from './held-param';
import { toolHeld } from './held-tool';
import { editTsx, tsxState } from './tsx-open';
import { viewOnlyNow } from './read-only';

type CameraPick = { at: PadTarget; element: string; panel: { revision: string } };
const metric = 'tabular-nums text-foreground text-(length:--type-body-medium) leading-(--type-body-medium-line)';
const hint = 'text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)';

export function CameraPad(props: { read: () => CameraPick | null }) {
  const w = here(),
    hand = held(w);
  const width = signal(0),
    height = signal(0),
    pos = signal(HOME),
    seconds = signal('2'),
    saving = signal(false),
    status = signal('');
  const at = () => props.read()?.at;
  const orbit = () => at()?.orbit;
  const span = () => Math.min(Number(seconds()) * 1000, at()?.maxMs ?? 0);
  const moved = () => pos().x !== 0.5 || pos().y !== 0.5;
  const key = 'camera:' + props.read()!.panel.revision;
  let view: ViewRef | undefined,
    unbind: (() => void) | undefined,
    approved = false;
  let pin: CameraPick | null = null;
  let drag: { origin: Sample; x: number; y: number } | null = null;
  const live = () => !viewOnlyNow() && !tsxState().flight && !tsxState().queue.length;
  function reset() {
    pin = null;
    approved = false;
    drag = null;
    pos.set(HOME);
  }
  function cancel() {
    if (saving()) return;
    hand.cancel(key);
    reset();
    status.set('');
  }
  function valid() {
    const now = props.read();
    return !!(now && pin && pin.panel.revision === now.panel.revision && pin.element === now.element && pin.at.before === now.at.before && live());
  }
  async function write() {
    if (!approved || !pin || !valid()) return false;
    const { element, at, panel } = pin;
    const points = easeTo({ ...pos(), ms: span() });
    const ok = await editTsx({ gesture: { element, before: at.before, revision: panel.revision, points } }, w);
    w.run(() => status.set(ok ? tr('toolpad.saved') : tr('toolpad.stale')));
    return ok;
  }
  function adjust(p: Sample) {
    if (saving() || !live()) return;
    if (pin && !valid()) {
      cancel();
      status.set(tr('toolpad.stale'));
      return;
    }
    if (p.x === 0.5 && p.y === 0.5) {
      const heldDrag = drag;
      cancel();
      drag = heldDrag;
      return;
    }
    pin ??= props.read();
    if (!pin) return;
    status.set('');
    hand.hold(
      toolHeld(key, pin.element, pin.at, (v) => pos.set(v), reset, write),
      p,
    );
  }
  function apply() {
    if (!valid() || hand.holding() !== key || !moved()) {
      cancel();
      status.set(tr('toolpad.stale'));
      return;
    }
    approved = true;
    saving.set(true);
    void hand.commit(key).finally(() => w.run(() => saving.set(false)));
  }
  function step(k: Direction) {
    adjust(cameraKey(pos(), k));
  }
  function blur() {
    unbind?.();
    unbind = undefined;
  }
  function focus() {
    blur();
    unbind = keymap.bind(
      { w: bind(() => step('w')), a: bind(() => step('a')), s: bind(() => step('s')), d: bind(() => step('d')), escape: bind(cancel) },
      { when: 'notEditing', overFocused: true },
    );
  }
  cleanup(() =>
    w.run(() => {
      blur();
      cancel();
    }),
  );
  function move(e: GestureResponderEvent) {
    if (!drag) return;
    const p = inContent(e);
    adjust(cameraWheel(drag.origin, { delta: { x: p.pageX - drag.x, y: p.pageY - drag.y }, deltaMode: 'points' }, width(), height()));
  }
  const readout = computed(() => {
    const target = at();
    if (!target) return '';
    const values = preview(target, pos());
    if (target.orbit) return Math.round((pos().x - 0.5) * 360) + '°   ·   ' + Math.round(values.focusDistance!) + ' px';
    return Object.entries(values)
      .map(([k, v]) => k + ' ' + Number(v.toFixed(2)))
      .join('   ·   ');
  });
  const radius = () => Math.min(width(), height()) * 0.42;
  const angle = () => (orbit()?.angle ?? 0) + (pos().x - 0.5) * 2 * Math.PI;
  const distance = () => radius() * 2 ** (2 * pos().y - 2);
  function direction(k: Direction) {
    return (
      <Button
        variant="tonal"
        size="sm"
        label={k.toUpperCase()}
        testID={'camera-' + k}
        onPress={() => {
          view?.focus();
          step(k);
        }}
      />
    );
  }
  return (
    <View class="flex-1 gap-(--space-3)">
      <View class="flex-row items-center justify-between">
        <Text class={metric}>{props.read()?.element}</Text>
        <Text class={metric} testID="camera-values">
          {readout()}
        </Text>
      </View>
      <Text class={hint}>{orbit() ? tr('toolpad.orbit') : tr('toolpad.camera')}</Text>
      <View
        class="flex-1 overflow-hidden bg-surface-container-high rounded-(--radius-lg)"
        testID="camera-pad"
        ref={(r) => (view = r)}
        focusable
        onFocus={focus}
        onBlur={blur}
        style={{ cursor: PRECISE }}
        onLayout={(e) => {
          width.set(e.bounds.size.width);
          height.set(e.bounds.size.height);
        }}
        onWheel={bind((e: WheelEvent) => {
          if (!e.modifiers.control && !e.modifiers.platform) adjust(cameraWheel(pos(), e, width(), height()));
        })}
        onStartShouldSetResponder={() => !saving()}
        onResponderGrant={(e) => {
          view?.focus();
          const p = inContent(e);
          drag = { origin: pos(), x: p.pageX, y: p.pageY };
        }}
        onResponderMove={move}
        onResponderRelease={(e) => {
          move(e);
          drag = null;
        }}
        onResponderTerminate={cancel}
        onTouchCancel={cancel}
      >
        <View class="absolute left-0 right-0 h-px bg-outline opacity-30" style={{ pointerEvents: 'none', top: height() / 2 }} />
        <View class="absolute top-0 bottom-0 w-px bg-outline opacity-30" style={{ pointerEvents: 'none', left: width() / 2 }} />
        <If when={!!orbit()}>
          <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }}>
            {[1, 0.5, 0.25].map((r) => (
              <View
                class="absolute rounded-(--radius-full) bg-primary/10"
                style={{ width: 2 * r * radius(), height: 2 * r * radius(), left: width() / 2 - r * radius(), top: height() / 2 - r * radius() }}
              />
            ))}
            <View class="size-(--space-4) rounded-(--radius-full) bg-foreground" />
          </View>
        </If>
        <View
          class="absolute rounded-(--radius-full) size-(--space-8) bg-primary"
          style={{
            pointerEvents: 'none',
            left: (orbit() ? width() / 2 + distance() * Math.sin(angle()) : pos().x * width()) - 16,
            top: (orbit() ? height() / 2 + distance() * Math.cos(angle()) : pos().y * height()) - 16,
          }}
        />
      </View>
      <View class="items-center gap-(--space-1)">
        {direction('w')}
        <View class="flex-row gap-(--space-1)">
          {direction('a')}
          {direction('s')}
          {direction('d')}
        </View>
      </View>
      <View class="flex-row items-center justify-between">
        <Segmented
          value={seconds()}
          items={['1', '2', '3'].map((value) => ({ value, label: value + ' s' }))}
          onChange={(v) => seconds.set(v)}
          testID="camera-duration"
        />
        <If when={!!at() && canPull(at()!)}>
          <Button size="sm" variant="outlined" label={tr('toolpad.pull')} testID="camera-pull" onPress={() => adjust({ ...HOME, y: 1 })} />
        </If>
      </View>
      <Text testID={status() === tr('toolpad.saved') ? 'camera-saved' : moved() ? 'camera-draft' : 'camera-status'} class={hint}>
        {status() || span() / 1000 + ' s · ' + tr('toolpad.replace')}
      </Text>
      <View class="flex-row gap-(--space-2)">
        <Button variant="tonal" label={tr('toolpad.cancel')} onPress={cancel} disabled={!moved() || saving()} testID="camera-cancel" />
        <Button label={tr('toolpad.apply')} onPress={apply} disabled={!moved() || saving()} testID="camera-apply" />
      </View>
    </View>
  );
}
