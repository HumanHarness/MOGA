// The Home's sidebar, as a design tool's file browser has one: MOGA and Settings (every project's: a project's own
// settings are in the project), who is signed in, the search, then where to look: 首页, 最近, 素材市场; the folders
// projects are kept in (each indexed folder, and 其他位置 for projects opened from anywhere else; 添加文件夹 indexes
// one more); the cloud (我的云端, and 云端成品: the videos renders sent there) and each organization (创建组织 starts one); at its foot, how much of the cloud is
// used, and the two ways in: 新建工程 and 打开. A picked place is on a tonal fill, the others on none: no outlines.
import { computed, Scroll, Text, View, type JSX, type ViewRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon, type IconName } from '../ui/icon';
import { LogoMark } from '../ui/logo';
import { LinearProgress } from '../ui/progress';
import { askName } from '../ui/ask';
import { op, WEB, type ProjectEntry } from '../api';
import { spot } from '../ui/spot';
import { here } from '../scope';
import { launchWindow } from '../launch';
import { homeLogo, MARK_SHARE, splashDone, TILE_RADIUS } from './splash';
import { account, Avatar, requireSignIn } from './account';
import { homeAccountLabel, homeAccountState } from './home-account';
import { openHomeSettings } from './home-settings';
import { myOrgs } from './org-data';
import { openTeamFlow } from './team-flow';
import { bytes, mine } from './cloud';
import { loadRenders, readyCount } from './cloud-renders';
import { pickFolder } from './folder';
import { folderName, homeQuery, homeView, indexed, ownSpace, type HomeView } from './home-nav';
import { launchNote } from './launch-menus';

/** The logo's tile at the sidebar's top: the launch glides onto it (splash.tsx). */
const TILE = 32;

/** A place in the sidebar: its icon, its name, how many projects are in it. */
function Place(props: { view: HomeView; icon: IconName; label: string; count?: number; mark?: string; testID: string }) {
  const on = () => homeView() === props.view;
  return (
    <Press
      ref={spot(props.testID, () => () => homeView.set(props.view))}
      onPress={() => homeView.set(props.view)}
      selected={on()}
      accessibilityLabel={props.label}
      class="group h-9 flex-row items-center gap-(--space-3) rounded-(--radius-full) px-(--space-4) hover:bg-surface-container-high selected:bg-secondary-container"
      testID={props.testID}
    >
      {props.mark ? (
        <View class="h-5 w-5 items-center justify-center rounded-(--radius-xs) bg-tertiary-container">
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-semibold text-on-tertiary-container">{props.mark}</Text>
        </View>
      ) : (
        <Icon name={props.icon} size={18} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />
      )}
      <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-selected:text-on-secondary-container line-clamp-1">
        {props.label}
      </Text>
      {props.count ? (
        <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{String(props.count)}</Text>
      ) : null}
    </Press>
  );
}

/** A group's heading, and its one action (添加文件夹, 创建组织). */
function Heading(props: { title: string; add?: { label: string; onPress: () => void; testID: string } }) {
  return (
    <View class="h-8 flex-row items-center pl-(--space-4) pt-(--space-3)">
      <Text class="flex-1 text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.title}</Text>
      {props.add ? <IconButton icon="plus" label={props.add.label} size="sm" onPress={props.add.onPress} testID={props.add.testID} /> : null}
    </View>
  );
}

/** Indexes one more folder: picked with the system's picker, or its path typed where nothing can ask. */
async function addFolder() {
  const picked = await pickFolder();
  const dir =
    picked === 'unavailable'
      ? await askName({ title: tr('home.add_folder'), body: tr('home.add_folder_body'), name: '', action: tr('home.add_folder_go') })
      : picked;
  if (!dir) return;
  try {
    indexed.set(await op<string[]>('index_folder', { dir }));
    homeView.set(`folder:${indexed().find((f) => f === dir || f.endsWith(dir.replace(/[\\/]+$/, ''))) ?? dir}`);
  } catch (e) {
    launchNote.set({ text: (e as Error).message, error: true });
  }
}

/** Who is signed in (a press opens Settings → 账号), or 登录. */
function Who() {
  const state = () => homeAccountState(account());
  const label = () => {
    const l = homeAccountLabel(account());
    return l.key === 'launcher.account_named' ? tr(l.key, { name: l.name }) : tr(l.key);
  };
  return (
    <View class="min-h-11 flex-row items-center" testID="launch-actions">
      {state() === 'signed-out' ? (
        <Button label={tr('account.sign_in')} icon="log-in" variant="tonal" size="sm" onPress={() => requireSignIn(() => {})} testID="launch-sign-in" />
      ) : state() === 'signed-in' ? (
        <Press
          ref={spot('launch-account', () => () => openHomeSettings('account'))}
          onPress={() => openHomeSettings('account')}
          accessibilityLabel={label()}
          tooltip={<Hint>{label()}</Hint>}
          class="min-w-0 flex-1 flex-row items-center gap-(--space-3) rounded-(--radius-full) p-(--space-2) pr-(--space-4) hover:bg-surface-container-high"
          testID="launch-account"
        >
          <Avatar user={account()} size={28} />
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">
            {account()?.name ?? ''}
          </Text>
        </Press>
      ) : null}
    </View>
  );
}

