// MOGA, the desktop app. The Control Rail on the left (or the right, rail-side.ts) shows and hides the panels (the conversation, the library, the
// preview, settings); beside it, the panels in a free layout (panels.tsx): columns
// and rows as a person drags them, panels sharing a place as tabs. Every panel is a ui/panel Panel: a rounded tonal
// block with a fixed-height header of icon + label; one gap token (--panel-gap) separates them everywhere and shows the
// window's darker tone (no lines). Panels come from the registry.
//
// Each project open is a window of its own (windows.ts), all drawn here from one engine: each window's components work
// in its scope (scope.ts), so its project, tabs, conversation and layout are its own.
import { SelectionToolbar } from './features/selection-toolbar';
import { noteHand, notePress, PickToolbar } from './features/pick-toolbar';
import { cleanup, computed, effect, mount, Storage, Text, untracked, View, type ViewRef } from 'nsh';
import { ResizablePanel, ResizablePanelGroup, type ResizeHandleContext } from 'nsh/base';
import { ClosingHint, handleState } from './ui/collapse';
import { Application, Window, isAvailable as desktop } from 'nsh/desktop';
import { tellError } from './error-notice';
import { InPanel } from './ui/spot';
import { previewOriginal } from './features/hold-original';
import { bind, finishSaves, focusScope, here, onScope, perScope, scoped, scopedComputed, scopeEffect, scopes, ScopeContext, settle, type Win } from './scope';
import { closed, reopenWindows } from './windows';
import { Head } from 'nsh/web';
import { besideMark, follow, H_HANDLE, nearPoint, Panel, PanelBody, PanelHeader, refs, V_HANDLE, windowSize } from './ui/panel';
import { Icon } from './ui/icon';
import { onHub } from './features/assets-library';
import { AssetsPane, LibraryViewSwitch } from './features/assets';
import { ProjectMenu } from './features/cloud';
import { PageDomainsNote } from './features/page-domains';
import { openProjectSettings, ProjectSettingsDialog } from './features/project-settings';
import { RevertConflicts } from './features/element-revert';
import './features/inbox';
import './features/timeline-panel';
import './features/feedback-hub';
import { PreviewPane } from './features/preview';
import { closeWindow, installTray, quitApp } from './features/tray';
import { SettingsScreen } from './features/settings';
import { watchForUpdates } from './features/update';
import { watchForNewBuild } from './features/web-update';
import { Rail } from './features/rail';
import { railSide } from './features/rail-side';
import { fullPreview } from './features/full-screen';
import { loadCamera } from './features/camera';
import { PerfRecorder } from './features/perf-recorder';
import {
  dockBack,
  dragAt,
  draggingPanel,
  draggingTab,
  dropAt,
  floating,
  frontOf,
  layout,
  panels,
  PREVIEW,
  registerPanel,
  setSizes,
  sizes,
  tabsOf,
  windowId,
  type Node,
  type Stack,
  type Drop,
} from './panels';
import { failures, overall, railNote } from './features/imports';
import { grow, startPerf, watch } from './perf';
import { error, info, launching, loadChats, loadProject, uiLangTag } from './store';
import { beforeProject } from './before-project';
import { settingsOpen } from './features/settings-open';
import { rpc, projectId, WEB } from './api';
import { EdgeFollowKey, edgePreview } from './features/timeline-edge-follow';
import { bindShortcuts } from './shortcuts';
import { unzoom, Zoomed } from './ui/zoom';
import { FormatDialog } from './features/format';
import { ExportDialog, EXPORTS } from './features/export';
import { ExportsPane } from './features/export-pane';
import { ChangelogDialog, showWhatsNew } from './features/changelog';
import { MissingDialog } from './features/missing';
import { AnalyticsDialog, askAnalytics } from './features/consent';
import { AskFirst } from './ui/ask';
import { SavePresetDialog } from './features/save-preset';
import { FeedbackShareDialog } from './features/feedback-share';
import { CopySharedDialog, PublicShareDialog, ViewBanner } from './features/public-share';
import { LayoutDialog } from './features/setup';
import { AccountDialogs } from './features/account';
import { TeamFlowDialog } from './features/team-flow';
import { PublishDialog } from './features/publish';
import { BetaLock, untilUnlocked } from './features/beta';
import { followProject } from './features/live';
import { offerNewerVersion } from './features/newer-version';
import { GuideLayer } from './features/guide';
// every panel's own guide, offered by the right-click menu of its tab
import './features/panel-guides';
// the Marketplace: its own panel and rail switch
import './features/market';
import { Palette } from './features/palette';
import { Snackbar } from './features/snackbar';
import { aiWorking, Launcher } from './features/launcher';
import { noteActive } from './features/home';
import { goTo, openLinked, openShared, packProject } from './features/projects';
import { incoming } from './features/incoming';
import { addressReady, followLinks, offerDesktop, showPlace } from './features/place';
import { opensProject } from '../core/place-link.ts';
import { launcherReady, launchWindow, reloaded } from './launch';
import { Splash, splashReady } from './features/splash';
import { GraphPane } from './features/graph-view';
import { ensureEngine } from './features/engine';
import { PhoneApp } from './features/phone';
import { InAppMoga } from './features/in-app-view';
import { decided, phone } from './features/phone-mode';
import { t as tr } from 'nsh/i18n';

