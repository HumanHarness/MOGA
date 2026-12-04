// The library's 在线 section: MOGA Hub's component packages, searched with the library's own field. A card shows the
// package in the theme on screen, and its 导入 copies it into this project (hub_import), where it is a component like
// any other. Offline, the section says so and nothing else changes: the project never reads the Hub to work. Above the
// cards, the account: who is signed in (their name and picture) and 我的, what they published with how
// often it was imported, and the way to Settings → 账号 to edit the profile or manage the packages; or, signed out, a line
// saying signing in is for publishing (account.tsx). A package downloads as a job of the import module (imports.tsx):
// its card shows that job's line (how far, a dropped connection being retried) and a button that stops it.
// Each card copies its package's page on trymoga.app (market-link.ts); in the Marketplace its cover and title open the
// package's detail view (market-detail.tsx), which offers the same button.
import { computed, effect, signal, Text, untracked, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Empty, Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { op } from '../api';
import { mode, refresh, tell } from '../store';
import { settingsOpen } from './settings-open';
import { bind, here } from '../scope';
import { account, Avatar, contentsLine, loadAccount, requireSignIn } from './account';
import { IconButton } from '../ui/button';
import { section } from './settings';
import { LinearProgress } from '../ui/progress';
import { fraction, hubJob, importFromHub, openProjectFromHub, status, stopJob } from './imports';
import { goTo } from './projects';
import { copyMarketLink } from './market-link';
import { spot } from '../ui/spot';

export type HubCard = {
  name: string;
  tag: string;
  title: string;
  description: string;
  version: string;
  imports: number;
  projects?: number;
  /** the package file's bytes (a project's video and sound come apart, in chunks) */
  size?: number;
  /** downloads in the last 7 days, on the hot and rising rankings */
  recent?: number;
  listed?: boolean;
  /** component; bundle: a library folder's components, skills and rules together; project: a whole project, which
   * opens as a new one */
  kind?: string;
  contents?: Record<string, number>;
  publisher?: { name: string; avatar?: string };
  previews: Record<string, string>;
  /** each cover's blurred stand-in by theme (a ThumbHash), shown until the cover has loaded */
  placeholders?: Record<string, string>;
  imported?: { tag: string; version: string };
};

/** How the Hub orders what it lists (hub_search sort): hot is the Marketplace's own, the most downloaded this week. */
export type HubSort = 'updated' | 'hot';

/** One list of the Hub's packages: the library's 在线 section and the Marketplace panel each keep their own, so both
 * can show at once with their own words. */
export type Online = {
  found: Signal<HubCard[] | null>;
  failed: Signal<string>;
  importing: Signal<string>;
  /** 我的: what the signed-in person published, instead of the search. */
  mine: Signal<boolean>;
  sort: HubSort;
  /** project: whole projects (asked for by name: a search with no kind lists components and bundles) */
  kind: () => 'project' | undefined;
  /** The package whose detail view shows (the Marketplace's): a press on a card's cover or title opens it. None where
   * there is no detail view (the library's 在线). */
  open?: Signal<HubCard | null>;
  q: () => string;
};

/** Asks the Hub for what matches the search words. */
async function searchOnline(o: Online, q: string) {
  try {
    const r = o.mine()
      ? await op<{ packages: HubCard[] }>('hub_mine')
      : await op<{ packages: HubCard[] }>('hub_search', {
          query: q.trim(),
          limit: 60,
          ...(o.sort === 'updated' ? {} : { sort: o.sort }),
          ...(o.kind() ? { kind: o.kind() } : {}),
        });
    o.failed.set('');
    // 我的 lists every kind one published; the Marketplace's switch shows projects or the rest
    o.found.set(o.mine() ? r.packages.filter((c) => (c.kind === 'project') === !!o.kind()) : r.packages);
  } catch (e) {
    o.found.set([]);
    o.failed.set((e as Error).message);
  }
}

/** Downloads a package into this project, as a job of the import module (its bar here and on the imports card follow
 * the download); true once it is in. */
export async function importHubCard(c: HubCard): Promise<boolean> {
  const w = here();
  if (!(await importFromHub(c))) return false;
  await w.run(refresh);
  w.run(() => tell(tr('library.online.imported_now', { title: c.title })));
  return true;
}

async function importCard(o: Online, c: HubCard, q: string) {
  o.importing.set(c.name);
  try {
    if (await importHubCard(c)) await searchOnline(o, q);
  } finally {
    o.importing.set('');
  }
}

/** Opens a project from the Marketplace as a new project of one's own and goes there; this one is left as it was. */
async function openCard(o: Online, c: HubCard) {
  const w = here();
  o.importing.set(c.name);
  try {
    const p = await openProjectFromHub(c);
    if (p) await w.run(() => goTo(p.id));
  } finally {
    w.run(() => o.importing.set(''));
  }
}

/** A card's mark: a project, a bundle (a folder) or a component. */
export const iconOf = (c: HubCard) => (c.kind === 'project' ? 'clapperboard' : c.kind === 'bundle' ? 'folder' : 'component');

/** The card's download: the import module's line for it (how far, what is happening) and stop. */
function DownloadRow(props: { name: string }) {
  const j = () => hubJob(props.name);
  return (
    <View class="flex-1 gap-(--space-1)" testID={`online-download-${props.name}`}>
      <LinearProgress value={() => (j() ? fraction(j()!) : null)} testID={`online-progress-${props.name}`} />
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {j() ? status(j()!) : tr('imports.starting')}
        </Text>
        <IconButton
          icon="x"
          label={tr('library.online.download_stop')}
          size="sm"
          disabled={!j()}
          onPress={() => stopJob(j()!.id)}
          testID={`online-stop-${props.name}`}
        />
      </View>
    </View>
  );
}

const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
const CARD_MIN = 168;

/** What a package's card and its detail view offer: 导入 (or 更新 to a newer version, or that it is in), 打开工程 for a
 * project, 管理 for one's own; while it downloads, that download's line and stop. */
export function CardAction(props: { o: Online; c: HubCard; mine?: boolean }) {
  // the card is read in the markup, so the detail view's button follows the list's newest answer, and a card made
  // while its import is finishing follows it to 已导入
  const c = () => props.c;
  const newer = () => !!c().imported && c().imported!.version !== c().version;
  return (
    <>
      {props.o.importing() === c().name ? (
        <DownloadRow name={c().name} />
      ) : props.mine ? (
        <>
          {c().listed === false ? <Chip label={tr('account.unlisted')} icon="eye-off" testID={`online-unlisted-${c().name}`} /> : null}
          <Button label={tr('account.manage')} icon="settings" variant="text" size="sm" onPress={openAccount} testID={`online-manage-${c().name}`} />
        </>
      ) : c().kind === 'project' ? (
        <Button
          label={tr('market.open_project')}
          icon="folder-open"
          variant="tonal"
          size="sm"
          disabled={!!props.o.importing()}
          onPress={() => void openCard(props.o, c())}
          testID={`online-open-${c().name}`}
        />
      ) : c().imported && !newer() ? (
        <Chip label={tr('library.online.imported', { version: c().imported!.version })} icon="check" testID={`online-imported-${c().name}`} />
      ) : (
        <Button
          label={newer() ? tr('library.online.update', { version: c().version }) : tr('library.import')}
          icon={newer() ? 'refresh-cw' : 'download'}
          variant="tonal"
          size="sm"
          disabled={!!props.o.importing()}
          onPress={() => void importCard(props.o, c(), props.o.q())}
          testID={`online-import-${c().name}`}
        />
      )}
    </>
  );
}

/** The package's cover in the theme on screen (its blurred stand-in until it loads), or its kind's mark. */
export function Cover(props: { c: HubCard; radius: number }) {
  const c = props.c;
  const picture = computed(() => c.previews[mode()] ?? c.previews.light ?? '');
  return (
    <View class="items-center justify-center overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: props.radius }}>
      {picture() ? (
        <Picture src={picture()} placeholder={c.placeholders?.[mode()] ?? c.placeholders?.light} class="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <Icon name={iconOf(c)} size={24} tone="muted-foreground" />
      )}
    </View>
  );
}

function OnlineCard(props: { o: Online; c: HubCard; width: number; mine?: boolean }) {
  const c = props.c;
  const open = props.o.open;
  const top = (
    <>
      <Cover c={c} radius={PICTURE_RADIUS} />
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={iconOf(c)} size={16} tone="primary" />
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{c.title}</Text>
      </View>
    </>
  );
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" style={{ width: props.width }} testID={`online-${c.name}`}>
      {open ? (
        // the cover and the title open the package's detail view; the buttons below keep their own presses
        <Press
          ref={spot(`online-details-${c.name}`, () => () => open.set(c))}
          onPress={() => open.set(c)}
          accessibilityLabel={tr('market.details', { title: c.title })}
          class="gap-(--space-2) hover:opacity-90 active:opacity-80"
          testID={`online-details-${c.name}`}
        >
          {top}
        </Press>
      ) : (
        top
      )}
      {c.kind === 'bundle' || c.kind === 'project' ? (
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
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <CardAction o={props.o} c={c} mine={props.mine} />
        {props.o.importing() === c.name || c.listed === false ? null : (
          <>
            <View class="flex-1" />
            <IconButton icon="link" label={tr('market.copy_link')} size="sm" onPress={() => copyMarketLink(c)} testID={`online-link-${c.name}`} />
          </>
        )}
      </View>
    </View>
  );
}

/** Settings → 账号: the name and picture, signing out, and managing what one published. */
const openAccount = () => {
  section.set('account');
  settingsOpen.set(true);
};

/** Who is signed in, or why one would sign in; and 我的, what they published. */
function AccountBar(props: { o: Online; q: () => string }) {
  const { mine } = props.o;
  const show = (m: boolean) => {
    mine.set(m);
    props.o.found.set(null);
    void searchOnline(props.o, props.q());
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

/** One list of the Hub's packages matching q (the library's field, or the Marketplace panel's), in `sort` order; whole
 * projects when kind says so. It searches again when the words or the kind change. `open` gives its cards a detail
 * view to open. */
export function useOnline(props: { q: () => string; sort?: HubSort; kind?: () => 'project' | undefined; open?: Signal<HubCard | null> }): Online {
  const o: Online = {
    found: signal<HubCard[] | null>(null),
    failed: signal(''),
    importing: signal(''),
    mine: signal(false),
    sort: props.sort ?? 'updated',
    kind: () => props.kind?.(),
    open: props.open,
    q: props.q,
  };
  const { found, mine } = o;
  effect(() => {
    const q = props.q();
    o.kind();
    void untracked(() => (found.set(null), searchOnline(o, q)));
  });
  // signed out (in Settings, or elsewhere): 我的 has nobody to list
  effect(() => {
    if (account() === null && mine()) mine.set(false);
  });
  if (account() === undefined) void loadAccount();
  return o;
}

/** MOGA Hub's packages matching q, as the library's 在线 section shows them. */
export function OnlinePane(props: { q: () => string; sort?: HubSort; kind?: () => 'project' | undefined }) {
  return <OnlineList o={useOnline(props)} />;
}

/** The account bar over a list's cards, or why it is empty, or that the Hub cannot be reached. */
export function OnlineList(props: { o: Online }) {
  const o = props.o;
  const { found, failed, mine } = o;
  const width = signal(0);
  const GAP = 8;
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP)));
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  return (
    <View class="gap-(--space-2)" testID="online">
      {failed() ? null : <AccountBar o={o} q={o.q} />}
      {failed() ? (
        <View class="items-center gap-(--space-2)">
          <Empty icon="globe" title={tr('library.online.offline_title')} body={tr('library.online.offline_body')} />
          <Button
            label={tr('library.online.retry')}
            icon="refresh-cw"
            variant="tonal"
            size="sm"
            onPress={() => void searchOnline(o, o.q())}
            testID="online-retry"
          />
        </View>
      ) : found() && !found()!.length ? (
        mine() ? (
          <Empty icon="upload" title={tr('account.mine_empty_title')} body={tr('account.mine_empty_body')} />
        ) : (
          <Empty
            icon={o.kind() ? 'clapperboard' : 'globe'}
            title={tr(o.kind() ? 'market.projects_empty_title' : 'library.online.empty_title')}
            body={tr(o.kind() ? 'market.projects_empty_body' : 'library.online.empty_body')}
          />
        )
      ) : (
        <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="online-grid">
          {width() ? (found() ?? []).map((c) => <OnlineCard o={o} c={c} width={w()} mine={mine()} />) : null}
        </View>
      )}
    </View>
  );
}
