// Whole projects in the Studio (ops/cloud.ts): the control bar's 工程 menu packs the project, copies it to a project
// folder or publishes it to the Marketplace as a project package (publish.tsx). The start screen shows the person's
// cloud projects (cloud_projects: open the one on this computer, or download it) and the Marketplace's projects to
// explore (hub_search kind project, MOGA's own first), each opened as a new project of one's own (hub_import). Offline,
// or with nothing to show, those sections are not there.
import { computed, signal, Text, View, type JSX } from 'nsh';
import { cached, paged } from '../query';
import { CardSkeleton, RowSkeleton } from '../ui/skeleton';
import { t as tr } from 'nsh/i18n';
import { Button, morphNext, ProgressButton } from '../ui/button';
import { Chip, ChipGroup } from '../ui/chip';
import { HotTags } from './market-tags';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { LinearProgress } from '../ui/progress';
import { Picture } from '../ui/surface';
import { fraction, hubJob, openProjectFromHub, size, status, stopJob, type Job } from './imports';
import { concentric } from '../ui/shape';
import { rpc, WEB } from '../api';
import { mode, tellError } from '../store';
import { here } from '../scope';
import { account, Avatar, contentsLine } from './account';
import { loadOrgs, myOrgs } from './org-data';
import { inSpace, loadSpacePackages, SpacePackages, SpaceSwitch, spaceLine } from './cloud-space';
import { writesFolders } from './picked-folder.ts';
import { exportProject, packProject } from './projects';
import { openProjectSettings } from './project-settings';
import { startPublishWhole } from './publish';
import { sharePublicly } from './public-share';
import type { HubCard, HubSort } from './online';
import { listedSample, searchSample } from './listed-sample';
import { OFFICIAL_SAMPLES, officialSample } from './sample';
import { RightMenu } from '../ui/menu';
import { cloudMenu, exploreMenu } from './launch-menus';
import { errorWords } from './error-words';

type License = 'CC-BY-4.0' | 'CC-BY-NC-4.0' | 'CC0-1.0' | 'view-only';
export type ProjectCard = {
  id: string;
  name: string;
  title: string;
  description: string;
  tags: string[];
  license: License | null;
  size: number;
  files: number;
  opens: number;
  /** Opens in the last 7 days, on the hot and rising rankings. */
  recent?: number;
  publisher?: { name: string; avatar?: string; official?: boolean };
  official?: boolean;
  cover?: string;
};
type OwnCard = ProjectCard & { public: boolean; latest: string | null; latestSize: number; updated: string; dir?: string; space?: string };

/** 840 KB, 14 MB, 2 GB: as the import module writes sizes. */
export const bytes = (n: number) => (n < 1024 ? '1 KB' : size(n));

/** The control bar's 工程 menu: what is done with the whole project, apart from what the library exports of its items.
 * Its settings first (its name and about, project-settings.tsx), then a .moga file, a copy in a project folder, or a project package on the Marketplace that whoever opens it gets as a
 * project of their own (publish.tsx). */
export function ProjectMenu() {
  const noFolders = WEB && !writesFolders();
  return (
    <Picker
      lead="folder-cog"
      label={tr('cloud.project_menu')}
      placeholder={tr('cloud.project_menu')}
      value={null}
      align="end"
      items={[
        { value: 'settings', title: tr('projects.settings_menu'), icon: 'sliders-horizontal' },
        { value: 'pack', title: tr('cloud.project_pack'), icon: 'box' },
        // Firefox and Safari let no page write into a folder
        {
          value: 'folder',
          title: noFolders ? `${tr('cloud.project_copy')} · ${tr('web.needs_folders')}` : tr('cloud.project_copy'),
          icon: 'folder-input',
          disabled: noFolders,
        },
        { value: 'market', title: tr('publish.project_menu'), icon: 'store' },
        // a read-only link to the cloud project, anyone opens it (public-share.tsx)
        { value: 'public', title: tr('public.menu'), icon: 'globe' },
      ]}
      onChange={(v) =>
        v === 'settings'
          ? void openProjectSettings()
          : v === 'pack'
            ? void packProject()
            : v === 'folder'
              ? void exportProject()
              : v === 'public'
                ? sharePublicly()
                : startPublishWhole()
      }
      wide
      testID="project-menu"
    />
  );
}

