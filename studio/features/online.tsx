// The library's 在线 section: MOGA Hub's component packages, searched with the library's own field. A card shows the
// package in the theme on screen, and its 导入 copies it into this project (hub_import), where it is a component like
// any other. Offline, the section says so and nothing else changes: the project never reads the Hub to work. Above the
// cards, the account: who is signed in (their name and picture) and 我的, what they published with how
// often it was imported, and the way to Settings → 账号 to edit the profile or manage the packages; or, signed out, a line
// saying signing in is for publishing (account.tsx). While a package downloads, its card shows how far it got (the
// server's download events, live.ts), a dropped connection being retried, and a button that stops it (downloads cancel).
import { computed, Image, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { op } from '../api';
import { mode, refresh, tell } from '../store';
import { bind, here, scoped, scopeEffect } from '../scope';
import { account, Avatar, contentsLine, loadAccount, requireSignIn } from './account';
import { IconButton } from '../ui/button';
import { FADE_MS, placeholderUrl } from '../ui/placeholder';
import { section, settingsOpen } from './settings';
import { LinearProgress } from '../ui/progress';

export type HubCard = {
  name: string;
  tag: string;
  title: string;
  description: string;
  version: string;
  imports: number;
  projects?: number;
  listed?: boolean;
  /** component, or bundle: a library folder's components, skills and rules together */
  kind?: string;
  contents?: Record<string, number>;
  publisher?: { name: string; avatar?: string };
  previews: Record<string, string>;
  /** each cover's blurred stand-in by theme (a ThumbHash), shown until the cover has loaded */
  placeholders?: Record<string, string>;
  imported?: { tag: string; version: string };
};

const found = scoped<HubCard[] | null>(null);
const failed = scoped('');
const importing = scoped('');
/** 我的: what the signed-in person published, instead of the search. */
const mine = scoped(false);

/** Asks the Hub for what matches the library's search words. */
export async function searchOnline(q: string) {
  const w = here();
  try {
    const r = mine() ? await op<{ packages: HubCard[] }>('hub_mine') : await op<{ packages: HubCard[] }>('hub_search', { query: q.trim(), limit: 60 });
    w.run(() => {
      failed.set('');
      found.set(r.packages);
    });
  } catch (e) {
    w.run(() => {
      found.set([]);
      failed.set((e as Error).message);
    });
  }
}

/** A download as the server tells it (ops/download.ts). */
export type DownloadState = {
  id: string;
  label: string;
  status: 'downloading' | 'retrying' | 'checking' | 'done' | 'failed' | 'cancelled';
  received: number;
  total: number | null;
  attempt: number;
};
/** The download of the package being imported here. */
const downloading = scoped<DownloadState | null>(null);
/** From the event stream: a download of this project's; the card of the package being imported follows it. */
export function downloadHeard(d: DownloadState) {
  if (importing() && d.label.startsWith(`${importing()}@`)) downloading.set(d);
}

async function importCard(c: HubCard, q: string) {
  const w = here();
  importing.set(c.name);
  downloading.set(null);
  try {
    await op('hub_import', { name: c.name });
    await w.run(refresh);
    w.run(() => tell(tr('library.online.imported_now', { title: c.title })));
    await searchOnline(q);
  } catch (e) {
    w.run(() => tell(w.run(downloading)?.status === 'cancelled' ? tr('library.online.download_stopped', { title: c.title }) : (e as Error).message));
  } finally {
    w.run(() => {
      importing.set('');
      downloading.set(null);
    });
  }
}

/** 24 KB, 1.4 MB, 23 MB */
const size = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`);
/** How far the download got, in a few words. */
function progressLine(d: DownloadState | null): string {
  if (!d) return tr('library.online.download_starting');
  if (d.status === 'retrying') return tr('library.online.download_retrying', { n: d.attempt });
  if (d.status === 'checking' || d.status === 'done') return tr('library.online.download_checking');
  if (!d.total) return tr('library.online.download_received', { done: size(d.received) });
  return tr('library.online.download_progress', { done: size(d.received), total: size(d.total), pct: Math.floor((d.received / d.total) * 100) });
}

/** The card's download: a determinate bar once the size is known, what is happening, and stop. */
function DownloadRow(props: { name: string }) {
  const value = () => {
    const d = downloading();
    // kept while it reconnects: what arrived stays, and the next try continues from there
    return d?.total ? Math.min(1, d.received / d.total) : null;
  };
  const stop = () => {
    const d = downloading();
    if (d) void op('downloads', { cancel: d.id }).catch(() => {});
  };
  return (
    <View class="gap-(--space-1)" testID={`online-download-${props.name}`}>
      <LinearProgress value={value} testID={`online-progress-${props.name}`} />
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {progressLine(downloading())}
        </Text>
        <IconButton
          icon="x"
          label={tr('library.online.download_stop')}
          size="sm"
          disabled={!downloading()}
          onPress={stop}
          testID={`online-stop-${props.name}`}
        />
      </View>
    </View>
  );
}

const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
const CARD_MIN = 168;

function OnlineCard(props: { c: HubCard; width: number; q: () => string; mine?: boolean }) {
  const c = props.c;
  const picture = computed(() => c.previews[mode()] ?? c.previews.light ?? '');
  const newer = () => !!c.imported && c.imported.version !== c.version;
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" style={{ width: props.width }} testID={`online-${c.name}`}>
      <View class="items-center justify-center overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
        {picture() ? (
          <Image
            src={picture()}
            placeholder={placeholderUrl(c.placeholders?.[mode()] ?? c.placeholders?.light)}
            fadeDuration={FADE_MS}
            class="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <Icon name={c.kind === 'bundle' ? 'folder' : 'component'} size={24} tone="muted-foreground" />
        )}
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={c.kind === 'bundle' ? 'folder' : 'component'} size={16} tone="primary" />
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{c.title}</Text>
      </View>
      {c.kind === 'bundle' ? (
        <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID={`online-contents-${c.name}`}>
          {contentsLine(c.contents)}
        </Text>
      ) : null}
      {props.mine ? (
        <Text
          class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
          testID={`online-stats-${c.name}`}
        >
          {tr('account.stats', { version: c.version, imports: c.imports, projects: c.projects ?? 0 })}
        </Text>
      ) : (
        <View class="flex-row items-center gap-(--space-2)">
          <Avatar user={c.publisher ?? { name: '?' }} size={16} />
          <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`${c.publisher?.name ?? c.name} · ${c.version}`}</Text>
        </View>
      )}
      {importing() === c.name ? (
        <DownloadRow name={c.name} />
      ) : (
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {props.mine ? (
            <>
              {c.listed === false ? <Chip label={tr('account.unlisted')} icon="eye-off" testID={`online-unlisted-${c.name}`} /> : null}
              <Button label={tr('account.manage')} icon="settings" variant="text" size="sm" onPress={openAccount} testID={`online-manage-${c.name}`} />
            </>
          ) : c.imported && !newer() ? (
            <Chip label={tr('library.online.imported', { version: c.imported.version })} icon="check" testID={`online-imported-${c.name}`} />
          ) : (
            <Button
              label={newer() ? tr('library.online.update', { version: c.version }) : tr('library.import')}
              icon={newer() ? 'refresh-cw' : 'download'}
              variant="tonal"
              size="sm"
              disabled={!!importing()}
              onPress={() => void importCard(c, props.q())}
              testID={`online-import-${c.name}`}
            />
          )}
        </View>
      )}
    </View>
  );
}

/** Settings → 账号: the name and picture, signing out, and managing what one published. */
const openAccount = () => {
  section.set('account');
  settingsOpen.set(true);
};

/** Who is signed in, or why one would sign in; and 我的, what they published. */
function AccountBar(props: { q: () => string }) {
  const show = (m: boolean) => {
    mine.set(m);
    found.set(null);
    void searchOnline(props.q());
  };
  // the bar follows signing in and out while it is on screen
  return (
    <View class="px-(--space-1)">
      {account() ? (
        <View class="flex-row items-center gap-(--space-2) px-(--space-1)" testID="account-bar">
          <Avatar user={account()} size={24} />
          <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{account()!.name}</Text>
          <Chip label={tr('account.mine')} icon="user" selected={mine()} onPress={() => show(!mine())} testID="account-mine" />
          <IconButton icon="settings" label={tr('account.manage')} size="sm" onPress={openAccount} testID="account-manage" />
        </View>
      ) : (
        <View class="flex-row items-center gap-(--space-2) px-(--space-1)" testID="account-bar">
          <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.why_sign_in')}</Text>
          <Button label={tr('account.sign_in')} icon="log-in" variant="text" size="sm" onPress={() => requireSignIn(() => {})} testID="account-sign-in" />
        </View>
      )}
    </View>
  );
}

/** The 在线 section, searching with the library's field (q). */
export function OnlinePane(props: { q: () => string }) {
  scopeEffect(() => {
    void searchOnline(props.q());
  });
  // signed out (in Settings, or elsewhere): 我的 has nobody to list
  scopeEffect(() => {
    if (account() === null && mine()) mine.set(false);
  });
  const width = signal(0);
  const GAP = 8;
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP)));
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  if (account() === undefined) void loadAccount();
  return (
    <View class="gap-(--space-2)" testID="online">
      {failed() ? null : <AccountBar q={props.q} />}
      {failed() ? (
        <View class="items-center gap-(--space-2)">
          <Empty icon="globe" title={tr('library.online.offline_title')} body={tr('library.online.offline_body')} />
          <Button
            label={tr('library.online.retry')}
            icon="refresh-cw"
            variant="tonal"
            size="sm"
            onPress={() => void searchOnline(props.q())}
            testID="online-retry"
          />
        </View>
      ) : found() && !found()!.length ? (
        mine() ? (
          <Empty icon="upload" title={tr('account.mine_empty_title')} body={tr('account.mine_empty_body')} />
        ) : (
          <Empty icon="globe" title={tr('library.online.empty_title')} body={tr('library.online.empty_body')} />
        )
      ) : (
        <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="online-grid">
          {width() ? (found() ?? []).map((c) => <OnlineCard c={c} width={w()} q={props.q} mine={mine()} />) : null}
        </View>
      )}
    </View>
  );
}
