// Settings › Diagnostics: what a person needs when something went wrong. The latest errors, each with the reference
// shown beside its message, and one button that packs the log (MOGA's steps and the Studio's own) into a file to attach
// to a report; above them, what MOGA needs on this computer (./doctor). It calls only operations: `logs`, `export_logs` and
// `doctor`.
import { signal, Text, View, type JSX } from 'nsh';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { op, WEB } from '../api';
import { clientLog, withRef, type ClientEntry } from '../log';
import { installed } from './update';
import { reveal } from './export';
import { saveFile } from './save-file';
import { t as tr } from 'nsh/i18n';
import { Segmented } from '../ui/tabs';
import { analytics, loadAnalytics, setAnalytics, setFeedbackText, track } from './consent';
import { DoctorChecks, loadDoctor } from './doctor';
import { ShareOptions } from './feedback-share';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
type Entry = Pick<ClientEntry, 't' | 'ev' | 'ref' | 'msg'> & { src?: string };
type Exported = { path: string; url?: string; content?: string; counts: { entries: number; errors: number } };

const errors = signal<Entry[]>([]);
const problem = signal('');
const busy = signal<string | null>(null);
const saved = signal('');
const feedbackSaved = signal('');

/** MOGA's errors of the last week and the Studio's own, newest first, one per reference. */
async function load() {
  try {
    const r = await op<{ entries: Entry[] }>('logs', { level: 'error', hours: 168, limit: 50 });
    const mine = clientLog().filter((e) => e.lvl === 'error');
    const byRef = new Map<string, Entry>();
    for (const e of [...r.entries, ...mine]) if (e.ref && !byRef.has(e.ref)) byRef.set(e.ref, e);
    errors.set([...byRef.values()].sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, 20));
    problem.set('');
  } catch (e) {
    problem.set(withRef(e));
  }
}

/** Packs the log (all of it, or one error's call or turn) and hands the file over: shown in its folder on the desktop,
 * downloaded on the web (its contents come back with it, so it works with no project open). Says what it saved. */
export async function packLog(ref?: string): Promise<string> {
  const r = await op<Exported>('export_logs', {
    ...(ref ? { ref } : {}),
    entries: clientLog(),
    ...(installed() ? { version: installed()!.version } : {}),
    ...(WEB ? { inline: true } : {}),
  });
  const name = r.path.split(/[\\/]/).pop()!;
  if (WEB) saveFile(name, new Blob([r.content ?? ''], { type: 'application/json' }));
  else await reveal(r.path);
  track('logs_exported', { scope: ref ? 'error' : 'all' });
  return tr('diagnostics.saved', { name, n: r.counts.entries });
}

/** Packs this project's feedback for the MOGA team (`export_feedback`): the project, its feedback with what it was
 * given on, the history, the conversations and the log. Shown in its folder on the desktop, downloaded on the web. */
async function exportFeedback() {
  busy.set('feedback');
  try {
    const r = await op<{ path: string; content?: string; feedback: number }>('export_feedback', {
      entries: clientLog(),
      ...(installed() ? { version: installed()!.version } : {}),
      ...(WEB ? { inline: true } : {}),
    });
    const name = r.path.split(/[\\/]/).pop()!;
    if (WEB) saveFile(name, new Blob([Uint8Array.from(atob(r.content ?? ''), (c) => c.charCodeAt(0))], { type: 'application/zip' }));
    else await reveal(r.path);
    feedbackSaved.set(tr('diagnostics.feedback_saved', { name, n: r.feedback }));
  } catch (e) {
    problem.set(withRef(e));
  } finally {
    busy.set(null);
  }
}

async function exportLog(ref?: string) {
  busy.set(ref ?? 'all');
  try {
    saved.set(await packLog(ref));
  } catch (e) {
    problem.set(withRef(e));
  } finally {
    busy.set(null);
  }
}

const time = (t: string) => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Card(props: { title: string; body: string; action?: JSX.Element; children?: JSX.Element; testID?: string }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-card p-(--space-5)" testID={props.testID}>
      <View class="flex-row items-start gap-(--space-3)">
        <View class="flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
          <Text class={`${SMALL} text-muted-foreground`}>{props.body}</Text>
        </View>
        {props.action}
      </View>
      {props.children}
    </View>
  );
}