// ---- on the start screen

const PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', PAD);
const opening = signal('');

/** The card's picture: its cover in the theme on screen, or the title on a tinted ground. */
function Cover(props: { c: HubCard }) {
  const picture = () => props.c.previews[mode()] ?? props.c.previews.light ?? '';
  return (
    <View
      class="items-center justify-center overflow-hidden bg-secondary-container px-(--space-4)"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
    >
      {picture() ? (
        <Picture
          src={picture()}
          placeholder={props.c.placeholders?.[mode()] ?? props.c.placeholders?.light}
          class="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <Text class="text-center text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-on-secondary-container line-clamp-2">
          {props.c.title}
        </Text>
      )}
    </View>
  );
}

/** How far a download is, short enough for the bar it is on (12 MB / 37 MB · 32%): the bar says it is downloading. */
const onBar = (j: Job) => (j.state === 'downloading' && j.bytes ? `${size(j.done)} / ${size(j.bytes)} · ${Math.floor((j.done / j.bytes) * 100)}%` : status(j));

/** MOGA's own, which 精选 puts first. */
const official = (c: HubCard) => c.publisher?.name === 'MOGA';

function PublicCard(props: { c: HubCard; onOpen: (c: HubCard) => void }) {
  const c = props.c;
  return (
    <RightMenu items={() => exploreMenu(c, () => props.onOpen(c))} class="min-w-0 grow basis-56" testID={`explore-menu-${c.name}`}>
      <View class="flex-1 gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3)" testID={`explore-${c.name}`}>
        <Cover c={c} />
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{c.title}</Text>
          {official(c) ? <Chip label={tr('cloud.official')} icon="badge-check" testID={`explore-official-${c.name}`} /> : null}
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <Avatar user={c.publisher ?? { name: '?' }} size={16} />
          <Text class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {[c.publisher?.name ?? '', contentsLine(c.contents), ...(c.recent ? [tr('cloud.week_opens', { n: c.recent })] : [])].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {/* at the card's foot: 打开副本 on the right, which then becomes the download's bar across the card (the import
          module's job: how far the whole project has got), a press on it stopping the download */}
        <View class="mt-auto">
          <ProgressButton
            label={tr('cloud.open_copy')}
            icon="download"
            running={opening() === c.name}
            value={() => (hubJob(c.name) ? fraction(hubJob(c.name)!) : null)}
            status={hubJob(c.name) ? onBar(hubJob(c.name)!) : tr('imports.starting')}
            cancelLabel={tr('imports.stop', { name: c.title })}
            disabled={!!opening()}
            onPress={() => props.onOpen(c)}
            onCancel={() => hubJob(c.name) && stopJob(hubJob(c.name)!.id)}
            testID={OFFICIAL_SAMPLES.includes(c.name) ? 'explore-open-sample' : `explore-open-${c.name}`}
          />
        </View>
      </View>
    </RightMenu>
  );
}

function Shelf(props: { title: string; body: string; testID: string; tools?: JSX.Element; children: JSX.Element }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <View class="gap-(--space-1) px-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text>
      </View>
      {props.tools}
      {props.children}
    </View>
  );
}

/** How 发现项目 is filtered: picks (MOGA's own, then the most opened), or one of the Marketplace's rankings of its
 * projects (hub_search kind project: opens is its all-time downloads). */
const DISCOVER = [
  { id: 'picks', icon: 'badge-check' },
  { id: 'hot', icon: 'flame' },
  { id: 'rising', icon: 'trending-up' },
  { id: 'updated', icon: 'clock' },
  { id: 'opens', icon: 'download' },
] as const;
type Discover = (typeof DISCOVER)[number]['id'];
const discover = signal<Discover>('picks');
/** The hot tag 发现项目 is narrowed to ('' none). */
const exploreTag = signal('');
const SORT: Record<Discover, HubSort> = { picks: 'downloads', hot: 'hot', rising: 'rising', updated: 'updated', opens: 'downloads' };
/** A page of 发现项目: as many as a row or two of cards. */
const PAGE = 8;
/** The person's cloud projects shown before 更多. */
const MINE_PAGE = 5;
/** The Hub answered with something to show: the shelf, its filters with it, is there (offline, it is not). */
const hubHas = signal(false);
export type Mine = { projects: OwnCard[]; used: number; quota: number | null };

