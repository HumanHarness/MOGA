// The library's 在线 section: MOGA Hub's component packages, searched with the library's own field. A card shows the
// package in the theme on screen, and its 导入 copies it into this project (hub_import), where it is a component like
// any other. Offline, the section says so and nothing else changes: the project never reads the Hub to work. Above the
// cards, the account: who is signed in (their name and picture) and 我的, what they published with how
// often it was imported, and the way to Settings → 账号 to edit the profile or manage the packages; or, signed out, a line
// saying signing in is for publishing (account.tsx). A package downloads as a job of the import module (imports.tsx):
// its card shows that job's line (how far, a dropped connection being retried) and a button that stops it.
// Each card copies its package's page on trymoga.app (market-link.ts); in the Marketplace its cover and title open the
// package's detail view (market-detail.tsx), which offers the same button.
import { computed, effect, linkedSignal, signal, Text, untracked, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Empty, Picture } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { concentric } from '../ui/shape';
import { base, rpc, stillInProject } from '../api';
import { mode, refresh, tell } from '../store';
import { settingsOpen } from './settings-open';
import { bind, here, scopedLinked } from '../scope';
import { account, Avatar, loadAccount, requireSignIn } from './account';
import { loadOrgs, myOrgs } from './org-data';
import { IconButton } from '../ui/button';
import { section } from './settings';
import { CircularProgress } from '../ui/progress';
import { CardSkeleton } from '../ui/skeleton';
import { CardList, fit } from './card-list';
import { ask as cachedAsk, kept } from '../query';
import { CardImport } from './card-import';
import { cardJob, cardKey, importFromHub, openProjectFromHub } from './imports';
import { goTo } from './projects';
import { filterLabel, hasLook, isItemFilter, isMediaFilter, kindIcon, kindLabel, lookKey, type PackageFilter } from './package-kinds';
import { copyMarketLink } from './market-link';
import { spot } from '../ui/spot';

export type HubCard = {
  hash?: string;
  visibility?: 'public' | 'private';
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
  /** each cover 640 wide (WebP) by theme, for cards: a list of them decodes these, not the full covers */
  thumbs?: { light?: string; dark?: string };
  /** each cover's blurred stand-in by theme (a ThumbHash), shown until the cover has loaded */
  placeholders?: Record<string, string>;
  imported?: { tag: string; version: string };
  license?: string;
  tags?: string[];
  /** when its newest version came out (ISO) */
  updated?: string;
  favorites?: number;
};

/** How the Hub orders what it lists (hub_search sort): hot is the Marketplace's own, the most downloaded this week;
 * rising the biggest gain over the week before; new the first published; downloads and favorites of all time. */
export type HubSort = 'updated' | 'hot' | 'rising' | 'new' | 'downloads' | 'favorites';
/** The Marketplace's orders, as its sort picker lists them (trymoga.app/market's). */
export const MARKET_SORTS = ['hot', 'rising', 'new', 'downloads', 'favorites'] as const satisfies readonly HubSort[];

/** One list of the Hub's packages: the library's 在线 section, the Marketplace panel and the empty conversation's
 * 市场热门 each keep their own, so they can show at once with their own words. */
export type Online = {
  found: Signal<HubCard[] | null>;
  failed: Signal<string>;
  /** 我的: what the signed-in person published, instead of the search. */
  mine: Signal<boolean>;
  /** With mine: whose space ('' one's own, else an organization of theirs, whose packages its members see). */
  space: Signal<string>;
  /** 云端: mine stays on, its chips only pick whose. */
  keep: boolean;
  /** 我的收藏: the packages the signed-in person keeps, instead of the search. */
  favs: () => boolean;
  sort: () => HubSort;
  /** The Marketplace's filter (全部 lists projects too); none is the library's: components and bundles. */
  kind: () => PackageFilter | undefined;
  /** Only packages with this tag ('' none). */
  tag: () => string;
  /** How many a page holds. */
  limit: number;
  /** The Hub may have more after the cards shown (the last page came back full). */
  more: Signal<boolean>;
  /** The next page is on its way. */
  loadingMore: Signal<boolean>;
  /** The package whose detail view shows (the Marketplace's): a press on a card's cover or title opens it. None where
   * there is no detail view. */
  open?: { set(card: HubCard): void };
  /** After a package came in (the empty conversation then offers to use it). */
  onImported?: (c: HubCard) => void;
  /** Goes into a project 打开工程 brought in (the start screen's way: it gives way to the project); else goTo. */
  enter?: (id: string) => unknown;
  q: () => string;
  /** Which search is the latest: an answer to an earlier one is dropped. */
  asked: { n: number };
};

