// 录制 (Settings › Diagnostics › Performance) as a floating bar over the whole Studio, as a screen recorder's: pressed
// in Settings, it closes Settings and waits, so a person can go back to the project and put the playhead where it
// stutters; 开始录制 then plays from there and records ten seconds (停止 ends it sooner), and the bar says when it is done
// and takes them back to the result. It stays inside the window wherever it is dragged.
import { signal, Text, View, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { floating, Ground, LABEL, PASS, surface } from '../ui/floating';
import { Icon } from '../ui/icon';
import { latest, watch, type Second } from '../perf';
import { playing } from '../store';
import { settingsOpen } from './settings-open';
import { benchPhase, benchProgress, benchResult, benchText, startBench, stopBench } from './bake-bench';

export const RECORD = 10;

/** The seconds of the last recording (null: none yet). */
export const recorded = signal<Second[] | null>(null);
/** Where the bar is: closed, waiting for 开始, recording, or done. */
const phase = signal<'off' | 'ready' | 'recording' | 'done'>('off');
/** The seconds the running recording has left. */
const left = signal(0);

let end: (() => void) | undefined;

/** From the Performance card: the bar shows and Settings closes, so the stretch that stutters can be found first. */
export function armRecording() {
  phase.set('ready');
  settingsOpen.set(false);
}

function start() {
  const stop = watch();
  const from = Date.now();
  playing.set(true);
  phase.set('recording');
  left.set(RECORD);
  const count = setInterval(() => left.set(Math.max(1, left() - 1)), 1000);
  const timer = setTimeout(() => end?.(), RECORD * 1000);
  end = () => {
    end = undefined;
    clearInterval(count);
    clearTimeout(timer);
    const to = Date.now();
    // the probe rolls a second at a time: wait for the last one to land, then keep the seconds that ended inside
    setTimeout(() => {
      stop();
      recorded.set(latest(RECORD + 2).filter((s) => s.at > from && s.at <= to + 1000));
      playing.set(false);
      // closed meanwhile: it stays closed
      if (phase() === 'recording') phase.set('done');
    }, 1100);
  };
}

function close() {
  end?.();
  phase.set('off');
}

function result() {
  phase.set('off');
  settingsOpen.set(true);
}

const WORDS = 'text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container';

export function PerfRecorder() {
  const size = signal({ w: 0, h: 0 });
  // at the top in the middle until moved, clear of the play bar and the selection toolbar at the bottom
  const float = floating({ key: 'moga.perf-bar-at', size, start: (area, s) => ({ x: (area.w - s.w) / 2, b: area.h - s.h - 16 }) });
  const lift = surface(float);
  return (
    <If when={phase() !== 'off'}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={float.onArea}>
        <View
          {...lift.props}
          class="absolute max-w-full rounded-(--radius-full)"
          style={{ ...lift.style(), left: float.place().x, bottom: float.place().b }}
          accessibilityLabel={tr('diagnostics.perf_bar')}
          onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
          ref={(r: ViewRef) => lift.ref(r)}
          testID="perf-bar"
        >
          <View
            class="flex-row items-center gap-(--space-3) rounded-(--radius-full) bg-secondary-container py-(--space-2) pl-(--space-5) pr-(--space-2)"
            style={PASS}
          >
            <Ground lift={lift} round="rounded-(--radius-full)" testID="perf-bar-ground" />
            <View style={LABEL}>
              <Icon
                name={phase() === 'recording' ? 'circle-dot' : phase() === 'done' ? 'check' : 'gauge'}
                size={18}
                tone={phase() === 'recording' ? 'destructive' : 'on-secondary-container'}
              />
            </View>
            <Text class={WORDS} style={LABEL} testID="perf-bar-words">
              {phase() === 'ready'
                ? tr('diagnostics.perf_bar_ready', { s: RECORD })
                : phase() === 'recording'
                  ? tr('diagnostics.perf_recording', { s: left() })
                  : tr('diagnostics.perf_bar_done')}
            </Text>
            <If when={phase() === 'ready'}>
              <Button label={tr('diagnostics.perf_bar_start')} icon="play" size="sm" onPress={start} testID="perf-bar-start" />
            </If>
            <If when={phase() === 'recording'}>
              <Button label={tr('diagnostics.perf_bar_stop')} icon="square" variant="tonal" size="sm" onPress={() => end?.()} testID="perf-bar-stop" />
            </If>
            <If when={phase() === 'done'}>
              <Button
                label={tr('diagnostics.perf_bar_again')}
                icon="refresh-cw"
                variant="text"
                size="sm"
                onPress={() => phase.set('ready')}
                testID="perf-bar-again"
              />
              <Button label={tr('diagnostics.perf_bar_result')} icon="gauge" size="sm" onPress={result} testID="perf-bar-result" />
            </If>
            <IconButton icon="x" label={tr('diagnostics.perf_bar_close')} size="sm" onPress={close} testID="perf-bar-close" />
          </View>
        </View>
      </View>
    </If>
  );
}

/** How wide the bench's result grows under its bar, in points. */
const RESULT_W = 560;

/** 烘焙测试 (bake-bench.ts) from the Performance card: the bar shows and Settings closes, so the composition to measure
 * can be opened first. */
export function armBench() {
  benchPhase.set('ready');
  settingsOpen.set(false);
}

/** The same floating bar for 烘焙测试: what to do, how far the run is, and the way back to its result. */
export function BenchBar() {
  const size = signal({ w: 0, h: 0 });
  const float = floating({ key: 'moga.perf-bar-at', size, start: (area, s) => ({ x: (area.w - s.w) / 2, b: area.h - s.h - 16 }) });
  const lift = surface(float);
  const running = () => benchPhase() === 'bake' || benchPhase() === 'scrub';
  return (
    <If when={benchPhase() !== 'off'}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={float.onArea}>
        <View
          {...lift.props}
          class="absolute max-w-full rounded-(--radius-full)"
          style={{ ...lift.style(), left: float.place().x, bottom: float.place().b }}
          accessibilityLabel={tr('diagnostics.bench')}
          onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
          ref={(r: ViewRef) => lift.ref(r)}
          testID="bench-bar"
        >
          <View
            class="flex-row items-center gap-(--space-3) rounded-(--radius-full) bg-secondary-container py-(--space-2) pl-(--space-5) pr-(--space-2)"
            style={PASS}
          >
            <Ground lift={lift} round="rounded-(--radius-full)" testID="bench-bar-ground" />
            <View style={LABEL}>
              <Icon
                name={running() ? 'circle-dot' : benchPhase() === 'done' ? 'check' : 'gauge'}
                size={18}
                tone={running() ? 'destructive' : 'on-secondary-container'}
              />
            </View>
            <Text class={WORDS} style={LABEL} testID="bench-bar-words">
              {benchPhase() === 'ready'
                ? tr('diagnostics.bench_ready')
                : benchPhase() === 'bake'
                  ? tr('diagnostics.bench_baking', { done: benchProgress().done, of: benchProgress().of })
                  : benchPhase() === 'scrub'
                    ? tr('diagnostics.bench_scrubbing', { s: benchProgress().done })
                    : tr('diagnostics.perf_bar_done')}
            </Text>
            <If when={benchPhase() === 'ready'}>
              <Button label={tr('diagnostics.perf_bar_start')} icon="play" size="sm" onPress={startBench} testID="bench-bar-start" />
            </If>
            <If when={running()}>
              <Button label={tr('diagnostics.perf_bar_stop')} icon="square" variant="tonal" size="sm" onPress={stopBench} testID="bench-bar-stop" />
            </If>
            <If when={benchPhase() === 'done'}>
              <Button
                label={tr('diagnostics.perf_bar_result')}
                icon="gauge"
                size="sm"
                onPress={() => {
                  benchPhase.set('off');
                  settingsOpen.set(true);
                }}
                testID="bench-bar-result"
              />
            </If>
            <IconButton icon="x" label={tr('diagnostics.perf_bar_close')} size="sm" onPress={stopBench} testID="bench-bar-close" />
          </View>
          {/* the result where the run ended, so a screenshot of the device holds it (a script reading a Simulator) */}
          <If when={benchPhase() === 'done' && benchResult()}>
            <View class="mt-(--space-2) rounded-(--radius-lg) bg-secondary-container p-(--space-4)" style={{ ...PASS, maxWidth: RESULT_W }}>
              <Text
                class="text-(length:--type-body-small) leading-(--type-body-small-line) tabular-nums text-on-secondary-container"
                testID="bench-bar-result-text"
              >
                {benchText(benchResult()!)}
              </Text>
            </View>
          </If>
        </View>
      </View>
    </If>
  );
}