const exploreKey = () => ['hub_search', 'project', discover(), exploreTag()] as const;
/** One page of the Marketplace's projects in the order picked; the official samples are pinned apart (below). */
const explorePage = (by: Discover, tag: string) => (offset: number) =>
  rpc('hub_search', { kind: 'project', sort: SORT[by], limit: PAGE, ...(offset ? { offset } : {}), ...(tag ? { tag } : {}) }).then(({ packages }) => {
    if (packages.length) hubHas.set(true);
    if (!offset && !tag && !exploreTag() && by === discover()) loadSample(officialSample(), packages, packages.length === PAGE);
    return packages;
  });
/** The Marketplace's projects, page by page, kept per filter: a filter picked again shows its pages at once. */
const explore = paged<HubCard>(exploreKey(), explorePage('picks', ''), PAGE);
/** The official sample in the Studio's language, pinned first to the whole list (not to a tag's). */
const pinnedSample = cached<HubCard | null>(['sample', ''], () => Promise.resolve(null));
const sampleInList = computed(() => {
  const projects = explore.data();
  if (exploreTag() || !projects) return null;
  return listedSample(projects, officialSample(), explore.more(), discover() === 'rising');
});
/** What 发现项目 lists: the sample first, then the page's projects (picks: MOGA's own first), without the samples. */
const exploreList = computed(() => {
  const listed = (explore.data() ?? []).filter((c) => exploreTag() || !OFFICIAL_SAMPLES.includes(c.name));
  const ranked = discover() === 'picks' ? [...listed.filter(official), ...listed.filter((c) => !official(c))] : listed;
  const listedCard = sampleInList();
  const sample = listedCard === undefined ? pinnedSample.data() : listedCard;
  return sample ? [sample, ...ranked] : ranked;
});

function loadSample(name: string, projects: HubCard[], more: boolean) {
  if (listedSample(projects, name, more, discover() === 'rising') !== undefined) return;
  pinnedSample.to(['sample', name], () =>
    searchSample(name, PAGE, (offset) => rpc('hub_search', { kind: 'project', query: name, limit: PAGE, offset }).then((r) => r.packages)),
  );
  pinnedSample.fresh();
}

function loadExplore(name = officialSample()) {
  explore.to(exploreKey(), explorePage(discover(), exploreTag()));
  explore.fresh();
  const projects = explore.data();
  if (projects && !exploreTag()) loadSample(name, projects, explore.more());
}

/** Asks the Hub again for the projects to explore when what is shown is older than a minute (the start screen does,
 * each time it shows): shown again sooner, it asks nothing and shows what it had at once. */
export const loadDiscover = loadExplore;

/** The person's cloud projects, one's own and one's organizations' (each with its space), with what the space keeps. */
const mineQuery = cached<Mine | null>(['cloud_projects', 'all', ''], () => Promise.resolve(null));
/** The person's cloud projects, null while signed out or not known yet. */
export const mine = () => (account() ? (mineQuery.data() ?? null) : null);
/** Their first answer is on its way. */
export const minePending = () => !!account() && mineQuery.pending();
/** Asks again for the person's cloud projects (none when signed out): each time the start screen shows (when older
 * than a minute) and on signing in; `force` after a change one made (a move, a save). */
export function loadMine(force?: boolean) {
  const who = account();
  if (!who) return;
  void loadOrgs();
  loadSpacePackages(force);
  const w = here();
  mineQuery.to(['cloud_projects', 'all', who.id], () => rpc('cloud_projects', { space: 'all' }, w));
  mineQuery.fresh(force);
}

/** The person's cloud projects, then the Marketplace's projects to explore; enter goes into a project once it is here.
 * only shows one of the two: the start screen puts the person's own beside the projects opened lately, and the Hub's
 * below. */
