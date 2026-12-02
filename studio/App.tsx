// MOGA, the desktop app. The Control Rail on the left shows and hides the panels (the conversation, the library, the
// preview, the timeline, settings, a project's plugins); right of it, the panels in a free layout (panels.tsx): columns
// and rows as a person drags them, panels sharing a place as tabs. Every panel is a ui/panel Panel: a rounded tonal
// block with a fixed-height header of icon + label; one gap token (--panel-gap) separates them everywhere and shows the
// window's darker tone (no lines). Panels come from the registry, so a plugin can add one or replace a built-in.
import { cleanup, colorScheme, computed, createMotion, effect, Image, mount, signal, Storage, Text, token, untracked, View, type ViewRef } from 'nsh';
import { Button as Press, ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { Head } from 'nsh/web';
import { area, bodies, follow, parts, Panel, PanelBody, PanelHeader, windowSize } from './ui/panel';
import { Icon } from './ui/icon';
import { IconButton } from './ui/button';
import { SPRING } from './ui/motion';
import mark from './art/moga-mark.svg';
import { ChatPane } from './features/chat';
import { AssetsPane } from './features/assets';
import { CommentsPane } from './features/comments';
import { HistoryPane } from './features/history';
import { ProjectsPane } from './features/projects';
import { PreviewPane } from './features/preview';
import { TimelinePanel } from './features/timeline';
import { SettingsScreen, settingsOpen } from './features/settings';
import { watchForUpdates } from './features/update';
import { Rail } from './features/rail';
import { loadPlugins } from './features/plugins';
import {
  dockBack,
  dragAt,
  draggingPanel,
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
  type Target,
} from './panels';
import { error, info, launching, loadChats, loadProject, mode, notice, type Notice, uiLangTag } from './store';
import { projectId, WEB } from './api';
import { bindShortcuts } from './shortcuts';
import { FormatDialog } from './features/format';
import { ExportDialog, ExportsPane, EXPORTS } from './features/export';
import { ChangelogDialog, showWhatsNew } from './features/changelog';
import { AnalyticsDialog, askAnalytics } from './features/consent';
import { BetaLock, untilUnlocked } from './features/beta';
import { followProject } from './features/live';
import { Guide } from './features/guide';
import { Palette } from './features/palette';
import { Launcher } from './features/launcher';
import { Splash, splashReady } from './features/splash';
import { t as tr } from 'nsh/i18n';

registerPanel({
  id: 'projects',
  get title() {
    return tr('panel.projects');
  },
  icon: 'folder-open',
  place: 'side',
  order: 5,
  render: () => <ProjectsPane />,
});
registerPanel({
  id: 'chat',
  get title() {
    return tr('panel.chat');
  },
  icon: 'message-square',
  place: 'side',
  order: 10,
  render: () => <ChatPane />,
});
registerPanel({
  id: 'library',
  get title() {
    return tr('panel.library');
  },
  icon: 'shapes',
  place: 'side',
  order: 20,
  render: () => <AssetsPane />,
});
registerPanel({
  id: 'comments',
  get title() {
    return tr('panel.comments');
  },
  icon: 'sticky-note',
  place: 'side',
  order: 25,
  render: () => <CommentsPane />,
});
registerPanel({
  id: 'history',
  get title() {
    return tr('panel.history');
  },
  icon: 'rotate-ccw-clock',
  place: 'side',
  order: 30,
  render: () => <HistoryPane />,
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
  id: 'timeline',
  get title() {
    return tr('panel.timeline');
  },
  icon: 'panel-bottom',
  place: 'sub',
  order: 10,
  chrome: false,
  render: () => <TimelinePanel />,
});

/** One place: the panels sharing it as tabs in its header (in their order), the front one showing. The preview and
 * the timeline draw their own panel and header, and have a place to themselves. */
function Place(props: { s: Stack }) {
  // only which panel is in front of this place: another place's tab switch, or the list of panels changing, must not
  // draw this one again (the preview's page would reload and flash black)
  const front = computed(() => {
    const t = tabsOf(props.s);
    return (t.find((x) => x.id === frontOf(props.s)) ?? t[0])?.id ?? null;
  });
  return (
    <View class="flex-1" ref={(r: ViewRef) => props.s.tabs[0] && bodies.set(props.s.tabs[0], r)}>
      {front() ? untracked(() => <Shown s={props.s} id={front()!} />) : null}
    </View>
  );
}
function Shown(props: { s: Stack; id: string }) {
  const p = untracked(() => panels().find((x) => x.id === props.id));
  if (!p) return null;
  if (p.id === PREVIEW) return <PreviewRoom />;
  if (p.chrome === false) return p.render();
  return (
    <Panel testID={`panel-${p.id}`}>
      <PanelHeader icon={p.icon} title={p.title} handle={p.id} stack={tabsOf(props.s)} front={p.id} />
      <PanelBody>{p.render()}</PanelBody>
    </Panel>
  );
}

/** The preview is drawn once and kept: its place only holds room for it, and the preview sits over that room. A layout
 * change moves it and never draws it again, so its page does not reload (and flash black). */
type Box = { x: number; y: number; w: number; h: number };
const previewAt = signal<Box | null>(null);
let rooms = 0;
function PreviewRoom() {
  let ref: ViewRef | undefined;
  const settle = <T,>(p: Promise<T>) => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 300))]);
  const at = async () => {
    if (!ref || !area.ref) return;
    const [m, a] = await Promise.all([settle(ref.measure()), settle(area.ref.measure())]);
    if (m && a)
      previewAt.set({ x: m.pagePosition.x - a.pagePosition.x, y: m.pagePosition.y - a.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height });
  };
  rooms++;
  cleanup(() => {
    rooms--;
    // the layout drawn again makes a new room in the same turn: only a preview put away loses its room
    queueMicrotask(() => rooms === 0 && previewAt.set(null));
  });
  return <View class="flex-1" ref={(r: ViewRef) => (ref = r)} onLayout={() => void at()} testID="preview-room" />;
}
function KeptPreview() {
  const preview = untracked(() =>
    panels()
      .find((x) => x.id === PREVIEW)!
      .render(),
  );
  let last: Box = { x: 0, y: 0, w: 0, h: 0 };
  const box = () => (last = previewAt() ?? last);
  // under Settings it is out of sight too: a page drawn by the system would show through
  const on = () => !!previewAt() && !settingsOpen();
  return (
    <View
      class={`absolute ${on() ? 'flex' : 'hidden'}`}
      style={{ left: box().x, top: box().y, width: box().w, height: box().h, pointerEvents: on() ? 'box-none' : 'none' }}
    >
      {preview}
    </View>
  );
}

