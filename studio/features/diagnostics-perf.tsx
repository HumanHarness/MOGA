// Settings › Diagnostics › Performance: what the probe (../perf.ts) saw in the last minute, while something played or
// came in: frames a second and the late ones, long main-thread work, the stage's elements painted exactly as the frame
// before, and the parts of the UI that redrew and updated most. 录制 brings a floating bar (perf-recorder.tsx) to
// find the stretch that stutters, play it and record ten seconds, shown here alone. Read-only: it changes nothing it measures.
import { cleanup, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { latest, sum, type Second } from '../perf';
import { Card } from './diagnostics-card';
import { armBench, armRecording, RECORD, recorded } from './perf-recorder';
import { benchResult, benchText } from './bake-bench';
import { copy } from './copy';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const WINDOW = 60;

function Row(props: { label: string; value: string; testID?: string }) {
  return (
    <View class="flex-row gap-(--space-3)" testID={props.testID}>
      <Text class={`w-40 ${SMALL} text-muted-foreground`}>{props.label}</Text>
      <Text class={`flex-1 ${SMALL} tabular-nums text-foreground`}>{props.value}</Text>
    </View>
  );
}

const top = (list: { name: string; perSecond: number }[]) =>
  list
    .slice(0, 5)
    .map((x) => `${x.name} ${x.perSecond}/s`)
    .join(' · ');

function Summary(props: { seconds: Second[]; testID: string }) {
  const s = () => sum(props.seconds);
  return (
    <View class="gap-(--space-1)" testID={props.testID}>
      <Row
        label={tr('diagnostics.perf_frames')}
        value={
          s().fps === null
            ? tr('diagnostics.perf_not_watched')
            : tr('diagnostics.perf_frames_value', { fps: s().fps!, late: s().late, very: s().veryLate, worst: s().worstMs })
        }
        testID={`${props.testID}-frames`}
      />
      <Row label={tr('diagnostics.perf_long')} value={tr('diagnostics.perf_long_value', { n: s().long, ms: s().longMs })} />
      <If when={s().stillPct !== null}>
        <Row
          label={tr('diagnostics.perf_stage')}
          value={tr('diagnostics.perf_stage_value', {
            n: Math.round(s().painted / Math.max(1, props.seconds.filter((x) => x.stage).length)),
            pct: s().stillPct!,
          })}
          testID={`${props.testID}-stage`}
        />
      </If>
      <If when={s().dom.length > 0}>
        <Row
          label={tr('diagnostics.perf_redraws')}
          value={s()
            .dom.slice(0, 5)
            .map((x) =>
              s().domSame[x.name] ? `${x.name} ${x.perSecond}/s (${tr('diagnostics.perf_same', { n: s().domSame[x.name]! })})` : `${x.name} ${x.perSecond}/s`,
            )
            .join(' · ')}
          testID={`${props.testID}-dom`}
        />
      </If>
      <If when={s().ticks.length > 0}>
        <Row label={tr('diagnostics.perf_updates')} value={top(s().ticks)} />
      </If>
      <If when={s().back.length > 0}>
        <Row
          label={tr('diagnostics.perf_back')}
          value={s()
            .back.map((x) => x.name)
            .join(' · ')}
        />
      </If>
      <If when={s().heapMB !== null}>
        <Row label={tr('diagnostics.perf_memory')} value={`${s().heapMB} MB`} />
      </If>
    </View>
  );
}

export function PerfCard() {
  // the last minute, read again every second while the card is shown
  const now = signal(0);
  const timer = setInterval(() => now.set(now() + 1), 1000);
  cleanup(() => clearInterval(timer));
  const last = () => (now(), latest(WINDOW));
  return (
    <Card
      title={tr('diagnostics.perf')}
      body={tr('diagnostics.perf_body')}
      action={<Button label={tr('diagnostics.perf_record')} icon="circle" variant="tonal" size="sm" onPress={armRecording} testID="diagnostics-perf-record" />}
      testID="diagnostics-perf"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <Text class={`flex-1 ${SMALL} text-muted-foreground`}>{tr('diagnostics.bench_body')}</Text>
        <Button label={tr('diagnostics.bench')} icon="gauge" variant="tonal" size="sm" onPress={armBench} testID="diagnostics-bench" />
      </View>
      <If when={benchResult()}>
        <View class="flex-row items-center gap-(--space-3)">
          <Text class={`flex-1 ${SMALL} font-medium text-foreground`}>{tr('diagnostics.bench_result')}</Text>
          <Button
            label={tr('diagnostics.bench_copy')}
            icon="copy"
            variant="text"
            size="sm"
            onPress={() => void copy(benchText(benchResult()!), tr('diagnostics.bench_result'))}
            testID="diagnostics-bench-copy"
          />
        </View>
        <Text class={`${SMALL} tabular-nums text-foreground`} testID="diagnostics-bench-result">
          {benchText(benchResult()!)}
        </Text>
      </If>
      <If when={recorded()}>
        <Text class={`${SMALL} font-medium text-foreground`}>{tr('diagnostics.perf_recorded', { s: RECORD })}</Text>
        <Summary seconds={recorded()!} testID="diagnostics-perf-recorded" />
      </If>
      <If when={last().length > 0} else={<Text class={`${SMALL} text-muted-foreground`}>{tr('diagnostics.perf_empty')}</Text>}>
        <Text class={`${SMALL} font-medium text-foreground`}>{tr('diagnostics.perf_last', { s: WINDOW })}</Text>
        <Summary seconds={last()} testID="diagnostics-perf-last" />
      </If>
    </Card>
  );
}
