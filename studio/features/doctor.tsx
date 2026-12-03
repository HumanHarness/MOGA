// What MOGA needs beyond its own files (Node.js, Playwright's Chromium, ffmpeg), checked by the `doctor` operation, and
// getting it: Settings › Diagnostics lists each need with the command that meets it and a button that downloads
// Chromium; opened from `moga serve` (the npm package, where nothing came installed), the start screen shows the same
// for what is missing. It calls only operations: `doctor`.
import { signal, Text, View, Clipboard } from 'nsh';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { op, WEB } from '../api';
import { withRef } from '../log';
import { t as tr } from 'nsh/i18n';

export type Check = { id: 'node' | 'chromium' | 'ffmpeg'; ok: boolean; detail: string; need: string; fix?: string; fixable?: boolean };
type Report = { ok: boolean; checks: Check[] };

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
/** The last report, null until the first check answers. */
export const report = signal<Report | null>(null);
const fixing = signal(false);
const problem = signal('');
const copied = signal('');

/** Checks again (fix: and downloads what it can). The web build runs in the page and needs nothing. */
export async function loadDoctor(fix = false) {
  if (WEB) return;
  if (fix) fixing.set(true);
  try {
    report.set(await op<Report>('doctor', fix ? { fix } : {}));
    problem.set('');
  } catch (e) {
    problem.set(withRef(e));
  } finally {
    fixing.set(false);
  }
}

const copy = (cmd: string) =>
  void Clipboard.writeText(cmd)
    .then(() => copied.set(cmd))
    .catch(() => {});

function Row(props: { c: Check }) {
  const c = props.c;
  return (
    <View class="gap-(--space-1)" testID={`doctor-${c.id}`}>
      <View class="min-h-10 flex-row items-center gap-(--space-3)">
        <Icon name={c.ok ? 'circle-check' : 'circle-exclamation-point'} size={18} tone={c.ok ? 'good-strong' : 'destructive'} />
        <View class="flex-1">
          <Text class={`${SMALL} font-medium text-foreground`}>{tr(`doctor.${c.id}`)}</Text>
          <Text class={`${SMALL} truncate text-muted-foreground`}>{c.ok ? c.detail : tr(`doctor.${c.id}_need`)}</Text>
        </View>
        {!c.ok && c.fixable ? (
          <Button
            label={fixing() ? tr('doctor.downloading') : tr('doctor.download')}
            icon="download"
            variant="tonal"
            size="sm"
            disabled={fixing()}
            onPress={() => void loadDoctor(true)}
            testID={`doctor-fix-${c.id}`}
          />
        ) : null}
      </View>
      {!c.ok && c.fix ? (
        <View class="ml-(--space-7) flex-row items-center gap-(--space-2) rounded-(--radius) bg-surface-container-highest px-(--space-3) py-(--space-1)">
          <Text class={`flex-1 ${SMALL} font-mono text-foreground`} testID={`doctor-cmd-${c.id}`}>
            {c.fix}
          </Text>
          <IconButton
            icon={copied() === c.fix ? 'check' : 'copy'}
            label={tr('doctor.copy')}
            size="sm"
            onPress={() => copy(c.fix!)}
            testID={`doctor-copy-${c.id}`}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Settings › Diagnostics: each need, met or with its command. */
export function DoctorChecks() {
  void loadDoctor();
  return (
    <View class="gap-(--space-2)">
      {(report()?.checks ?? []).map((c) => (
        <Row c={c} />
      ))}
      <If when={problem()}>
        <Text class={`${SMALL} text-destructive`}>{problem()}</Text>
      </If>
      <If when={report() && !report()!.ok}>
        <Text class={`${SMALL} text-muted-foreground`}>{tr('doctor.agent_hint')}</Text>
      </If>
    </View>
  );
}

/** The start screen's word when something is missing: each missing need with its command, and Chromium's download. */
export function DoctorNotice() {
  void loadDoctor();
  const missing = () => (report()?.checks ?? []).filter((c) => !c.ok);
  return (
    <If when={missing().length > 0}>
      <View class="gap-(--space-3) rounded-(--radius-xl) bg-surface-container p-(--space-4)" testID="doctor-notice">
        <View class="gap-(--space-1) px-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('doctor.notice')}</Text>
          <Text class={`${SMALL} text-muted-foreground`}>{tr('doctor.agent_hint')}</Text>
        </View>
        {missing().map((c) => (
          <Row c={c} />
        ))}
        <If when={problem()}>
          <Text class={`${SMALL} text-destructive`}>{problem()}</Text>
        </If>
      </View>
    </If>
  );
}
