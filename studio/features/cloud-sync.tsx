// Auto sync in the Studio (ops/cloud-sync.ts does the syncing, in MOGA): Settings › 账号's switch, the open project's
// last sync, and a notice in each project window when another computer's save and this one's changes meet.
import { signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { op } from '../api';
import { launching, tell } from '../store';
import { here, onScope, scoped } from '../scope';
import { account } from './account';
import { when } from './history';

type Last = { state: 'current' | 'saved' | 'pulled' | 'conflict' | 'error'; at: string; theirs?: string; error?: string };
type Status = { auto: boolean; signedIn: boolean; project: string | null; snapshot: string | null; last: Last | null };

const status = scoped<Status | null>(null);
const busy = signal(false);
const EVERY = 60_000;

const load = (w = here()) =>
  op<Status>('cloud_sync_status', {}, w).then(
    (s) => w.run(() => status.set(s)),
    () => {},
  );

/** Asks again what the project's last sync did; a new conflict says so once, with what the person can do. */
onScope((s) => {
  let told = '';
  const ask = () => {
    if (s.closed) return clearInterval(timer);
    if (s.run(() => launching())) return;
    void load(s).then(() =>
      s.run(() => {
        const last = status()?.auto ? status()?.last : null;
        if (last?.state !== 'conflict' || last.theirs === told) return;
        told = last.theirs ?? last.at;
        tell(tr('cloud.sync_conflict'), { label: tr('cloud.sync_open_theirs'), run: () => void openTheirs() });
      }),
    );
  };
  const timer = setInterval(ask, EVERY);
  ask();
});

async function act(name: string, input: Record<string, unknown>, done?: (r: any) => string) {
  const w = here();
  busy.set(true);
  try {
    const r = await op<any>(name, input);
    w.run(() => done && tell(done(r)));
  } catch (e) {
    w.run(() => tell((e as Error).message));
  } finally {
    w.run(() => busy.set(false));
    await load(w);
  }
}
/** The cloud's newer save, opened as another project beside this one (both stay as they are). */
const openTheirs = () => act('cloud_pull', {}, (r) => (r.opened ? tr('cloud.sync_opened', { name: r.opened.name }) : tr('cloud.sync_current')));
/** This computer's version, saved over the other one (which stays in the cloud's history). */
const keepMine = () => act('cloud_save', { force: true }, () => tr('cloud.sync_kept'));

function lastLine(s: Status): string {
  const l = s.last;
  if (!s.signedIn) return tr('cloud.sync_signed_out');
  if (!l) return s.project ? tr('cloud.sync_never') : tr('cloud.sync_not_yet');
  if (l.state === 'conflict') return tr('cloud.sync_conflict');
  if (l.state === 'error') return tr('cloud.sync_error', { error: l.error ?? '' });
  return tr(l.state === 'pulled' ? 'cloud.sync_pulled' : 'cloud.sync_done', { at: when(l.at) });
}

/** Settings › 账号: the switch, and this project's last sync with what to do about a conflict. */
export function CloudSyncRow(props: { Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element }) {
  void load();
  const s = () => status();
  return (
    <props.Row title={tr('cloud.sync_title')} body={tr('cloud.sync_body')}>
      <View class="gap-(--space-3)" testID="cloud-sync">
        <View class="flex-row items-center gap-(--space-4)">
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('cloud.sync_auto')}</Text>
          <Switch
            checked={!!s()?.auto}
            disabled={!account() || busy()}
            onChange={(auto) => act('set_cloud_sync', { auto }).then(() => (auto ? act('cloud_sync', {}) : undefined))}
            label={tr('cloud.sync_auto')}
            testID="cloud-sync-auto"
          />
        </View>
        {s() && !launching() ? (
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <Text
              class={`flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) ${s()!.last?.state === 'conflict' || s()!.last?.state === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
              testID="cloud-sync-last"
            >
              {lastLine(s()!)}
            </Text>
            {s()!.last?.state === 'conflict' ? (
              <>
                <Button
                  label={tr('cloud.sync_open_theirs')}
                  variant="tonal"
                  size="sm"
                  disabled={busy()}
                  onPress={() => void openTheirs()}
                  testID="cloud-sync-theirs"
                />
                <Button
                  label={tr('cloud.sync_keep_mine')}
                  variant="text"
                  size="sm"
                  disabled={busy()}
                  onPress={() => void keepMine()}
                  testID="cloud-sync-mine"
                />
              </>
            ) : s()!.signedIn ? (
              <Button
                label={tr('cloud.sync_now')}
                icon="cloud-upload"
                variant="text"
                size="sm"
                disabled={busy()}
                onPress={() => void act('cloud_sync', {})}
                testID="cloud-sync-now"
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </props.Row>
  );
}
