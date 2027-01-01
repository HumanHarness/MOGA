// The rail's cloud, above Search (rail.tsx): this project's cloud sync in a word and an icon (a ring of how far while a
// file moves up or down), and under it a panel that manages it (docs/decisions/sync.md). A project is not in the cloud
// until the person puts it there (sync.md#live: a project never saved to the cloud stays on this computer); from then
// on it is live-synced both ways, and the panel shows what is moving, which media are only on one device and why (a
// full cloud space, kept off the cloud), the space it takes, and deletes the cloud project with what it keeps there.
// The words and the status come from cloud-sync.tsx, which asks cloud_sync_status; media_state says which files wait.
import { colorScheme, computed, signal, Text, View } from 'nsh';
import { Button as Press, Popover, Tooltip } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { CircularProgress, LinearProgress } from '../ui/progress';
import { askFirst } from '../ui/ask';
import type { MediaState, PendingMedia } from '../../core/library.ts';
import { base, rpc } from '../api';
import { info, launching, openTab, showLauncher, tellError, uiLocale } from '../store';
import { bind, here, scoped, scopedComputed } from '../scope';
import { requireSignIn } from './account';
import { bring } from './media-state';
import { size } from './imports';
import { myOrgs } from './org-data';
import { spot } from '../ui/spot';
import { railInward } from './rail-side';
import { localLine, localWord } from './local-copy';
import {
  busy,
  cloudStatusNow,
  keepMine,
  lastLine,
  named,
  openTheirs,
  storeWaitSaid,
  syncAction,
  syncStatus,
  waitSaid,
  type LiveStatus,
  type SyncStatus,
} from './cloud-sync';
import { movedNow, readReason, toPlan } from './read-only';
import { errorWords } from './error-words';
import { carrying } from '../ui/carrying';

/** A media file live sync has not got everywhere yet, as media_state says (only: on one device alone, and why). */
type Waiting = Pick<MediaState, 'path' | 'size' | 'error' | 'only'> & (Pick<MediaState, 'phase' | 'kind'> | { phase: 'ready' });
/** The cloud project's size and the space it is kept in (own, or an organization's); max: how many cloud projects the
 * person's own space may keep (Free: 3, hub/plans.ts projectsOf), counted: how many it keeps. */
type Space = { size: number | null; used: number; quota: number | null; org?: string; max?: number | null; counted?: number };

const open = scoped(false);
const media = scopedComputed(() => {
  base();
  return { rows: signal<Waiting[]>([]), request: 0, applied: 0 };
});
const waiting = () => media().rows();
const space = scoped<Space | null>(null);

const on = (l: LiveStatus | undefined): l is Exclude<LiveStatus, { state: 'off' }> => !!l && l.state !== 'off';

/** Every byte moving now, up or down, as one fraction; null when nothing moves. */
function moving(s: SyncStatus | null): number | null {
  const l = s?.liveSync;
  if (!on(l)) return null;
  const all = [...(l.uploading ? [l.uploading] : []), ...Object.values(l.incoming ?? {}), ...Object.values(l.fetching ?? {})];
  if (!all.length) return null;
  const total = all.reduce((n, x) => n + x.total, 0);
  return total ? all.reduce((n, x) => n + x.done, 0) / total : 0;
}

/** The rail's word read as one line (it may break in two to fit the rail): Chinese, Japanese and Korean join without
 * a space, other languages with one. */
const spoken = (label: string) => label.replace('\n', /^(zh|ja|ko)\b/.test(uiLocale()) ? '' : ' ');
/** The word under the rail's cloud: short, as the other switches' names are. */
/** A word for the rail; wait: a change of this copy's the room does not have yet (待确认, 待上传), said only once it lasts;
 * synced: 已同步, never said while a change waits (railWord). */
