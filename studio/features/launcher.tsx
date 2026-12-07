// The start screen, on every launch (as WeftCut opens on its own): before the whole Studio with all its buttons, a calm
// page. Its first screen is the window's height with two columns in the middle of it, away from the top edge: on the
// left MOGA and its tagline, then the ways in, one under the other: a new project, and a project folder (the system's
// folder picker opens at once: folder.ts) or a .moga file; under them 发现项目, the Marketplace's projects to open as a
// copy (cloud.tsx), the official sample first: MOGA ships none, and its copy is where the onboarding tour runs. On the
// right the projects opened lately, a greeting with the last week's time and a square per day (home.tsx), and the
// person's cloud projects. A narrow window (a phone) puts them one under the other, the person's own projects right under
// the ways in and 发现项目 at the foot. Settings (the language among them) open from a gear at the top right, level with the logo,
// before any project is open (home-settings.tsx); the look and the layout are asked once a project opens (setup.tsx).
// Opened from `moga serve` (the npm package), what MOGA still needs on this computer (./doctor), under the ways in.
// A right click on a project (a finger held on a touch screen) opens its menu: rename, duplicate, its folder, delete
// (launch-menus.ts). Asking the AI for a film happens in the
// project, where the conversation is, not here. The web build opens on the same page.
import { computed, effect, Notifications, Scroll, signal, Text, untracked, View, type JSX, type ViewRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, Hint, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon, type IconName } from '../ui/icon';
import { LogoMark } from '../ui/logo';
import { op, SERVED, WEB, type ChatSummary, type ProjectEntry } from '../api';
import { chat, chats, info, launching, leftProject, openChat, uiLocale } from '../store';
import { goTo, openPackFile } from './projects';
import { pickProjectFolder } from './folder';
import { reachable } from './beta';
import { startGuide } from './guide';
import { isOfficialSample, isSample, openSample } from './sample';
import { askLayout } from './setup';
import { HomeSettings, openHomeSettings } from './home-settings';
import { DoctorNotice } from './doctor';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scopeEffect, scoped, scopedComputed, scopes, type Win } from '../scope';
import { openProject, windowOf } from '../windows';
import { notify } from '../notify';
import { windowSize } from '../ui/panel';
import { HOME_TILE, homeLogo, homeScroll, MARK_SHARE, splashDone, TILE_RADIUS } from './splash';
import { bytes, loadDiscover, loadMine, mine, minePending, ProjectShelves } from './cloud';
import { openCloud } from './cloud-link';
import { myOrgs } from './org-data';
import { RowSkeleton } from '../ui/skeleton';
import { LinearProgress } from '../ui/progress';
import { account, Avatar, loadAccount, requireSignIn } from './account';
import { homeAccountLabel, homeAccountState, homeWelcomeKey } from './home-account';
import { spot } from '../ui/spot';
import { byOpened, filterProjects, groupByOpened, withCloud, type Row } from './recent-groups';
import { HomeCard, loadActivity } from './home';
import { menuOpener, RightMenu } from '../ui/menu';
import { cloudMenu, launchNote, projectMenu } from './launch-menus';

const leave = () => launching.set(false);
/** Goes into a project from the start screen. Left from a project on the desktop, the project this window works on
 * stays here and the other opens in a window of its own (every project is a window); otherwise this window moves to
 * it. The window the project is in. */
async function enter(id: string): Promise<Win> {
  const w = here();
  const stay = leftProject() && !WEB && info()?.id !== id;
  leave();
  if (stay) return openProject(id);
  if (info()?.id !== id) await goTo(id);
  await w.run(askLayout);
  return w;
}

const all = scoped<ProjectEntry[]>([]);
/** The list has come at least once in this window (until then its rows show in outline). */
const allCame = scoped(false);
/** The cloud project a row is bringing to this computer (cloud_open), '' none. */
const fetchingCloud = signal('');
/** How many times a window's start screen has asked for the list (Page), and which ask's answer it shows. */
const listAsks = perScope(() => ({ asked: 0, shown: 0 }));
/** The list read again, after a project's menu renamed, copied, took off or deleted one. */
const reload = () => {
  const set = all.set;
  return op<ProjectEntry[]>('list_projects').then(set, () => {});
};
/** What a row's menu changed in the cloud (moved it to another space): the cloud projects are asked for again. */
const reloadCloud = () => loadMine(true);

