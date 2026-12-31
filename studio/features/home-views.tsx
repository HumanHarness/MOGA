// The Home's main pane: what the sidebar picked (home-nav.ts). 首页: how the week went (home.tsx), the projects opened
// lately as cards, and the Marketplace's projects to start from; 最近: every project, by when it was last opened; a
// folder: the projects kept in it; 其他位置: the projects opened from anywhere else; 我的云端 and an organization: the
// cloud projects of that space, with what the space keeps (and 邀请 for an organization); 云端成品: the videos renders
// sent to one's cloud, to download or delete (cloud-renders.tsx); 素材市场: the Marketplace,
// laid out as trymoga.app/market is. Words typed in the sidebar's search list the projects they match instead.
import { computed, Scroll, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Empty } from '../ui/surface';
import { RowSkeleton } from '../ui/skeleton';
import type { ProjectEntry } from '../api';
import { account, requireSignIn } from './account';
import { bytes, mine, minePending, ProjectShelves } from './cloud';
import { cloudRenders, loadRenders, RenderList } from './cloud-renders';
import { FirstTime } from './first-time';
import { HomeCard } from './home';
import { CardGrid } from './home-cards';
import { enter } from './home-data';
import { folderName, chooseHome, homeQuery, homeView, ownSpace, viewFolder, viewOrg } from './home-nav';
import { launchNote } from './launch-menus';
import { MarketPane } from './market';
import { myOrgs } from './org-data';
import { filterProjects, groupByOpened, type Row } from './recent-groups';
import { openTeamFlow } from './team-flow';
import { here } from '../scope';
import { launchWindow } from '../launch';
import { homeScroll } from './splash';

const TITLE = 'text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** The projects by the day they were last opened, as of now. */
const byDay = (rows: Row<ProjectEntry>[]) => groupByOpened(rows, new Date());
type Day = ReturnType<typeof byDay>[number];

/** A view's title, a line under it, and its tools at the end. */
function Head(props: { title: string; line?: string; tools?: JSX.Element; testID?: string }) {
  return (
    <View class="min-h-14 flex-row flex-wrap items-center gap-(--space-3) px-(--space-7) pt-(--space-5) pb-(--space-3)" testID={props.testID}>
      <Text class={TITLE}>{props.title}</Text>
      {props.line ? <Text class={`tabular-nums ${SMALL}`}>{props.line}</Text> : null}
      <View class="flex-1" />
      {props.tools}
    </View>
  );
}

/** A part of 首页: its title, 全部 to see the rest, and its cards. */
function Part(props: { title: string; more?: () => void; children: JSX.Element; testID?: string }) {
  return (
    <View class="gap-(--space-3)" testID={props.testID}>
      <View class="flex-row items-center px-(--space-2)">
        <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{props.title}</Text>
        {props.more ? <Button label={tr('home.see_all')} variant="text" size="sm" onPress={props.more} testID={`${props.testID}-all`} /> : null}
      </View>
      {props.children}
    </View>
  );
}

/** What a project's menu did, or why it could not: toasts are under the Home. */
function Note() {
  return (
    <If when={launchNote()}>
      <Text
        class={`px-(--space-2) ${launchNote()?.error ? 'text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive' : SMALL}`}
        testID="launch-note"
      >
        {launchNote()?.text ?? ''}
      </Text>
    </If>
  );
}

/** The cards, or why there are none, or rows in outline while the list is on its way. */
function Projects(props: { rows: Row<ProjectEntry>[]; came: boolean; empty: string; grouped?: boolean; testID: string }) {
  const empty = computed(() => !props.rows.length);
  return (
    <>
      {!props.came ? (
        <View testID="launch-recent-loading">
          <RowSkeleton />
          <RowSkeleton />
        </View>
      ) : empty() ? (
        <Empty icon="folder" title={props.empty} />
      ) : !props.grouped ? (
        <CardGrid projects={props.rows} testID={props.testID} />
      ) : (
        <View class="gap-(--space-5)" testID={props.testID}>
          <Each of={byDay(props.rows)} key={(g: Day) => g.when}>
            {(g: () => Day) => (
              <View class="gap-(--space-2)" testID={`launch-when-${g().when}`}>
                <Text class="px-(--space-2) text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-muted-foreground">
                  {tr(`launcher.when.${g().when}`)}
                </Text>
                <CardGrid projects={g().projects} />
              </View>
            )}
          </Each>
        </View>
      )}
    </>
  );
}