export function ProjectShelves(props: {
  enter: (id: string) => unknown;
  only?: 'mine' | 'explore';
  /** opens the official sample, where the onboarding tour runs (the start screen's own way: guide.tsx openSample) */
  sample?: () => unknown;
  /** how many of the Marketplace's projects to show (default 8) */
  max?: number;
}) {
  const open = async (id: string, c?: HubCard) => {
    const w = here();
    morphNext();
    opening.set(id);
    try {
      // a project from the Marketplace downloads as a job of the import module (hub_import), its bar on the card, and
      // opens as a new project of one's own; one's own cloud project opens from the cloud
      const p = c ? await openProjectFromHub(c) : await rpc('cloud_open', { id, later: true }, w);
      if (!p) return;
      await w.run(() => props.enter(p.id));
    } catch (e) {
      w.run(() => tellError(errorWords(e), e));
    } finally {
      w.run(() => (morphNext(), opening.set('')));
    }
  };
  // the official sample opens the start screen's way, where the tour runs; its card shows the download meanwhile
  const openSample = async (c: HubCard) => {
    opening.set(c.name);
    try {
      await props.sample!();
    } finally {
      opening.set('');
    }
  };
  const openMine = (p: OwnCard) => {
    if (!p.dir) return void open(p.id);
    void rpc('open_project', { dir: p.dir }).then(
      (e) => props.enter(e.id),
      (e: Error) => tellError(errorWords(e), e),
    );
  };
  // the projects of the space picked above them (one's own, or an organization's)
  const mineAll = computed(() => (mine()?.projects ?? []).filter((p) => inSpace(p.space)));
  // a page at a time: the first MINE_PAGE, and as many again with each press of 更多
  const mineCount = signal(MINE_PAGE);
  const mineShown = computed(() => mineAll().slice(0, mineCount()));
  // 发现项目: max cards, and a page more with each press of 更多 (the Hub asked for the next page when they run out)
  const max = props.max ?? PAGE;
  const exploreCount = signal(max);
  const exploreShown = computed(() => exploreList().slice(0, exploreCount()));
  const exploreMore = () => exploreList().length > exploreCount() || explore.more();
  const showMore = () => {
    exploreCount.set(exploreCount() + PAGE);
    if (exploreList().length < exploreCount()) explore.next();
  };
  const pick = (by: Discover, tag: string) => {
    discover.set(by);
    exploreTag.set(tag);
    exploreCount.set(max);
    loadExplore();
  };
  const line = computed(() => spaceLine(mine()));
  // how many cards of at least basis-56 (224) a row holds, its gap --space-3 (8) between them
  const shelfWidth = signal(0);
  const perRow = computed(() => Math.max(1, Math.floor((shelfWidth() + 8) / (224 + 8))));
  const shownCards = () => (explore.loadingMore() ? Math.max(exploreCount(), exploreShown().length) : exploreShown().length);
  return (
    <>
      {props.only !== 'explore' && account() && (mine() || minePending()) ? (
        <Shelf
          title={tr('cloud.mine')}
          body={line() ? tr('cloud.mine_body', { used: bytes(line()!.used), quota: line()!.quota ? bytes(line()!.quota!) : '∞' }) : ''}
          tools={<SpaceSwitch />}
          testID="launch-cloud"
        >
          <View class="gap-(--space-1)">
            {minePending() ? (
              <>
                <RowSkeleton testID="home-space-projects-loading" />
                <RowSkeleton />
              </>
            ) : mineAll().length ? null : (
              <Text
                class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
                testID="home-space-no-projects"
              >
                {tr('cloud.space_no_projects')}
              </Text>
            )}
            <Each of={mineShown()} key={(p: OwnCard) => p.id}>
              {(p: () => OwnCard) => (
                <RightMenu
                  items={() =>
                    opening() ? [] : cloudMenu(p(), () => openMine(p()), loadMine, account() ? { me: account()!.id, orgs: myOrgs() ?? [] } : undefined)
                  }
                  testID={`cloud-menu-${p().id}`}
                >
                  <View class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2)" testID={`cloud-${p().id}`}>
                    <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
                      <Icon name="cloud" size={16} tone="muted-foreground" />
                    </View>
                    <View class="flex-1 gap-(--space-1)">
                      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">
                        {p().name}
                      </Text>
                      <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
                        {p().dir ?? bytes(p().latestSize)}
                      </Text>
                    </View>
                    {p().public ? <Chip label={tr('cloud.public')} icon="globe" testID={`cloud-public-${p().id}`} /> : null}
                    {opening() === p().id ? (
                      <View class="w-24">
                        <LinearProgress />
                      </View>
                    ) : (
                      <Button
                        label={tr('cloud.open')}
                        variant="text"
                        size="sm"
                        disabled={!!opening()}
                        onPress={() => openMine(p())}
                        testID={`cloud-open-${p().id}`}
                      />
                    )}
                  </View>
                </RightMenu>
              )}
            </Each>
            <If when={mineAll().length > mineCount()}>
              <View class="flex-row px-(--space-1)">
                <Button
                  variant="text"
                  size="sm"
                  icon="chevron-down"
                  label={tr('cloud.more', { n: mineAll().length - mineCount() })}
                  onPress={() => mineCount.set(mineCount() + MINE_PAGE * 2)}
                  testID="home-space-projects-more"
                />
              </View>
            </If>
            <SpacePackages />
          </View>
        </Shelf>
      ) : null}
      {/* shown while the first answer is on its way (as cards in outline), gone when the Hub cannot be reached */}
      {props.only !== 'mine' && (hubHas() || (explore.pending() && !explore.error())) ? (
        <Shelf
          title={tr('cloud.discover')}
          body={tr('cloud.discover_body')}
          testID="launch-explore"
          tools={
            <ChipGroup testID="explore-filters">
              {DISCOVER.map((d) => (
                <Chip
                  label={tr(`cloud.sort.${d.id}`)}
                  icon={d.icon}
                  selected={discover() === d.id}
                  onPress={() => pick(d.id, exploreTag())}
                  testID={`explore-by-${d.id}`}
                />
              ))}
            </ChipGroup>
          }
        >
          <>
            <HotTags kind={() => 'project'} picked={exploreTag} onPick={(t) => pick(discover(), t)} testID="explore-tags" />
            {explore.pending() ? (
              <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => shelfWidth.set(e.bounds.size.width)} testID="explore-loading">
                {Array.from({ length: Math.min(max, 4) }, () => (
                  <CardSkeleton class="min-w-0 grow basis-56" />
                ))}
              </View>
            ) : exploreList().length ? (
              <>
                <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => shelfWidth.set(e.bounds.size.width)}>
                  <Each of={exploreShown()} key={(c: HubCard) => c.name}>
                    {(c: () => HubCard) => (
                      <PublicCard c={c()} onOpen={(x) => void (OFFICIAL_SAMPLES.includes(x.name) && props.sample ? openSample(x) : open(x.name, x))} />
                    )}
                  </Each>
                  {/* the next page on its way: cards in outline where it will be */}
                  {explore.loadingMore()
                    ? Array.from({ length: Math.max(0, exploreCount() - exploreShown().length) }, () => <CardSkeleton class="min-w-0 grow basis-56" />)
                    : null}
                  {/* a short last row keeps the cards' width: empty cards fill it, as many as its row has room for */}
                  {Array.from({ length: (perRow() - (shownCards() % perRow())) % perRow() }, () => (
                    <View class="min-w-0 grow basis-56" />
                  ))}
                </View>
                <If when={exploreMore()}>
                  <View class="flex-row px-(--space-1)">
                    <Button
                      variant="text"
                      size="sm"
                      icon="chevron-down"
                      label={tr('cloud.more_projects')}
                      disabled={explore.loadingMore()}
                      onPress={showMore}
                      testID="explore-more"
                    />
                  </View>
                </If>
              </>
            ) : (
              <Text class="px-(--space-1) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" testID="explore-none">
                {tr(discover() === 'rising' ? 'cloud.none_rising' : 'cloud.none_here')}
              </Text>
            )}
          </>
        </Shelf>
      ) : null}
    </>
  );
}