export function HomeSidebar(props: { all: ProjectEntry[]; onNew: () => void; onOpen: () => void; opening?: boolean; back?: JSX.Element }) {
  const launch = here() === launchWindow;
  const count = (pred: (p: ProjectEntry) => boolean) => props.all.filter(pred).length;
  const elsewhere = computed(() => count((p) => !p.folder && !p.missing));
  const line = () => mine();
  void loadRenders();
  return (
    <View class="h-full w-64 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-lowest p-(--space-2)" testID="home-sidebar">
      <View class="flex-row items-center gap-(--space-3) pl-(--space-2)">
        {/* the launch's tile, its proportions and colours, so the glide lands on it; hidden until the launch is over */}
        <View
          ref={(r: ViewRef) => launch && homeLogo.set(r)}
          class="items-center justify-center bg-primary-container"
          style={{ width: TILE, height: TILE, borderRadius: TILE * TILE_RADIUS, opacity: !launch || splashDone() ? 1 : 0 }}
          testID="launch-logo"
        >
          <LogoMark size={TILE * MARK_SHARE} playing={() => false} />
        </View>
        <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">MOGA</Text>
        <IconButton icon="settings" label={tr('settings.title')} onPress={() => openHomeSettings()} testID="launch-settings" />
      </View>
      <Who />
      {/* left from a project: the way back to it */}
      {props.back}
      <TextField
        value={homeQuery()}
        onChange={homeQuery.set}
        onEscape={() => homeQuery.set('')}
        label={tr('launcher.search')}
        placeholder={tr('launcher.search')}
        icon="search"
        testID="launch-search"
      />
      <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="home-places">
        <Place view="home" icon="house" label={tr('home.nav.home')} testID="home-nav-home" />
        <Place view="recent" icon="clock" label={tr('home.nav.recent')} testID="home-nav-recent" />
        <Place view="market" icon="store" label={tr('panel.market')} testID="home-nav-market" />
        {/* the web version keeps its projects in the browser: no folders there */}
        <If when={!WEB}>
          <Heading title={tr('home.folders')} add={{ label: tr('home.add_folder'), onPress: () => void addFolder(), testID: 'home-add-folder' }} />
          {indexed().map((dir) => (
            <Place
              view={`folder:${dir}`}
              icon="folder"
              label={folderName(dir)}
              count={count((p) => p.folder === dir)}
              testID={`home-folder-${folderName(dir)}`}
            />
          ))}
          <If when={elsewhere() > 0}>
            <Place view="elsewhere" icon="hard-drive" label={tr('home.elsewhere')} count={elsewhere()} testID="home-nav-elsewhere" />
          </If>
        </If>
        <Heading title={tr('home.cloud')} />
        <Place
          view="cloud"
          icon="cloud"
          label={tr('cloud.mine')}
          count={(mine()?.projects ?? []).filter((p) => ownSpace(p.space)).length}
          testID="home-nav-cloud"
        />
        <Place view="renders" icon="film" label={tr('renders.title')} count={readyCount()} testID="home-nav-renders" />
        <Heading
          title={tr('home.orgs')}
          add={{
            label: tr('home.new_org'),
            onPress: () => (account() ? void openTeamFlow() : requireSignIn(() => void openTeamFlow())),
            testID: 'home-new-org',
          }}
        />
        {(myOrgs() ?? []).map((o) => (
          <Place
            view={`org:${o.id}`}
            icon="users"
            mark={o.name.slice(0, 1).toUpperCase()}
            label={o.name}
            count={(mine()?.projects ?? []).filter((p) => p.space === o.id).length}
            testID={`home-org-${o.id}`}
          />
        ))}
      </Scroll>
      {/* how much of one's own cloud is used */}
      <If when={line()?.quota}>
        <View class="gap-(--space-2) px-(--space-2) pb-(--space-1)" testID="home-storage">
          <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr('home.storage', { used: bytes(line()!.used), quota: bytes(line()!.quota!) })}
          </Text>
          <LinearProgress value={() => Math.min(1, line()!.used / line()!.quota!)} />
        </View>
      </If>
      <View class="flex-row gap-(--space-2)">
        <View class="flex-1">
          <Button label={tr('projects.new')} icon="plus" onPress={props.onNew} testID="launch-new" />
        </View>
        <View class="flex-1">
          <Button label={tr('home.open')} icon="folder-input" variant="tonal" disabled={props.opening} onPress={props.onOpen} testID="launch-open" />
        </View>
      </View>
    </View>
  );
}