// every window has MOGA's own panels
onScope(() => {
  registerPanel({
    id: 'library',
    get title() {
      return tr('panel.library');
    },
    icon: 'shapes',
    place: 'side',
    order: 20,
    render: () => <AssetsPane />,
    // files coming in: the switch is a ring of how far all of them have got, and marks one that did not come in
    progress: () => {
      const v = overall();
      grow('rail.progress', v);
      return v;
    },
    alert: () => failures() > 0,
    note: railNote,
    // the control bar: what is done with the whole project, and how the library lists (its cloud sync is the rail's,
    // features/cloud-panel.tsx)
    header: [
      { priority: 2, render: () => <ProjectMenu /> },
      { priority: 1, when: () => !onHub(), render: () => <LibraryViewSwitch /> },
    ],
  });
  registerPanel({
    id: EXPORTS,
    get title() {
      return tr('panel.exports');
    },
    icon: 'download',
    place: 'side',
    order: 35,
    render: () => <ExportsPane />,
  });
  registerPanel({
    id: PREVIEW,
    get title() {
      return tr('panel.preview');
    },
    icon: 'video',
    place: 'sub',
    order: 0,
    chrome: false,
    render: () => <PreviewPane />,
  });
  registerPanel({
    id: 'graph',
    get title() {
      return tr('panel.graph');
    },
    icon: 'workflow',
    place: 'sub',
    order: 16,
    render: () => <GraphPane />,
  });
});

/** One place: the panels sharing it as tabs in its header (in their order), the front one showing. The preview draws
 * its own panel and header, and has a place to itself. */
function Place(props: { s: Stack }) {
  // only which panel is in front of this place: another place's tab switch, or the list of panels changing, must not
  // draw this one again (the preview's page would reload and flash black)
  const front = computed(() => {
    const t = tabsOf(props.s);
    return (t.find((x) => x.id === frontOf(props.s)) ?? t[0])?.id ?? null;
  });
  return (
    <View class="flex-1" ref={bind((r: ViewRef) => props.s.tabs[0] && refs().bodies.set(props.s.tabs[0], r))}>
      {front() ? untracked(() => <Shown s={props.s} id={front()!} />) : null}
    </View>
  );
}
function Shown(props: { s: Stack; id: string }) {
  const p = untracked(() => panels().find((x) => x.id === props.id));
  if (!p) return null;
  if (p.id === PREVIEW) return <PreviewRoom />;
  // the controls inside know which panel they are in (the guide keeps its pointer inside it, ui/spot.ts)
  if (p.chrome === false) return <InPanel.Provider value={p.id}>{p.render()}</InPanel.Provider>;
  return (
    <InPanel.Provider value={p.id}>
      <Panel testID={`panel-${p.id}`}>
        <PanelHeader icon={p.icon} title={p.title} handle={p.id} groups={p.header} stack={tabsOf(props.s)} />
        <PanelBody>{p.render()}</PanelBody>
      </Panel>
    </InPanel.Provider>
  );
}

/** The preview is drawn once and kept: its place only holds room for it, and the preview sits over that room. A layout
 * change moves it and never draws it again, so its page does not reload (and flash black). */