/** Whether a package is of the kind a filter shows (我的 lists every kind one published). */
const shows = (f: PackageFilter | undefined, c: HubCard) =>
  f === 'all' ? true : f === undefined ? c.kind !== 'project' && c.kind !== 'media' : (c.kind ?? 'component') === f;
/** A package 1.0 offers: anything but a 0.x component package (no kind is one, from before kinds). */
const current = (c: HubCard) => !!c.kind && c.kind !== 'component';
/** What hub_search is asked for under a filter: 全部 is every kind of package (components, bundles, projects, media);
 * none (the library's 在线) is components and bundles only. */
const searchKind = (f: PackageFilter | undefined) => (f === 'all' || f === 'bundle' || f === 'project' ? f : undefined);

/** Asks the Hub for what matches the search words: the first page, or with `next` the page after the cards shown. */
async function searchOnline(o: Online, q: string, next = false) {
  const w = here();
  // an item chip or a media chip lists items one by one (market-items.tsx), not packages
  if (isMediaFilter(o.kind()) || isItemFilter(o.kind())) return;
  const ask = next ? o.asked.n : ++o.asked.n;
  const offset = next ? (o.found()?.length ?? 0) : 0;
  const words = q.trim().toLowerCase();
  // each page is kept in the Studio's cache (query.ts) by what it was asked with: the same search again shows its
  // first page at once, and asks the Hub only once that is older than a minute
  const [key, read] = o.favs()
    ? ([['hub_favorites'], () => rpc('hub_favorites', {}, w)] as const)
    : o.mine()
      ? ([['hub_mine', o.space()], () => rpc('hub_mine', o.space() ? { space: o.space() } : {}, w)] as const)
      : ([
          ['hub_search', q.trim(), o.limit, offset, o.sort(), searchKind(o.kind()) ?? '', o.tag()],
          () =>
            rpc(
              'hub_search',
              {
                query: q.trim(),
                limit: o.limit,
                ...(offset ? { offset } : {}),
                ...(o.sort() === 'updated' ? {} : { sort: o.sort() }),
                ...(searchKind(o.kind()) ? { kind: searchKind(o.kind()) } : {}),
                ...(o.tag() ? { tag: o.tag() } : {}),
              },
              w,
            ),
        ] as const);
  // what one keeps, matching the words: a package taken off the Hub has no card left to show
  const packagesOf = (r: { packages: HubCard[] } | { favorites: { title: string; package?: HubCard }[] }) =>
    'favorites' in r
      ? {
          packages: r.favorites.filter((f) => !!f.package && (!words || `${f.package.name} ${f.title}`.toLowerCase().includes(words))).map((f) => f.package!),
        }
      : r;
  const show = (r: { packages: HubCard[] }) => {
    o.failed.set('');
    // browsing lists what 1.0 shares: a 0.x component package stays on the Hub for the MOGAs that read it, and in one's
    // own list and favorites, but is no longer offered (shared layers took its place, docs/decisions/hub.md#shared-layers)
    const got = o.mine() ? r.packages.filter((c) => shows(o.kind(), c)) : o.favs() ? r.packages : r.packages.filter(current);
    const had = next ? (o.found() ?? []) : [];
    // a package that moved up the ranking between two pages is shown once
    const seen = new Set(had.map((c) => c.name));
    o.found.set([...had, ...got.filter((c) => !seen.has(c.name))]);
    o.more.set(!o.mine() && !o.favs() && r.packages.length === o.limit);
  };
  const before = next ? undefined : kept<Parameters<typeof packagesOf>[0]>(key);
  if (before) show(packagesOf(before));
  try {
    const r = packagesOf(await cachedAsk(key, read as () => Promise<Parameters<typeof packagesOf>[0]>));
    if (ask !== o.asked.n) return;
    show(r);
  } catch (e) {
    if (ask !== o.asked.n) return;
    if (next || before) return o.more.set(false);
    o.found.set([]);
    o.more.set(false);
    o.failed.set((e as Error).message);
  }
}

