// The Home, on every launch and from a project's rail: laid out as a design tool's file browser. On the left a sidebar
// (home-sidebar.tsx): MOGA and Settings, who is signed in, the search, then 首页, 最近 and 素材市场, the folders projects
// are kept in, the cloud and each organization, and at its foot 新建工程 and 打开. On the right what the sidebar picked
// (home-views.tsx), projects as cover cards (home-cards.tsx). 新建工程 asks for a name and a place (home-new.tsx); 打开
// offers a project folder (the system's folder picker: folder.ts) or a .moga file. A right click on a card (a finger
// held) opens its menu: open, rename, duplicate, move to another folder, its folder, delete (launch-menus.ts). Settings
// open over it before any project is open (home-settings.tsx); the look and the layout are asked once a project opens
// (setup.tsx). Leaving a project for the Home gives it a fresh cover (project_cover). A narrow window (a phone) has no
// sidebar: its places are a row of chips under the search. Asking the AI for a film happens in the project, where the
// conversation is, not here. The web build opens on the same page.
import { computed, effect, Scroll, Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { askName } from '../ui/ask';
import { op, SERVED, WEB, type ProjectEntry } from '../api';
import { info, launching, leftProject } from '../store';
import { openPackFile } from './projects';
import { pickProjectFolder } from './folder';
import { reachable } from './beta';
import { startGuide } from './guide';
import { isOfficialSample, openSample } from './sample';
import { askLayout } from './setup';
import { HomeSettings, openHomeSettings } from './home-settings';
import { DoctorNotice } from './doctor';
import { here, scoped } from '../scope';
import { windowSize } from '../ui/panel';
import { loadDiscover, loadMine, mine } from './cloud';
import { account, loadAccount } from './account';
import { byOpened, withCloud } from './recent-groups';
import { loadActivity } from './home';
import { launchNote } from './launch-menus';
import { all, allCame, enter, leave, listAsks } from './home-data';
import { freshCover } from './home-cards';
import { homeQuery, homeView, loadIndexed, type HomeView } from './home-nav';
import { HomeSidebar } from './home-sidebar';
import { HomeMain } from './home-views';
import { NewProjectDialog, newProject } from './home-new';

export { aiWorking } from './home-data';

/** The folder picker is open, or the folder picked is being read. */
const picking = scoped(false);
/** 打开 pressed: its two kinds, a folder or a .moga file, offered over it */
const choosing = scoped(false);
/** The projects a cover was made for in this run: one each time it is left, at most once a minute. */
const covered = new Map<string, number>();

/** The project this window left for the Home: a fresh cover of it (project_cover), at most once a minute for each. */
function coverLeft() {
  const id = info()?.id;
  const now = Date.now();
  if (!leftProject() || !id || now - (covered.get(id) ?? 0) < 60_000) return;
  covered.set(id, now);
  // its card takes the new picture in place: the list is not read again, which would make every card anew (and close
  // a menu open on one)
  void op<{ cover: { light?: string; dark?: string } }>('project_cover', {}, here()).then(
    (r) => freshCover(id, r.cover),
    () => {},
  );
}

/** A project folder: the system's picker at once; its path typed only where no picker can be asked. */
async function pickFolder() {
  if (picking()) return;
  const w = here();
  picking.set(true);
  launchNote.set(null);
  try {
    const p = await pickProjectFolder();
    if (p === 'unavailable') {
      const dir = await askName({ title: tr('launcher.open'), body: tr('launcher.folder_hint'), name: '', action: tr('launcher.go_open') });
      if (dir) await w.run(async () => enter((await op<ProjectEntry>('open_project', { dir })).id));
    } else if (p) await w.run(() => enter(p.id));
  } catch (e) {
    w.run(() => launchNote.set({ text: (e as Error).message, error: true }));
  } finally {
    w.run(() => picking.set(false));
  }
}

/** The places of a narrow window, as chips under the search. */
const NARROW_PLACES: { view: HomeView; icon: 'house' | 'clock' | 'store' | 'cloud'; label: () => string }[] = [
  { view: 'home', icon: 'house', label: () => tr('home.nav.home') },
  { view: 'recent', icon: 'clock', label: () => tr('home.nav.recent') },
  { view: 'market', icon: 'store', label: () => tr('panel.market') },
  { view: 'cloud', icon: 'cloud', label: () => tr('cloud.mine') },
];

function Page() {
  // the screen shows and MOGA is not known to be away: what it lists is asked for once each time this turns true (not
  // again when reachability goes from unknown to known, or when the account comes, which asked the Hub 4 or 5 times over
  // on a phone's start)
  const showing = computed(() => launching() && reachable() !== false);
  effect(() => {
    const set = all.set;
    const came = allCame.set;
    // an answer older than the one shown is dropped, and a failed one leaves the list as it is: on a phone the first ask
    // goes before the engine page has answered and can come back after a later one, or fail
    if (showing()) {
      const asks = listAsks();
      const n = ++asks.asked;
      void op<ProjectEntry[]>('list_projects').then(
        (l) => n > asks.shown && ((asks.shown = n), set(l), came(true)),
        () => came(true),
      );
      void loadIndexed();
      untracked(coverLeft);
    }
  });
  // public projects to explore, asked again each time the screen shows (a filter picked asks by itself)
  effect(() => {
    if (showing()) untracked(loadDiscover);
  });
  // the person's cloud projects, asked again each time the screen shows and on signing in
  effect(() => {
    const who = account();
    if (!showing()) return;
    if (who === undefined) void loadAccount();
    else loadMine();
  });
  // how the person has been doing, asked again each time the screen shows
  effect(() => {
    if (showing()) void loadActivity();
  });
  effect(() => {
    if (launching()) return;
    launchNote.set(null);
    choosing.set(false);
  });
  const sample = async () => {
    leave();
    const w = here();
    if (isOfficialSample(info()) || (await openSample())) {
      await w.run(askLayout);
      w.run(() => startGuide());
    }
  };
  // the project this window is on was opened last of all, whatever the list says: it leads; with the person's cloud
  // projects: marked where they are here, a card of their own where they are not
  const rows = () => {
    const id = info()?.id;
    return byOpened(
      withCloud(
        all().map((p) => (p.id === id ? { ...p, openedAt: new Date().toISOString() } : p)),
        mine()?.projects ?? [],
      ),
    );
  };
  const narrow = () => windowSize().width < 760;
  const back = () =>
    leftProject() && info() ? (
      <Button variant="tonal" icon="chevron-left" label={tr('launcher.back', { name: info()!.name })} onPress={leave} testID="launch-back" />
    ) : undefined;
  const open = () => choosing.set(!choosing());
  const choice = (
    <If when={choosing()}>
      {/* its corners are the buttons' half height (16) plus its --space-4 (12) padding: --radius-xl (28) */}
      <View class="flex-row flex-wrap gap-(--space-2) rounded-(--radius-xl) bg-surface-container-high p-(--space-4) shadow-lg" testID="launch-open-choice">
        <Button
          label={tr('launcher.open_folder')}
          icon="folder-open"
          variant="tonal"
          size="sm"
          disabled={picking()}
          onPress={() => (choosing.set(false), void pickFolder())}
          testID="launch-open-folder"
        />
        <Button
          label={tr('launcher.open_pack')}
          icon="box"
          variant="tonal"
          size="sm"
          onPress={() => {
            const w = here();
            choosing.set(false);
            void openPackFile().then((done) => done && WEB && w.run(leave));
          }}
          testID="launch-open-pack"
        />
      </View>
    </If>
  );
  const main = <HomeMain d={{ rows, came: allCame, sample }} />;
  return narrow() ? (
    <View class="flex-1 gap-(--space-3) p-(--space-3)" testID="launch-first">
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">MOGA</Text>
        <IconButton icon="plus" label={tr('projects.new')} onPress={newProject} testID="launch-new" />
        <IconButton icon="folder-input" label={tr('home.open')} onPress={open} testID="launch-open" />
        <IconButton icon="settings" label={tr('settings.title')} onPress={() => openHomeSettings()} testID="launch-settings" />
      </View>
      {back()}
      {choice}
      <TextField
        value={homeQuery()}
        onChange={homeQuery.set}
        onEscape={() => homeQuery.set('')}
        label={tr('launcher.search')}
        placeholder={tr('launcher.search')}
        icon="search"
        testID="launch-search"
      />
      <Scroll horizontal class="grow-0" contentClass="flex-row gap-(--space-2)">
        {NARROW_PLACES.map((p) => (
          <Chip
            label={p.label()}
            icon={p.icon}
            size="md"
            selected={homeView() === p.view}
            selectedTone="secondary"
            onPress={() => homeView.set(p.view)}
            testID={`home-nav-${p.view}`}
          />
        ))}
      </Scroll>
      {main}
    </View>
  ) : (
    <View class="flex-1 flex-row gap-(--space-3) p-(--space-3)" testID="launch-first">
      <View class="gap-(--space-3)" testID="launch-start">
        <HomeSidebar all={all()} onNew={newProject} onOpen={open} opening={picking()} back={back()} />
        <View class="absolute bottom-(--space-12) left-(--space-3) z-10">{choice}</View>
      </View>
      <View class="flex-1 gap-(--space-3)">
        {/* from the npm package nothing came installed: what is still missing, and how to get it */}
        <If when={SERVED}>
          <DoctorNotice />
        </If>
        {main}
      </View>
    </View>
  );
}

/** Over the whole window while it is the Home. */
export function Launcher() {
  return (
    <If when={launching()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="launcher">
        <Page />
        <NewProjectDialog />
        <HomeSettings />
      </View>
    </If>
  );
}