type Word = { label: string; icon: IconName; bad?: boolean; warn?: boolean; wait?: true; synced?: true };
function cloudWord(s: SyncStatus | null): Word {
  if (!s || !s.signedIn) return { label: tr('cloud.rail_cloud'), icon: 'cloud' };
  const l = s.liveSync;
  if (s.last?.state === 'conflict' && !on(l)) return { label: tr('cloud.rail_conflict'), icon: 'cloud-alert', bad: true };
  if (!on(l)) {
    if (busy() || s.syncing) return { label: tr('cloud.rail_syncing'), icon: 'cloud-upload' };
    return { label: tr('cloud.rail_off'), icon: 'cloud-off' };
  }
  if (l.state === 'error') return { label: tr('cloud.rail_error'), icon: 'cloud-alert', bad: true };
  // this device only views now (read-only.tsx): said here too, with the way to edit in the panel
  if (l.read) return { label: tr('cloud.rail_read'), icon: 'eye', warn: true };
  if (l.state === 'offline') return { label: tr('cloud.rail_offline'), icon: 'cloud-off' };
  if (l.uploading) return { label: tr('cloud.rail_up'), icon: 'cloud-upload' };
  if (Object.keys(l.incoming ?? {}).length || Object.keys(l.fetching ?? {}).length) return { label: tr('cloud.rail_down'), icon: 'cloud-download' };
  if (l.state === 'connecting' || l.joining) return { label: tr('cloud.rail_syncing'), icon: 'cloud' };
  if (l.full || waiting().some((w) => w.only?.why === 'over-quota')) return { label: tr('cloud.rail_full'), icon: 'cloud-alert', warn: true };
  // a file on this copy that is not whole is not sent: the rail says so, its tooltip which and why (lastLine)
  if (l.held?.length) return { label: tr('cloud.rail_held'), icon: 'cloud-alert', warn: true };
  // media of an end-to-end encrypted project waits for this device to hold its key: it goes only once unlocked, so it
  // is said before what goes by itself (ops/sync-state.ts locked)
  if (l.locked?.length) return { label: tr('cloud.rail_locked'), icon: 'lock', warn: true };
  // synced only once the room has every change made here (#2051, formal/sync/Status.tla): one sent and not answered
  // yet, or one saved here and not sent yet, says so
  if (l.unconfirmed?.length) return { label: tr('cloud.rail_unconfirmed'), icon: 'cloud', wait: true };
  if (l.pending?.length) return { label: tr('cloud.rail_pending'), icon: 'cloud-upload', wait: true };
  if (l.fenced?.some((entry) => entry.review?.length)) return { label: tr('cloud.review'), icon: 'cloud-alert', warn: true };
  return { label: tr('cloud.rail_live'), icon: 'cloud-check', synced: true };
}

/** The rail's word. A change only in this browser tab comes first, signed in or not: closing the tab loses it. What
 * every edit does for a moment, on its way to the browser's storage or to the room, is held back until it lasted
 * (cloud-sync.tsx WAIT_SAY_MS): the plain name meanwhile, never 已同步. */
function railWord(s: SyncStatus | null): Word {
  const tab = localWord(s);
  if (tab && (tab.bad || storeWaitSaid())) return tab;
  const x = cloudWord(s);
  return (x.wait && !waitSaid()) || (x.synced && tab) ? { label: tr('cloud.rail_cloud'), icon: 'cloud' } : x;
}

/** What the panel asks while it is open: the files still to come or kept on one device, and the space. */
function loadMore(w = here()) {
  const list = media.of(w)();
  const request = ++list.request;
  void rpc('media_state', {}, w).then(
    (all) => {
      if (request <= list.applied) return;
      list.applied = request;
      list.rows.set(all.filter((x) => x.phase !== 'ready'));
    },
    () => {},
  );
  const id = w.run(() => syncStatus()?.project);
  if (!w.run(() => syncStatus()?.signedIn)) return;
  void rpc('cloud_projects', { space: 'all' }, w).then(
    (r) =>
      w.run(() => {
        const p = id ? r.projects.find((x) => x.id === id) : undefined;
        const org = p?.space ? myOrgs()?.find((g) => g.id === p.space) : undefined;
        space.set(
          org
            ? { size: p!.latestSize, used: org.used, quota: org.quota, org: org.name }
            : { size: p?.latestSize ?? null, used: r.used, quota: r.quota, max: r.max_projects ?? null, counted: r.counted },
        );
      }),
    () => {},
  );
}

