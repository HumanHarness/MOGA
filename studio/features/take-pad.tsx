// A recording is local to one preview. Moving draws the selected layer and its path. Only Apply writes both axes.
import { Canvas, cleanup, computed, keymap, signal, Text, token, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { bind } from '../scope';
import { info, playhead, playing, stamp, tell } from '../store';
import { Button, IconButton } from '../ui/button';
import { PRECISE } from '../ui/cursors';
import { heldTake } from './held-take';
import { viewOnlyNow } from './read-only';
import { beginTake, sampleTake, stopTake, takeEdit, takeElapsed, takeTarget, type Recording } from './take-recording';
import { tsxState } from './tsx-open';
import { tsxPick } from './tsx-picked';

export function pointerTake() {
  const recording = signal<Recording | null>(null);
  const elapsed = signal(0);
  const busy = signal(false);
  const target = computed(() => (!viewOnlyNow() && !playing() && tsxPick().kind === 'layer' ? takeTarget(tsxState(), tsxPick(), playhead()) : null));
  let timer: ReturnType<typeof setInterval> | undefined;
  let project: string | undefined;
  const active = computed(() => {
    const t = recording()?.target;
    const pick = tsxPick();
    return (
      !!t &&
      !viewOnlyNow() &&
      project === info()?.id &&
      pick.kind === 'layer' &&
      pick.layer === t.layer &&
      tsxState().path === t.path &&
      tsxState().revision === t.revision
    );
  });
  const preview = heldTake(active);
  const endTimer = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  const clear = (next: Recording | null = null) => {
    endTimer();
    preview.cancel();
    recording.set(next);
    elapsed.set(0);
  };
  const reset = (retry = false) => {
    const t = recording()?.target;
    if (busy() || !t) return;
    if (active()) {
      playing.set(false);
      playhead.set(t.at);
    }
    clear(retry && active() ? beginTake(t) : null);
  };
  const begin = () => {
    const t = target();
    if (!t || busy()) return;
    project = info()?.id;
    recording.set(beginTake(t));
  };
  const apply = async () => {
    const r = recording();
    if (busy() || !active() || !r?.stopped) return;
    if (!takeEdit(r, tsxState(), tsxPick())) return tell(tr('take.unavailable'));
    busy.set(true);
    playing.set(false);
    playhead.set(r.target.at);
    const release = bind(() => {
      busy.set(false);
      clear();
    });
    try {
      await preview.apply();
    } finally {
      release();
    }
  };
  const update = (r: Recording, now: number) => {
    if (!active()) return clear();
    const ms = r.stopped ? r.duration : takeElapsed(r, now);
    if (r.stopped) endTimer();
    playing.set(false);
    playhead.set(r.target.at + ms / 1000);
    elapsed.set(ms);
    if (r !== recording()) {
      recording.set(r);
      if (r.points.length) preview.draw(r);
    }
  };
  const tick = (stop = false) => {
    const r = recording();
    if (!r || r.stopped || r.started === null) return;
    const now = performance.now();
    update(stop || takeElapsed(r, now) >= r.target.to - r.target.from ? stopTake(r, now) : r, now);
  };
  const sample = (kind: 'down' | 'move' | 'up', x: number, y: number) => {
    const r = recording();
    if (!r || r.stopped || !active()) return;
    const now = performance.now();
    const next = sampleTake(r, kind, x, y, now);
    update(next, now);
    // Clock ticks advance the preview during pauses. Input keeps its original sub-frame timing.
    if (timer === undefined && !next.stopped && next.started !== null)
      timer = setInterval(
        bind(() => tick()),
        1000 / 30,
      );
  };
  cleanup(() => clear());
  return { recording, elapsed, busy, target, active, sample, begin, reset: () => reset(), retry: () => reset(true), clear, apply, stop: () => tick(true) };
}

type Tool = ReturnType<typeof pointerTake>;

export function TakeButton(props: { tool: Tool }) {
  return (
    <If when={tsxPick().kind === 'layer' && !viewOnlyNow()}>
      <IconButton
        icon="circle-dot"
        label={tr('take.open')}
        hint={props.tool.target() ? tr('take.open') : tr('take.unavailable')}
        disabled={!props.tool.target() || props.tool.busy()}
        onPress={props.tool.begin}
        testID="take-open"
      />
    </If>
  );
}

export function TakePad(props: { tool: Tool; width: number; height: number }) {
  const tool = props.tool;
  const sample = (kind: 'down' | 'move' | 'up', e: GestureResponderEvent) => {
    if (props.width > 0 && props.height > 0) tool.sample(kind, e.locationX / props.width, e.locationY / props.height);
  };
  const close = keymap.bind('escape', () => tool.reset(), { when: 'always', overFocused: true });
  cleanup(() => {
    close();
    tool.clear();
  });
  return (
    <View
      class="absolute inset-0"
      style={{ cursor: PRECISE }}
      accessibilityLabel={tr('take.draw')}
      testID="take-pad"
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => sample('down', e)}
      onResponderMove={(e) => sample('move', e)}
      onResponderRelease={(e) => sample('up', e)}
      onResponderTerminate={tool.reset}
    >
      <Canvas
        class="absolute inset-0"
        style={{ pointerEvents: 'none' }}
        draw={(cx, size) => {
          cx.clearRect(0, 0, size.width, size.height);
          const points = tool.recording()?.points;
          if (!points?.length) return;
          cx.beginPath();
          for (const p of points) {
            const x = p.x * size.width,
              y = p.y * size.height;
            if (p.kind === 'down') cx.moveTo(x, y);
            else cx.lineTo(x, y);
          }
          cx.lineJoin = 'round';
          cx.lineWidth = 4;
          cx.strokeStyle = token('primary-foreground') as string;
          cx.stroke();
          cx.lineWidth = 2;
          cx.strokeStyle = token('primary') as string;
          cx.stroke();
          const last = points.at(-1)!;
          cx.beginPath();
          cx.arc(last.x * size.width, last.y * size.height, 5, 0, Math.PI * 2);
          cx.fillStyle = token('primary') as string;
          cx.fill();
          cx.strokeStyle = token('primary-foreground') as string;
          cx.stroke();
        }}
      />
    </View>
  );
}