/** The projects the AI is answering in on this server now, however the turn was started (this window, another, MCP),
 * asked every few seconds (working_projects reads memory only); one list for every window, as they share the server. */
const workingIds = signal<string[]>([]);
/** The projects whose AI finished since the person last opened them: a green dot on the start screen until they do,
 * and their number on the Dock's or the taskbar's icon, as unread messages are. */
const doneIds = signal<string[]>([]);
effect(() => {
  const n = doneIds().length;
  if (!WEB) void Notifications.setBadge(n).catch(() => {});
});
const nameOf = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;
setInterval(() => {
  const s = untracked(scopes)[0];
  if (!s) return;
  void op<{ id: string; dir: string }[]>('working_projects', {}, s).then(
    (l) => {
      const ids = l.map((p) => p.id);
      const was = untracked(workingIds);
      if (ids.join() === was.join()) return;
      // a project the AI just finished in: a green dot, and the system's notification while MOGA is not in front (a
      // project open in a window gets the conversation's own notification instead)
      const ended = was.filter((id) => !ids.includes(id));
      const dirs = new Map(untracked(lastDirs).map((p) => [p.id, p.dir]));
      for (const id of ended) {
        doneIds.update((d) => (d.includes(id) ? d : [...d, id]));
        if (!windowOf(id)) void notify('replyDone', { id: `project:${id}`, title: tr('launcher.done_title', { name: nameOf(dirs.get(id) ?? id) }), body: '' });
      }
      lastDirs.set([...l, ...untracked(lastDirs).filter((p) => !ids.includes(p.id))]);
      workingIds.set(ids);
    },
    () => {},
  );
}, 3000);
const lastDirs = signal<{ id: string; dir: string }[]>([]);
// a project a window is on is seen: its green dot goes
scopeEffect(() => {
  const id = info()?.id;
  if (!launching() && id && doneIds().includes(id)) doneIds.update((d) => d.filter((x) => x !== id));
});
/** Whether the AI is at work for this window: in its project, or on its start screen in any project. */
export const aiWorking = scopedComputed(() =>
  launching() ? workingIds().length > 0 : workingIds().includes(info()?.id ?? '') || chat()?.messages.at(-1)?.status === 'running',
);
// a turn started outside this window (another window, MCP) shows here once the server says the project is at work:
// the conversations are read again, and the one open is followed when it is the one answering
scopeEffect(() => {
  const id = info()?.id;
  if (launching() || !id || !workingIds().includes(id) || untracked(() => chat()?.messages.at(-1)?.status === 'running')) return;
  const w = here();
  void op<ChatSummary[]>('list_chats', {}, w).then(
    (list) =>
      w.run(() => {
        chats.set(list);
        const open = chat();
        if (open && list.some((c) => c.id === open.id && c.status === 'running')) void openChat(open.id);
      }),
    () => {},
  );
});
const asking = scoped<'new' | 'open' | null>(null);
/** The folder picker is open, or the folder picked is being read. */
const picking = scoped(false);
/** 打开工程 pressed: its two kinds, a folder or a .moga file, offered under it */
const choosing = scoped(false);
const text = scoped('');
const problem = scoped('');
const everything = scoped(false);
/** Words typed in the search over the projects: the sections go and only the projects they match show. */
const query = scoped('');

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return tr('time.just_now');
  if (s < 3600) return tr('time.minutes_ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('time.hours_ago', { n: Math.floor(s / 3600) });
  return tr('time.days_ago', { n: Math.floor(s / 86400) });
};

function Way(props: { id: string; icon: IconName; title: string; body: string; open?: boolean; onPress: () => void }) {
  return (
    <Press
      onPress={props.onPress}
      selected={props.open}
      class={`flex-row items-center gap-(--space-4) rounded-(--radius-xl) px-(--space-4) py-(--space-4) bg-surface-container hover:bg-surface-container-highest selected:bg-surface-container-highest`}
      accessibilityLabel={`${props.title}：${props.body}`}
      testID={`launch-${props.id}`}
    >
      <View class={`h-10 w-10 items-center justify-center rounded-(--radius-full) bg-secondary-container`}>
        <Icon name={props.icon} size={20} tone="on-secondary-container" />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)">
          <Text class={`text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground`}>{props.title}</Text>
        </View>
        <Text class={`text-(length:--type-body-small) leading-(--type-body-small-line) line-clamp-2 text-muted-foreground`}>{props.body}</Text>
      </View>
    </Press>
  );
}

