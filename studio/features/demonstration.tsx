// Demonstrations stay in the feedback draft until its ordinary send. Moving a pointer over the preview never records.
import { Canvas, cleanup, Scroll, signal, Text, token, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { Segmented } from '../ui/tabs';
import { spot, type Point } from '../ui/spot';
import { attached, demonstration, draftTarget, type Demonstration } from './feedback';

type Sample = Demonstration['samples'][number];
const unit = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;

// A saved example is read-only. A second attempt on the toolbar can always be discarded without changing the first.
export function Demonstrate(props: { saved?: Demonstration; id?: string }) {
  const open = signal(false);
  const kind = signal<Demonstration['kind']>('path');
  const samples = signal<Sample[]>([]);
  const elapsed = signal<number | null>(null);
  const active = signal(false);
  let target = '',
    width = 1,
    height = 1,
    start = 0,
    timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    elapsed.set(null);
  };
  cleanup(stop);
  const close = () => {
    stop();
    active.set(false);
    open.set(false);
  };
  const reset = (mode: Demonstration['kind']) => {
    stop();
    active.set(false);
    kind.set(mode);
    samples.set([]);
  };
  const ready = () => samples().length >= 2 && !active();
  const show = () => {
    const prior = props.saved ?? demonstration();
    target = props.saved ? '' : draftTarget();
    reset(prior?.kind ?? 'path');
    samples.set(prior?.samples ?? []);
    open.set(true);
    if (props.saved) play();
  };
  const play = () => {
    stop();
    const started = Date.now();
    elapsed.set(0);
    timer = setInterval(() => {
      const t = (Date.now() - started) / 1000;
      if (t > (samples().at(-1)?.t ?? 0) + 0.3) stop();
      else elapsed.set(t);
    }, 16);
  };
  const tap = () => {
    stop();
    const now = Date.now();
    if (!samples().length || now - start > 10000 || samples().length >= 256) {
      start = now;
      samples.set([{ t: 0 }]);
      return;
    }
    const t = (now - start) / 1000;
    if (t > samples().at(-1)!.t) samples.set([...samples(), { t }]);
  };
  const point = (e: Point) => ({ x: unit(e.locationX / width), y: unit(e.locationY / height) });
  const grant = (e: Point) => {
    if (props.saved || kind() !== 'path') return;
    stop();
    active.set(true);
    start = Date.now();
    samples.set([{ t: 0, ...point(e) }]);
  };
  const move = (e: Point) => {
    if (!active()) return;
    const p = point(e),
      t = Math.min(10, (Date.now() - start) / 1000);
    const last = samples().at(-1)!;
    if (t <= last.t || (last.x === p.x && last.y === p.y)) return;
    // Keep an even trace under fast pointer sampling and always retain the first point.
    const trace = samples();
    const kept = trace.length < 256 ? trace : trace.filter((_, i) => i % 2 === 0);
    samples.set([...kept, { t, ...p }]);
  };
  const release = (e: Point) => {
    move(e);
    active.set(false);
    if (!ready()) samples.set([]);
  };
  const save = (value?: Demonstration) => {
    if (target === draftTarget()) attached.set(value ? { value, target } : null);
    close();
  };
  return (
    <View>
      <IconButton
        icon={props.saved ? 'play' : 'spline'}
        size="sm"
        label={tr(props.saved ? 'toolbar.replay_demo' : 'toolbar.demo')}
        selected={!props.saved && !!demonstration()}
        testID={props.saved ? `demo-replay-${props.id}` : 'demo-open'}
        onPress={show}
      />
      <If when={open()}>
        <Dialog
          open={open()}
          onOpenChange={({ open }) => !open && close()}
          accessibilityLabel={tr('toolbar.demo')}
          style={dialogBox(460)}
          class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
          backdropClass="absolute inset-0 bg-scrim/40"
          testID="demo-dialog"
        >
          <View class="flex-row items-center justify-between gap-(--space-2)">
            <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
              {tr(props.saved ? 'toolbar.replay_demo' : 'toolbar.demo')}
            </Text>
            <IconButton icon="x" size="sm" label={tr('common.cancel')} onPress={close} testID="demo-cancel" />
          </View>
          <Scroll class="shrink" contentClass="gap-(--space-3)">
            <If when={!props.saved}>
              <Segmented
                value={kind()}
                items={[
                  { value: 'path', label: tr('toolbar.draw') },
                  { value: 'rhythm', label: tr('toolbar.tap') },
                ]}
                onChange={reset}
                testID="demo-mode"
              />
            </If>
            <View
              class="overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest"
              style={{ height: 188 }}
              ref={spot('demo-pad', undefined, { drag: { grant, move, release } })}
              onLayout={(e) => {
                width = e.bounds.size.width || 1;
                height = e.bounds.size.height || 1;
              }}
              onStartShouldSetResponder={() => !props.saved && kind() === 'path'}
              onResponderGrant={grant}
              onResponderMove={move}
              onResponderRelease={release}
              onResponderTerminate={() => reset('path')}
              testID="demo-pad"
            >
              <Canvas
                class="absolute inset-0"
                style={{ pointerEvents: 'none' }}
                draw={(cx, size) => {
                  const p = samples(),
                    t = elapsed();
                  const w = size.width,
                    h = size.height;
                  cx.clearRect(0, 0, w, h);
                  if (!p.length) return;
                  cx.strokeStyle = token('primary') as string;
                  cx.fillStyle = token('primary') as string;
                  cx.lineWidth = 3;
                  if (kind() === 'path') {
                    cx.beginPath();
                    cx.moveTo(p[0]!.x! * w, p[0]!.y! * h);
                    for (const item of p.slice(1)) cx.lineTo(item.x! * w, item.y! * h);
                    cx.stroke();
                    const end = p.findIndex((a) => a.t > (t ?? Infinity));
                    const a = end > 0 ? p[end - 1]! : p.at(-1)!,
                      b = end > 0 ? p[end]! : a;
                    const f = a === b ? 0 : ((t ?? 0) - a.t) / (b.t - a.t);
                    cx.beginPath();
                    cx.arc((a.x! + (b.x! - a.x!) * f) * w, (a.y! + (b.y! - a.y!) * f) * h, 7, 0, Math.PI * 2);
                    cx.fill();
                  } else {
                    const duration = Math.max(1, p.at(-1)!.t);
                    for (const beat of p) {
                      const x = 14 + (beat.t / duration) * (w - 28);
                      const r = t !== null && t >= beat.t && t - beat.t < 0.16 ? 48 : 20;
                      cx.fillRect(x - 2, h / 2 - r, 4, r * 2);
                    }
                  }
                }}
              />
              <If when={!samples().length}>
                <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }}>
                  <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
                    {tr(kind() === 'path' ? 'toolbar.draw_hint' : 'toolbar.tap_hint')}
                  </Text>
                </View>
              </If>
              <If when={!props.saved && kind() === 'rhythm'}>
                <View class="absolute inset-x-0 bottom-(--space-4) items-center">
                  <Button label={tr('toolbar.tap')} icon="music" variant="tonal" onPress={tap} testID="demo-tap" />
                </View>
              </If>
            </View>
          </Scroll>
          <View class="flex-row items-center gap-(--space-2)">
            <IconButton icon="play" label={tr('preview.play')} disabled={!ready()} onPress={play} testID="demo-play" />
            <If when={!props.saved}>
              <IconButton icon="rotate-ccw-clock" label={tr('toolbar.again')} onPress={() => reset(kind())} testID="demo-again" />
              <View class="flex-1" />
              <If when={!!demonstration()}>
                <Button label={tr('common.remove', { name: tr('toolbar.demo') })} variant="text" onPress={() => save()} testID="demo-remove" />
              </If>
              <Button
                label={tr('toolbar.attach')}
                disabled={!ready() || target !== draftTarget()}
                onPress={() => save({ kind: kind(), samples: samples() })}
                testID="demo-attach"
              />
            </If>
          </View>
        </Dialog>
      </If>
    </View>
  );
}