/** The rail's cloud: above Search, its word and icon say where this project's sync stands; pressed, the panel. */
export function RailCloud() {
  const s = () => syncStatus();
  const now = () => railWord(s());
  const pct = () => moving(s());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const w = here();
  // while the panel is open it follows what moves, every two seconds
  const follow = () => {
    if (w.closed || !open.of(w)()) return;
    w.run(cloudStatusNow);
    loadMore(w);
    timer = setTimeout(follow, 2000);
  };
  const toggle = (o: boolean) => {
    open.set(o);
    clearTimeout(timer);
    if (o) follow();
  };
  return (
    <If when={!launching()}>
      <Popover
        open={open()}
        onOpenChange={({ open: o }) => toggle(o)}
        placement={railInward()}
        align="end"
        offset={8}
        margin={8}
        popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
        trigger={
          <Press
            ref={spot('rail-cloud', () => () => toggle(true))}
            // the popover toggles itself on a press of its trigger (onOpenChange)
            selected={open()}
            accessibilityLabel={s() ? `${tr('cloud.panel_title')} · ${spoken(now().label)}` : tr('cloud.panel_title')}
            tooltip={
              open() ? undefined : (
                <Tooltip
                  placement={railInward()}
                  delay={600}
                  disabled={carrying()}
                  class="max-w-md rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)"
                >
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">
                    {s() ? lastLine(s()!) : tr('cloud.panel_title')}
                  </Text>
                </Tooltip>
              )
            }
            class="group items-center gap-(--space-1) py-(--space-2)"
            testID="rail-cloud"
          >
            <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
              {/* a file moving up or down: the icon is a ring of how far (If, so the ring glides from step to step) */}
              <If
                when={pct() !== null}
                else={<Icon name={now().icon} size={20} tone={now().bad ? 'destructive' : open() ? 'on-secondary-container' : 'muted-foreground'} />}
              >
                <CircularProgress
                  size={22}
                  value={() => pct()}
                  track={() => (open() && colorScheme() !== 'dark' ? 'surface-container-lowest' : 'secondary-container')}
                  testID="rail-cloud-progress"
                />
              </If>
              <If when={now().bad || now().warn}>
                <View class="absolute right-(--space-3) top-(--space-1) h-2 w-2 rounded-(--radius-full) bg-destructive" testID="rail-cloud-alert" />
              </If>
            </View>
            {/* a longer word (有文件暂不同步, Some files paused) wraps centred within the rail rather than past it */}
            <Text
              class={`max-w-16 text-center text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${now().bad ? 'text-destructive' : 'text-muted-foreground group-selected:text-foreground'}`}
              testID="rail-cloud-word"
            >
              {now().label}
            </Text>
          </Press>
        }
      >
        <CloudPanel />
      </Popover>
    </If>
  );
}