function Recent(props: { p: Row<ProjectEntry> }) {
  const p = props.p;
  if (p.remote) return <RemoteRecent p={p} />;
  const busy = () => workingIds().includes(p.id);
  const done = () => !busy() && doneIds().includes(p.id);
  const here = () => info()?.id === p.id;
  const opener = menuOpener();
  return (
    <RightMenu items={() => projectMenu(p, { enter, reload, cloud: p.cloud })} opener={opener} testID={`launch-project-menu-${p.id}`}>
      <Press
        onPress={() => {
          if (p.missing) return;
          void enter(p.id);
        }}
        disabled={p.missing}
        class="rounded-(--radius-lg) hover:bg-surface-container-highest"
        accessibilityLabel={
          busy() || done()
            ? `${tr('launcher.open_project', { name: p.name })}，${tr(busy() ? 'launcher.working' : 'launcher.done')}`
            : tr('launcher.open_project', { name: p.name })
        }
        testID={`launch-project-${p.id}`}
      >
        {/* the whole row inside the press: a finger held on it opens the row's menu (an iPad), as a right click does,
            while a tap still goes to the press around it */}
        <View onLongPress={opener.hold} class="flex-row items-center gap-(--space-3) px-(--space-3) py-(--space-2)" testID="launch-project-hold">
          <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
            <Icon name={isSample(p.name) ? 'clapperboard' : 'folder'} size={16} tone="muted-foreground" />
          </View>
          <View class="flex-1 gap-(--space-1)">
            <View class="flex-row items-center gap-(--space-2)">
              <Text class="shrink text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{p.name}</Text>
              {/* saved to the cloud too: it opens on another computer, or from its link */}
              {p.cloud ? (
                <View accessibilityLabel={tr('launcher.in_cloud')} testID={`launch-cloud-mark-${p.id}`}>
                  <Icon name="cloud" size={14} tone="muted-foreground" />
                </View>
              ) : null}
            </View>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
              {p.missing ? tr('launcher.missing', { dir: p.dir }) : p.dir}
            </Text>
          </View>
          {busy() || done() ? (
            // a small dot: the AI at work (the ink's colour), or done since the project was last opened (green)
            <View class="flex-row items-center gap-(--space-2)" testID={`launch-${busy() ? 'working' : 'done'}-${p.id}`}>
              <View class={`h-2 w-2 rounded-(--radius-full) ${busy() ? 'bg-foreground' : 'bg-good-strong'}`} />
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {tr(busy() ? 'launcher.working' : 'launcher.done')}
              </Text>
            </View>
          ) : (
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {here() ? tr('launcher.last_opened') : ago(p.openedAt)}
            </Text>
          )}
        </View>
      </Press>
    </RightMenu>
  );
}

/** A cloud project not on this computer: a press brings it here (cloud_open) and goes in; its menu is the cloud
 * project's (its link, another space). */
function RemoteRecent(props: { p: Extract<Row<ProjectEntry>, { remote: object }> }) {
  const c = props.p.remote;
  const opener = menuOpener();
  const open = async () => {
    if (fetchingCloud()) return;
    const w = here();
    fetchingCloud.set(c.id);
    try {
      const e = await openCloud(c.id);
      await w.run(() => enter(e.id));
    } catch (e) {
      w.run(() => launchNote.set({ text: (e as Error).message, error: true }));
    } finally {
      fetchingCloud.set('');
    }
  };
  const org = () => (c.space ? myOrgs()?.find((g) => g.id === c.space)?.name : undefined);
  return (
    <RightMenu
      items={() => cloudMenu(c, () => void open(), reloadCloud, account() ? { me: account()!.id, orgs: myOrgs() ?? [] } : undefined)}
      opener={opener}
      testID={`launch-cloud-menu-${c.id}`}
    >
      <Press
        onPress={() => void open()}
        disabled={!!fetchingCloud()}
        class="rounded-(--radius-lg) hover:bg-surface-container-highest"
        accessibilityLabel={tr('launcher.open_cloud_project', { name: c.name })}
        testID={`launch-cloud-${c.id}`}
      >
        <View onLongPress={opener.hold} class="flex-row items-center gap-(--space-3) px-(--space-3) py-(--space-2)">
          <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
            <Icon name="cloud" size={16} tone="muted-foreground" />
          </View>
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{c.name}</Text>
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
              {[org() ?? tr('launcher.cloud_only'), bytes(c.latestSize)].join(' · ')}
            </Text>
          </View>
          {fetchingCloud() === c.id ? (
            <View class="w-24" testID={`launch-cloud-opening-${c.id}`}>
              <LinearProgress />
            </View>
          ) : (
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{ago(c.updated)}</Text>
          )}
        </View>
      </Press>
    </RightMenu>
  );
}