/** What a part of the layout wants along its split's axis: the preview's part takes what the others leave. */
const holdsPreview = (n: Node): boolean => (n.t === 'stack' ? n.tabs.includes(PREVIEW) : n.kids.some(holdsPreview));
const want = (n: Node, axis: 'row' | 'col', all: Node[]) =>
  holdsPreview(n) || !all.some(holdsPreview) ? null : axis === 'row' ? 400 : n.t === 'stack' && n.tabs.includes('timeline') ? 360 : 300;

/** A part of the layout: a place, or places side by side (a row) or one over another (a column), each resizable.
 * One gap (--panel-gap) everywhere: the handles sit inside it. */
function Part(props: { n: Node }) {
  const n = props.n;
  if (n.t === 'stack') return <Place s={n} />;
  const saved = () => (sizes()[n.id]?.length === n.kids.length ? sizes()[n.id] : null);
  return (
    <ResizablePanelGroup
      axis={n.axis === 'row' ? 'horizontal' : 'vertical'}
      class="flex-1 gap-(--panel-gap)"
      handleClass={n.axis === 'row' ? H_HANDLE : V_HANDLE}
      handleAccessibilityLabel={n.axis === 'row' ? tr('layout.resize_width') : tr('layout.resize_height')}
      onResize={(e) => setSizes(n.id, e.sizes)}
    >
      {n.kids.map((k, i) => (
        <ResizablePanel
          ref={(r: ViewRef) => parts.set(`${n.id}:${i}`, r)}
          size={saved()?.[i] ?? want(k, n.axis, n.kids)}
          minSize={n.axis === 'row' ? 280 : 160}
          class="flex"
        >
          <Part n={k} />
        </ResizablePanel>
      ))}
    </ResizablePanelGroup>
  );
}

const dropId = (t: Target) => ('edge' in t ? `drop-window-${t.edge}` : 'split' in t ? 'drop-gap' : `drop-${t.where}`);
/** Where a dragged panel would land: the room it would take there, filled in, saying what happens; in a header, a
 * bar between the tabs where it goes in. */
