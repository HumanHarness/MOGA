import { computed, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { LinearProgress } from '../ui/progress';
import { Picker } from '../ui/select';
import { mediaState } from './media-state';
import { proxySources } from './proxy-demand';
import { chooseProxy, pickProxy, proxyCounts, proxyError, proxyJobs, proxyPick, proxySettings, runProxy, type ProxyJob } from './proxy';

const formats = { h264: 'H.264', prores: 'ProRes Proxy', dnxhr: 'DNxHR LB' };
const codecs = Object.keys(formats) as (keyof typeof formats)[];
const modes = ['auto', 'original', 'proxy'] as const;
const reasons = ['capacity', 'memory', 'foreground', 'software', 'cpu', 'disk'] as const;
const name = (src: string) => src.split(/[\\/]/).pop() ?? src;
const size = (n: number | 'auto') => (n === 'auto' ? tr('proxy.auto') : n + 'p');

/** The header shows the batch only while there is work or a failure to review. */
export function proxyStatus(compact = false) {
  const { running, failed, done, total } = proxyCounts();
  if (running) return compact ? done + '/' + total : tr('proxy.progress', { done, total });
  return failed ? tr('proxy.failed', { n: failed }) : '';
}

function ProxyWork() {
  const items = computed(() => {
    const all = proxyJobs();
    const pending = all.filter((j) => j.status === 'running');
    const active = [...pending.filter((j) => j.stage !== 'queued'), ...pending.filter((j) => j.stage === 'queued')];
    const sources = new Set([
      ...active.map((j) => j.input.src),
      ...all.filter((j) => j.status === 'failed').map((j) => j.input.src),
      ...proxySources(),
      ...all.map((j) => j.input.src),
    ]);
    return [...sources].map((src) => ({ value: src, title: src, short: name(src) }));
  });
  const src = () => items().find((i) => i.value === proxyPick())?.value ?? items()[0]?.value ?? '';
  const job = computed(() => {
    const matches = proxyJobs().filter((j) => j.input.src === src());
    return matches.find((j) => j.status === 'running') ?? matches.at(-1);
  });
  const running = () => job()?.status === 'running';
  const retry = () => job()?.status === 'failed' || job()?.status === 'cancelled';
  const action = () => (running() ? tr('common.cancel') : retry() ? tr('preview.retry') : tr('proxy.create'));
  const spec = (j: ProxyJob) => {
    if (j.result?.original) return tr('proxy.small');
    const pixels = j.result?.width && j.result.height ? j.result.width + ' × ' + j.result.height : size(j.input.size);
    return formats[j.input.format] + ' · ' + pixels;
  };
  const phase = (j: ProxyJob) => {
    if (j.status === 'cancelled') return tr('imports.cancelled');
    if (j.status !== 'running') return tr(`proxy.job_${j.status}`);
    const stage = tr(`proxy.${j.stage ?? 'queued'}`);
    if (j.stage === 'encoding' && j.total > 0) return stage + ' · ' + j.done + '/' + j.total;
    const reason = reasons.find((r) => r === j.reason);
    return reason ? stage + ' · ' + tr(`proxy.wait.${reason}`) : stage;
  };
  const progress = () => {
    const j = job();
    return j?.stage === 'encoding' && j.total > 0 ? j.done / j.total : null;
  };
  return (
    <If when={src()}>
      <View class="gap-(--space-2)" testID="proxy-work">
        <View class="flex-row items-center gap-(--space-2)">
          <Picker grow items={items()} value={src()} label={tr('proxy.video')} onChange={pickProxy} testID="proxy-video" />
          <Button
            size="sm"
            variant="tonal"
            label={action()}
            accessibilityLabel={action() + ' · ' + name(src())}
            onPress={() => runProxy(src(), running() ? job()?.id : undefined)}
            disabled={!running() && !proxySettings()!.formats[proxySettings()!.format]}
            testID="proxy-action"
          />
        </View>
        <If when={job()}>
          <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID="proxy-job">
            {spec(job()!) + ' · ' + phase(job()!)}
          </Text>
          <If when={running()}>
            <LinearProgress value={progress} testID="proxy-progress" />
          </If>
          <If when={job()?.status === 'failed'}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-bad" testID="proxy-failure">
              {job()?.error}
            </Text>
            <If when={mediaState(src())}>
              <Text class="text-(length:--type-body-small) text-muted-foreground">
                {tr(mediaState(src())?.preview === 'plays' ? 'proxy.available' : 'proxy.unavailable')}
              </Text>
            </If>
          </If>
        </If>
      </View>
    </If>
  );
}

export function ProxyControls() {
  const prefs = () => proxySettings()!;
  const unsupported = () => codecs.filter((c) => !prefs().formats[c]).map((c) => formats[c]);
  return (
    <View class="gap-(--space-2)" testID="proxy-controls">
      <View class="flex-row items-center justify-between gap-(--space-2)">
        <Text class="text-(length:--type-label-large) font-medium text-foreground">{tr('proxy.title')}</Text>
        <Picker
          label={tr('proxy.title')}
          value={prefs().mode}
          onChange={(value) => chooseProxy({ mode: value as (typeof modes)[number] })}
          items={modes.map((value) => ({ value, title: tr(`proxy.${value}`) }))}
          outlined
          testID="proxy-mode"
        />
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Picker
          label={tr('proxy.size')}
          value={String(prefs().size)}
          onChange={(value) => chooseProxy({ size: value === 'auto' ? 'auto' : (Number(value) as 540 | 720 | 1080) })}
          items={(['auto', 540, 720, 1080] as const).map((n) => ({
            value: String(n),
            title: n === 'auto' ? size(n) + ' · ' + size(prefs().effectiveSize) : size(n),
          }))}
          outlined
          grow
          testID="proxy-size"
        />
        <Picker
          label={tr('export.format')}
          value={prefs().format}
          onChange={(value) => chooseProxy({ format: value as keyof typeof formats })}
          items={codecs.map((value) => ({ value, title: formats[value], disabled: !prefs().formats[value] }))}
          outlined
          grow
          testID="proxy-format"
        />
      </View>
      <If when={unsupported().length}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {tr('proxy.unsupported', { formats: unsupported().join(' · ') })}
        </Text>
      </If>
      <If when={!prefs().formats[prefs().format] && prefs().formats.h264}>
        <Button label={tr('proxy.use_h264')} size="sm" variant="tonal" onPress={() => chooseProxy({ format: 'h264' })} testID="proxy-h264" />
      </If>
      <ProxyWork />
      <If when={proxyError()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-bad">{proxyError()}</Text>
      </If>
    </View>
  );
}