function Section(props: { title: string; body?: string; action?: JSX.Element; children?: JSX.Element }) {
  return (
    <View class="gap-(--space-2)">
      <View class="gap-(--space-1) px-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="flex-1 text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
          {props.action}
        </View>
        {props.body ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

/** Sign-in or account avatar beside Settings on the start screen: quiet while hub_me loads so neither state flashes,
 * directly offering 登录 when signed out, and a compact actionable avatar opening Settings → 账号 once signed in. */
function HomeActions() {
  const state = () => homeAccountState(account());
  const accountLabel = () => {
    const l = homeAccountLabel(account());
    return l.key === 'launcher.account_named' ? tr(l.key, { name: l.name }) : tr(l.key);
  };
  return (
    <View class="flex-row items-center gap-(--space-2)" testID="launch-actions">
      {state() === 'signed-out' ? (
        <Button label={tr('account.sign_in')} icon="log-in" variant="tonal" size="sm" onPress={() => requireSignIn(() => {})} testID="launch-sign-in" />
      ) : state() === 'signed-in' ? (
        <Press
          ref={spot('launch-account', () => () => openHomeSettings('account'))}
          onPress={() => openHomeSettings('account')}
          accessibilityLabel={accountLabel()}
          tooltip={<Hint>{accountLabel()}</Hint>}
          class="h-10 w-10 items-center justify-center rounded-(--radius-full) hover:bg-accent active:bg-muted"
          testID="launch-account"
        >
          <Avatar user={account()} size={32} />
        </Press>
      ) : null}
      <IconButton icon="settings" label={tr('settings.title')} onPress={() => openHomeSettings()} testID="launch-settings" />
    </View>
  );
}

function Page() {
  // the screen shows and MOGA is not known to be away: what it lists is asked for once each time this turns true (not
  // again when reachability goes from unknown to known, or when the account comes, which asked the Hub 4 or 5 times over
  // on a phone's start)
  const showing = computed(() => launching() && reachable() !== false);
  effect(() => {
    const set = all.set;
    const came = allCame.set;
    // asked again once MOGA answers, when it was started only after the app (the beta lock asked for `moga serve`)
    // an answer older than the one shown is dropped, and a failed one leaves the list as it is: on a phone the first ask
    // goes before the engine page has answered and can come back after a later one, or fail, which emptied a list that
    // had come
    if (showing()) {
      const asks = listAsks();
      const n = ++asks.asked;
      void op<ProjectEntry[]>('list_projects').then(
        (l) => n > asks.shown && ((asks.shown = n), set(l), came(true)),
        () => came(true),
      );
    }
  });
  // public projects to explore, asked again each time the screen shows (a filter picked asks by itself)
  effect(() => showing() && untracked(loadDiscover));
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
  const go = async () => {
    const v = text().trim();
    if (!v) return;
    const w = here();
    try {
      const p = asking() === 'new' ? await op<ProjectEntry>('new_project', { name: v, lang: uiLocale() }) : await op<ProjectEntry>('open_project', { dir: v });
      await w.run(() => {
        asking.set(null);
        text.set('');
        problem.set('');
        return enter(p.id);
      });
    } catch (e) {
      w.run(() => problem.set((e as Error).message));
    }
  };
  const ask = (a: 'new' | 'open') => {
    choosing.set(false);
    problem.set('');
    text.set('');
    asking.set(asking() === a ? null : a);
  };
  // 打开工程: the system's folder picker at once; the path typed only where no picker can be asked
  const pickFolder = async () => {
    if (picking()) return;
    const w = here();
    picking.set(true);
    problem.set('');
    try {
      const p = await pickProjectFolder();
      if (p === 'unavailable') return w.run(() => ask('open'));
      if (p) await w.run(() => (asking.set(null), enter(p.id)));
    } catch (e) {
      // said under the cards: the start screen covers the window, toasts too
      w.run(() => (asking.set(null), problem.set((e as Error).message)));
    } finally {
      w.run(() => picking.set(false));
    }
  };
  const sample = async () => {
    leave();
    const w = here();
    if (isOfficialSample(info()) || (await openSample())) {
      await w.run(askLayout);
      w.run(() => startGuide());
    }
  };
  // the project this window is on was opened last of all, whatever the list says: it leads, under 今天
  // with the person's cloud projects: marked where they are here, a row of their own where they are not
  const listed = () => {
    const id = info()?.id;
    return byOpened(
      withCloud(
        all().map((p) => (p.id === id ? { ...p, openedAt: new Date().toISOString() } : p)),
        mine()?.projects ?? [],
      ),
    );
  };
  const shown = () => (everything() ? listed() : listed().slice(0, 6));
  // the first screen is centred until the list changes length (a search, 全部): from then on its parts stay where they
  // are and the list grows or shrinks downwards, so the search field never moves under the person's eyes
  const at = { top: 0, left: 0, right: 0 };
  const pinned = signal<typeof at | null>(null);
  const searching = () => query().trim() !== '';
  const found = () => filterProjects(listed(), query());
  // two columns once the window has room for both; one under the other when it is narrow
  const wide = () => windowSize().width >= 960;
  const welcome = () => {
    const w = homeWelcomeKey(account());
    if (!w) return null;
    return w.key === 'launcher.welcome_named' ? tr(w.key, { name: w.name }) : tr(w.key);
  };
  effect(() => {
    if ((searching() || everything()) && !untracked(pinned)) pinned.set({ ...at });
  });
  effect(() => {
    if (launching()) return;
    pinned.set(null);
    launchNote.set(null);
  });
  return (
    <Scroll
      class="flex-1"
      contentClass="items-center px-(--space-8)"
      testID="launcher-scroll"
      // a launch gliding onto the tile up top follows the page while it is scrolled (splash.tsx)
      scrollEventThrottle={16}
      onScroll={(e) => homeScroll.set(e.offset.y)}
    >
      <View class="w-full max-w-5xl">
        {/* the first screen: the window's height, its columns in the middle of it, so the page opens calm and away
            from the top edge; a little less than the window, so MOGA Hub's heading shows there is more below */}
        <View
          class={`gap-(--space-8) pb-(--space-8) ${pinned() ? '' : 'justify-center pt-(--space-12)'}`}
          style={{ minHeight: Math.max(560, windowSize().height - 160), ...(pinned() ? { paddingTop: pinned()!.top } : {}) }}
          testID="launch-first"
        >
          {/* left from a project: the way back to it, where the eye starts */}
          <If when={leftProject() && info()}>
            <View class="flex-row items-center" onLayout={(e) => !pinned() && (at.top = e.bounds.origin.y)}>
              <Button variant="outlined" icon="chevron-left" label={tr('launcher.back', { name: info()!.name })} onPress={leave} testID="launch-back" />
            </View>
          </If>
          <View
            class={wide() ? 'flex-row items-start gap-(--space-12)' : 'gap-(--space-10)'}
            onLayout={(e) => !pinned() && !(leftProject() && info()) && (at.top = e.bounds.origin.y)}
          >
            {/* Account entry and Settings, without opening a project first, level with the logo's top edge: a
                narrow window's top right, beside the logo; a wide one's at the end of 最近的工程's title */}
            <If when={!wide()}>
              <View class="absolute right-0 top-0 z-10">
                <HomeActions />
              </View>
            </If>
            {/* left: who we are, then the ways in */}
            <View
              class={`gap-(--space-8) ${wide() ? 'w-96' : 'w-full'}`}
              style={pinned() && wide() ? { marginTop: pinned()!.left } : undefined}
              onLayout={(e) => !pinned() && (at.left = e.bounds.origin.y)}
              testID="launch-start"
            >
              <View class="gap-(--space-5)">
                {/* the launch's tile, the same proportions and colours, so a glide lands on it (splash.tsx); hidden until
                    the launch is over, so the one gliding in is the only one */}
                <View
                  ref={(r: ViewRef) => homeLogo.set(r)}
                  class="items-center justify-center bg-primary-container"
                  style={{ width: HOME_TILE, height: HOME_TILE, borderRadius: HOME_TILE * TILE_RADIUS, opacity: splashDone() ? 1 : 0 }}
                  testID="launch-logo"
                >
                  <LogoMark size={HOME_TILE * MARK_SHARE} playing={() => false} />
                </View>
                <View class="gap-(--space-2)">
                  <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">MOGA</Text>
                  {welcome() ? (
                    <Text
                      class="text-(length:--type-body-large) leading-(--type-body-large-line) font-medium text-foreground line-clamp-2"
                      testID="launch-welcome"
                    >
                      {welcome()!}
                    </Text>
                  ) : (
                    <Text class="text-(length:--type-body-large) leading-(--type-body-large-line) font-medium text-foreground">{tr('launcher.tagline')}</Text>
                  )}
                  <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('launcher.tagline_body')}</Text>
                </View>
              </View>
              <View class="gap-(--space-3)">
                <Way
                  id="new"
                  icon="folder-plus"
                  title={tr('projects.new')}
                  body={tr('launcher.new_body')}
                  open={asking() === 'new'}
                  onPress={() => ask('new')}
                />
                <If when={asking() === 'new'}>
                  <Ask go={go} />
                </If>
                {/* 打开工程: a project folder or a .moga file, one way in that offers both; the folder is the system's
                    picker, the path typed only where no picker can be asked; a .moga file opens, on the desktop, in a
                    window of its own while this one stays on the start screen */}
                <Way
                  id="open"
                  icon="folder-input"
                  title={tr('launcher.open')}
                  body={WEB ? tr('launcher.open_any_body_web') : tr('launcher.open_any_body')}
                  open={choosing() || asking() === 'open' || picking()}
                  onPress={() => (asking.set(null), choosing.set(!choosing()))}
                />
                <If when={choosing()}>
                  {/* its corners are the buttons' half height (16) plus its --space-4 (12) padding: --radius-xl (28) */}
                  <View class="flex-row flex-wrap gap-(--space-2) rounded-(--radius-xl) bg-surface-container p-(--space-4)" testID="launch-open-choice">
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
                <If when={asking() === 'open'}>
                  <Ask go={go} />
                </If>
                <If when={!asking() && problem()}>
                  <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="launch-problem">
                    {problem()}
                  </Text>
                </If>
                {/* from the npm package nothing came installed: what is still missing, and how to get it */}
                <If when={SERVED}>
                  <DoctorNotice />
                </If>
              </View>
              {/* the Marketplace's projects, the official sample first (where the onboarding tour runs): beside the
                  person's own projects in a wide window; in a narrow one under them, at the foot (below) */}
              <If when={wide()}>
                <ProjectShelves enter={enter} only="explore" sample={sample} max={4} />
              </If>
            </View>

            {/* right: the projects to go back to */}
            <View
              class={`gap-(--space-8) ${wide() ? 'flex-1 min-w-0' : 'w-full'}`}
              style={pinned() && wide() ? { marginTop: pinned()!.right } : undefined}
              onLayout={(e) => !pinned() && (at.right = e.bounds.origin.y)}
              testID="launch-side"
            >
              <>
                <Section title={tr('launcher.recent')} action={wide() ? <HomeActions /> : undefined}>
                  <If
                    when={listed().length > 0 || !allCame() || minePending()}
                    else={
                      <View
                        class="items-center gap-(--space-2) rounded-(--radius-xl) bg-surface-container px-(--space-6) py-(--space-10)"
                        testID="launch-recent-empty"
                      >
                        <Icon name="folder" size={24} tone="muted-foreground" />
                        <Text class="text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
                          {tr('launcher.recent_empty')}
                        </Text>
                      </View>
                    }
                  >
                    {/* concentric corners, as the palette's: the card's --radius-xl (28) is the field's and the rows' --radius-lg (16)
                        plus its --space-4 (12) padding */}
                    <View class="gap-(--space-1) rounded-(--radius-xl) bg-surface-container p-(--space-4)" testID="launch-recent">
                      <TextField
                        value={query()}
                        onChange={query.set}
                        onEscape={() => query.set('')}
                        label={tr('launcher.search')}
                        placeholder={tr('launcher.search')}
                        icon="search"
                        large
                        testID="launch-search"
                      />
                      {/* typed: only what matches, no sections; else the last opened first, by when it was opened */}
                      {!allCame() ? (
                        <View testID="launch-recent-loading">
                          <RowSkeleton />
                          <RowSkeleton />
                          <RowSkeleton />
                        </View>
                      ) : searching() ? (
                        found().length ? (
                          found().map((p) => <Recent p={p} />)
                        ) : (
                          <Text
                            class="px-(--space-3) py-(--space-4) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground"
                            testID="launch-no-match"
                          >
                            {tr('launcher.no_match', { q: query().trim() })}
                          </Text>
                        )
                      ) : (
                        groupByOpened(shown(), new Date()).map((g) => (
                          <View class="gap-(--space-1)" testID={`launch-when-${g.when}`}>
                            <Text class="px-(--space-3) pt-(--space-2) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
                              {tr(`launcher.when.${g.when}`)}
                            </Text>
                            {g.projects.map((p) => (
                              <Recent p={p} />
                            ))}
                          </View>
                        ))
                      )}
                      {/* what a project's menu did, or why it could not: toasts are under the start screen */}
                      <If when={launchNote()}>
                        <Text
                          class={`px-(--space-3) py-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) ${launchNote()?.error ? 'text-destructive' : 'text-muted-foreground'}`}
                          testID="launch-note"
                        >
                          {launchNote()?.text ?? ''}
                        </Text>
                      </If>
                      {/* the cloud projects on their way, under the ones from this computer */}
                      <If when={allCame() && !searching() && minePending()}>
                        <RowSkeleton testID="launch-recent-cloud-loading" />
                      </If>
                      <If when={!searching() && listed().length > 6}>
                        <View class="flex-row px-(--space-1)">
                          <Button
                            variant="text"
                            size="sm"
                            label={everything() ? tr('launcher.less') : tr('launcher.all', { n: listed().length })}
                            onPress={() => everything.set(!everything())}
                            testID="launch-all"
                          />
                        </View>
                      </If>
                    </View>
                  </If>
                </Section>
                {/* how the person has been doing: under the projects to go back to, as it matters less than they do */}
                <HomeCard />
                <ProjectShelves enter={enter} only="mine" />
              </>
            </View>
            {/* a narrow window (a phone): the person's own projects first, under the ways in; then what others made */}
            <If when={!wide()}>
              <ProjectShelves enter={enter} only="explore" sample={sample} max={4} />
            </If>
          </View>
        </View>
      </View>
    </Scroll>
  );
}

/** The name of a new project, or the folder of one to open where no folder picker can be asked; under its way in. Its
 * corners are the field's (--radius, 12) plus its --space-3 (8) padding. */
function Ask(props: { go: () => void }) {
  return (
    <View class="gap-(--space-1) rounded-(--radius-lg-increased) bg-surface-container p-(--space-3)">
      <View class="flex-row items-center gap-(--space-2)">
        <View class="flex-1">
          <TextField
            value={text()}
            onChange={text.set}
            onSubmit={props.go}
            autoFocus
            label={asking() === 'new' ? tr('launcher.name') : tr('launcher.folder')}
            placeholder={asking() === 'new' ? tr('launcher.name_hint') : tr('launcher.folder_hint')}
            testID="launch-field"
          />
        </View>
        <Button label={asking() === 'new' ? tr('launcher.create') : tr('launcher.go_open')} onPress={props.go} testID="launch-go" />
      </View>
      <If when={problem()}>
        <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text>
      </If>
    </View>
  );
}

/** Over the whole window while it is the start screen. */
export function Launcher() {
  return (
    <If when={launching()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="launcher">
        <Page />
        <HomeSettings />
      </View>
    </If>
  );
}
