import { cleanup, computed, signal, View, Text, type KeyEvent, type ViewRef, type GestureResponderEvent, type WheelEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import {
  consoleLayout,
  consolePlan,
  replacedKeys,
  consolePaths,
  consolePreview,
  originOf,
  captureConsole,
  type ConsoleEdit,
  type ConsolePlan,
  type ConsoleTake,
  type Member,
} from '../../core/tool-console.ts';
import { allows, hasMidi, manualPoint, midiPoint, musicOf } from '../../core/tool-sources.ts';
import { nearestPoint, type Sample } from '../../core/tool-recording.ts';
import { op } from '../api';
import { here, bind, scoped } from '../scope';
import { playing } from '../store';
import { Slider } from '../ui/scrub';
import { InputLevel, PadHandle } from './control-surface';
import { Button, Hint, IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { inContent } from '../ui/zoom';
import { held } from './held-stage';
import { heldInputs } from './held-tool';
import { cameraWheel, steering } from './camera-input';
import { sourceLabel } from './control-input';
import { listen } from './control-midi';
import { recordInput } from './record-input';
import { ready } from './preview-stage';
import { viewOnlyNow } from './read-only';
import { tsxOpen, tsxState, editTsx } from './tsx-open';

type Phase = 'idle' | 'preparing' | 'recording' | 'take' | 'replaying' | 'saving';
const hint = 'text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)';
const label = 'text-foreground font-medium text-(length:--type-body-medium) leading-(--type-body-medium-line)';

// The same attribute stays armed when the rows move between the two layouts.
const armedTrack = scoped<{ path: string; name: string } | null>(null);
export function ConsoleControl(props: { inset?: boolean }) {
  const replaced = signal(0);
  const w = here(),
    hand = held(w);
  const wide = signal(false),
    phase = signal<Phase>('idle'),
    message = signal(''),
    elapsed = signal(0);
  const key = 'console:' + tsxOpen()?.path;
  const all = computed(() => {
    const file = tsxOpen();
    if (!file) return null;
    try {
      return consolePlan(file.path, file.tree);
    } catch {
      return null;
    }
  });
  const choices = computed(() => [
    { value: '', title: tr('toolpad.allTracks') },
    ...(all()?.members.flatMap((m) => m.outputs.map((o) => ({ value: o.name, title: o.name }))) ?? []),
  ]);
  const selected = () => {
    const track = armedTrack();
    return track && track.path === tsxOpen()?.path && choices().some((item) => item.value === track.name) ? track.name : '';
  };
  const plan = computed(() => {
    const file = tsxOpen(),
      name = selected();
    return file && all() && name ? consolePlan(file.path, file.tree, name) : all();
  });
  const points = signal<Sample[]>([]);
  const drive = steering();
  let root: ViewRef | undefined, session: ReturnType<typeof recordInput>, close: (() => void) | undefined, request: AbortController | undefined;
  let pin: ReturnType<typeof tsxOpen> = null,
    edit: ConsoleEdit | undefined,
    armed: ConsolePlan | undefined;
  let drag: { i: number; x: number; y: number; origin: Sample } | undefined;
  const valid = () =>
    !!pin && pin.path === tsxOpen()?.path && pin.revision === tsxOpen()?.revision && !viewOnlyNow() && !tsxState().flight && !tsxState().queue.length;
  const recording = () => phase() === 'recording';
  const running = () => recording() || phase() === 'replaying';
  const position = (m: Member, i: number) => points()[i] ?? originOf(m);
  const midi = () => plan()?.members.some((m) => hasMidi(m.at.sources));
  function stopDevices() {
    request?.abort();
    request = undefined;
    close?.();
    close = undefined;
    drive.clear();
    drag = undefined;
  }
  function reset() {
    session?.stop();
    session = undefined;
    stopDevices();
    pin = null;
    armed = undefined;
    edit = undefined;
    phase.set('idle');
    points.set([]);
    elapsed.set(0);
  }
  function cancel() {
    if (phase() === 'saving') return;
    hand.cancel(key);
    reset();
    message.set('');
  }
  function failed() {
    cancel();
    message.set(tr('toolpad.unavailable'));
  }
  cleanup(() =>
    w.run(() => {
      if (phase() !== 'saving') cancel();
      else stopDevices();
    }),
  );

  async function write() {
    if (!valid() || phase() !== 'saving' || !edit) return false;
    const ok = await editTsx({ consoleTake: edit }, w);
    w.run(() => message.set(ok ? tr('toolpad.saved') : tr('toolpad.stale')));
    return ok;
  }
  const adapter = heldInputs<Sample[]>(
    key,
    (p) => {
      points.set(p);
      return consolePreview(armed!, p);
    },
    reset,
    write,
  );
  const show = (p: Sample[]) => hand.hold(adapter, p);
  function apply() {
    if (!edit || phase() !== 'take' || !valid() || hand.holding() !== key) {
      cancel();
      message.set(tr('toolpad.stale'));
      return;
    }
    phase.set('saving');
    void hand.commit(key);
  }
  function run(data: ConsoleEdit, replay: boolean) {
    const current = armed;
    if (!current || !valid()) return failed();
    const paths = replay ? consolePaths(current, data.takes) : undefined;
    const initial = current.members.map(originOf);
    const recording = paths ? null : captureConsole(current, data.takes, initial);
    const limit = paths?.[0]?.at(-1)?.ms ?? current.recordMs;
    const monitor = current.members.find((m) => musicOf(m.at.sources)) ?? current.members[0]!;
    let prev = 0;
    function tick(ms: number, last: boolean) {
      elapsed.set(ms);
      if (paths) return show(paths.map((path) => nearestPoint(path, ms)));
      const delta = ms - prev;
      prev = ms;
      const step = drive.advance({ ms, x: 0.5, y: 0.5 }, delta);
      const positions = current!.members.map((m, i) => {
        const p = position(m, i);
        if (!allows(m.at.sources, 'wasd')) return p;
        const bound = (v: number) => Math.min(1, Math.max(0, v));
        return manualPoint(m.at.sources, 'wasd', p, { ms, x: bound(p.x + step.x - 0.5), y: bound(p.y + step.y - 0.5) });
      });
      show(recording!.tick(ms, positions, last));
    }
    phase.set(replay ? 'replaying' : 'recording');
    session = recordInput(
      monitor.at,
      limit,
      valid,
      tick,
      () => {
        session = undefined;
        stopDevices();
        if (elapsed() <= 0) return cancel();
        if (!replay) {
          edit = { ...data, takes: recording!.finish() };
          replaced.set(replacedKeys(current, edit.takes));
        }
        phase.set('take');
      },
      cancel,
      () => message.set(tr('toolpad.audio')),
    );
    if (!session) return failed();
    root?.focus();
    tick(0, false);
  }
  function record() {
    if (session) return session.finish();
    if (phase() === 'take' && edit) return run(edit, true);
    if (phase() !== 'idle' || !plan() || playing() || !ready()) return;
    pin = tsxOpen();
    armed = plan()!;
    if (!pin || !valid()) return failed();
    const controller = new AbortController();
    request = controller;
    phase.set('preparing');
    message.set('');
    const target = selected() || undefined;
    void op<{ before: string; takes: ConsoleTake[]; layout: string }>(
      'tool_console_target',
      { path: pin.path, track: target, sample: true },
      w,
      controller.signal,
    )
      .then((result) =>
        w.run(() => {
          if (request !== controller) return;
          const current = armed;
          if (!current || !valid() || result.layout !== consoleLayout(current)) return failed();
          const data = { before: result.before, track: target, takes: result.takes };
          const begin = () => {
            if (request === controller) run(data, false);
          };
          if (!midi()) return begin();
          close = listen(
            current.members.map((m) => m.at.sources),
            () => w.run(begin),
            (event) =>
              w.run(() => {
                if (!recording() || request !== controller) return;
                show(current.members.map((m, i) => midiPoint(m.at.sources, position(m, i), event)));
              }),
            () =>
              w.run(() => {
                if (request === controller) failed();
              }),
          );
        }),
      )
      .catch(() =>
        w.run(() => {
          if (request === controller) failed();
        }),
      );
  }
  function keys(e: KeyEvent, down: boolean) {
    if (e.cancelled) return drive.clear();
    const k = e.key.toLowerCase();
    if (k === 'escape' && down) return cancel();
    if (!recording() || (down && (e.repeat || e.modifiers.control || e.modifiers.alt || e.modifiers.platform))) return;
    if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
      if (down) drive.press(k);
      else drive.release(k);
    }
  }
  function strip(m: () => Member, i: () => number) {
    const size = signal({ width: 0, height: 0 });
    const pos = () => position(m(), i());
    const sources = () => m().at.sources;
    const destinations = () =>
      m()
        .outputs.map((o) => o.name)
        .join('  ·  ');
    const slider = () => !!m().at.binding?.slider;
    const automatic = () => !allows(sources(), 'mouse') && !allows(sources(), 'trackpad') && !allows(sources(), 'wasd');
    function slide(x: number) {
      if (!recording() || !allows(sources(), 'mouse')) return;
      show(points().map((p, j) => (i() === j ? { ...p, x } : p)));
    }
    function move(e: GestureResponderEvent) {
      if (!recording() || !drag || drag.i !== i()) return;
      const p = inContent(e);
      const next = cameraWheel(drag.origin, { delta: { x: p.pageX - drag.x, y: p.pageY - drag.y }, deltaMode: 'points' }, size().width, size().height);
      show(points().map((prev, j) => (i() === j ? manualPoint(m().at.sources, 'mouse', prev, next) : prev)));
    }
    function wheel(e: WheelEvent) {
      if (!recording() || e.modifiers.control || e.modifiers.platform || !armed) return;
      const group = armed.members;
      const targets = group.filter((v) => allows(v.at.sources, 'trackpad'));
      show(
        points().map((prev, j) => {
          if (targets.length !== 1 && j !== i()) return prev;
          return manualPoint(group[j]!.at.sources, 'trackpad', prev, cameraWheel(prev, e, size().width, size().height));
        }),
      );
    }
    return (
      <View class="gap-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)" tooltip={<Hint>{destinations()}</Hint>}>
          <Text class={`truncate ${wide() ? 'max-w-32' : 'flex-1'} ${label}`}>{m().title}</Text>
          <If when={wide()}>
            <Text class={`flex-1 truncate text-right ${hint}`}>{destinations()}</Text>
          </If>
          <If when={slider()}>
            <Text class={`tabular-nums ${hint}`}>{Math.round(pos().x * 100)}%</Text>
          </If>
        </View>
        <If
          when={automatic() && !slider()}
          else={
            <>
              <Text class={hint}>{sourceLabel(sources())}</Text>
              <If when={slider()}>
                <View class="flex-row items-center" onWheel={bind(wheel)} onLayout={(e) => size.set(e.bounds.size)}>
                  <Slider
                    label={m().title}
                    min={0}
                    max={1}
                    value={pos().x}
                    step={m().at.binding?.step ?? 0.001}
                    readOnly={!recording() || !allows(sources(), 'mouse')}
                    onStart={() => root?.focus()}
                    onChange={slide}
                    testID={'console-' + m().id}
                  />
                </View>
              </If>
              <If when={!slider()}>
                <View
                  class="h-20 bg-surface-container-high overflow-hidden rounded-(--radius-lg)"
                  accessibilityLabel={m().title}
                  testID={'console-' + m().id}
                  onLayout={(e) => size.set(e.bounds.size)}
                  onWheel={bind(wheel)}
                  onStartShouldSetResponder={() => recording() && allows(m().at.sources, 'mouse')}
                  onResponderGrant={(e) => {
                    root?.focus();
                    const p = inContent(e);
                    drag = { i: i(), x: p.pageX, y: p.pageY, origin: pos() };
                  }}
                  onResponderMove={move}
                  onResponderRelease={(e) => {
                    move(e);
                    drag = undefined;
                  }}
                  onResponderTerminate={() => {
                    drag = undefined;
                  }}
                >
                  <PadHandle width={size().width} height={size().height} x={pos().x} y={pos().y} active={recording()} />
                </View>
              </If>
            </>
          }
        >
          <If when={sources().x}>
            <InputLevel label={sourceLabel({ x: sources().x })} value={pos().x} live={points().length > 0} testID={'console-' + m().id + '-x'} />
          </If>
          <If when={sources().y}>
            <InputLevel label={sourceLabel({ x: sources().y })} value={pos().y} live={points().length > 0} testID={'console-' + m().id + '-y'} />
          </If>
        </If>
      </View>
    );
  }
  return (
    <If when={plan()} else={<Text class={hint}>{tr('toolpad.invalidConsole')}</Text>}>
      {(current) => (
        <View
          class={props.inset ? 'gap-(--space-3)' : 'px-(--space-3) gap-(--space-3)'}
          testID="console"
          onLayout={(e) => wide.set(e.bounds.size.width >= 320)}
          ref={(r) => (root = r)}
          focusable
          captureKeys={['w', 'a', 's', 'd', 'escape']}
          onKeyDown={(e) => keys(e, true)}
          onKeyUp={(e) => keys(e, false)}
          onBlur={() => drive.clear()}
        >
          <View class={wide() ? 'flex-row items-center gap-(--space-3)' : 'gap-(--space-2)'}>
            <Text class={`truncate ${wide() ? 'flex-1' : ''} ${label}`}>{current().title || tr('toolpad.console')}</Text>
            <View class={wide() ? 'flex-1' : ''}>
              <If when={phase() === 'idle'} else={<Text class={`truncate ${hint}`}>{selected() || tr('toolpad.allTracks')}</Text>}>
                <Picker
                  testID="console-track"
                  label={tr('toolpad.allTracks')}
                  outlined
                  size="sm"
                  value={selected()}
                  items={choices()}
                  onChange={(v) => {
                    if (phase() === 'idle') {
                      armedTrack.set(v ? { path: tsxOpen()!.path, name: v } : null);
                      message.set('');
                    }
                  }}
                />
              </If>
            </View>
          </View>
          <View class="flex-row items-center gap-(--space-1)">
            <Button
              size="sm"
              variant={running() ? 'danger' : 'tonal'}
              testID={running() ? 'console-stop' : phase() === 'take' ? 'console-replay' : 'console-record'}
              disabled={!running() && (phase() === 'preparing' || phase() === 'saving' || playing() || !ready())}
              label={
                running()
                  ? tr('toolpad.stop')
                  : phase() === 'take'
                    ? tr('toolpad.replay')
                    : phase() === 'preparing'
                      ? '…'
                      : tr('toolpad.record') + (midi() ? ' + MIDI' : '')
              }
              onPress={record}
            />
            <If when={running()}>
              <IconButton icon="x" size="sm" label={tr('toolpad.cancel')} testID="console-cancel" onPress={cancel} />
            </If>
            <Text
              class={`flex-1 truncate text-right tabular-nums ${hint}`}
              testID={
                running() ? 'console-running' : phase() === 'take' ? 'console-take' : message() === tr('toolpad.saved') ? 'console-saved' : 'console-time'
              }
            >
              {((phase() === 'idle' ? current().recordMs : elapsed()) / 1000).toFixed(2)} s
            </Text>
          </View>
          <If when={phase() === 'take'}>
            <Text class={hint} testID="console-destinations">
              {current()
                .members.flatMap((m) => m.outputs.map((o) => o.name))
                .join(' · ')}
            </Text>
          </If>
          <If when={phase() === 'take' && replaced() > 0}>
            <Text class={hint + ' tabular-nums'} testID="console-overwrite">
              {tr('toolpad.overwrite', { n: replaced() })}
            </Text>
          </If>
          <If when={phase() === 'take' || phase() === 'preparing'}>
            <View class="flex-row gap-(--space-2)">
              <Button testID="console-cancel" variant="tonal" size="sm" label={tr('toolpad.cancel')} onPress={cancel} />
              <If when={phase() === 'take'}>
                <Button testID="console-apply" size="sm" label={tr('toolpad.apply')} onPress={apply} />
              </If>
            </View>
          </If>
          <If when={message() && message() !== tr('toolpad.saved')}>
            <Text class={hint} testID="console-status">
              {message()}
            </Text>
          </If>
          <Each of={current().members} key={(m) => m.id}>
            {(m, i) => strip(m, i)}
          </Each>
        </View>
      )}
    </If>
  );
}