/** One line of the panel: an icon in its tonal circle, a title, and what follows from it. */
function Head(props: { icon: IconName; title: string; body?: string; tone?: 'bad' | 'good' | 'plain' }) {
  const bg = props.tone === 'bad' ? 'bg-bad' : props.tone === 'good' ? 'bg-primary-container' : 'bg-surface-container-highest';
  const fg = props.tone === 'bad' ? 'bad-foreground' : props.tone === 'good' ? 'on-primary-container' : 'muted-foreground';
  return (
    <View class="flex-row items-start gap-(--space-3)">
      <View class={`h-10 w-10 items-center justify-center rounded-(--radius-full) ${bg}`}>
        <Icon name={props.icon} size={20} tone={fg} />
      </View>
      <View class="min-w-0 flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground" testID="cloud-panel-state">
          {props.title}
        </Text>
        {props.body ? (
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="cloud-panel-body">
            {props.body}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const Section = (props: { title: string; children: any }) => (
  <View class="gap-(--space-2)">
    <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.title}</Text>
    {props.children}
  </View>
);

/** A file on its way, by its key (up, in:<path> or down:<path>): its name, the device or direction, and a bar. It reads
 * its numbers from the status as it changes, so the bar glides on rather than starting again at each poll. */
type Move = { icon: IconName; name: string; line: string; done: number; total: number };
function moveOf(l: LiveStatus | undefined, key: string): Move | null {
  if (!on(l)) return null;
  const name = (p: string) => p.split('/').pop() ?? p;
  if (key === 'up')
    return l.uploading
      ? { icon: 'cloud-upload', name: name(l.uploading.file), line: tr('cloud.moving_up'), done: l.uploading.done, total: l.uploading.total }
      : null;
  const p = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('in:')) {
    const x = l.incoming?.[p];
    return x
      ? {
          icon: 'cloud-upload',
          name: name(p),
          line: x.name ? tr('cloud.moving_from', { device: x.name }) : tr('cloud.moving_other'),
          done: x.done,
          total: x.total,
        }
      : null;
  }
  const x = l.fetching?.[p];
  return x ? { icon: 'cloud-download', name: name(p), line: tr('cloud.moving_down'), done: x.done, total: x.total } : null;
}
function Moving(props: { at: string }) {
  const m = () => moveOf(syncStatus()?.liveSync, props.at);
  return (
    <If when={m()}>
      <View class="gap-(--space-1)" testID={`cloud-moving-${props.at.split(':')[0]}`}>
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name={m()!.icon} size={16} tone="muted-foreground" />
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{m()!.name}</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) tabular-nums text-muted-foreground">
            {`${size(m()!.done)} / ${size(m()!.total)}`}
          </Text>
        </View>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{m()!.line}</Text>
        <LinearProgress value={() => (m() ? m()!.done / Math.max(1, m()!.total) : null)} />
      </View>
    </If>
  );
}

/** Why a file is only on one device, as a person reads it. */
function onlyLine(w: Waiting, full?: string): string {
  const o = w.only;
  if (!o) return full === w.path ? tr('cloud.only_here_full') : w.phase === 'failed' ? tr('cloud.file_failed') : tr('cloud.file_coming');
  if (o.why === 'kept') return tr('cloud.only_kept', { device: o.from });
  if (o.why === 'paused') return tr('cloud.only_paused', { device: o.from });
  if (o.why === 'locked') return tr('cloud.only_locked', { device: o.from });
  return o.need ? tr('cloud.only_full_need', { device: o.from, need: size(o.need) }) : tr('cloud.only_full', { device: o.from });
}

/** The files that are not everywhere yet: on one device alone (and why), or not come; each opens in a tab, and one that
 * failed to come is tried again. */
function NotEverywhere() {
  const retry = bind((file: PendingMedia) =>
    syncAction(async () => {
      const error = await bring([file], true);
      if (error) throw error;
    }),
  );
  const props = {
    get live() {
      return syncStatus()?.liveSync as Exclude<LiveStatus, { state: 'off' }>;
    },
  };
  const moving = () => new Set([...Object.keys(props.live.incoming ?? {}), ...Object.keys(props.live.fetching ?? {})]);
  const rows = (): Waiting[] => {
    const list = waiting().filter((w) => !moving().has(w.path) && (w.phase === 'elsewhere' || w.phase === 'failed' || w.phase === 'missing' || w.only));
    // the file this copy could not send for a full space, before media_state names the device (sync.md#media-quota)
    const full = props.live.full;
    if (full && !list.some((w) => w.path === full)) list.unshift({ path: full, phase: 'ready', size: 0 });
    return list;
  };
  return (
    <If when={rows().length}>
      <Section title={tr('cloud.not_everywhere', { n: rows().length })}>
        <View class="gap-(--space-1)" testID="cloud-not-everywhere">
          {rows().map((w) => (
            <Press
              onPress={() => {
                open.set(false);
                openTab({ kind: 'media', name: w.path });
              }}
              class="flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-2) py-(--space-2) hover:bg-accent"
              testID={`cloud-file-${w.path.split('/').pop()}`}
            >
              <Icon
                name={w.only?.why === 'over-quota' || props.live.full === w.path ? 'cloud-alert' : w.phase === 'failed' ? 'cloud-off' : 'cloud-upload'}
                size={16}
                tone={w.phase === 'failed' ? 'destructive' : 'muted-foreground'}
              />
              <View class="min-w-0 flex-1">
                <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">
                  {w.path.split('/').pop() ?? w.path}
                </Text>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{onlyLine(w, props.live.full)}</Text>
              </View>
              {w.phase === 'failed' ? (
                <Button label={tr('cloud.file_retry')} variant="text" size="sm" disabled={busy()} onPress={() => void retry(w)} testID="cloud-file-retry" />
              ) : null}
            </Press>
          ))}
        </View>
      </Section>
    </If>
  );
}

/** How much of the space the project and everything else take. */
function SpaceUse() {
  const sp = () => space();
  return (
    <If when={sp()}>
      <Section title={sp()!.org ? tr('cloud.space_org', { org: sp()!.org! }) : tr('cloud.space_own')}>
        <View class="gap-(--space-1)" testID="cloud-space">
          <LinearProgress value={() => (sp()!.quota ? Math.min(1, sp()!.used / sp()!.quota!) : 0)} />
          <View class="flex-row items-center">
            <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {sp()!.quota ? tr('cloud.space_used', { used: size(sp()!.used), quota: size(sp()!.quota!) }) : size(sp()!.used)}
            </Text>
            {!sp()!.org && sp()!.max != null ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="cloud-space-projects">
                {tr('cloud.space_projects', { n: sp()!.counted ?? 0, max: sp()!.max! })}
              </Text>
            ) : null}
            {sp()!.size !== null ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {tr('cloud.space_project', { size: size(sp()!.size!) })}
              </Text>
            ) : null}
          </View>
        </View>
      </Section>
    </If>
  );
}

