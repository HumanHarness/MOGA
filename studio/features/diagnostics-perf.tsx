// Settings › Diagnostics › Performance: what the probe (../perf.ts) saw in the last minute, while something played or
// came in: frames a second and the late ones, long main-thread work, the stage's elements painted exactly as the frame
// before, and the parts of the UI that redrew and updated most. 录 10 秒 watches for ten seconds and shows those alone,
// so a person can play the stretch that stutters and read what ran. Read-only: it changes nothing it measures.
import { cleanup, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { latest, sum, watch, type Second } from '../perf';
import { Card } from './diagnostics-card';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const WINDOW = 60;
const RECORD = 10;

/** The seconds of the last recording (null: none yet), and the seconds the one running has left (0: none running). */
const recorded = signal<Second[] | null>(null);
const recording = signal(0);

function record() {
  const stop = watch();
  const from = Date.now();
  recording.set(RECORD);
  const count = setInterval(() => recording.set(Math.max(1, recording() - 1)), 1000);
  // the probe rolls a second at a time: wait for the last one to land, then keep the seconds that ended inside the window
  setTimeout(
    () => {
      clearInterval(count);
      stop();
      recorded.set(latest(RECORD + 2).filter((s) => s.at > from && s.at <= from + RECORD * 1000 + 1000));
      recording.set(0);
    },
    RECORD * 1000 + 1100,
  );
}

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
      action={
        <Button
          label={recording() ? tr('diagnostics.perf_recording', { s: recording() }) : tr('diagnostics.perf_record')}
          icon="circle"
          variant="tonal"
          size="sm"
          disabled={recording() > 0}
          onPress={record}
          testID="diagnostics-perf-record"
        />
      }
      testID="diagnostics-perf"
    >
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