export function TakeBar(props: { tool: Tool }) {
  const tool = props.tool;
  const t = () => tool.recording()?.target;
  const review = () => !!tool.recording()?.stopped;
  const armed = () => tool.recording()?.started === null;
  const range = () => {
    const start = t()?.at ?? 0;
    return stamp(start) + ' – ' + stamp(armed() ? (t()?.end ?? start) : start + tool.elapsed() / 1000);
  };
  return (
    <View class="gap-(--space-2) px-(--space-5) py-(--space-3)" testID={review() ? 'take-review' : 'take-record'}>
      <View class="flex-row items-center gap-(--space-3)">
        <Text class="flex-1 truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
          {t()?.layer + ' · X + Y'}
        </Text>
        <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-primary" testID="take-range">
          {range()}
        </Text>
      </View>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Text class="min-w-24 flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {review() ? tr('take.review') : armed() ? tr('take.draw') : tr('take.recording')}
        </Text>
        <Button size="sm" label={tr('common.cancel')} variant="text" disabled={tool.busy()} onPress={tool.reset} testID="take-cancel" />
        <If when={review()} else={<Button size="sm" icon="square" label={tr('take.stop')} disabled={armed()} onPress={tool.stop} testID="take-stop" />}>
          <Button size="sm" label={tr('take.redo')} variant="tonal" disabled={tool.busy()} onPress={tool.retry} testID="take-redo" />
          <Button size="sm" label={tr('take.apply')} disabled={tool.busy() || !tool.elapsed()} onPress={() => void tool.apply()} testID="take-apply" />
        </If>
      </View>
    </View>
  );
}
