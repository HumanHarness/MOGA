import { cleanup, computed, signal, View, Text, type KeyEvent, type ViewRef, type GestureResponderEvent, type WheelEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import {
  consoleLayout,
  consolePlan,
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
import { here, bind } from '../scope';
import { playing } from '../store';
import { Button } from '../ui/button';
import { Picker } from '../ui/select';
import { inContent } from '../ui/zoom';
import { held } from './held-param';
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

export function ConsoleControl() {
  const w = here(),
    hand = held(w);
  const track = signal(''),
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
  const selected = () => (choices().some((item) => item.value === track()) ? track() : '');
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
        if (!replay) edit = { ...data, takes: recording!.finish() };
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
    const manual = () => allows(m().at.sources, 'mouse') || allows(m().at.sources, 'trackpad');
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
        <View class="flex-row items-center justify-between">
          <Text class={label}>{m().title}</Text>
          <Text class={`tabular-nums ${hint}`}>{m().outputs.length} ◆</Text>
        </View>
        <Text class={hint}>{sourceLabel(m().at.sources)}</Text>
        <View
          class="bg-surface-container-high overflow-hidden rounded-(--radius-lg)"
          style={{ height: manual() ? 64 : 12 }}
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
          <View class="absolute bg-primary/20 inset-y-0 left-0" style={{ width: size().width * pos().x, pointerEvents: 'none' }} />
          <View
            class="absolute rounded-(--radius-full) bg-primary"
            style={{
              pointerEvents: 'none',
              width: manual() ? 14 : 8,
              height: manual() ? 14 : 8,
              left: (size().width - (manual() ? 14 : 8)) * pos().x,
              top: manual() ? (size().height - 14) * pos().y : 2,
            }}
          />
        </View>
      </View>
    );
  }
  return (
    <If when={plan()} else={<Text class={hint}>{tr('toolpad.invalidConsole')}</Text>}>
      {(current) => (
        <View
          class="px-(--space-3) gap-(--space-2)"
          testID="console"
          ref={(r) => (root = r)}
          focusable
          captureKeys={['w', 'a', 's', 'd', 'escape']}
          onKeyDown={(e) => keys(e, true)}
          onKeyUp={(e) => keys(e, false)}
          onBlur={() => drive.clear()}
        >
          <Text class={label}>{current().title || tr('toolpad.console')}</Text>
          <If when={phase() === 'idle'} else={<Text class={hint}>{selected() || tr('toolpad.allTracks')}</Text>}>
            <Picker
              testID="console-track"
              label={tr('toolpad.allTracks')}
              outlined
              size="sm"
              value={selected()}
              items={choices()}
              onChange={(v) => {
                if (phase() === 'idle') {
                  track.set(v);
                  message.set('');
                }
              }}
            />
          </If>
          <View class="flex-row items-center justify-between">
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
            <Text class={`tabular-nums ${hint}`} testID={running() ? 'console-running' : phase() === 'take' ? 'console-take' : 'console-time'}>
              {((elapsed() || current().recordMs) / 1000).toFixed(2)} s
            </Text>
          </View>
          <If when={phase() !== 'idle' && phase() !== 'saving'}>
            <View class="flex-row gap-(--space-2)">
              <Button testID="console-cancel" size="sm" label={tr('toolpad.cancel')} onPress={cancel} />
              <If when={phase() === 'take'}>
                <Button testID="console-apply" size="sm" label={tr('toolpad.apply')} onPress={apply} />
              </If>
            </View>
          </If>
          <If when={message()}>
            <Text class={hint} testID={message() === tr('toolpad.saved') ? 'console-saved' : 'console-status'}>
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
