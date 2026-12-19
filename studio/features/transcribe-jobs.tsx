// The files being transcribed, above the library's list: one line each with how far it has got or what it waits for,
// and a way to stop it. One that failed stays with why, to go on with or put away.
import { Scroll, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { LinearProgress } from '../ui/progress';
import { size } from './imports';
import { dismissTranscription, nameOf, retryTranscription, stopTranscription, transcriptions, type TranscribeJob } from './transcribe';

const WAITS = ['capacity', 'memory', 'foreground', 'software', 'cpu', 'disk'] as const;

/** What a job is doing, in words. */
function saying(j: TranscribeJob) {
  // what stopped the download is the network's own words, which say nothing to a person: the next step does
  if (j.status === 'failed') return tr('transcribe.failed', { why: j.stage === 'fetching' ? tr('transcribe.no_model') : (j.error ?? '') });
  if (j.stage === 'fetching') return tr('transcribe.fetching', { done: size(j.done), total: size(j.total) });
  if (j.stage === 'transcribing') return j.done ? `${tr('proxy.transcribing')} · ${j.done}%` : tr('transcribe.listening');
  const why = WAITS.find((r) => r === j.reason);
  return why ? `${tr('proxy.queued')} · ${tr(`proxy.wait.${why}`)}` : tr('proxy.queued');
}
const far = (j: TranscribeJob) => ((j.stage === 'fetching' || j.stage === 'transcribing') && j.done > 0 && j.total > 0 ? j.done / j.total : null);

function Line(props: { j: TranscribeJob }) {
  const j = () => props.j;
  const failed = () => j().status === 'failed';
  return (
    <View class="flex-row items-center gap-(--space-2)" testID={`transcribing-${nameOf(j())}`}>
      <Icon name={failed() ? 'circle-exclamation-point' : 'captions'} size={16} tone={failed() ? 'bad-foreground' : 'primary'} />
      <View class="min-w-0 flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{nameOf(j())}</Text>
        <Text
          class={`tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) ${failed() ? 'text-destructive' : 'text-muted-foreground'}`}
          testID={`transcribe-status-${nameOf(j())}`}
        >
          {saying(j())}
        </Text>
        <If when={!failed() && j().stage !== 'queued' && !!j().stage}>
          <LinearProgress value={() => far(j())} testID={`transcribe-progress-${nameOf(j())}`} />
        </If>
      </View>
      <If when={failed()}>
        <IconButton
          icon="rotate-ccw-clock"
          label={tr('transcribe.retry', { name: nameOf(j()) })}
          size="sm"
          onPress={() => void retryTranscription(j())}
          testID={`transcribe-retry-${nameOf(j())}`}
        />
      </If>
      <IconButton
        icon="x"
        label={tr(failed() ? 'imports.dismiss' : 'imports.stop', { name: nameOf(j()) })}
        size="sm"
        onPress={() => (failed() ? dismissTranscription(j()) : stopTranscription(j()))}
        testID={`transcribe-${failed() ? 'dismiss' : 'stop'}-${nameOf(j())}`}
      />
    </View>
  );
}

export function TranscribeJobs() {
  const going = () => transcriptions().filter((j) => j.status === 'running');
  return (
    <If when={transcriptions().length}>
      <View class="mx-(--space-4) mb-(--space-2) gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3)" testID="transcribe-jobs">
        {/* stopping them all at once, where a batch has more than one left */}
        <If when={going().length > 1}>
          <View class="flex-row items-center gap-(--space-2)">
            <Text class="tabular-nums flex-1 text-(length:--type-label-large) font-medium text-foreground" testID="transcribe-count">
              {tr('transcribe.going', { n: going().length })}
            </Text>
            <IconButton icon="x" label={tr('transcribe.stop_all')} size="sm" onPress={() => going().forEach(stopTranscription)} testID="transcribe-stop-all" />
          </View>
        </If>
        <Scroll style={{ maxHeight: 220 }} contentClass="gap-(--space-2)">
          <Each of={transcriptions()} key={(j: TranscribeJob) => j.id}>
            {(j) => <Line j={j()} />}
          </Each>
        </Scroll>
      </View>
    </If>
  );
}