function DropHint() {
  const d = () => dropAt();
  const p = () => panels().find((x) => x.id === draggingPanel());
  return (
    <If when={d()}>
      <View
        class="absolute items-center justify-center rounded-(--radius-lg) bg-primary/30"
        style={{ pointerEvents: 'none', left: d()!.x, top: d()!.y, width: d()!.w, height: d()!.h }}
        testID={dropId(d()!.to)}
      >
        <If when={!d()!.bar}>
          <View class="flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2)">
            <Icon name={p()?.icon ?? 'panel-bottom'} size={18} tone="primary-foreground" />
            <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground" testID="drop-label">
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
        <View
          class="absolute rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2)"
          style={{ pointerEvents: 'none', left: d()!.bar!.x + d()!.bar!.w + 8, top: d()!.bar!.y + Math.min(d()!.bar!.h, 40) / 2 - 16 }}
        >
          <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground" testID="drop-label">
            {d()!.label}
          </Text>
        </View>
      </If>
    </If>
  );
}

/** The dragged panel's icon and title, under the pointer. */
function DragChip() {
  const p = () => panels().find((x) => x.id === draggingPanel());
  return (
    <If when={dragAt() && p()}>
      <View
        class="absolute flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2) shadow-lg"
        style={{ pointerEvents: 'none', left: (dragAt()?.x ?? 0) + 12, top: (dragAt()?.y ?? 0) + 12 }}
        testID="drag-chip"
      >
        <Icon name={p()!.icon} size={16} tone="primary-foreground" />
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground">{p()!.title}</Text>
      </View>
    </If>
  );
}

const H_HANDLE = 'w-0.5 rounded-(--radius-full) group-hover:bg-primary/40 group-active:bg-primary';
const V_HANDLE = 'h-0.5 rounded-(--radius-full) group-hover:bg-primary/40 group-active:bg-primary';