/** A view that scrolls: its head, then its body. */
function Page(props: { head: JSX.Element; children: JSX.Element; testID: string }) {
  const launch = here() === launchWindow;
  return (
    <View class="flex-1" testID={props.testID}>
      {props.head}
      <Scroll
        class="flex-1"
        contentClass="gap-(--space-8) px-(--space-5) pb-(--space-8)"
        testID="launcher-scroll"
        scrollEventThrottle={16}
        onScroll={(e) => launch && homeScroll.set(e.offset.y)}
      >
        {props.children}
      </Scroll>
    </View>
  );
}

export type HomeData = {
  /** every project, this computer's and the person's cloud ones, last opened first */
  rows: () => Row<ProjectEntry>[];
  came: () => boolean;
  /** the official sample, where the onboarding tour runs */
  sample: () => unknown;
};

export function HomeMain(props: { d: HomeData }) {
  const d = props.d;
  const recentEmpty = computed(() => d.came() && !d.rows().length);
  const v = homeView;
  const q = () => homeQuery().trim();
  const searching = computed(() => !!q());
  const matches = computed(() => (q() ? filterProjects(d.rows(), q()) : []));
  const hasMatches = computed(() => matches().length > 0);
  const local = () => d.rows().filter((r): r is Extract<Row<ProjectEntry>, { remote?: undefined }> => !r.remote);
  return (
    <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest" testID="launch-side">
      {searching() ? (
        <Page head={<Head title={tr('home.search_title', { q: q() })} />} testID="home-search">
          {hasMatches() ? (
            <CardGrid projects={matches()} testID="launch-recent" />
          ) : (
            <Text class={`px-(--space-2) ${SMALL}`} testID="launch-no-match">
              {tr('launcher.no_match', { q: q() })}
            </Text>
          )}
        </Page>
      ) : v() === 'market' ? (
        <View class="flex-1" testID="home-market">
          <MarketPane page enter={enter} head={<Head title={tr('panel.market')} />} />
        </View>
      ) : v() === 'recent' ? (
        <Page head={<Head title={tr('home.nav.recent')} />} testID="home-recent">
          <Note />
          <Projects rows={d.rows()} came={d.came()} grouped empty={tr('launcher.recent_empty')} testID="launch-recent" />
        </Page>
      ) : viewFolder(v()) ? (
        <Page head={<Head title={folderName(viewFolder(v())!)} line={viewFolder(v())!} />} testID="home-folder">
          <Note />
          <Projects rows={local().filter((p) => p.folder === viewFolder(v()))} came={d.came()} empty={tr('home.folder_empty')} testID="home-folder-grid" />
        </Page>
      ) : v() === 'elsewhere' ? (
        <Page head={<Head title={tr('home.elsewhere')} line={tr('home.elsewhere_body')} />} testID="home-elsewhere">
          <Note />
          <Projects rows={local().filter((p) => !p.folder)} came={d.came()} empty={tr('home.folder_empty')} testID="home-elsewhere-grid" />
        </Page>
      ) : v() === 'renders' ? (
        <RendersView />
      ) : v() === 'cloud' || viewOrg(v()) ? (
        <CloudView rows={d.rows()} org={viewOrg(v())} />
      ) : (
        <Page head={<Head title={tr('home.nav.home')} />} testID="home-dashboard">
          <FirstTime start={d.sample} />
          <HomeCard />
          <Part title={tr('launcher.recent')} more={() => chooseHome('recent')} testID="home-recent-part">
            <>
              <Note />
              {recentEmpty() ? (
                <View
                  class="items-center gap-(--space-2) rounded-(--radius-xl) bg-surface-container px-(--space-6) py-(--space-10)"
                  testID="launch-recent-empty"
                >
                  <Text class="text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
                    {tr('launcher.recent_empty')}
                  </Text>
                  <Button label={tr('home.try_sample')} icon="clapperboard" variant="tonal" size="sm" onPress={() => void d.sample()} testID="launch-sample" />
                </View>
              ) : d.came() ? (
                <CardGrid projects={d.rows()} rows={2} testID="launch-recent" />
              ) : (
                <Projects rows={[]} came={false} empty="" testID="launch-recent" />
              )}
            </>
          </Part>
          <View class="gap-(--space-3) px-(--space-2)">
            <ProjectShelves enter={enter} only="explore" sample={d.sample} max={4} />
          </View>
        </Page>
      )}
    </View>
  );
}