/** Deletes the cloud project after asking: its versions and media in the cloud, and the space they take. The folder on
 * this computer stays, and syncs no more. */
async function deleteCloud() {
  const s = syncStatus();
  if (!s?.project) return;
  const name = info()?.name ?? '';
  const sz = space()?.size;
  const yes = await askFirst({
    title: tr('cloud.delete_title', { name }),
    body: sz ? tr('cloud.delete_body_size', { size: size(sz) }) : tr('cloud.delete_body'),
    action: tr('cloud.delete_action'),
  });
  if (!yes) return;
  const w = here();
  try {
    busy.set(true);
    await rpc('cloud_delete', { id: s.project }, w);
    w.run(() => space.set(null));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  } finally {
    w.run(() => busy.set(false));
    cloudStatusNow();
  }
}

/** What the panel shows: the same word while the status changes, so a poll redraws the numbers, not the panel. */
type Mode = 'loading' | 'signed-out' | 'conflict' | 'off' | 'live';
function CloudPanel() {
  const s = () => syncStatus();
  const mode = computed<Mode>(() => {
    const x = s();
    if (!x) return 'loading';
    if (!x.signedIn) return 'signed-out';
    if (on(x.liveSync)) return 'live';
    return x.last?.state === 'conflict' ? 'conflict' : 'off';
  });
  return (
    <View class="gap-(--space-4) p-(--space-4)" style={{ width: 360 }} testID="cloud-panel">
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{tr('cloud.panel_title')}</Text>
        <Button label={tr('cloud.all_projects')} variant="text" size="sm" onPress={() => (open.set(false), showLauncher())} testID="cloud-all-projects" />
      </View>
      <If when={localLine(s())}>
        <Head icon="cloud-alert" tone={localWord(s())?.bad ? 'bad' : 'plain'} title={tr('cloud.local_title')} body={localLine(s()) ?? ''} />
      </If>
      {mode() === 'signed-out' ? (
        // signed out: what the cloud is for, and the way in
        <View class="gap-(--space-4)">
          <Head icon="cloud" title={tr('cloud.signed_out_title')} body={tr('cloud.signed_out_body')} />
          <Button label={tr('cloud.sign_in')} variant="filled" onPress={() => requireSignIn(() => cloudStatusNow())} testID="cloud-sign-in" />
        </View>
      ) : mode() === 'conflict' ? (
        // auto sync's two saves met (Settings › 账号): the two ways out
        <View class="gap-(--space-4)">
          <Head icon="cloud-alert" tone="bad" title={tr('cloud.status_conflict')} body={tr('cloud.sync_conflict')} />
          <View class="flex-row gap-(--space-2)">
            <Button
              label={tr('cloud.sync_open_theirs')}
              variant="tonal"
              size="sm"
              disabled={busy()}
              onPress={() => void openTheirs()}
              testID="cloud-sync-theirs"
            />
            <Button label={tr('cloud.sync_keep_mine')} variant="text" size="sm" disabled={busy()} onPress={() => void keepMine()} testID="cloud-sync-mine" />
          </View>
        </View>
      ) : mode() === 'off' ? (
        // on this computer only: the cloud is the person's choice, and one press puts it there; on Free with its 3 cloud
        // projects kept (hub/plans.ts projectsOf), the way to more instead
        <View class="gap-(--space-4)">
          {atLimit() ? (
            <>
              <Head icon="cloud-alert" title={tr('cloud.limit_title', { max: space()!.max! })} body={tr('cloud.limit_body', { n: space()!.counted ?? 0 })} />
              <SpaceUse />
              <View class="flex-row gap-(--space-2)">
                <Button label={tr('cloud.upgrade')} variant="filled" size="sm" onPress={() => (open.set(false), toPlan())} testID="cloud-limit-upgrade" />
                <Button
                  label={tr('cloud.limit_manage')}
                  variant="text"
                  size="sm"
                  onPress={() => (open.set(false), showLauncher())}
                  testID="cloud-limit-manage"
                />
              </View>
            </>
          ) : (
            <>
              <Head icon="cloud-off" title={tr('cloud.off_title')} body={tr('cloud.off_body')} />
              <SpaceUse />
              <Button
                label={busy() || s()?.syncing ? tr('cloud.turning_on') : tr('cloud.turn_on')}
                icon="cloud-upload"
                variant="filled"
                disabled={busy() || !!s()?.syncing}
                // the person asked for this cloud project here: a new one even when another has its name
                onPress={() =>
                  void syncAction(
                    (w) => rpc('live_sync', { on: true, fresh: true }, w),
                    () => tr('cloud.turned_on'),
                  )
                }
                testID="cloud-turn-on"
              />
            </>
          )}
        </View>
      ) : mode() === 'live' ? (
        <LivePanel />
      ) : null}
    </View>
  );
}