/** The next page, when there is one and none is on its way (the list scrolled near its end). */
export async function loadMore(o: Online) {
  if (!o.more() || o.loadingMore() || !o.found()?.length) return;
  o.loadingMore.set(true);
  try {
    await searchOnline(o, o.q(), true);
  } finally {
    o.loadingMore.set(false);
  }
}

/** Downloads a package into this project, as a job of the import module (its bar here and on the imports card follow
 * the download); true once it is in. */
export async function importHubCard(c: HubCard): Promise<boolean> {
  const w = here();
  const current = stillInProject(w);
  if (!(await importFromHub(c)) || !current()) return false;
  // it is in, whether or not the project can be read again just now
  await w.run(refresh).catch(() => {});
  if (!current()) return false;
  w.run(() => tell(tr('library.online.imported_now', { title: c.title })));
  return true;
}

/** The packages on their way in from this window: their download, then reading the project again. */
const bringing = scopedLinked<ReadonlySet<string>>(() => {
  base();
  return new Set();
});
const landed = (c: HubCard) => bringing.update((all) => new Set([...all].filter((k) => k !== c.name)));
/** The project being opened: one at a time, as opening it goes there. */
const opening = scopedLinked(() => {
  base();
  return '';
});
/** Whether a package's card shows its download rather than what it offers: on its way in, or it failed. */
export const cardBusy = (c: HubCard) => bringing().has(c.name) || cardJob(cardKey(c.name))?.state === 'failed';

/** Imports a card's package and marks it in on that card, the pages already loaded left as they are. */
async function importCard(o: Online, c: HubCard) {
  const w = here();
  const current = stillInProject(w);
  if (bringing().has(c.name)) return;
  bringing.update((all) => new Set([...all, c.name]));
  try {
    if (!(await importHubCard(c)) || !current()) return;
    w.run(() => {
      o.found.set((o.found() ?? []).map((x) => (x.name === c.name ? { ...x, imported: { tag: x.imported?.tag ?? x.tag, version: x.version } } : x)));
      o.onImported?.(c);
    });
  } finally {
    if (current()) w.run(() => landed(c));
  }
}

/** Opens a project from the Marketplace as a new project of one's own and goes there; this one is left as it was. From
 * the start screen's 素材市场 it goes in as a project row does (o.enter), so the start screen gives way to it. */
async function openCard(o: Online, c: HubCard) {
  const w = here();
  const current = stillInProject(w);
  if (bringing().has(c.name)) return;
  bringing.update((all) => new Set([...all, c.name]));
  opening.set(c.name);
  try {
    const p = await openProjectFromHub(c);
    if (p && current()) await w.run(() => (o.enter ? o.enter(p.id) : goTo(p.id)));
  } finally {
    if (current()) w.run(() => (opening.set(''), landed(c)));
  }
}

/** A card's mark: a project, a bundle (a folder) or a component. */
export const iconOf = (c: HubCard) => kindIcon(c.kind, c.contents);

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
      {cardBusy(c()) ? (
        <CardImport
          job={() => cardJob(cardKey(c().name))}
          on="online"
          name={c().name}
          retry={() => void (c().kind === 'project' ? openCard(props.o, c()) : importCard(props.o, c()))}
        />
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
          disabled={!!opening()}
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
          onPress={() => void importCard(props.o, c())}
          testID={`online-import-${c().name}`}
        />
      )}
    </>
  );
}

