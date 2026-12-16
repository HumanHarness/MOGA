import { valueAt } from '../../core/tsx-values.ts';
import { controlInput, sourceLabel } from './control-input';
import { clockPoint, clockTake } from '../../core/tool-sources.ts';
import { recordInput } from './record-input';
import { ready } from './preview-stage';
import { playing, playhead } from '../store';
import { nearestPoint, keyIndices, takeFrom } from '../../core/tool-recording.ts';
import { cleanup, computed, lifecycle, type KeyEvent, signal, Text, View, type GestureResponderEvent, type WheelEvent, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { gesturePath, canPull, easeTo, preview, type PadTarget, type Sample } from '../../core/tool-panel.ts';
import { here, bind } from '../scope';
import { PadHandle } from './control-surface';
import { ControlProperty, type RecordingOptions } from './control-property';
import { controlSample } from './mapping-value';
import { Slider } from '../ui/scrub';
import { Button, IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { inContent } from '../ui/zoom';
import { PRECISE } from '../ui/cursors';
import { steering, cameraKey, cameraWheel, HOME, type Direction } from './camera-input';
import { held } from './held-param';
import { toolHeld } from './held-tool';
import { editTsx, tsxState } from './tsx-open';
import { viewOnlyNow } from './read-only';

type ControlPick = { title?: string; path?: string; at: PadTarget; element: string; panel: { revision: string } };
const metric = 'tabular-nums text-foreground text-(length:--type-body-medium) leading-(--type-body-medium-line)';
const hint = 'text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)';

export function ParameterControl(props: { read: () => ControlPick | null; options?: RecordingOptions }) {
  const w = here(),
    hand = held(w);
  const home = () => ({ ...HOME, x: props.read()?.at.binding?.home ?? 0.5 });
  const width = signal(0),
    height = signal(0),
    pos = signal(home()),
    seconds = signal('2'),
    saving = signal(false),
    recording = signal(false),
    take = signal<Sample[] | null>(null),
    elapsed = signal(0),
    musicFailed = signal(false),
    status = signal('');
  const at = () => props.read()?.at;
  const input = controlInput(props.read, pos, adjust, () => {
    cancel();
    status.set(tr('toolpad.unavailable'));
  });
  const simple = () => !!at()?.binding?.slider;
  const active = () => input.needsMidi() || input.clock();
  const pending = () => input.loading() || input.midi() === 'opening';
  const sampled = signal(false);
  const orbit = () => at()?.orbit;
  const span = () => Math.min(Number(seconds()) * 1000, at()?.maxMs ?? 0);
  let session: ReturnType<typeof recordInput>;
  const drive = steering();
  const dragging = signal(false);
  const independent = () => at()?.binding?.owner !== undefined;
  const moved = () => sampled() || !!take() || pos().x !== home().x || pos().y !== 0.5;
  function displayPosition() {
    const target = at();
    if (!target || !independent() || recording() || moved()) return pos();
    const stops = target.binding?.tracks.get('value')?.stops;
    const axis = target.axes[0]!;
    if (!stops?.length) return home();
    return { ...HOME, x: Math.max(0, Math.min(1, (valueAt(stops, playhead()) - axis.low) / (axis.high - axis.low))) };
  }
  const key = JSON.stringify(['control', props.read()!.panel.revision, props.read()!.element, at()?.binding?.index]);
  let keyTime: number | undefined;
  const canKey = () => {
    const t = at();
    return (
      !!t?.binding &&
      !pending() &&
      (!input.needsMidi() || sampled()) &&
      (independent() || input.clock() || moved() || !Array.from(t.binding.tracks.values()).some((track) => track.stops.length)) &&
      playhead() >= t.start &&
      playhead() < t.start + t.binding.duration &&
      (!input.clock() || playhead() <= t.start + t.recordMs / 1000) &&
      !playing() &&
      !saving()
    );
  };
  let view: ViewRef | undefined,
    approved = false;
  let pin: ControlPick | null = null;
  let drag: { origin: Sample; x: number; y: number } | null = null;
  const live = () => !viewOnlyNow() && !tsxState().flight && !tsxState().queue.length;
  const owner = {};
  function sample(v: Sample) {
    pos.set(v);
    if (props.options && pin?.path) controlSample.set({ file: pin.path, element: pin.element, value: preview(pin.at, v).value!, owner });
  }
  function reset() {
    if (controlSample()?.owner === owner) controlSample.set(null);
    dragging.set(false);
    input.cancel();
    sampled.set(false);
    session?.stop();
    session = undefined;
    recording.set(false);
    take.set(null);
    musicFailed.set(false);
    blur();
    pin = null;
    approved = false;
    keyTime = undefined;
    drag = null;
    pos.set(home());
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
    const points = keyTime !== undefined ? [{ ...pos(), ms: 0 }] : (take() ?? easeTo({ ...pos(), ms: span() }, home().x));
    const ok = await editTsx(
      {
        gesture: {
          element,
          before: at.before,
          revision: panel.revision,
          points,
          ...(at.controlIndex !== undefined ? { control: at.controlIndex } : {}),
          ...(keyTime !== undefined ? { keyTime } : {}),
          ...(take() ? { recorded: true } : {}),
        },
      },
      w,
    );
    w.run(() => status.set(ok ? tr('toolpad.saved') : tr('toolpad.stale')));
    return ok;
  }
  function adjust(p: Sample) {
    if (saving() || take() || !live()) return;
    if (pin && !valid()) {
      cancel();
      status.set(tr('toolpad.stale'));
      return;
    }
    if (active() || independent()) sampled.set(true);
    if (!independent() && !active() && !recording() && p.x === home().x && p.y === 0.5) {
      const heldDrag = drag;
      cancel();
      drag = heldDrag;
      return;
    }
    pin ??= props.read();
    if (!pin) return;
    status.set('');
    show(p);
  }
  function show(p: Sample) {
    if (!pin) return;
    hand.hold(toolHeld(key, pin.element, pin.at, sample, reset, write), p);
  }
  function keyHere() {
    if (!canKey() || take() || recording()) return;
    const current = props.read(),
      time = playhead();
    if (!current) return;
    input.prepare(current, (path) => {
      if (!canKey() || time !== playhead() || !live()) return;
      pin ??= current;
      if (current.at.sources && path.length) {
        const ms = (time - current.at.start) * 1000;
        if (ms > current.at.recordMs) return cancel();
        show(clockPoint(current.at.sources, pos(), nearestPoint(path, ms)));
      } else if (hand.holding() !== key) show(displayPosition());
      keyTime = time;
      apply();
    });
  }
  function apply() {
    if (!valid() || hand.holding() !== key || (!moved() && keyTime === undefined)) {
      cancel();
      status.set(tr('toolpad.stale'));
      return;
    }
    blur();
    approved = true;
    saving.set(true);
    void hand.commit(key).finally(() => w.run(() => saving.set(false)));
  }

  function record(audition = false) {
    if (session) return session.finish();
    const current = props.read();
    if (!current || !live() || saving() || playing()) return;
    const saved = take();
    if (saved) {
      if (!valid()) return cancel();
      const path = gesturePath(current.at, saved, true);
      const limit = path.at(-1)!.ms;
      session = recordInput(
        current.at,
        limit,
        valid,
        (ms) => {
          elapsed.set(ms);
          show(nearestPoint(path, ms));
        },
        () => {
          session = undefined;
          recording.set(false);
          show(path.at(-1)!);
        },
        cancel,
        () => musicFailed.set(true),
      );
      if (session) {
        recording.set(true);
        elapsed.set(0);
        show(path[0]!);
      }
      return;
    }
    if (moved() && !active()) return;
    input.prepare(current, (path) => begin(current, path, audition));
  }
  function begin(current: ControlPick, path: Sample[], audition: boolean) {
    if (!live() || saving() || playing() || current.at.before !== at()?.before) return cancel();
    const s = current.at.sources;
    const origin = input.needsMidi() ? pos() : home();
    const first = path.length && s ? clockPoint(s, origin, path[0]!) : origin;
    const raw = takeFrom(first, current.at.recordMs);
    blur();
    recording.set(true);
    elapsed.set(0);
    status.set('');
    adjust(first);
    view?.focus();
    session = recordInput(
      current.at,
      current.at.recordMs,
      valid,
      (ms, last) => {
        elapsed.set(ms);
        const p = path.length && s ? clockPoint(s, pos(), nearestPoint(path, ms)) : pos();
        if (path.length) show(p);
        raw.sample(ms, p, last);
      },
      () => {
        const points = path.length && s && raw.points.length > 1 ? clockTake(s, path, raw.points) : raw.points;
        session = undefined;
        recording.set(false);
        blur();
        drag = null;
        if (audition) return;
        input.cancel();
        if (points.length < 2 || !points.some((p) => p.x !== home().x || p.y !== 0.5)) {
          cancel();
          return;
        }
        const smooth = gesturePath(current.at, points, true);
        const poses = smooth.map((p) => preview(current.at, p));
        if (poses.every((p) => Object.keys(p).every((k) => p[k] === poses[0]![k]))) {
          cancel();
          return;
        }
        take.set(points);
        const count = keyIndices(smooth, poses).length;
        status.set((points.at(-1)!.ms / 1000).toFixed(2) + ' s  ·  ' + smooth.length + ' → ' + count + ' ◆');
      },
      cancel,
      () => musicFailed.set(true),
    );
    if (!session) cancel();
  }
  const started = new Map<Direction, number>();
  let last = 0,
    scheduled = false;
  function animate() {
    scheduled = false;
    if (!drive.active()) return;
    if (w.closed || lifecycle() !== 'active') return blur();
    const now = performance.now();
    const p = drive.advance(pos(), now - last);
    last = now;
    if (p.x !== pos().x || p.y !== pos().y) input.manual('wasd', p);
    if (drive.active()) schedule();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => w.run(animate), 16);
  }
  function press(k: Direction) {
    if (pending() || !input.accepts('wasd') || take() || saving() || started.has(k)) return;
    if (!drive.active()) last = performance.now();
    started.set(k, performance.now());
    drive.press(k);
    schedule();
  }
  function release(k: Direction) {
    const at = started.get(k);
    if (at === undefined) return;
    started.delete(k);
    drive.release(k);
    if (performance.now() - at < 16 && !drive.active()) input.manual('wasd', cameraKey(pos(), k));
  }
  function hardware(e: KeyEvent, down: boolean) {
    if (e.cancelled) return blur();
    if (down && (e.modifiers.control || e.modifiers.alt || e.modifiers.platform || e.repeat)) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' && down) return cancel();
    if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
      if (down) press(k);
      else release(k);
    }
  }
  function blur() {
    drive.clear();
    started.clear();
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
    input.manual('mouse', cameraWheel(drag.origin, { delta: { x: p.pageX - drag.x, y: p.pageY - drag.y }, deltaMode: 'points' }, width(), height()));
  }
  const readout = computed(() => {
    const target = at();
    if (!target) return '';
    const values = preview(target, displayPosition());
    if (independent()) return (props.read()?.title ?? props.read()?.element) + '  ' + Number(values.value!.toFixed(3));
    if (target.orbit) return Math.round((pos().x - 0.5) * 360) + '°   ·   ' + Math.round(values.focusDistance!) + ' px';
    const owner = target.binding ? props.read()?.element.split('/').at(-1) : undefined;
    return Object.entries(values)
      .map(([k, v]) => (owner ? (k.includes('/') ? k.split('/').slice(-2).join('.') : owner + '.' + k) : k) + ' ' + Number(v.toFixed(2)))
      .join(target.binding ? '  ·  ' : '   ·   ');
  });
  const radius = () => Math.min(width(), height()) * 0.42;
  const angle = () => (orbit()?.angle ?? 0) + (pos().x - 0.5) * 2 * Math.PI;
  const distance = () => radius() * 2 ** (2 * pos().y - 2);
  function direction(k: Direction) {
    let pressed = false;
    return (
      <Button
        variant="tonal"
        size="sm"
        label={k.toUpperCase()}
        testID={'camera-' + k}
        disabled={!!take() || saving()}
        onPressDown={() => {
          pressed = true;
          view?.focus();
          press(k);
        }}
        onPressUp={() => release(k)}
        onPress={() => {
          view?.focus();
          if (!pressed) input.manual('wasd', cameraKey(pos(), k));
          pressed = false;
        }}
      />
    );
  }
  return (
    <View class={props.options ? 'gap-(--space-1)' : at()?.binding ? 'flex-1 gap-(--space-2)' : 'flex-1 gap-(--space-3)'}>
      <If
        when={props.options}
        else={
          <>
            <View class={at()?.binding ? 'gap-(--space-1)' : 'flex-row items-center justify-between'}>
              <If when={!at()?.binding}>
                <Text class={metric}>{props.read()?.element}</Text>
              </If>
              <Text class={at()?.binding?.linked ? hint : metric} testID="camera-values">
                {readout()}
              </Text>
            </View>
            <If when={input.sources()}>
              {(sources) => (
                <Text class={hint} testID="input-source">
                  {sourceLabel(sources())}
                </Text>
              )}
            </If>
            <If
              when={simple()}
              else={
                <>
                  <If when={!input.sources()}>
                    <Text class={hint}>{orbit() ? tr('toolpad.orbit') : tr('toolpad.camera')}</Text>
                  </If>
                  <View
                    class="flex-1 overflow-hidden bg-surface-container-high rounded-(--radius-lg)"
                    testID="camera-pad"
                    ref={(r) => (view = r)}
                    focusable
                    captureKeys={['w', 'a', 's', 'd', 'escape']}
                    onKeyDown={(e) => hardware(e, true)}
                    onKeyUp={(e) => hardware(e, false)}
                    onBlur={blur}
                    style={{ cursor: PRECISE }}
                    onLayout={(e) => {
                      width.set(e.bounds.size.width);
                      height.set(e.bounds.size.height);
                    }}
                    onWheel={bind((e: WheelEvent) => {
                      if (!e.modifiers.control && !e.modifiers.platform) input.manual('trackpad', cameraWheel(pos(), e, width(), height()));
                    })}
                    onStartShouldSetResponder={() => !saving()}
                    onResponderGrant={(e) => {
                      view?.focus();
                      const p = inContent(e);
                      if (!input.accepts('mouse')) return;
                      dragging.set(true);
                      drag = { origin: pos(), x: p.pageX, y: p.pageY };
                    }}
                    onResponderMove={move}
                    onResponderRelease={(e) => {
                      move(e);
                      dragging.set(false);
                      drag = null;
                    }}
                    onResponderTerminate={cancel}
                    onTouchCancel={cancel}
                  >
                    <If when={!!orbit()} else={<PadHandle width={width()} height={height()} x={pos().x} y={pos().y} active={dragging() || recording()} />}>
                      <View class="absolute left-0 right-0 h-px bg-outline opacity-30" style={{ pointerEvents: 'none', top: height() / 2 }} />
                      <View class="absolute top-0 bottom-0 w-px bg-outline opacity-30" style={{ pointerEvents: 'none', left: width() / 2 }} />
                      <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }}>
                        {[1, 0.5, 0.25].map((r) => (
                          <View
                            class="absolute rounded-(--radius-full) bg-primary/10"
                            style={{ width: 2 * r * radius(), height: 2 * r * radius(), left: width() / 2 - r * radius(), top: height() / 2 - r * radius() }}
                          />
                        ))}
                        <View class="size-(--space-4) rounded-(--radius-full) bg-foreground" />
                      </View>
                      <View
                        class="absolute rounded-(--radius-full) size-(--space-8) bg-primary"
                        style={{
                          pointerEvents: 'none',
                          left: width() / 2 + distance() * Math.sin(angle()) - 16,
                          top: height() / 2 + distance() * Math.cos(angle()) - 16,
                        }}
                      />
                    </If>
                  </View>
                  <If when={input.accepts('wasd')}>
                    <View class="items-center gap-(--space-1)">
                      <If when={!at()?.binding}>{direction('w')}</If>
                      <View class="flex-row gap-(--space-1)">
                        {direction('a')}
                        <If when={!!at()?.binding}>{direction('w')}</If>
                        {direction('s')}
                        {direction('d')}
                      </View>
                    </View>
                  </If>
                </>
              }
            >
              <View
                class="flex-1 justify-center"
                ref={(r) => (view = r)}
                focusable={!!input.sources() && input.accepts('wasd')}
                captureKeys={['a', 'd', 'escape']}
                onKeyDown={(e) => hardware(e, true)}
                onKeyUp={(e) => hardware(e, false)}
                onBlur={blur}
                onLayout={(e) => width.set(e.bounds.size.width)}
                onWheel={bind((e: WheelEvent) => {
                  if (!e.modifiers.control && !e.modifiers.platform && input.sources() && input.accepts('trackpad'))
                    input.manual('trackpad', cameraWheel(pos(), e, width(), width()));
                })}
              >
                <View class="flex-row items-center">
                  <Slider
                    readOnly={!input.accepts('mouse')}
                    label={props.read()?.element ?? ''}
                    min={0}
                    max={1}
                    value={displayPosition().x}
                    step={at()?.binding?.step ?? 0.001}
                    onChange={(x) => input.manual('mouse', { ...HOME, x })}
                    onEnd={(x) => input.manual('mouse', { ...HOME, x })}
                    testID="parameter-slider"
                  />
                </View>
                <If when={!!input.sources() && input.accepts('wasd')}>
                  <View class="flex-row justify-center gap-(--space-1)">
                    {direction('a')}
                    {direction('d')}
                  </View>
                </If>
              </View>
            </If>
          </>
        }
      >
        {(options) => (
          <ControlProperty
            options={options()}
            element={props.read()!.element}
            title={props.read()?.title}
            at={at()!}
            position={displayPosition().x}
            canKey={canKey()}
            busy={recording() || !!take()}
            keyHere={keyHere}
            move={(x) => input.manual('mouse', { ...HOME, x })}
          />
        )}
      </If>
      <If when={!props.options || props.options.expanded || recording() || !!take()}>
        <>
          <View class="flex-row items-center justify-between">
            <If when={!recording() && !take() && input.needsMidi()}>
              <Button
                testID="input-midi"
                size="sm"
                variant="tonal"
                onPress={input.connect}
                disabled={pending()}
                label={input.midi() === 'ready' ? 'MIDI ✓' : input.midi() === 'opening' ? 'MIDI …' : '+ MIDI'}
              />
            </If>
            <If when={!recording() && !take() && input.clock()}>
              <Button
                testID="input-preview"
                size="sm"
                variant="tonal"
                onPress={() => record(true)}
                disabled={pending() || !ready() || playing() || saving() || (input.needsMidi() && input.midi() !== 'ready')}
                label={pending() ? '…' : tr('panel.preview')}
              />
            </If>
            <If when={!recording() && !take() && !active()}>
              <Segmented
                value={seconds()}
                items={['1', '2', '3'].map((value) => ({ value, label: value + ' s' }))}
                onChange={(v) => seconds.set(v)}
                testID="camera-duration"
              />
            </If>
          </View>
          <View class="flex-row items-center gap-(--space-2)">
            <If when={!active() && !recording() && !take() && !!at() && canPull(at()!)}>
              <Button size="sm" variant="outlined" label={tr('toolpad.pull')} testID="camera-pull" onPress={() => adjust({ ...HOME, y: 1 })} />
            </If>
            <Button
              size="sm"
              testID={recording() ? 'camera-stop' : take() ? 'camera-replay' : 'camera-record'}
              label={recording() ? tr('toolpad.stop') : take() ? tr('toolpad.replay') : tr('toolpad.record')}
              variant={recording() ? 'danger' : 'tonal'}
              onPress={() => record()}
              disabled={
                !recording() &&
                (!ready() ||
                  playing() ||
                  pending() ||
                  (!take() && input.needsMidi() && input.midi() !== 'ready') ||
                  (moved() && !take() && !active()) ||
                  saving())
              }
            />
            <If when={!props.options && !recording() && !take() && !!at()?.binding}>
              <View class="flex-1" />
              <IconButton icon="diamond-plus" label={tr('preview.tsx_key_here')} size="sm" disabled={!canKey()} onPress={keyHere} testID="parameter-key" />
            </If>
          </View>
        </>
      </If>
      <If when={musicFailed()}>
        <Text class={hint}>{tr('toolpad.audio')}</Text>
      </If>
      <If when={!props.options || recording() || !!take() || (!!status() && status() !== tr('toolpad.saved'))}>
        <Text
          testID={
            recording()
              ? 'camera-recording'
              : take()
                ? 'camera-take'
                : status() === tr('toolpad.saved')
                  ? 'camera-saved'
                  : moved()
                    ? 'camera-draft'
                    : 'camera-status'
          }
          class={`tabular-nums ${hint}`}
        >
          {recording()
            ? (take() ? '▶  ' : '●  ') + (elapsed() / 1000).toFixed(2) + ' s'
            : (status() === tr('toolpad.saved') ? '' : status()) ||
              (independent() ? tr('toolpad.inputOnly') : active() ? (at()?.recordMs ?? 0) / 1000 + ' s' : span() / 1000 + ' s · ' + tr('toolpad.replace'))}
        </Text>
      </If>
      <If when={take() && !recording() && at()?.binding}>
        <Text class={hint} testID="camera-destinations">
          {Array.from(at()!.binding!.tracks.values(), (t) => t.element + '/' + t.attr).join(' · ')}
        </Text>
      </If>
      <If when={!independent() || moved() || recording() || pending() || input.midi() !== 'off'}>
        <View class="flex-row gap-(--space-2)">
          <Button
            variant="tonal"
            label={tr('toolpad.cancel')}
            onPress={cancel}
            disabled={(!moved() && !recording() && !pending() && input.midi() === 'off') || saving()}
            testID="camera-cancel"
          />
          <Button label={tr('toolpad.apply')} onPress={apply} disabled={!moved() || recording() || saving() || (active() && !take())} testID="camera-apply" />
        </View>
      </If>
    </View>
  );
}