function App() {
  bindShortcuts();
  followProject();
  watchForUpdates();
  effect(() => mode.set(colorScheme() === 'dark' ? 'dark' : 'light'));
  // the window comes back on the project it was on last; one the server no longer has falls back to the one it started with
  void Storage.getItem('moga.project')
    .then((id) => id && projectId.set(id))
    .then(loadProject)
    .then(() => {
      if (!error() || !projectId()) return;
      projectId.set('');
      return loadProject();
    })
    .then(() => Promise.all([loadChats(), loadPlugins()]))
    .finally(splashReady)
    // a build in the beta opens only for invited people: nothing else is asked over the lock
    .then(untilUnlocked)
    // what is new since the version last seen, over the start screen
    .then(showWhatsNew)
    // then, once on this computer, whether anonymous usage analytics may be sent
    .then(askAnalytics);
  return (
    <View
      class="flex-1 flex-row gap-(--panel-gap) bg-surface-container-highest p-(--panel-gap)"
      onLayout={(e) => windowSize.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      onMouseMove={(e) => draggingPanel() && follow(e.pagePosition)}
    >
      <Rail />
      <View class="flex-1" ref={(r: ViewRef) => (area.ref = r)} testID="layout">
        {/* drawn again as a whole when the layout changes: a part's kids are fixed for as long as it is drawn */}
        {layout() ? <Part n={layout()!} /> : null}
        <KeptPreview />
        {/* Settings is a screen of its own over the panels, which stay as they were behind it */}
        <If when={settingsOpen()}>
          <SettingsScreen />
        </If>
      </View>
      <If when={draggingPanel()}>
        <View class="absolute inset-0 bg-surface-container-highest/40" style={{ pointerEvents: 'none' }}>
          <DropHint />
          <DragChip />
        </View>
      </If>
      <FormatDialog />
      <ExportDialog />
      {/* Ctrl/⌘+K: find an asset, a composition, a panel or a Settings page and open it */}
      <Palette />
      {/* the start screen, on every launch: a project to open, the sample (and its onboarding), how the window looks */}
      <Launcher />
      {/* the beta: an invite code and an email, or the waitlist, before anything else (released builds only) */}
      <BetaLock />
      <ChangelogDialog />
      <AnalyticsDialog />
      <Guide />
      {/* what a shortcut just did (撤回了…), for a moment, over the bottom of the window */}
      <Snackbar />
      {/* the launch, over everything: the mark, then a zoom through it into the app */}
      <Splash />
    </View>
  );
}

/** What just happened, for a moment over the bottom of the window, with one step on from it: a tertiary-container pill
 * (like the videos' step chip) that grows in on the spatial spring and fades out on the fast effects spring. */
function Snackbar() {
  const kept = signal<Notice | null>(null);
  const m = createMotion({ initial: { opacity: 0, scale: 0.9, translateY: 12 } });
  // a motion's promise may not settle where frames do not run; the snack bar never waits on it past its length
  const play = (spec: Parameters<typeof m.play>[0]) =>
    Promise.race([m.play(spec), new Promise<{ finished: boolean }>((r) => setTimeout(() => r({ finished: true }), 400))]);
  effect(() => {
    const n = notice();
    if (n) {
      kept.set(n);
      void play({ keyframes: { opacity: [0, 1], scale: [0.9, 1], translateY: [12, 0] }, spring: SPRING.spatial });
    } else if (untracked(kept)) {
      void play({ keyframes: { opacity: [1, 0], scale: [1, 0.9], translateY: [0, 12] }, spring: SPRING.effectsFast }).then(() => !notice() && kept.set(null));
    }
  });
  const n = () => kept();
  return (
    <If when={n()}>
      <View class="absolute inset-x-0 bottom-(--space-6) items-center" style={{ pointerEvents: 'box-none' }}>
        <View
          class={`min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius-full) bg-tertiary-container py-(--space-2) pl-(--space-4) shadow-lg ${n()!.action ? 'pr-(--space-2)' : 'pr-(--space-5)'}`}
          style={m.style}
          testID="notice"
        >
          <Image src={mark} style={{ width: 20, height: 20, tintColor: token('on-tertiary-container') }} />
          <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-tertiary-container" testID="notice-text">
            {n()!.text}
          </Text>
          <If when={n()!.action}>
            <Press
              onPress={() => {
                const a = n()?.action;
                notice.set(null);
                a?.run();
              }}
              class="h-10 justify-center rounded-(--radius-full) bg-on-tertiary-container px-(--space-4) hover:bg-on-tertiary-container/90"
              accessibilityLabel={n()!.action!.label}
              testID="notice-action"
            >
              <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-semibold text-tertiary-container">{n()!.action!.label}</Text>
            </Press>
          </If>
        </View>
      </View>
    </If>
  );
}

/** The window's title (the browser tab's, on the web): the open project's name, or MOGA on the start screen. */
const windowTitle = () => {
  const name = launching() ? '' : info()?.name;
  return name ? `${name} · MOGA` : WEB ? tr('web.title') : 'MOGA';
};

/** A panel popped out of the layout: a window of its own that the project's window owns (above it, closed with it),
 * the panel filling it as it would a place. Closing the window puts the panel back where it was; the project's window
 * closing keeps it popped out for the next launch. */
function FloatingPanel(props: { id: string }) {
  const p = untracked(() => panels().find((x) => x.id === props.id));
  const title = () => {
    const name = panels().find((x) => x.id === props.id)?.title ?? '';
    const project = launching() ? '' : info()?.name;
    return project ? tr('layout.window_title', { panel: name, project }) : name;
  };
  return (
    <Window
      id={windowId(props.id)}
      parent="main"
      title={title()}
      defaultSize={{ width: 480, height: 640 }}
      defaultPosition="parentCenter"
      restoreBounds
      onOpenChange={(e) => {
        if (!e.open && e.reason !== 'parentClose') dockBack(props.id);
      }}
    >
      <View class="flex-1 bg-surface-container-highest p-(--panel-gap)" testID={`window-${props.id}`}>
        {!p ? null : p.chrome === false ? (
          p.render()
        ) : (
          <Panel testID={`panel-${p.id}`}>
            <PanelHeader icon={p.icon} title={p.title} handle={p.id}>
              <View class="flex-1" />
              <IconButton icon="panels-top-left" label={tr('layout.dock_back')} size="sm" onPress={() => dockBack(props.id)} testID={`dock-${p.id}`} />
            </PanelHeader>
            <PanelBody>{p.render()}</PanelBody>
          </Panel>
        )}
      </View>
    </Window>
  );
}

mount(() => (
  <>
    <Window id="main" title={windowTitle()} defaultSize={{ width: 1440, height: 900 }}>
      {/* on the web the window is the browser tab: its title */}
      <Head title={windowTitle()} lang={uiLangTag()} />
      <App />
    </Window>
    {/* panels popped out into windows of their own (the desktop only) */}
    <Each of={WEB ? [] : floating()}>{(id) => <FloatingPanel id={id()} />}</Each>
  </>
));