export function DiagnosticsPage() {
  void load();
  void loadAnalytics();
  return (
    <>
      {WEB ? null : (
        <Card
          title={tr('doctor.title')}
          body={tr('doctor.body')}
          action={<IconButton icon="refresh-cw" label={tr('diagnostics.refresh')} size="sm" onPress={() => void loadDoctor()} testID="doctor-refresh" />}
          testID="doctor-card"
        >
          <DoctorChecks />
        </Card>
      )}
      {analytics()?.available ? (
        <Card
          title={tr('diagnostics.analytics')}
          body={tr('diagnostics.analytics_body')}
          action={
            <Segmented
              value={analytics()!.enabled ? 'on' : 'off'}
              items={[
                { value: 'on', label: tr('diagnostics.analytics_on') },
                { value: 'off', label: tr('diagnostics.analytics_off') },
              ]}
              onChange={(v) => void setAnalytics(v === 'on').catch((e) => problem.set(withRef(e)))}
              testID="diagnostics-analytics"
            />
          }
          testID="diagnostics-analytics-card"
        >
          <If when={analytics()!.enabled === true}>
            <View class="flex-row items-start gap-(--space-3)" testID="diagnostics-feedback-text">
              <View class="flex-1 gap-(--space-1)">
                <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                  {tr('diagnostics.feedback_text')}
                </Text>
                <Text class={`${SMALL} text-muted-foreground`}>{tr('diagnostics.feedback_text_body')}</Text>
              </View>
              <Segmented
                value={analytics()!.feedbackText ? 'on' : 'off'}
                items={[
                  { value: 'on', label: tr('diagnostics.analytics_on') },
                  { value: 'off', label: tr('diagnostics.analytics_off') },
                ]}
                onChange={(v) => void setFeedbackText(v === 'on').catch((e) => problem.set(withRef(e)))}
                testID="diagnostics-feedback-text-switch"
              />
            </View>
            <If when={analytics()!.feedbackText === true}>
              <ShareOptions
                value={analytics()!.share ?? { session: false, screenshot: false }}
                onChange={(v) => void setFeedbackText(true, v).catch((e) => problem.set(withRef(e)))}
                testID="diagnostics-share"
              />
            </If>
          </If>
        </Card>
      ) : null}
      <Card
        title={tr('diagnostics.export')}
        body={tr('diagnostics.export_body')}
        action={
          <Button
            label={busy() === 'all' ? tr('diagnostics.exporting') : tr('diagnostics.export_button')}
            icon="download"
            variant="tonal"
            size="sm"
            disabled={!!busy()}
            onPress={() => void exportLog()}
            testID="diagnostics-export"
          />
        }
        testID="diagnostics-export-card"
      >
        <If when={saved()}>
          <Text class={`${SMALL} text-muted-foreground`} testID="diagnostics-saved">
            {saved()}
          </Text>
        </If>
      </Card>
      <Card
        title={tr('diagnostics.feedback_export')}
        body={tr('diagnostics.feedback_export_body')}
        action={
          <Button
            label={busy() === 'feedback' ? tr('diagnostics.exporting') : tr('diagnostics.export_button')}
            icon="download"
            variant="tonal"
            size="sm"
            disabled={!!busy()}
            onPress={() => void exportFeedback()}
            testID="diagnostics-feedback-export"
          />
        }
        testID="diagnostics-feedback-export-card"
      >
        <If when={feedbackSaved()}>
          <Text class={`${SMALL} text-muted-foreground`} testID="diagnostics-feedback-saved">
            {feedbackSaved()}
          </Text>
        </If>
      </Card>
      <Card
        title={tr('diagnostics.errors')}
        body={tr('diagnostics.errors_body')}
        action={<IconButton icon="refresh-cw" label={tr('diagnostics.refresh')} size="sm" onPress={() => void load()} testID="diagnostics-refresh" />}
        testID="diagnostics-errors"
      >
        <If when={problem()}>
          <Text class={`${SMALL} text-destructive`}>{problem()}</Text>
        </If>
        <If
          when={errors().length > 0}
          else={
            <View class="flex-row items-center gap-(--space-2)">
              <Icon name="check" size={16} tone="good-strong" />
              <Text class={`${SMALL} text-muted-foreground`}>{tr('diagnostics.no_errors')}</Text>
            </View>
          }
        >
          <View class="gap-(--space-1)">
            {errors().map((e) => (
              <View class="min-h-12 flex-row items-center gap-(--space-3)" testID={`diagnostics-error-${e.ref}`}>
                <Text class={`w-24 ${SMALL} tabular-nums text-muted-foreground`}>{time(e.t)}</Text>
                <Text class={`w-16 ${SMALL} tabular-nums font-medium text-destructive`}>{e.ref}</Text>
                <View class="flex-1">
                  <Text class={`${SMALL} truncate text-foreground`}>{e.msg ?? ''}</Text>
                  <Text class={`${SMALL} truncate text-muted-foreground`}>{[e.ev, e.src].filter(Boolean).join(' · ')}</Text>
                </View>
                <IconButton
                  icon="download"
                  label={tr('diagnostics.export_one', { ref: e.ref ?? '' })}
                  size="sm"
                  disabled={!!busy()}
                  onPress={() => void exportLog(e.ref)}
                  testID={`diagnostics-export-${e.ref}`}
                />
              </View>
            ))}
          </View>
        </If>
      </Card>
    </>
  );
}