type Box = { x: number; y: number; w: number; h: number };
const previewAt = scoped<Box | null>(null);
const rooms = perScope(() => ({ n: 0 }));
function PreviewRoom() {
  let ref: ViewRef | undefined;
  const w = here();
  const settled = <T,>(p: Promise<T>) => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 300))]);
  // a measure still on its way when the room goes (a layout read from storage without the preview replaces the first
  // one at once) must not bring the preview back over the panels that took its place
  let gone = false;
  const at = async () => {
    const area = refs(w).area;
    if (!ref || !area) return;
    const [m, a] = await Promise.all([settled(ref.measure()), settled(area.measure())]);
    if (m && a && !gone)
      previewAt.of(w).set({ x: m.pagePosition.x - a.pagePosition.x, y: m.pagePosition.y - a.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height });
  };
  const room = rooms();
  room.n++;
  cleanup(() => {
    gone = true;
    room.n--;
    // the layout drawn again makes a new room in the same turn: only a preview put away loses its room
    queueMicrotask(() => room.n === 0 && previewAt.of(w).set(null));
  });
  return <View class="flex-1" ref={(r: ViewRef) => (ref = r)} onLayout={bind(() => void at())} testID="preview-room" />;
}
function KeptPreview() {
  const preview = untracked(() =>
    panels()
      .find((x) => x.id === PREVIEW)!
      .render(),
  );
  let last: Box = { x: 0, y: 0, w: 0, h: 0 };
  const box = () => (last = previewAt() ?? last);
  // over the whole screen it takes the layout's area, which is the window then (App)
  const style = () =>
    fullPreview() ? { left: 0, top: 0, width: '100%' as const, height: '100%' as const } : { left: box().x, top: box().y, width: box().w, height: box().h };
  // under Settings it is out of sight too: a page drawn by the system would show through
  const on = () => !!previewAt() && !settingsOpen();
  return (
    <View class={`absolute ${on() ? 'flex' : 'hidden'}`} style={{ ...style(), pointerEvents: on() ? 'box-none' : 'none' }}>
      {preview}
    </View>
  );
}

/** What a part of the layout wants along its split's axis: the preview's part takes what the others leave. */
/** The layout's root part, which a new root draws again. */
const rootId = scopedComputed(() => layout()?.id ?? null);
const holdsPreview = (n: Node): boolean => (n.t === 'stack' ? n.tabs.includes(PREVIEW) : n.kids.some(holdsPreview));
const want = (n: Node, axis: 'row' | 'col', all: Node[]) => (holdsPreview(n) || !all.some(holdsPreview) ? null : axis === 'row' ? 400 : 300);

/** The part of the layout `id` names, as the layout is now. */
const find = (n: Node | null, id: string): Node | null =>
  !n ? null : n.id === id ? n : n.t === 'split' ? n.kids.reduce<Node | null>((f, k) => f ?? find(k, id), null) : null;

/** A part of the layout: a place, or places side by side (a row) or one over another (a column), each resizable.
 * One gap (--panel-gap) everywhere: the handles sit inside it. A part is kept while its id is in the layout: it reads
 * itself from the layout, and a split's kids are keyed by their ids, so a change elsewhere leaves it as it is.
 * A part's id names one kind of part for good (panels.tsx makes a new id for a new split or place). */
function Part(props: { id: string }) {
  const id = props.id;
  const node = computed(() => find(layout(), id));
  const first = untracked(node);
  if (!first) return null;
  if (first.t === 'stack') return <Place s={(node() ?? first) as Stack} />;
  const split = () => (node() ?? first) as Extract<Node, { t: 'split' }>;
  const axis = first.axis;
  const kids = computed(() => split().kids);
  const saved = () => (sizes()[id]?.length === kids().length ? sizes()[id] : null);
  return (
    <ResizablePanelGroup
      axis={axis === 'row' ? 'horizontal' : 'vertical'}
      class="flex-1 gap-(--panel-gap)"
      handleClass={axis === 'row' ? H_HANDLE : V_HANDLE}
      handleAccessibilityLabel={axis === 'row' ? tr('layout.resize_width') : tr('layout.resize_height')}
      onResize={(e) => setSizes(id, e.sizes)}
      // held near where a part can shrink, the part is drawn going away; let go then, it closes (ui/collapse.tsx)
      renderHandle={bind((h: ResizeHandleContext) => {
        handleState(id, axis, MIN_SIZE(axis), h);
        return <View />;
      })}
    >
      <Each of={kids()} key={(k) => k.id}>
        {(k, i) => (
          <ResizablePanel
            ref={bind((r: ViewRef) => refs().parts.set(`${id}:${i()}`, r))}
            size={saved()?.[i()] ?? want(k(), axis, kids())}
            minSize={MIN_SIZE(axis)}
            class="flex"
          >
            <Part id={k().id} />
          </ResizablePanel>
        )}
      </Each>
    </ResizablePanelGroup>
  );
}

