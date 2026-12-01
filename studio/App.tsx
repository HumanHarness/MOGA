// MOGA, the desktop app. The Control Rail on the left shows and hides the panels (the conversation, the library, the
// preview, the timeline, settings, a project's plugins); right of it, the panels in a free layout (panels.tsx): columns
// and rows as a person drags them, panels sharing a place as tabs. Every panel is a ui/panel Panel: a rounded tonal
// block with a fixed-height header of icon + label; one gap token (--panel-gap) separates them everywhere and shows the
// window's darker tone (no lines). Panels come from the registry, so a plugin can add one or replace a built-in.
import { colorScheme, computed, effect, mount, Storage, Text, untracked, View, type ViewRef } from 'nsh';
import { Button as Press, ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { area, bodies, follow, parts, Panel, PanelBody, PanelHeader, windowSize } from './ui/panel';
import { Icon } from './ui/icon';
import { Enter } from './ui/motion';
import { ChatPane } from './features/chat';
import { AssetsPane } from './features/assets';
import { CommentsPane } from './features/comments';
import { HistoryPane } from './features/history';
import { ProjectsPane } from './features/projects';
import { PreviewPane } from './features/preview';
import { TimelinePanel } from './features/timeline';
import { SettingsPane } from './features/settings';
import { Rail } from './features/rail';
import { loadPlugins } from './features/plugins';
import {
  dragAt,
  draggingPanel,
  dropAt,
  frontOf,
  layout,
  panels,
  PREVIEW,
  registerPanel,
  setSizes,
  sizes,
  tabsOf,
  type Node,
  type Stack,
  type Target,
} from './panels';
import { error, loadChats, loadProject, mode, notice } from './store';
import { projectId } from './api';
import { bindShortcuts } from './shortcuts';
import { FormatDialog } from './features/format';
import { followProject } from './features/live';
import { firstRun, Guide } from './features/guide';

registerPanel({ id: 'projects', title: '工程', icon: 'folder-open', place: 'side', order: 5, render: () => <ProjectsPane /> });
registerPanel({ id: 'chat', title: '对话', icon: 'message-square', place: 'side', order: 10, render: () => <ChatPane /> });
registerPanel({ id: 'library', title: '素材', icon: 'shapes', place: 'side', order: 20, render: () => <AssetsPane /> });
registerPanel({ id: 'comments', title: '反馈', icon: 'sticky-note', place: 'side', order: 25, render: () => <CommentsPane /> });
registerPanel({ id: 'history', title: '历史', icon: 'rotate-ccw-clock', place: 'side', order: 30, render: () => <HistoryPane /> });
registerPanel({ id: 'settings', title: '设置', icon: 'settings', place: 'side', order: 90, bottom: true, render: () => <SettingsPane /> });
registerPanel({ id: PREVIEW, title: '预览', icon: 'video', place: 'sub', order: 0, chrome: false, render: () => <PreviewPane /> });
registerPanel({ id: 'timeline', title: '时间线', icon: 'panel-bottom', place: 'sub', order: 10, chrome: false, render: () => <TimelinePanel /> });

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
  if (p.chrome === false) return p.render();
  return (
    <Panel testID={`panel-${p.id}`}>
      <PanelHeader icon={p.icon} title={p.title} handle={p.id} stack={tabsOf(props.s)} front={p.id} />
      <PanelBody>{p.render()}</PanelBody>
    </Panel>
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
      handleAccessibilityLabel={n.axis === 'row' ? '调整面板宽度' : '调整面板高度'}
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
    .then(firstRun);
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
      </View>
      <If when={draggingPanel()}>
        <View class="absolute inset-0 bg-surface-container-highest/40" style={{ pointerEvents: 'none' }}>
          <DropHint />
          <DragChip />
        </View>
      </If>
      <FormatDialog />
      <Guide />
      {/* what a shortcut just did (撤回了…), for a moment, over the bottom of the window */}
      <Snackbar />
    </View>
  );
}

/** What just happened, for a moment over the bottom of the window (M3 snack bar), with one step on from it. */
function Snackbar() {
  const n = () => notice();
  return (
    <If when={n()}>
      <View class="absolute inset-x-0 bottom-(--space-6) items-center" style={{ pointerEvents: 'box-none' }}>
        <Enter from="grow">
          <View
            class="min-h-12 max-w-xl flex-row items-center gap-(--space-4) rounded-(--radius) bg-inverse-surface py-(--space-2) pl-(--space-5) pr-(--space-2) shadow-lg"
            testID="notice"
          >
            <Text class="py-(--space-2) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-inverse-on-surface" testID="notice-text">
              {n()!.text}
            </Text>
            <If when={n()!.action}>
              <Press
                onPress={() => {
                  const a = n()?.action;
                  notice.set(null);
                  a?.run();
                }}
                class="h-10 justify-center rounded-(--radius-full) px-(--space-4) hover:bg-inverse-on-surface/10"
                accessibilityLabel={n()!.action!.label}
                testID="notice-action"
              >
                <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-semibold text-primary-container">
                  {n()!.action!.label}
                </Text>
              </Press>
            </If>
          </View>
        </Enter>
      </View>
    </If>
  );
}

mount(() => (
  <Window id="main" title="MOGA" defaultSize={{ width: 1440, height: 900 }}>
    <App />
  </Window>
));
