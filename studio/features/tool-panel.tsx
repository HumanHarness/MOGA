import { cleanup, computed, signal, Text, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { preview, projectPoint, target, type Gesture, type Sample, type ToolPanel } from '../../core/tool-panel.ts';
import { rows as timelineData, rowsOf } from './timeline-rows';
import { cameraAt, usesCamera } from '../../core/tool-mapping.ts';
import { ParameterControl } from './camera-pad';
import { playhead } from '../store';
import { base, op } from '../api';
import { hide, registerPanel, unregisterPanel } from '../panels';
import { here, perScope, scoped } from '../scope';
import { Button } from '../ui/button';
import { PRECISE } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { held } from './held-param';
import type { Adapter } from './held-value';
import { toolHeld } from './held-tool';
import { viewOnlyNow } from './read-only';
import { editTsx, tsxOpen, tsxState } from './tsx-open';
import { pickedLayer } from './tsx-pick';
import { tsxPick } from './tsx-picked';

export const TOOL_ID = 'moga-gesture-pad';
const active = scoped<ToolPanel | null>(null);
const requests = perScope(() => ({ number: 0, project: '' }));

export async function loadToolPanel() {
  const w = here(),
    r = requests(w),
    n = ++r.number,
    project = base();
  function clear() {
    if (!active()) return;
    active.set(null);
    hide(TOOL_ID);
    unregisterPanel(TOOL_ID);
  }
  if (r.project !== project) clear();
  r.project = project;
  const panel = await op<ToolPanel | null>('tool_panel', {}, w).catch(() => null);
  w.run(() => {
    if (w.closed || n !== r.number || project !== base()) return;
    if (!panel) return clear();
    if (panel.revision === active()?.revision) return;
    active.set(panel);
    registerPanel({ id: TOOL_ID, title: panel.title, icon: 'puzzle', place: 'side', order: 50, source: 'plugin', render: () => <GesturePanel /> });
  });
}

function GesturePanel() {
  const w = here();
  const id = () => pickedLayer(tsxPick());
  const camera = () => usesCamera(active()?.mapping ?? 'position');
  const filming = computed(() => {
    const file = tsxOpen();
    return camera() && file
      ? cameraAt(file.tree, playhead(), file.path === rowsOf() || file.path === 'compositions/' + rowsOf() + '.tsx' ? timelineData() : null)
      : null;
  });
  const selection = computed(() => {
    const panel = active(),
      file = tsxOpen(),
      element = camera() ? filming() : id();
    if (!panel || !file || !element || viewOnlyNow()) return null;
    const at = target(file.path, file.tree, element, panel.mapping);
    return at ? { at, element, file, panel } : null;
  });
  return (
    <View testID="tool-panel" class="flex-1 gap-(--space-3) p-(--space-3)">
      <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) text-foreground">{active()?.title}</Text>
      <If
        when={selection()}
        else={
          <Text class="text-muted-foreground text-(length:--type-body-medium) leading-(--type-body-medium-line)">
            {camera() ? tr('toolpad.cameraPick') : tr('toolpad.pick')}
          </Text>
        }
      >
        {(current) => (
          <Each of={[current()]} key={(item) => JSON.stringify([item.panel.revision, item.file.path, item.element])}>
            {() => (camera() ? <ParameterControl read={selection} /> : <Pad />)}
          </Each>
        )}
      </If>
    </View>
  );

  function Pad() {
    const hand = held(w);
    const width = signal(0),
      height = signal(0);
    const dot = signal<Sample | null>(null);
    const readout = computed(() => {
      const p = dot(),
        at = selection()?.at;
      if (!p || !at) return '';
      const values = preview(at, p);
      return [`${(p.ms / 1000).toFixed(2)} s`, ...at.axes.map(({ attr }) => `${attr} ${Number(values[attr]!.toFixed(2))}`)].join('   ·   ');
    });
    const ready = signal(false);
    const writing = signal(false);
    const status = signal('');
    let shift = false;
    let recording: {
      pin: NonNullable<ReturnType<typeof selection>>;
      gesture: Gesture;
      start: number;
      origin: Sample;
      x: number;
      y: number;
      adapter: Adapter;
      lock?: Sample;
      approved: boolean;
    } | null = null;
    const valid = () => recording && selection() === recording.pin && !tsxState().flight && !tsxState().queue.length;
    function reset() {
      recording = null;
      ready.set(false);
      dot.set(null);
    }
    function cancel() {
      if (recording) hand.cancel(recording.adapter.key);
      reset();
    }
    cleanup(() => w.run(cancel));
    function start(e: GestureResponderEvent) {
      cancel();
      const pin = selection();
      if (!pin || !width() || !height() || writing() || tsxState().flight) return;
      const p = inContent(e);
      const origin = pin.at.relative ? { x: 0.5, y: 0.5, ms: 0 } : projectPoint({ x: e.locationX / width(), y: e.locationY / height(), ms: 0 });
      const gesture: Gesture = { revision: pin.panel.revision, element: pin.element, before: pin.at.before, points: [origin] };
      const adapter = toolHeld(
        'tool:' + pin.panel.revision,
        pin.element,
        pin.at,
        (p) => dot.set(p),
        () => {
          if (recording?.gesture === gesture) reset();
        },
        async () => {
          if (!recording?.approved || recording.gesture !== gesture || !valid()) return false;
          const ok = await editTsx({ gesture }, w);
          w.run(() => status.set(ok ? tr('toolpad.saved') : tr('toolpad.stale')));
          return ok;
        },
      );
      recording = { pin, gesture, origin, x: p.pageX, y: p.pageY, adapter, start: e.timestamp, approved: false };
      shift = e.modifiers.shift;
      status.set('');
      hand.hold(adapter, origin);
    }
    function move(e: GestureResponderEvent, end = false) {
      const r = recording;
      if (!r || ready()) return;
      if (!valid() || hand.holding() !== r.adapter.key) return cancel();
      const p = inContent(e);
      const last = r.gesture.points.at(-1)!;
      const ms = Math.min(r.pin.at.maxMs, Math.round(e.timestamp - r.start));
      if (ms > last.ms && (end || ms - last.ms >= 8)) {
        if (shift && !r.lock) r.lock = last;
        if (!shift) r.lock = undefined;
        const point = projectPoint({ ms, x: r.origin.x + (p.pageX - r.x) / width(), y: r.origin.y + (p.pageY - r.y) / height() }, r.lock);
        r.gesture.points.push(point);
        hand.hold(r.adapter, point);
      }
      if (end || ms >= r.pin.at.maxMs) {
        if (r.gesture.points.length < 2) return cancel();
        ready.set(true);
      }
    }
    function apply() {
      const r = recording;
      if (!r || !ready() || !valid() || hand.holding() !== r.adapter.key) return cancel();
      r.approved = true;
      writing.set(true);
      ready.set(false);
      void hand.commit(r.adapter.key).finally(() => w.run(() => writing.set(false)));
    }
    return (
      <View class="flex-1 gap-(--space-3)">
        <Text class="text-foreground text-(length:--type-body-medium) leading-(--type-body-medium-line)">
          {selection()?.element} ·{' '}
          {selection()
            ?.at.axes.map((a) => a.attr)
            .join(' + ')}
        </Text>
        <Text class="text-muted-foreground text-(length:--type-body-small) leading-(--type-body-small-line)">{tr('toolpad.help')}</Text>
        <View
          class="flex-1 overflow-hidden bg-surface-container-high rounded-(--radius-lg)"
          testID="tool-pad"
          style={{ cursor: PRECISE }}
          onLayout={(e) => {
            width.set(e.bounds.size.width);
            height.set(e.bounds.size.height);
          }}
          onMouseMove={(e) => {
            shift = e.modifiers.shift;
          }}
          onStartShouldSetResponder={() => !writing()}
          onResponderGrant={start}
          onResponderMove={(e) => move(e)}
          onResponderRelease={(e) => move(e, true)}
          onTouchCancel={cancel}
          onResponderTerminate={cancel}
        >
          <View class="absolute left-0 right-0 h-px bg-outline opacity-30" style={{ pointerEvents: 'none', top: height() / 2 }} />
          <View class="absolute top-0 bottom-0 w-px bg-outline opacity-30" style={{ pointerEvents: 'none', left: width() / 2 }} />
          <View
            class="absolute bg-primary rounded-(--radius-full) size-(--space-8)"
            style={{ pointerEvents: 'none', left: (dot()?.x ?? 0.5) * width() - 16, top: (dot()?.y ?? 0.5) * height() - 16 }}
          />
        </View>
        <Text
          class="tabular-nums text-foreground text-(length:--type-body-small) leading-(--type-body-small-line)"
          testID={ready() ? 'tool-take' : !dot() && status() === tr('toolpad.saved') ? 'tool-saved' : 'tool-status'}
        >
          {readout() || status()}
        </Text>
        <View class="flex-row gap-(--space-2)">
          <Button label={tr('toolpad.cancel')} onPress={cancel} disabled={!ready()} testID="tool-cancel" />
          <Button label={tr('toolpad.apply')} onPress={apply} disabled={!ready() || writing()} testID="tool-apply" />
        </View>
      </View>
    );
  }
}