const dropId = (d: Drop) => {
  const t = d.to;
  if (d.hide) return 'drop-hide';
  if (d.rail !== undefined) return 'drop-rail';
  return !t ? 'drop-tab' : 'edge' in t ? `drop-window-${t.edge}` : 'split' in t ? 'drop-gap' : `drop-${t.where}`;
};
/** Where a dragged panel would land: the room it would take there, filled in, saying what happens; in a header, a
 * bar between the tabs where it goes in. */
function DropHint() {
  const d = () => dropAt();
  const p = () => panels().find((x) => x.id === draggingPanel());
  return (
    <If when={d()}>
      {/* over the rail's logo, the target draws itself (rail.tsx); beside it, in the error colour, what letting go does */}
      <If
        when={d()!.hide}
        else={
          <>
            <View
              class="absolute items-center justify-center rounded-(--radius-lg) bg-primary/30"
              style={{ pointerEvents: 'none', left: d()!.x, top: d()!.y, width: d()!.w, height: d()!.h }}
              testID={dropId(d()!)}
            >
              <If when={!d()!.bar}>
                {/* one line, as wide as the room allows (a narrow room ends it in …) */}
                <View class="max-w-full flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2)">
                  <Icon name={p()?.icon ?? 'panel-bottom'} size={18} tone="primary-foreground" />
                  <Text
                    class="min-w-0 shrink truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground"
                    testID="drop-label"
                  >
                    {d()!.label}
                  </Text>
                </View>
              </If>
            </View>
            <If when={d()!.bar}>
              <View
                class="absolute rounded-(--radius-full) bg-primary"
                style={{ pointerEvents: 'none', left: d()!.bar!.x, top: d()!.bar!.y, width: d()!.bar!.w, height: d()!.bar!.h }}
                testID="drop-bar"
              />
              {/* beside the bar, or left of it where the window ends, on one line */}
              <View
                class="absolute rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2)"
                style={{ pointerEvents: 'none', ...besideMark(d()!.bar!.x + d()!.bar!.w, d()!.bar!.x, d()!.bar!.y + Math.min(d()!.bar!.h, 40) / 2) }}
                testID="drop-bar-label"
              >
                <Text
                  class="truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground"
                  testID="drop-label"
                >
                  {d()!.label}
                </Text>
              </View>
            </If>
          </>
        }
      >
        <View
          class="absolute rounded-(--radius-full) bg-destructive px-(--space-4) py-(--space-2)"
          style={{ pointerEvents: 'none', ...besideMark(d()!.x + d()!.w, d()!.x, d()!.y + d()!.h / 2) }}
          testID="drop-hide"
        >
          <Text class="truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-destructive-foreground" testID="drop-label">
            {d()!.label}
          </Text>
        </View>
      </If>
    </If>
  );
}

/** The dragged panel's icon and title, under the pointer: one line (a long title ends in …), and whole inside the window
 * wherever the pointer is, so near an edge it goes to the pointer's other side rather than being squeezed. */
function DragChip() {
  const p = () => panels().find((x) => x.id === draggingPanel()) ?? draggingTab();
  return (
    <If when={dragAt() && p()}>
      <View
        class="absolute flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2) shadow-lg"
        style={{ pointerEvents: 'none', ...nearPoint(dragAt()!) }}
        testID="drag-chip"
      >
        <Icon name={p()!.icon} size={16} tone="primary-foreground" />
        <Text class="min-w-0 shrink truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground">
          {p()!.title}
        </Text>
      </View>
    </If>
  );
}

/** The smallest a part of a split gets along its axis; dragged past it, it closes. */
const MIN_SIZE = (axis: 'row' | 'col') => (axis === 'row' ? 280 : 160);

/** Once, as the app starts: the keys, updates, the look, and the first window on the project it was on last (one the
 * server no longer has falls back to the one it started with), then the windows that were open beside it. */