/** A cloud space's projects: one's own, or an organization's (then 邀请, and what it keeps of its quota). */
function CloudView(props: { rows: Row<ProjectEntry>[]; org: string | null }) {
  const o = () => (props.org ? myOrgs()?.find((g) => g.id === props.org) : undefined);
  const spaceOf = () => new Map((mine()?.projects ?? []).map((p) => [p.id, p.space]));
  const rows = () =>
    props.rows.filter((r) => r.cloud && spaceOf().has(r.cloud) && (props.org ? spaceOf().get(r.cloud) === props.org : ownSpace(spaceOf().get(r.cloud))));
  const line = () => {
    const m = mine();
    const g = o();
    const used = g ? g.used : m?.used;
    const quota = g ? g.quota : m?.quota;
    return used === undefined ? '' : tr('home.storage', { used: bytes(used), quota: quota ? bytes(quota) : '∞' });
  };
  return (
    <Page
      head={
        <Head
          title={o()?.name ?? tr('cloud.mine')}
          line={line()}
          tools={
            o() ? (
              <Button
                label={tr('home.invite')}
                icon="user-plus"
                variant="tonal"
                size="sm"
                onPress={() => void openTeamFlow({ org: o()!.id, step: 'invite' })}
                testID="home-org-invite"
              />
            ) : undefined
          }
        />
      }
      testID="home-cloud"
    >
      <Note />
      {!account() ? (
        <View class="items-center gap-(--space-3)">
          <Empty icon="cloud" title={tr('home.cloud_signed_out')} body={tr('home.cloud_signed_out_body')} />
          <Button label={tr('account.sign_in')} icon="log-in" variant="tonal" onPress={() => requireSignIn(() => {})} testID="home-cloud-sign-in" />
        </View>
      ) : (
        <Projects rows={rows()} came={!minePending()} empty={tr('cloud.space_no_projects')} testID="home-cloud-grid" />
      )}
    </Page>
  );
}

/** 云端成品: the videos renders sent to one's own cloud, to download on this computer or delete. */
function RendersView() {
  void loadRenders();
  const line = () => {
    const l = cloudRenders();
    return l ? tr('home.storage', { used: bytes(l.used), quota: l.quota ? bytes(l.quota) : '∞' }) : '';
  };
  return (
    <Page head={<Head title={tr('renders.title')} line={line()} />} testID="home-renders">
      {!account() ? (
        <View class="items-center gap-(--space-3)">
          <Empty icon="film" title={tr('home.cloud_signed_out')} body={tr('renders.signed_out_body')} />
          <Button
            label={tr('account.sign_in')}
            icon="log-in"
            variant="tonal"
            onPress={() => requireSignIn(() => void loadRenders())}
            testID="home-renders-sign-in"
          />
        </View>
      ) : (
        <RenderList />
      )}
    </Page>
  );
}