/** A cover for a card, in the theme on screen: its small picture (`thumbs`, 640 wide) when the Hub has one, else the
 * full one; the theme on screen comes first, so a dark card never shows a light cover it could avoid. */
export function coverOf(c: { previews?: Record<string, string>; thumbs?: { light?: string; dark?: string } }, theme: string, thumb = true): string {
  const t = thumb ? (c.thumbs as Record<string, string | undefined> | undefined) : undefined;
  return t?.[theme] ?? c.previews?.[theme] ?? t?.light ?? c.previews?.light ?? '';
}

/** The package's cover in the theme on screen (its blurred stand-in until it loads), or its kind's mark. On a card
 * (`thumb`) its small picture, in its page the full one. */
export function Cover(props: { c: HubCard; radius: number; thumb?: boolean }) {
  const c = props.c;
  const picture = computed(() => coverOf(c, mode(), !!props.thumb));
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

/** The kinds of what a package holds, as chips, the way trymoga.app/market draws them: what it is (a bundle, a project,
 * a component) as its icon alone, then each kind it holds as its icon and how many, in that kind's colour; what has no
 * colour of its own (a project's media, a media package's sounds) on a plain chip. The words (素材包, 5 个组件) are each
 * chip's hint, read out and shown on hover, so a card's chips stay one short row in any language. */
export function KindChips(props: { c: Pick<HubCard, 'kind' | 'contents'>; testID?: string }) {
  const c = props.c;
  const look = lookKey(c.kind, c.contents);
  // a package of one skill alone says so once, by its count
  const own = c.kind === 'media' || look === 'skill' ? null : look;
  const held = Object.entries(c.contents ?? {}).filter((e): e is [Counted, number] => e[1] > 0 && (COUNTED as readonly string[]).includes(e[0]));
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-1)" testID={props.testID}>
      {own ? <Chip label="" hint={filterLabel(own)} icon={kindIcon(own)} look={kindLabel(own)} size="sm" /> : null}
      {held.map(([k, n]) =>
        hasLook(k) ? (
          <Chip label={String(n)} hint={tr(`market.contents.${k}`, { n })} icon={kindIcon(k)} look={kindLabel(k)} size="sm" />
        ) : (
          <Chip label={String(n)} hint={tr(`market.contents.${k}`, { n })} icon={PLAIN_ICON[k]} tone="raised" size="sm" />
        ),
      )}
    </View>
  );
}
/** What a package's contents are counted by (the Hub's `contents`), in the words the market has for each. */
const COUNTED = ['composition', 'component', 'skill', 'rule', 'lut', 'token', 'image', 'video', 'audio', 'media'] as const;
type Counted = (typeof COUNTED)[number];
/** The icon of what is counted but has no colour of its own: a media package's sounds, a project's media. */
const PLAIN_ICON: Partial<Record<Counted, IconName>> = { audio: 'audio-lines', media: 'image' };

/** Who published it: MOGA's own say 官方, as on trymoga.app. */
export const publisherName = (c: Pick<HubCard, 'publisher' | 'name'>) => (c.publisher?.name === 'MOGA' ? tr('market.official') : (c.publisher?.name ?? c.name));

/** Downloads and favorites, small, as a card's footer says them. */
export function Stats(props: { c: Pick<HubCard, 'imports' | 'favorites' | 'name'> }) {
  const small = 'tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground';
  return (
    <View class="flex-row items-center gap-(--space-2)" testID={`online-counts-${props.c.name}`}>
      <View class="flex-row items-center gap-(--space-1)" accessibilityLabel={tr('market.downloads', { n: props.c.imports })}>
        <Icon name="download" size={14} tone="muted-foreground" />
        <Text class={small}>{String(props.c.imports)}</Text>
      </View>
      <View class="flex-row items-center gap-(--space-1)" accessibilityLabel={tr('market.favorites', { n: props.c.favorites ?? 0 })}>
        <Icon name="heart" size={14} tone="muted-foreground" />
        <Text class={small}>{String(props.c.favorites ?? 0)}</Text>
      </View>
    </View>
  );
}