async function start(first: Win) {
  bindShortcuts();
  watchForUpdates();
  watchForNewBuild();
  void loadCamera();
  // a web page's address names its project (features/place.ts), so each browser tab reloads into its own
  const id = incoming.local ?? (await Storage.getItem('moga.project').catch(() => null));
  // the released app starts its own MOGA when nothing answers (features/engine.ts): the first time it unpacks, so the
  // splash gives way to the lock's "Starting MOGA" while it does, and the project loads once MOGA answers
  const engine = ensureEngine();
  if ((await Promise.race([engine, new Promise((r) => setTimeout(() => r(null), 1500))])) === null) {
    splashReady();
    await engine;
  }
  // the start screen opens no project behind it: what it shows needs none, and reading one (its compositions, a stage
  // drawing its first composition, its conversations) made opening the app slow, on the web with every project ever
  // opened read into memory first. The project is read once one is opened from it (loadOnEntering)
  await launcherReady;
  const deferred = launching.of(first)() === true;
  if (deferred) first.run(loadOnEntering);
  // a project this MOGA doesn't list (another MOGA's, or one forgotten since) is not asked for at all: every call on it
  // would fail, some where nothing catches it
  const known =
    !first.closed && !deferred && id
      ? await rpc('list_projects', {}, first).then(
          (l) => l.some((p) => p.id === id && !p.missing),
          () => true,
        )
      : false;
  try {
    if (!first.closed && !deferred) {
      await first.run(() => {
        if (id && known) projectId.set(id);
        return loadProject();
      });
      if (error.of(first)() && projectId.of(first)())
        await first.run(() => {
          projectId.set('');
          return loadProject();
        });
      await first.run(() => loadChats());
    }
  } finally {
    splashReady();
  }
  // a build in the beta opens only for invited people: nothing else is asked over the lock. MOGA started only after
  // the launch (the lock asked for `moga serve`): load what found nothing then
  if ((await untilUnlocked()) && !deferred && !first.closed) {
    await first.run(loadProject);
    await first.run(() => loadChats());
  }
  // a link from the site's samples (?open=) goes straight into that project, past the start screen
  if (await first.run(openLinked)) first.run(() => launching.set(false));
  // then the tab, change and time the address names, and from now on the address follows the window
  if (opensProject(incoming) && first.run(() => untracked(launching)) === false) {
    await first.run(() => showPlace(incoming)).catch(() => {});
    if (!reloaded) first.run(() => offerDesktop(incoming));
  }
  addressReady();
  first.run(followLinks);
  // what is new since the version last seen, over the start screen
  showWhatsNew();
  // then, once on this computer, whether anonymous usage analytics may be sent
  void askAnalytics();
  await reopenWindows();
}

/** After a start screen that opened no project: the first time the window leaves it, the project is read, unless the
 * way out already reads one (a project picked there, a new one, the sample: they move the window to it, setting
 * projectId, before this looks). Reached any other way, it is the one MOGA started with, as before. */
function loadOnEntering() {
  const w = here();
  let left = false;
  effect(() => {
    if (left || w.run(launching) !== false) return;
    left = true;
    setTimeout(
      () =>
        void w.run(async () => {
          if (w.closed || untracked(info) || untracked(projectId)) return;
          await loadProject();
          await w.run(() => loadChats());
        }),
      0,
    );
  });
}

