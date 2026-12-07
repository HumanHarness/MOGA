// Auto sync in the Studio (ops/cloud-sync.ts does the syncing, in MOGA): Settings › 账号's switch, the open project's
// last sync there and in the control bar (a turning ring while one runs), and a notice in each project window when
// another computer's save and this one's changes meet. Live sync (ops/live-sync.ts) has its two switches beside it, this
// project and every project, and the control bar says where the project's room stands once it is on.
import type { Job } from './imports';
import { signal, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { CircularProgress } from '../ui/progress';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { op } from '../api';
import { launching, tell, tellError } from '../store';
import { here, onScope, scoped } from '../scope';
import { account } from './account';
import { when } from './history';

type Last = { state: 'current' | 'saved' | 'pulled' | 'conflict' | 'error'; at: string; theirs?: string; error?: string };
type Live =
  | { state: 'off' }
  | {
      state: 'connecting' | 'live' | 'offline' | 'error';
      room: string;
      rev: number;
      joining?: true;
      dropped?: number;
      uploading?: { file: string; done: number; total: number };
      incoming?: Record<string, { done: number; total: number; name?: string }>;
      fetching?: Record<string, { done: number; total: number }>;
      full?: string;
      error?: string;
    };
type Status = {
  auto: boolean;
  live: boolean;
  liveSync: Live;
  signedIn: boolean;
  project: string | null;
  snapshot: string | null;
  last: Last | null;
  syncing?: boolean;
};

const status = scoped<Status | null>(null);
/** The cloud project this window's project is saved to (pj…), once the sync status says (null before, or none). */
export const cloudProject = () => status()?.project ?? null;
const busy = signal(false);
/** How often a window asks again: often enough that the control bar shows a sync the loop in serve began, sooner
 * while one runs. */
const EVERY = 15_000;
const SOON = 2_000;

/** Another device's media files on their way here (live sync), as the library's placeholders: named and sized at
 * once, with the device uploading it, then how far this copy has fetched it. They go once the file is in. */
export function liveComing(): Job[] {
  const l = status()?.liveSync;
  if (!l || l.state === 'off') return [];
  const job = (path: string, done: number, total: number, state: Job['state'], from?: string): Job => ({
    id: `live:${path}`,
    name: path.split('/').pop() ?? path,
    via: 'live',
    bytes: total,
    done,
    state,
    path,
    ...(from ? { from } : {}),
  });
  return [
    ...Object.entries(l.incoming ?? {})
      .filter(([p]) => !l.fetching?.[p])
      .map(([p, x]) => job(p, x.done, x.total, 'sending', x.name)),
    ...Object.entries(l.fetching ?? {}).map(([p, x]) => job(p, x.done, x.total, 'downloading')),
  ];
}
/** Asks now (live sync said a media file moved): the control bar shows it at once, then follows it. */
export const cloudStatusNow = () => void load();
const load = (w = here()) =>
  op<Status>('cloud_sync_status', {}, w).then(
    (s) => w.run(() => status.set(s)),
    () => {},
  );

/** Asks again what the project's last sync did; a new conflict says so once, with what the person can do. */
onScope((s) => {
  let told = '';
  let dropped = 0;
  const ask = () => {
    if (s.closed) return;
    // not on the start screen, nor before it is known whether it shows (null): it asks about the project
    if (s.run(() => launching() !== false)) return void setTimeout(ask, EVERY);
    void load(s).then(() =>
      s.run(() => {
        const l = status()?.liveSync;
        // sooner while live sync moves a file, up or down, so its percentage moves
        const moving = l && l.state !== 'off' && (l.uploading || Object.keys(l.incoming ?? {}).length || Object.keys(l.fetching ?? {}).length);
        setTimeout(ask, status()?.syncing || moving || (l && l.state !== 'off' && l.state !== 'live') ? SOON : EVERY);
        // edits made away that another copy's deletion left nowhere to go: said once; they stay in the history
        const n = l && l.state !== 'off' ? (l.dropped ?? 0) : 0;
        if (n > dropped) tell(tr('cloud.live_dropped', { n: n - dropped }));
        dropped = n;
        const last = status()?.auto ? status()?.last : null;
        if (last?.state !== 'conflict' || last.theirs === told) return;
        told = last.theirs ?? last.at;
        tell(tr('cloud.sync_conflict'), { label: tr('cloud.sync_open_theirs'), run: () => void openTheirs() });
      }),
    );
  };
  ask();
});

async function act(name: string, input: Record<string, unknown>, done?: (r: any) => string) {
  const w = here();
  busy.set(true);
  try {
    const r = await op<any>(name, input);
    w.run(() => done && tell(done(r)));
  } catch (e) {
    w.run(() => tellError((e as Error).message, e));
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
  if (s.liveSync.state === 'error') return tr('cloud.sync_error', { error: s.liveSync.error ?? '' });
  if (s.liveSync.state !== 'off' && s.liveSync.full) return tr('cloud.live_full', { file: s.liveSync.full });
  if (s.liveSync.state !== 'off') return tr('cloud.live_on');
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
        <View class="flex-row items-center gap-(--space-4)">
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('cloud.live_all')}</Text>
          <Switch
            checked={!!s()?.live}
            disabled={!account() || busy()}
            onChange={(live) => act('set_cloud_sync', { live })}
            label={tr('cloud.live_all')}
            testID="cloud-live-all"
          />
        </View>
        {s() && !launching() ? (
          <View class="flex-row items-center gap-(--space-4)">
            <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('cloud.live_project')}</Text>
            <Switch
              checked={s()!.liveSync.state !== 'off'}
              disabled={!account() || busy()}
              onChange={(on) => act('live_sync', { on })}
              label={tr('cloud.live_project')}
              testID="cloud-live-project"
            />
          </View>
        ) : null}
        {s() && !launching() && s()!.liveSync.state === 'off' ? (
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

/** What the control bar says of this project's sync, and its icon. */
function short(s: Status, syncing: boolean): { label: string; icon: IconName; bad?: boolean } {
  const live = s.liveSync;
  if (live.state !== 'off') {
    if (live.state === 'error') return { label: tr('cloud.status_error'), icon: 'cloud-off', bad: true };
    if (live.state === 'offline') return { label: tr('cloud.status_offline'), icon: 'cloud-off' };
    if (live.full) return { label: tr('cloud.status_full'), icon: 'cloud-alert', bad: true };
    const up = live.uploading;
    if (up) return { label: tr('cloud.status_uploading', { pct: Math.floor((100 * up.done) / Math.max(1, up.total)) }), icon: 'cloud-upload' };
    // another device's file on its way up, then here: one percentage
    const coming = [...Object.values(live.incoming ?? {}), ...Object.values(live.fetching ?? {})];
    if (coming.length) {
      const done = coming.reduce((n, c) => n + c.done, 0);
      const total = coming.reduce((n, c) => n + c.total, 0);
      return { label: tr('cloud.status_incoming', { pct: Math.floor((100 * done) / Math.max(1, total)) }), icon: 'cloud' };
    }
    if (live.state === 'connecting' || live.joining) return { label: tr('cloud.status_syncing'), icon: 'cloud' };
    return { label: tr('cloud.status_live'), icon: 'cloud-check' };
  }
  if (syncing) return { label: tr('cloud.status_syncing'), icon: 'cloud' };
  const l = s.last;
  if (!l) return { label: s.project ? tr('cloud.status_sync') : tr('cloud.status_save'), icon: 'cloud-upload' };
  if (l.state === 'error') return { label: tr('cloud.status_error'), icon: 'cloud-off', bad: true };
  return { label: tr('cloud.status_synced'), icon: 'cloud-check' };
}

/** The control bar's cloud, signed in only: this project's last sync in a word (its time on hover), a turning ring
 * while a sync runs, and a press that syncs now (the first one makes its cloud save). A conflict is a menu of the two
 * ways out. */
export function CloudStatus() {
  const s = () => status();
  const syncing = () => {
    const l = s()?.liveSync;
    return busy() || !!s()?.syncing || l?.state === 'connecting' || (l?.state === 'live' && !!l.joining);
  };
  const now = () => short(s()!, syncing());
  return (
    <If when={s()?.signedIn && !launching()}>
      {s()!.last?.state === 'conflict' && !syncing() ? (
        <Picker
          lead="cloud-alert"
          label={tr('cloud.sync_conflict')}
          placeholder={tr('cloud.status_conflict')}
          value={null}
          align="end"
          items={[
            { value: 'theirs', title: tr('cloud.sync_open_theirs'), icon: 'folder-input' },
            { value: 'mine', title: tr('cloud.sync_keep_mine'), icon: 'cloud-upload' },
          ]}
          onChange={(v) => void (v === 'theirs' ? openTheirs() : keepMine())}
          testID="cloud-status"
        />
      ) : (
        <Press
          onPress={() => void act('cloud_sync', {})}
          disabled={syncing()}
          accessibilityLabel={`${now().label}. ${lastLine(s()!)}`}
          testID="cloud-status"
          class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) hover:bg-accent active:bg-muted"
          tooltip={<Hint>{syncing() ? now().label : `${lastLine(s()!)} ${tr('cloud.status_press')}`}</Hint>}
        >
          {syncing() ? (
            <CircularProgress size={16} testID="cloud-syncing" />
          ) : (
            <Icon name={now().icon} size={16} tone={now().bad ? 'destructive' : 'muted-foreground'} />
          )}
          <Text
            class={`text-(length:--type-body-small) leading-(--type-body-small-line) font-medium ${now().bad ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {now().label}
          </Text>
        </Press>
      )}
    </If>
  );
}
