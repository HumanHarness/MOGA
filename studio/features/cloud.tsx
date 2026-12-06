// Whole projects in the Studio (ops/cloud.ts): the control bar's 工程 menu packs the project, copies it to a project
// folder or publishes it to the Marketplace as a project package (publish.tsx). The start screen shows the person's
// cloud projects (cloud_projects: open the one on this computer, or download it) and the Marketplace's projects to
// explore (hub_search kind project, MOGA's own first), each opened as a new project of one's own (hub_import). Offline,
// or with nothing to show, those sections are not there.
import { computed, signal, Text, View, type JSX } from 'nsh';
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
import { op, WEB, type ProjectEntry } from '../api';
import { mode, tellError } from '../store';
import { here } from '../scope';
import { account, Avatar, contentsLine } from './account';
import { loadOrgs, myOrgs } from './orgs';
import { inSpace, loadSpacePackages, SpacePackages, SpaceSwitch, spaceLine } from './cloud-space';
import { exportProject, packProject } from './projects';
import { startPublishWhole } from './publish';
import type { HubCard } from './online';
import { OFFICIAL_SAMPLES, officialSample } from './sample';
import { RightMenu } from '../ui/menu';
import { cloudMenu, exploreMenu } from './launch-menus';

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
 * A .moga file, a copy in a project folder, or a project package on the Marketplace that whoever opens it gets as a
 * project of their own (publish.tsx). */