/** A package's card, as trymoga.app/market draws one: its cover, the kinds of what it holds, its title and what it is,
 * who published it with its downloads and favorites; and the Studio's own: its button and its link. `fill: low` sets it
 * on a raised surface (the empty conversation's starter row). */
export function OnlineCard(props: { o: Online; c: HubCard; width: number; mine?: boolean; fill?: 'low' }) {
  const c = props.c;
  const open = props.o.open;
  const top = (
    <>
      <Cover c={c} radius={PICTURE_RADIUS} thumb />
      <KindChips c={c} testID={`online-contents-${c.name}`} />
      <Text class="truncate text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{c.title}</Text>
    </>
  );
  const fill = props.fill === 'low' ? 'bg-surface-container-low' : 'bg-surface-container-high';
  return (
    // a press anywhere on the card opens the package's detail view; its buttons keep their own presses
    <View
      class={`gap-(--space-2) rounded-(--radius-lg) ${fill} ${open ? 'hover:bg-surface-container-highest' : ''} p-(--space-3)`}
      style={{ width: props.width }}
      onPress={open ? () => open.set(c) : undefined}
      role={open ? 'button' : undefined}
      accessibilityLabel={open ? tr('market.details', { title: c.title }) : undefined}
      testID={`online-${c.name}`}
    >
      {open ? (
        <View ref={spot(`online-details-${c.name}`, () => () => open.set(c))} class="gap-(--space-2)" testID={`online-details-${c.name}`}>
          {top}
        </View>
      ) : (
        top
      )}
      {c.description ? (
        <Text
          class="line-clamp-2 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
          testID={`online-description-${c.name}`}
        >
          {c.description}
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
          <Text class="flex-1 truncate text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
            {publisherName(c)}
          </Text>
          <Stats c={c} />
        </View>
      )}
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <CardAction o={props.o} c={c} mine={props.mine} />
        {cardBusy(c) || c.listed === false ? null : (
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
  const { mine, space } = props.o;
  if (account() && myOrgs() === null) void loadOrgs();
  const show = (on: boolean, s = '') => {
    const m = on || props.o.keep;
    mine.set(m);
    space.set(m ? s : '');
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
          <Chip label={tr('account.mine')} icon="user" selected={mine() && !space()} onPress={() => show(!(mine() && !space()))} testID="account-mine" />
          {/* each organization's packages, private ones included, as its members see them */}
          {(myOrgs() ?? []).map((g) => (
            <Chip
              label={g.name}
              icon="users"
              selected={mine() && space() === g.id}
              onPress={() => show(space() !== g.id, g.id)}
              testID={`account-org-${g.id}`}
            />
          ))}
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

type OnlineProps = {
  q: () => string;
  /** 云端: only what one published (or an organization of theirs), never the search */
  mine?: boolean;
  sort?: () => HubSort;
  /** 我的收藏 instead of the search */
  favs?: () => boolean;
  kind?: () => PackageFilter | undefined;
  tag?: () => string;
  limit?: number;
  open?: { set(card: HubCard): void };
  onImported?: (c: HubCard) => void;
  enter?: (id: string) => unknown;
};

/** One list of the Hub's packages matching q (the words searched for: the Marketplace's and the library's fields search
 * on Enter), in `sort` order, of the kind the filter shows, a page at a time (`loadMore`). It searches again when the
 * words or the filter change. `open` gives its cards a detail view to open. */
export function useOnline(props: OnlineProps): Online {
  // a sign-in or out, not every fresh copy of the account
  const signedOut = computed(() => account() === null);
  const o: Online = {
    found: signal<HubCard[] | null>(null),
    failed: signal(''),
    // 我的, until signing out leaves nobody's to list (and back to where it started on signing in)
    mine: linkedSignal(() => !signedOut() && !!props.mine),
    space: signal(''),
    keep: !!props.mine,
    favs: () => props.favs?.() ?? false,
    sort: () => props.sort?.() ?? 'updated',
    kind: () => props.kind?.(),
    tag: () => props.tag?.() ?? '',
    limit: props.limit ?? 30,
    more: signal(false),
    loadingMore: signal(false),
    open: props.open,
    onImported: props.onImported,
    enter: props.enter,
    q: props.q,
    asked: { n: 0 },
  };
  const { found } = o;
  effect(() => {
    const q = props.q();
    o.kind();
    o.tag();
    o.sort();
    o.favs();
    void untracked(() => (found.set(null), searchOnline(o, q)));
  });
  if (account() === undefined) void loadAccount();
  return o;
}

/** MOGA Hub's packages matching q, as the library's 在线 section shows them, the next page as its end comes near. */
export function OnlinePane(props: OnlineProps) {
  const o = useOnline(props);
  return <OnlineList o={o} onLoadMore={() => void loadMore(o)} />;
}

/** The narrowest a card is on the Home's 素材市场, a page as wide as the window: about trymoga.app/market's. */
const PAGE_CARD_MIN = 280;

/** The account bar over a list's cards, or why it is empty (as trymoga.app/market says it), or that the Hub cannot be
 * reached. `quiet`: say nothing when it is empty (a search whose items are listed below). The cards are made only near
 * the screen; `onLoadMore` asks for the next page as the end comes near. */
export function OnlineList(props: { o: Online; quiet?: () => boolean; onLoadMore?: () => void; page?: boolean }) {
  const o = props.o;
  const { found, failed, mine } = o;
  const width = signal(0);
  const at = () => fit(width(), props.page ? PAGE_CARD_MIN : CARD_MIN);
  const empty = () => !!found() && !found()!.length;
  return (
    <View class="gap-(--space-2)" testID="online">
      <If when={!failed()}>
        <AccountBar o={o} q={o.q} />
      </If>
      <If when={failed()}>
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
      </If>
      <If when={!failed() && empty() && !props.quiet?.()}>
        {mine() ? (
          <Empty icon="upload" title={tr('account.mine_empty_title')} body={tr('account.mine_empty_body')} />
        ) : o.favs() ? (
          <Empty icon="heart" title={tr('market.empty_mine')} />
        ) : o.kind() === 'project' && !o.q() ? (
          <Empty icon="clapperboard" title={tr('market.projects_empty_title')} body={tr('market.projects_empty_body')} />
        ) : (
          <Empty icon="search" title={tr(o.sort() === 'rising' && !o.q() ? 'market.empty_rising' : 'market.empty')} />
        )}
      </If>
      {/* the first page on its way: two rows of cards in outline, where they will be */}
      <If when={!failed() && found() === null}>
        <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="online-grid">
          {width() ? Array.from({ length: at().cols * 2 }, () => <CardSkeleton width={at().w} testID="online-loading" />) : null}
        </View>
      </If>
      <If when={!failed() && !!found()?.length}>
        <CardList
          items={found() ?? []}
          keyOf={(c: HubCard) => c.name}
          min={props.page ? PAGE_CARD_MIN : CARD_MIN}
          // a 16:9 cover, its chips and title, two lines of words, who published it and its buttons
          height={(w) => Math.round(((w - 16) * 9) / 16) + 170}
          onLoadMore={props.onLoadMore}
          testID="online-grid"
          card={(c, w) => <OnlineCard o={o} c={c()} width={w()} mine={mine() && !o.space()} fill={props.page ? 'low' : undefined} />}
        />
      </If>
      {/* the next page on its way, under the cards */}
      {o.loadingMore() ? (
        <View class="items-center py-(--space-2)" testID="online-loading-more">
          <CircularProgress size={24} />
        </View>
      ) : null}
    </View>
  );
}