/** A project window's content: the rail, the layout, and what shows over it. */
function App() {
  followProject();
  offerNewerVersion();
  const window = here();
  const oldestOpen = () => scopes()[0] === window;
  return (
    <View
      // the rail at the window's left or right (features/rail-side.ts); over the whole screen, the preview alone
      class={`flex-1 gap-(--panel-gap) bg-surface-container-highest ${railSide() === 'right' ? 'flex-row-reverse' : 'flex-row'} ${fullPreview() ? '' : 'p-(--panel-gap)'}`}
      onLayout={bind((e) => windowSize.set({ width: e.bounds.size.width, height: e.bounds.size.height }))}
      onTouchStartCapture={bind(() => notePress())}
      onTouchEndCapture={bind((e) => noteHand(unzoom({ x: e.pageX, y: e.pageY })))}
      onMouseMove={bind((e) => {
        noteActive();
        if (draggingPanel()) follow(unzoom(e.pagePosition));
      })}
    >
      {/* a phone: one section at a time and a bar at the foot, no rail or panels (features/phone.tsx); decided before
          the first draw, so a live composer is never swapped for another layout */}
      <If when={decided()}>
        <If
          when={phone()}
          else={
            <>
              <If when={!fullPreview()}>
                <Rail />
              </If>
              <View class="flex-1 gap-(--panel-gap)">
                {/* a project opened from a public link: whose it is, what it shows, and a copy of one's own (public-share.tsx) */}
                <If when={!fullPreview()}>
                  <ViewBanner onRefresh={(t) => void openShared(t)} onDownload={() => void packProject()} />
                  {/* the web domains its HTML layers read from, while one was never shown on this device (page-domains.tsx) */}
                  <PageDomainsNote onSettings={() => void openProjectSettings()} />
                </If>
                <View class="flex-1" ref={bind((r: ViewRef) => (refs().area = r))} testID="layout">
                  {/* each part is kept while its id is in the layout (Part); nothing of a project behind a start screen
                    that opened none: its panels would ask for one (start) */}
                  <Each of={rootId() && !beforeProject() ? [rootId()!] : []} key={(x) => x}>
                    {(x) => <Part id={x()} />}
                  </Each>
                  <KeptPreview />
                  {/* Settings is a screen of its own over the panels, which stay as they were behind it (over the start
                    screen it is the start screen's own: features/home-settings.tsx) */}
                  <If when={settingsOpen() && !launching()}>
                    <SettingsScreen />
                  </If>
                </View>
              </View>
            </>
          }
        >
          <View class="-m-(--panel-gap) flex-1">{beforeProject() ? null : <PhoneApp />}</View>
        </If>
      </If>
      <View class="absolute inset-0" style={{ pointerEvents: 'none' }}>
        <ClosingHint />
      </View>
      <If when={draggingPanel() || draggingTab()}>
        <View class="absolute inset-0 bg-surface-container-highest/40" style={{ pointerEvents: 'none' }}>
          <DropHint />
          <DragChip />
        </View>
      </If>
      <FormatDialog />
      <ExportDialog />
      {/* Ctrl/⌘+K: find a library item, a composition, a panel or a Settings page and open it */}
      <Palette />
      {/* the start screen, on every launch: a project to open, the sample (and its onboarding), how the window looks */}
      <Launcher />
      {/* the beta: an invite code and an email, or the waitlist, before anything else (released builds only), in every window */}
      <BetaLock />
      {/* what a menu is about to delete or take back, asked first (ui/ask.tsx), in every window */}
      <AskFirst />
      {/* App-wide dialogs move to the oldest open window when their window closes. */}
      <If when={oldestOpen()}>
        <ChangelogDialog />
        <MissingDialog />
        <AnalyticsDialog />
        <FeedbackShareDialog />
        <PublicShareDialog />
        <CopySharedDialog onCopied={(p) => void goTo(p.id)} />
        <LayoutDialog />
        <AccountDialogs />
        <TeamFlowDialog />
        <PublishDialog />
      </If>
      {/* the 工程 menu's 工程设置…: this window's project, its name and about */}
      <ProjectSettingsDialog />
      {/* what 撤回此改动 would write over, asked first: from the layer list or the timeline */}
      <RevertConflicts />
      {/* a layer's menu, 导出预设… and 存成预设…: its nodes as a preset */}
      <SavePresetDialog />
      <GuideLayer />
      {/* what is picked, said about right there: over where the snack bar shows (a phone says it in 批注, under its stage) */}
      <If when={!phone() && !fullPreview()}>
        <SelectionToolbar />
      </If>
      {/* a pick's actions, 批注 and 引用, next to where the hand let go (pick-toolbar.tsx) */}
      <If when={!phone() && !fullPreview()}>
        <PickToolbar />
      </If>
      {/* 录制: a bar to find the stretch that stutters, then play and record it (Settings › Diagnostics) */}
      <PerfRecorder />
      {/* what a shortcut just did (撤回了…), for a moment, and an error until it is closed, over the bottom of the window */}
      {/* a phone shows it over its section, above the bar (features/phone.tsx) */}
      <If when={!phone()}>
        <Snackbar />
      </If>
      {window === launchWindow ? <Splash /> : null}
      <If when={oldestOpen()}>
        {/* the phone app: MOGA itself, in a web view out of sight (in-app.ts) */}
        <InAppMoga />
      </If>
    </View>
  );
}

/** The window's title (the browser tab's, on the web): the open project's name, or MOGA on the start screen; led by
 * a mark while the AI is at work, so the taskbar, the window switcher and the tab show it. */
