// Auto sync in the Studio (ops/cloud-sync.ts does the syncing, in MOGA): Settings › 账号's switch, the open project's
// last sync there, and a notice in each project window when another computer's save and this one's changes meet.
// Every cloud project is live-synced (ops/live-sync.ts), with no switch; the rail's cloud (cloud-panel.tsx) says where
// the project's room stands, from the status kept here.
import type { Job } from './imports';
import { signal, Storage, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { base, localStatus, rpc } from '../api';
import type { RpcInput, RpcName, RpcResults } from '../../core/operation-rpc.ts';
import type { CloudSyncStatus, LiveState } from '../../core/cloud-rpc.ts';
import { info, launching, tell, tellError } from '../store';
import { here, onScope, scopes, scoped, scopedComputed, type Win } from '../scope';
import { account } from './account';
import { when } from './history';
import { cancelHeld } from './held-stage';

type Status = CloudSyncStatus;
type Live = LiveState;

import { status } from './project-access';
import { errorWords } from './error-words';
import { localLine, lostLines } from './local-copy';
export { syncStatus } from './project-access';
export type { Status as SyncStatus, Live as LiveStatus };
/** The cloud project this window's project is saved to (pj…), once the sync status says (null before, or none). */
export const cloudProject = () => status()?.project ?? null;
const projectBusy = scopedComputed(() => {
  base();
  return signal(false);
});
export const busy = Object.assign(() => projectBusy()(), { set: (value: boolean) => projectBusy().set(value) });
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
/** Each window's ask loop (below), to start again now. */
const asking = new WeakMap<object, () => void>();
/** Asks now (live sync said a media file moved, a first cloud save began): the control bar shows it at once, then
 * follows it as often as its state needs. */
export const cloudStatusNow = () => {
  const again = asking.get(here());
  if (again) again();
  else void load();
};
localStatus.refresh = (at) => {
  for (const w of scopes()) if (!w.closed && base.of(w)() === at) w.run(cloudStatusNow);
};
const latest = new WeakMap<Win, object>();
const load = (w = here()) => {
  const request = {};
  latest.set(w, request);
  // an answer about the project that was in front: kept only if it still is
  const id = w.run(() => info()?.id);
  return rpc('cloud_sync_status', {}, w).then(
    (s) => w.run(() => latest.get(w) === request && info()?.id === id && (status.set(s), heard(w, s))),
    () => {},
  );
};

/** How long a change of this copy's waits on the room before the rail says so (ms). Each edit waits a moment (sent,
 * then answered) and a drag sends one after another, so 待上传 → 待确认 → 已同步 would flicker on every edit. Until
 * then the rail says only its plain name (cloud-panel.tsx word), never 已同步; the status itself (the panel,
 * sync_state, formal/sync/Status.tla) says the waiting at once. A change on its way to the browser's storage (the web
 * version, 未保存到本机) waits a moment on every edit too, and is said the same way (#2856). */
export const WAIT_SAY_MS = 1500;
/** Times how long each window's status has said something waits: from the first status that says so until one says it
 * does not, says it of a later wait (`since`: a window looks about once a second, and two looks in a row can each meet
 * a short wait of its own), or there is none. `said`: whether it has for WAIT_SAY_MS without a break. */
function lasting() {
  const said = scoped(false);
  const timers = new WeakMap<Win, { since?: number; timer: ReturnType<typeof setTimeout> }>();
  const hear = (w: Win, waits: boolean, since?: number) => {
    const now = timers.get(w);
    if (waits && now && now.since === since) return;
    clearTimeout(now?.timer);
    timers.delete(w);
    w.run(() => said.set(false));
    if (waits) timers.set(w, { since, timer: setTimeout(() => !w.closed && w.run(() => said.set(true)), WAIT_SAY_MS) });
  };
  return { said: () => said(), hear };
}
const roomWait = lasting();
const storeWait = lasting();
/** Whether a change has waited on the room (pending, then unconfirmed) long enough for the rail to say so. */
export const waitSaid = roomWait.said;
/** Whether a change has waited on the browser's storage long enough for the rail to say so. */
export const storeWaitSaid = storeWait.said;
function heard(w: Win, s: Status | null) {
  const l = s?.liveSync;
  const room = l && l.state !== 'off' ? l : undefined;
  roomWait.hear(w, !!(room?.pending?.length || room?.unconfirmed?.length), room?.since);
  storeWait.hear(w, s?.local?.state === 'pending', s?.local?.since);
}

/** The room's kept values (sync.md#offline) this device already told of, by cloud project and id, with when: the room keeps them 30 days
 * and says them on every join, and a notice said once is not said again at each launch. Kept on this device only. */
const SEEN_KEY = 'moga.sync.over-seen';
const SEEN_FOR = 30 * 24 * 3600 * 1000;
let overSeen: Record<string, number> = {};
// read once; a notice is judged, and the map written, only after it, so a write never drops what was stored
const seenLoaded = Storage.getItem(SEEN_KEY)
  .then((v) => {
    try {
      overSeen = { ...(v ? (JSON.parse(v) as Record<string, number>) : {}), ...overSeen };
    } catch {}
  })
  .catch(() => {});
const seeOver = (ids: string[]) => {
  const now = Date.now();
  overSeen = Object.fromEntries(Object.entries({ ...overSeen, ...Object.fromEntries(ids.map((id) => [id, now])) }).filter(([, at]) => now - at < SEEN_FOR));
  void Storage.setItem(SEEN_KEY, JSON.stringify(overSeen));
};

/** What the Studio says of undos the room skipped (LiveSyncStatus.undoSkipped): how many, or the one by its file and,
 * in a composition, the element (the last id of its path). */
export function undoSkippedLine(skips: { file: string; at?: string }[]): string {
  const [u] = skips;
  if (skips.length !== 1 || !u) return tr('cloud.live_undo_skipped', { n: skips.length });
  const element = u.at && u.file.endsWith('.tsx') ? u.at.split('/').at(-1) : undefined;
  return element ? tr('cloud.live_undo_skipped_at', { file: u.file, element }) : tr('cloud.live_undo_skipped_file', { file: u.file });
}

/** Asks again what the project's last sync did; a new conflict says so once, with what the person can do. */
onScope((s) => {
  let told = '';
  let dropped = 0;
  /** the skipped undos said in this window, by cloud project, revision and place */
  const undone = new Set<string>();
  let gone = '';
  let over = 0;
  let reader = false;
  /** the cleared projects said in this window, by name */
  const lost = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** the project last asked about, when, and how long until the next ask */
  let asked: { id: string | undefined; at: number; wait: number } | null = null;
  /** looks every SOON; asks MOGA only when the wait is up, or another project is in front (opened in this window, a
   * reload back into one), so the rail never shows one project's state over another for long */
  const look = () => {
    clearTimeout(timer);
    if (s.closed) return;
    const id = s.run(() => info()?.id);
    if (asked && asked.id === id && Date.now() - asked.at < asked.wait) return void (timer = setTimeout(look, SOON));
    if (asked && asked.id !== id) s.run(() => (status.set(null), heard(s, null)));
    ask();
  };
  const ask = () => {
    clearTimeout(timer);
    if (s.closed) return;
    // not on the start screen, nor before it is known whether it shows (null): it asks about the project. Until then
    // it says nothing of the cloud (what it said was another project's)
    if (s.run(() => launching() !== false)) {
      s.run(() => status() && (status.set(null), heard(s, null)));
      asked = null;
      return void (timer = setTimeout(look, SOON));
    }
    asked = { id: s.run(() => info()?.id), at: Date.now(), wait: EVERY };
    void load(s).then(() =>
      s.run(() => {
        const l = status()?.liveSync;
        // sooner while live sync moves a file, up or down, so its percentage moves
        const moving = l && l.state !== 'off' && (l.uploading || Object.keys(l.incoming ?? {}).length || Object.keys(l.fetching ?? {}).length);
        if (asked)
          asked.wait = status()?.local?.state === 'pending' || status()?.syncing || moving || (l && l.state !== 'off' && l.state !== 'live') ? SOON : EVERY;
        clearTimeout(timer);
        timer = setTimeout(look, SOON);
        // this copy became a reader (past the plan's limit, the organization unpaid): a value held now is let go, not
        // written into a project that may not change (docs/decisions/studio.md#held-values)
        // projects the browser cleared (web version), since the last visit or under the open tab: each said once in
        // this window, a later loss too
        for (const line of lostLines(status(), lost)) tell(line, undefined, true);
        for (const p of status()?.local?.lost ?? []) lost.add(p.name);
        const read = !!(l && l.state !== 'off' && l.read);
        if (read && !reader) cancelHeld();
        reader = read;
        // its cloud project deleted (here or on another device): said once; the project stays on this computer
        if (l?.state === 'off' && l.deleted && l.deleted !== gone) {
          gone = l.deleted;
          tell(tr('cloud.live_deleted'));
          // seen: a local project from now on, told once even across restarts (ops/project-link.ts left)
          void rpc('live_sync_seen', {}, s).catch(() => {});
        }
        // edits made away that another copy's deletion left nowhere to go: said once; they stay in the history
        const n = l && l.state !== 'off' ? (l.dropped ?? 0) : 0;
        if (n > dropped) tell(tr('cloud.live_dropped', { n: n - dropped }));
        dropped = n;
        // undos the room skipped since another device had changed those values since: said once each, apart from the
        // edits above (nothing was lost: the values they meant to bring back are versions in the history)
        const skips = (l && l.state !== 'off' ? (l.undoSkipped ?? []) : []).filter((u) => !undone.has(`${status()?.project}|${u.rev}|${u.file}|${u.at}`));
        for (const u of skips) undone.add(`${status()?.project}|${u.rev}|${u.file}|${u.at}`);
        if (skips.length) tell(undoSkippedLine(skips));
        // values overwritten on reconnect, one way or the other: said once, with a way to put them back (what it puts
        // back is what it counts: live_sync_restore with no id); not again on a later launch for values told already
        const o = l && l.state !== 'off' ? l.over : undefined;
        // (a kept value's id is the room's, so it is told apart by its cloud project)
        const ids = o?.ids?.map((id) => `${status()?.project ?? ''}/${id}`);
        if (o && o.n > over)
          void seenLoaded.then(() => {
            if (ids?.every((id) => id in overSeen)) return;
            if (ids) seeOver(ids);
            const by = o.by.join('、') || tr('cloud.live_over_someone');
            // it puts back what it said: the room's values by id when it keeps them all, else (some told and not kept,
            // only in this copy's memory) every value told, as live_sync_restore with no id does
            const restore = o.ids && o.ids.length === o.n ? { ids: o.ids } : {};
            tell(tr(o.mine ? 'cloud.live_overwritten' : 'cloud.live_overwrote', { n: o.n, by }), {
              label: tr(o.mine ? 'cloud.live_over_mine_back' : 'cloud.live_over_theirs_back'),
              run: () => void rpc('live_sync_restore', restore, s),
            });
          });
        over = o?.n ?? 0;
        const last = status()?.auto ? status()?.last : null;
        if (last?.state !== 'conflict' || last.theirs === told) return;
        told = last.theirs ?? last.at;
        tell(tr('cloud.sync_conflict'), { label: tr('cloud.sync_open_theirs'), run: () => void openTheirs() });
      }),
    );
  };
  asking.set(s, ask);
  ask();
});

export function act<N extends RpcName>(name: N, input: RpcInput<N>, done?: (r: RpcResults[N]) => string) {
  return syncAction((w) => rpc(name, input, w), done);
}

/** Runs work for this window's project, with its busy mark; what it says, a failure and the status asked again after
 * stay in the window that started it. */
export async function syncAction<T>(work: (w: Win) => Promise<T>, done?: (r: T) => string) {
  const w = here();
  const pending = projectBusy.of(w)();
  const current = () => !w.closed && projectBusy.of(w)() === pending;
  pending.set(true);
  try {
    const r = await work(w);
    if (done && current()) w.run(() => tell(done(r)));
  } catch (e) {
    if (current()) w.run(() => tellError(errorWords(e), e));
  } finally {
    pending.set(false);
    if (current()) await load(w);
  }
}
/** The cloud's newer save, opened as another project beside this one (both stay as they are). */
export const openTheirs = () =>
  act('cloud_pull', {}, (r) => ('opened' in r && r.opened ? tr('cloud.sync_opened', { name: r.opened.name }) : tr('cloud.sync_current')));
/** This computer's version, saved over the other one (which stays in the cloud's history). */
export const keepMine = () => act('cloud_save', { force: true }, () => tr('cloud.sync_kept'));

/** The files named in a line: the first three, then … when there are more (the line says how many). */
export const named = (files: string[]) => files.slice(0, 3).join(', ') + (files.length > 3 ? ', …' : '');

export function lastLine(s: Status): string {
  const l = s.last;
  // only in this browser tab, not saved to the browser: said before anything about the cloud
  const tab = localLine(s);
  if (tab) return tab;
  if (!s.signedIn) return tr('cloud.sync_signed_out');
  if (s.liveSync.state === 'error')
    return tr('cloud.sync_error', { error: s.liveSync.code ? errorWords({ code: s.liveSync.code, args: {} }) : (s.liveSync.error ?? '') });
  if (s.liveSync.state !== 'off' && s.liveSync.full) return tr('cloud.live_full', { file: s.liveSync.full });
  if (s.liveSync.state !== 'off' && s.liveSync.held?.length) {
    const held = s.liveSync.held;
    const file = held[0];
    const line = tr(s.liveSync.heldWhy?.[file] === 'empty' ? 'cloud.live_held_empty' : 'cloud.live_held_parse', { file });
    // the first one named, with how many there are
    return held.length > 1 ? tr('cloud.live_held_count', { line, n: held.length }) : line;
  }
  // saved here, not in the cloud yet: what offline edits wait for
  if (s.liveSync.state === 'offline') return tr('cloud.local_waiting');
  if (s.liveSync.state !== 'off' && s.liveSync.unconfirmed?.length)
    return tr('cloud.unconfirmed_body', { n: s.liveSync.unconfirmed.length, files: named(s.liveSync.unconfirmed) });
  if (s.liveSync.state !== 'off' && s.liveSync.pending?.length)
    return tr('cloud.pending_body', { n: s.liveSync.pending.length, files: named(s.liveSync.pending) });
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