export function ProjectMenu() {
  return (
    <Picker
      lead="folder-cog"
      label={tr('cloud.project_menu')}
      placeholder={tr('cloud.project_menu')}
      value={null}
      align="end"
      items={[
        { value: 'pack', title: tr('cloud.project_pack'), icon: 'box' },
        // a tab cannot reach the computer's folders (agent/web-note.ts DESKTOP_ONLY)
        {
          value: 'folder',
          title: WEB ? `${tr('cloud.project_copy')} · ${tr('web.desktop_only')}` : tr('cloud.project_copy'),
          icon: 'folder-input',
          disabled: WEB,
        },
        { value: 'market', title: tr('publish.project_menu'), icon: 'store' },
      ]}
      onChange={(v) => (v === 'pack' ? void packProject() : v === 'folder' ? void exportProject() : startPublishWhole())}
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
const explore = signal<HubCard[]>([]);
const SORT: Record<Exclude<Discover, 'picks'>, string> = { hot: 'hot', rising: 'rising', updated: 'updated', opens: 'downloads' };
/** The Hub answered with something to show: the shelf, its filters with it, is there (offline, it is not). */
const hubHas = signal(false);
const mine = signal<{ projects: OwnCard[]; used: number; quota: number | null } | null>(null);
let asked = 0;

function loadExplore(by: Discover) {
  const ask = ++asked;
  // the official samples are not in the list: the one in the Studio's language is pinned first, whatever the filter
  const list = (sort: string, limit: number) =>
    op<{ packages: HubCard[] }>('hub_search', { kind: 'project', sort, limit, ...(exploreTag() ? { tag: exploreTag() } : {}) }).then((r) =>
      r.packages.filter((c) => exploreTag() || !OFFICIAL_SAMPLES.includes(c.name)),
    );
  // a tag picked narrows it to what carries the tag: the sample is pinned only to the whole list
  const pinned = exploreTag()
    ? Promise.resolve([] as HubCard[])
    : op<HubCard>('hub_info', { name: officialSample() }).then(
        (c) => [c],
        () => [] as HubCard[],
      );
  const ranked = by === 'picks' ? list('downloads', 30).then((all) => [...all.filter(official), ...all.filter((c) => !official(c))]) : list(SORT[by], 8);
  const got = Promise.all([pinned, ranked]).then(([a, b]) => [...a, ...b].slice(0, 8));
  void got.then(
    (projects) => {
      if (ask !== asked) return;
      explore.set(projects);
      if (projects.length) hubHas.set(true);
    },
    () => ask === asked && explore.set([]),
  );
}

/** Asks the Hub again for the projects to explore (the start screen does, each time it shows). */
export const loadDiscover = () => loadExplore(discover());
/** Asks again for the person's cloud projects (none when signed out): each time the start screen shows, and on signing in. */
export function loadMine() {
  // one's own and one's organizations' (each marked with its organization's name)
  if (account()) {
    void loadOrgs();
    loadSpacePackages();
    void op<{ projects: OwnCard[]; used: number; quota: number | null }>('cloud_projects', { space: 'all' }).then(mine.set, () => mine.set(null));
  } else mine.set(null);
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
      const p = c ? await openProjectFromHub(c) : await op<ProjectEntry>('cloud_open', { id });
      if (!p) return;
      await w.run(() => props.enter(p.id));
    } catch (e) {
      w.run(() => tellError((e as Error).message, e));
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
    void op<ProjectEntry>('open_project', { dir: p.dir }).then(
      (e) => props.enter(e.id),
      (e: Error) => tellError(e.message, e),
    );
  };
  // the projects of the space picked above them (one's own, or an organization's)
  const mineShown = computed(() => (mine()?.projects ?? []).filter((p) => inSpace(p.space)));
  const line = computed(() => spaceLine(mine()));
  // how many cards of at least basis-56 (224) a row holds, its gap --space-3 (8) between them
  const shelfWidth = signal(0);
  const perRow = computed(() => Math.max(1, Math.floor((shelfWidth() + 8) / (224 + 8))));
  return (
    <>
      {props.only !== 'explore' && account() && mine() ? (
        <Shelf
          title={tr('cloud.mine')}
          body={line() ? tr('cloud.mine_body', { used: bytes(line()!.used), quota: line()!.quota ? bytes(line()!.quota!) : '∞' }) : ''}
          tools={<SpaceSwitch />}
          testID="launch-cloud"
        >
          <View class="gap-(--space-1)">
            {mineShown().length ? null : (
              <Text
                class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
                testID="home-space-no-projects"
              >
                {tr('cloud.space_no_projects')}
              </Text>
            )}
            {mineShown().map((p) => (
              <RightMenu
                items={() => (opening() ? [] : cloudMenu(p, () => openMine(p), loadMine, account() ? { me: account()!.id, orgs: myOrgs() ?? [] } : undefined))}
                testID={`cloud-menu-${p.id}`}
              >
                <View class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2)" testID={`cloud-${p.id}`}>
                  <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
                    <Icon name="cloud" size={16} tone="muted-foreground" />
                  </View>
                  <View class="flex-1 gap-(--space-1)">
                    <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{p.name}</Text>
                    <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
                      {p.dir ?? bytes(p.latestSize)}
                    </Text>
                  </View>
                  {p.public ? <Chip label={tr('cloud.public')} icon="globe" testID={`cloud-public-${p.id}`} /> : null}
                  {opening() === p.id ? (
                    <View class="w-24">
                      <LinearProgress />
                    </View>
                  ) : (
                    <Button
                      label={tr('cloud.open')}
                      variant="text"
                      size="sm"
                      disabled={!!opening()}
                      onPress={() => openMine(p)}
                      testID={`cloud-open-${p.id}`}
                    />
                  )}
                </View>
              </RightMenu>
            ))}
            <SpacePackages />
          </View>
        </Shelf>
      ) : null}
      {props.only !== 'mine' && hubHas() ? (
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
                  onPress={() => {
                    discover.set(d.id);
                    loadExplore(d.id);
                  }}
                  testID={`explore-by-${d.id}`}
                />
              ))}
            </ChipGroup>
          }
        >
          <>
            <HotTags
              kind={() => 'project'}
              picked={exploreTag}
              onPick={(t) => {
                exploreTag.set(t);
                loadExplore(discover());
              }}
              testID="explore-tags"
            />
            {explore().length ? (
              <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => shelfWidth.set(e.bounds.size.width)}>
                {explore()
                  .slice(0, props.max ?? 8)
                  .map((c) => (
                    <PublicCard c={c} onOpen={(x) => void (OFFICIAL_SAMPLES.includes(x.name) && props.sample ? openSample(x) : open(x.name, x))} />
                  ))}
                {/* a short last row keeps the cards' width: empty cards fill it, as many as its row has room for */}
                {Array.from({ length: (perRow() - (Math.min(explore().length, props.max ?? 8) % perRow())) % perRow() }, () => (
                  <View class="min-w-0 grow basis-56" />
                ))}
              </View>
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