/** Whether the person's own space keeps as many cloud projects as their plan allows (Free: 3): a new one would be
 * refused (hub/projects.ts create). */
const atLimit = () => {
  const sp = space();
  return !!sp && !sp.org && sp.max != null && (sp.counted ?? 0) >= sp.max;
};

/** What of this copy's changes the room has not confirmed: waiting for the project's key, sent with no answer yet, then
 * saved here and not sent (a file waiting for the key is said only there). */
function waitingLines(x: Exclude<LiveStatus, { state: 'off' }>): string[] {
  const u = x.unconfirmed ?? [];
  const k = x.locked ?? [];
  // refused: they stay here and go nowhere until the person can sync again
  if (x.state === 'error') return x.pending?.length ? [tr('cloud.refused_body', { n: x.pending.length, files: named(x.pending) })] : [];
  const p = (x.pending ?? []).filter((f) => !k.includes(f));
  return [
    ...(k.length ? [tr('cloud.locked_body', { n: k.length, files: named(k) })] : []),
    ...(u.length ? [tr('cloud.unconfirmed_body', { n: u.length, files: named(u) })] : []),
    ...(p.length ? [tr('cloud.pending_body', { n: p.length, files: named(p) })] : []),
  ];
}
/** Whether 重新连接 may let this copy in again: access ended or another process owns this copy (live_sync_reconnect asks at once). */
const rejoins = (x: { state: string; code?: string }) => x.state === 'error' && (x.code === 'sync/access_ended' || x.code === 'sync/copy_busy');
/** A sync error in the person's language with its next step when the room gave it a code; its English otherwise. */
export const syncError = (x: { error?: string; code?: string }) => (x.code ? errorWords({ code: x.code, args: {} }) : (x.error ?? ''));