const windowTitle = () => {
  const name = launching() ? '' : info()?.name;
  const title = name ? `${name} · MOGA` : WEB ? tr('web.title') : 'MOGA';
  return aiWorking() ? `● ${tr('launcher.working')} · ${title}` : title;
};

function releasePreviews() {
  edgePreview().blur();
  previewOriginal(false);
}

/** A panel popped out of the layout: a window of its own that the project's window owns (above it, closed with it),
 * the panel filling it as it would a place. Closing the window puts the panel back where it was; the project's window
 * closing keeps it popped out for the next launch. */
function FloatingPanel(props: { id: string; s: Win }) {
  const s = props.s;
  const p = untracked(() => panels().find((x) => x.id === props.id));
  const title = () => {
    const name = panels().find((x) => x.id === props.id)?.title ?? '';
    const project = launching() ? '' : info()?.name;
    return project ? tr('layout.window_title', { panel: name, project }) : name;
  };
  return (
    <Window
      id={windowId(props.id, s)}
      parent={s.win}
      title={s.run(title)}
      defaultSize={{ width: 480, height: 640 }}
      defaultPosition="parentCenter"
      restoreBounds
      onFocusChange={(e) => (e.focused ? focusScope(s) : s.run(releasePreviews))}
      onOpenChange={(e) => {
        if (!e.open && e.reason !== 'parentClose') s.run(() => dockBack(props.id));
      }}
    >
      <Zoomed>
        <EdgeFollowKey window={windowId(props.id, s)} />
        <View class="flex-1 bg-surface-container-highest p-(--panel-gap)" testID={`window-${props.id}`}>
          {!p ? null : p.chrome === false ? (
            p.render()
          ) : (
            <Panel testID={`panel-${p.id}`}>
              <PanelHeader icon={p.icon} title={p.title} handle={p.id} groups={p.header} floating />
              <PanelBody>{p.render()}</PanelBody>
            </Panel>
          )}
        </View>
      </Zoomed>
    </Window>
  );
}

function requestClose(s: Win | null) {
  finishSaves(s, (result) => {
    if (result === 'saved') {
      if (s) void closeWindow(s);
      else void quitApp().then((quits) => quits || Application.cancelQuitRequest());
      return;
    }
    if (!s) Application.cancelQuitRequest();
    const show = s && !s.closed ? s : untracked(scopes)[0];
    show?.run(() => tellError(result === 'timeout' ? tr('preview.save_wait') : tr('preview.save_failed')));
  });
}

/** A project's window, and the windows of its panels popped out, which it owns. */
function ProjectWindow(props: { s: Win }) {
  const s = props.s;
  return (
    <ScopeContext.Provider value={s}>
      <Window
        id={s.win}
        closeOnPress={!desktop}
        onClosePress={() => desktop && requestClose(s)}
        title={s.run(windowTitle)}
        defaultSize={{ width: 1440, height: 900 }}
        // the first window opens where the system puts it; a project's own where it was last
        restoreBounds={s.win !== 'main'}
        onFocusChange={(e) => (e.focused ? focusScope(s) : s.run(releasePreviews))}
        onOpenChange={(e) => !e.open && e.reason !== 'parentClose' && closed(s)}
      >
        {/* on the web the window is the browser tab: its title */}
        <Head title={s.run(windowTitle)} lang={uiLangTag()} />
        {/* Ctrl/⌘ + and − (the desktop): the whole window, zoomed */}
        <Zoomed>
          <EdgeFollowKey window={s.win} />
          <App />
        </Zoomed>
      </Window>
      {/* panels popped out into windows of their own (the desktop only) */}
      <Each of={WEB ? [] : s.run(floating)}>{(id) => <FloatingPanel id={id()} s={s} />}</Each>
    </ScopeContext.Provider>
  );
}

// the first window's scope (the modules made it as they loaded), with every piece of scoped state made in it now,
// before anything renders
settle();
void start(launchWindow);

startPerf();
// while files come in, the probe watches frames and the UI's redraws (the rail's ring among them)
const coming = scopedComputed(() => overall() !== undefined);
scopeEffect(() => (coming() ? watch() : undefined));
mount(() => {
  if (desktop) {
    Application.setQuitRequestOptions({ system: true });
    cleanup(Application.on('quitRequest', () => requestClose(null)));
  }
  installTray();
  return <Each of={scopes()}>{(s) => <ProjectWindow s={s()} />}</Each>;
});