function LivePanel() {
  // the window this panel is drawn in, whichever has the focus when 重新连接 is pressed
  const w = here();
  const l = () => syncStatus()?.liveSync as Exclude<LiveStatus, { state: 'off' }>;
  /** said: how many of waitingLines the body already says (the rest show under it). */
  const head = (): { icon: IconName; title: string; body: string; tone?: 'bad' | 'good'; said?: number } => {
    const x = l();
    // turned away for access: it asks again by itself, and 重新连接 asks now (a member added back, sync.md#rejoin)
    if (x.state === 'error')
      return {
        icon: 'cloud-alert',
        title: tr('cloud.status_error'),
        body: [syncError(x), ...(x.code === 'sync/access_ended' ? [tr('sync.access_again')] : [])].join('\n'),
        tone: 'bad',
      };
    if (x.state === 'offline') return { icon: 'cloud-off', title: tr('cloud.status_offline'), body: tr(x.paused ? 'sync.paused_body' : 'cloud.offline_body') };
    if (x.state === 'connecting' || x.joining) return { icon: 'cloud', title: tr('cloud.status_syncing'), body: tr('cloud.joining_body') };
    if (x.full) return { icon: 'cloud-alert', title: tr('cloud.status_full'), body: tr('cloud.full_body'), tone: 'bad' };
    if (x.read) return { icon: 'eye', title: tr('cloud.read_title'), body: readReason() };
    if (x.locked?.length) return { icon: 'lock', title: tr('cloud.locked_title'), body: waitingLines(x)[0]!, said: 1 };
    if (x.unconfirmed?.length) return { icon: 'cloud', title: tr('cloud.unconfirmed_title'), body: waitingLines(x)[0]!, said: 1 };
    if (x.pending?.length) return { icon: 'cloud-upload', title: tr('cloud.pending_title'), body: waitingLines(x)[0]!, said: 1 };
    const review = x.fenced?.flatMap((entry) => entry.review?.map((file) => entry.dir + '/' + file) ?? []);
    if (review?.length) return { icon: 'cloud-alert', title: tr('cloud.review'), body: tr('cloud.review_body') + '\n' + review.join('\n') };
    return { icon: 'cloud-check', title: tr('cloud.live_title'), body: tr('cloud.live_body'), tone: 'good' };
  };
  // the files on their way, as one string: the list is made again only when a file joins or leaves it
  const keys = computed(() => {
    const x = l();
    if (!on(x)) return '';
    const fetching = Object.keys(x.fetching ?? {});
    return [
      ...(x.uploading ? ['up'] : []),
      ...Object.keys(x.incoming ?? {})
        .filter((p) => !fetching.includes(p))
        .map((p) => `in:${p}`),
      ...fetching.map((p) => `down:${p}`),
    ].join('\n');
  });
  // what of this copy's changes waits and the head does not say: all of it offline, joining or refused (the files stay
  // here), the unconfirmed and pending files under a head that says the locked ones, the pending under the unconfirmed
  const rest = () => waitingLines(l()).slice(head().said ?? 0);
  return (
    <View class="gap-(--space-4)">
      <Head icon={head().icon} title={head().title} body={head().body} tone={head().tone} />
      <If when={rest().length}>
        <View class="gap-(--space-2)" testID="cloud-waiting">
          <Each of={rest()} key={(t: string) => t}>
            {(t: () => string) => <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{t()}</Text>}
          </Each>
        </View>
      </If>
      <If when={(l().state === 'offline' && l().paused) || rejoins(l())}>
        <View class="flex-row">
          <Button
            label={tr('sync.reconnect')}
            variant="filled"
            size="sm"
            onPress={() => void rpc('live_sync_reconnect', {}, w).catch(() => {})}
            testID="cloud-reconnect"
          />
        </View>
      </If>
      <If when={on(l()) && l().read && !movedNow()}>
        <View class="flex-row">
          <Button label={tr('cloud.upgrade')} variant="filled" size="sm" onPress={() => (open.set(false), toPlan())} testID="cloud-read-upgrade" />
        </View>
      </If>
      <If when={keys()}>
        <Section title={tr('cloud.moving')}>
          <View class="gap-(--space-3)" testID="cloud-moving">
            <Each of={keys().split('\n')} key={(k: string) => k}>
              {(k: () => string) => <Moving at={k()} />}
            </Each>
          </View>
        </Section>
      </If>
      <NotEverywhere />
      <SpaceUse />
      <View class="flex-row">
        <Button label={tr('cloud.delete')} icon="trash" variant="text" size="sm" disabled={busy()} onPress={() => void deleteCloud()} testID="cloud-delete" />
      </View>
    </View>
  );
}
