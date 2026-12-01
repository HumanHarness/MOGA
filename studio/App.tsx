// MOGA Studio, the desktop app. The Control Rail on the left switches the side panel (the conversation, the library,
// settings, a project's plugins); the live preview fills the rest, with its sub panels (the timeline, plugins) under it.
// Every panel is a ui/panel Panel: a rounded tonal block with a fixed-height header of icon + label; one gap token
// (--panel-gap) separates them and shows the window's darker tone (no lines). Panels come from the registry in
// panels.tsx, so a plugin can add one or replace a built-in.
import { colorScheme, effect, mount, Storage, Text, View, type ViewRef } from 'nsh';
import { Button as Press, ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { bodies, dockAt, Panel, PanelBody, PanelHeader, windowSize } from './ui/panel';
import { IconButton } from './ui/button';
import { Icon } from './ui/icon';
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
  dropDock,
  dropSplit,
  splitOf,
  frontOf,
  inDock,
  panels,
  stackOf,
  isOpen,
  isPinned,
  PREVIEW,
  registerPanel,
  togglePin,
  type Dock,
  type PanelDef,
} from './panels';
import { error, loadChats, loadProject, mode, notice } from './store';
import { projectId } from './api';
import { bindShortcuts } from './shortcuts';
import { FormatDialog } from './features/format';
import { followProject } from './features/live';
import { Guide } from './features/guide';

registerPanel({ id: 'projects', title: '工程', icon: 'folder-open', place: 'side', order: 5, render: () => <ProjectsPane /> });
registerPanel({ id: 'chat', title: '对话', icon: 'message-square', place: 'side', order: 10, render: () => <ChatPane /> });
registerPanel({ id: 'library', title: '素材', icon: 'shapes', place: 'side', order: 20, render: () => <AssetsPane /> });
registerPanel({ id: 'comments', title: '反馈', icon: 'sticky-note', place: 'side', order: 25, render: () => <CommentsPane /> });
registerPanel({ id: 'history', title: '历史', icon: 'rotate-ccw-clock', place: 'side', order: 30, render: () => <HistoryPane /> });
registerPanel({ id: 'settings', title: '设置', icon: 'settings', place: 'side', order: 90, bottom: true, render: () => <SettingsPane /> });
registerPanel({ id: 'timeline', title: '时间线', icon: 'panel-bottom', place: 'sub', order: 10, chrome: false, render: () => <TimelinePanel /> });

function Place(props: { p: PanelDef }) {
  // the panels sharing this place (dropped on its header): their handles are the header's tabs, the front one shows
  const stack = () => stackOf(props.p.id);
  const shown = () => stack().find((x) => x.id === frontOf(props.p.id)) ?? props.p;
  if (props.p.chrome === false && stack().length < 2) return props.p.render();
  return (
    <Panel testID={`panel-${shown().id}`}>
      <PanelHeader icon={shown().icon} title={shown().title} handle={shown().id} stack={stack()} front={shown().id}>
        <View class="flex-1" />
        <IconButton
          icon={isPinned(props.p.id) ? 'pin-off' : 'pin'}
          label={isPinned(props.p.id) ? `不再钉住 ${props.p.title}` : `钉住 ${props.p.title}，在旁边再开一个面板`}
          size="sm"
          selected={isPinned(props.p.id)}
          onPress={() => togglePin(props.p.id)}
          testID={`pin-${props.p.id}`}
        />
      </PanelHeader>
      <PanelBody>{shown().render()}</PanelBody>
    </Panel>
  );
}

/** A panel's place, with the panels stacked above and below it (a vertical split), each one resizable. */
function Framed(props: { p: PanelDef }) {
  const column = () => [...splitOf(props.p.id, 'above'), props.p, ...splitOf(props.p.id, 'below')];
  return (
    <If when={column().length > 1} else={<Placed p={props.p} />}>
      <ResizablePanelGroup axis="vertical" class="flex-1 gap-(--panel-gap)" handleClass={V_HANDLE} handleAccessibilityLabel="调整面板高度">
        {column().map((x) => (
          <ResizablePanel minSize={160} class="flex">
            <Placed p={x} />
          </ResizablePanel>
        ))}
      </ResizablePanelGroup>
    </If>
  );
}
/** One place, known by where it is drawn, so a panel dragged over its body can be stacked above or below it. */
function Placed(props: { p: PanelDef }) {
  return (
    <View class="flex-1" ref={(r: ViewRef) => bodies.set(props.p.id, r)}>
      <Place p={props.p} />
    </View>
  );
}

/** Where a dragged panel would be stacked: the half of a place it is over, filled in, with what will happen. */
function SplitZone() {
  const z = () => dropSplit();
  const p = () => panels().find((x) => x.id === draggingPanel());
  const over = () => panels().find((x) => x.id === z()?.id);
  return (
    <If when={z()}>
      <View
        class="absolute items-center justify-center rounded-(--radius-lg) bg-primary/35"
        style={{ pointerEvents: 'none', left: z()!.x, top: z()!.y, width: z()!.w, height: z()!.h }}
        testID={`drop-${z()!.side}`}
      >
        <View class="flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2)">
          <Icon name={p()?.icon ?? 'panel-bottom'} size={18} tone="primary-foreground" />
          <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground">
            {`松开，${p()?.title ?? ''}放在${over()?.title ?? ''}${z()!.side === 'above' ? '上方' : '下方'}`}
          </Text>
        </View>
      </View>
    </If>
  );
}

/**
 * Where a dragged panel can land, drawn as the room it would take there: a column at the left or right edge, or a band
 * under the preview. The one under the pointer fills in and says so; the panel itself follows the pointer as a chip.
 */
const GAP = 8,
  RAIL = 72,
  COLUMN = 400,
  BAND = 360;
const DOCK_NAME: Record<Dock, string> = { left: '左边', right: '右边', bottom: '预览下方' };
function zone(d: Dock) {
  const { width: w, height: h } = windowSize();
  const left = GAP + RAIL + GAP;
  // the band under the preview sits between the two columns, so the three places never overlap
  const leftEnd = left + COLUMN * Math.max(1, inDock('left').length) + GAP;
  const rightStart = w - GAP - COLUMN * Math.max(1, inDock('right').length) - GAP;
  if (d === 'left') return { left, top: GAP, width: COLUMN, height: h - 2 * GAP };
  if (d === 'right') return { left: w - GAP - COLUMN, top: GAP, width: COLUMN, height: h - 2 * GAP };
  return { left: leftEnd, top: h - GAP - BAND, width: Math.max(COLUMN, rightStart - leftEnd), height: BAND };
}
function DropZone(props: { dock: Dock }) {
  const lit = () => dropDock() === props.dock;
  const p = () => panels().find((x) => x.id === draggingPanel());
  return (
    <View
      class={`absolute items-center justify-center rounded-(--radius-lg) ${lit() ? 'bg-primary/35' : 'bg-primary/20'}`}
      style={{ pointerEvents: 'none', ...zone(props.dock) }}
      testID={`drop-${props.dock}`}
    >
      <View
        class={`flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-4) py-(--space-2) ${lit() ? 'bg-primary' : 'bg-primary-container'}`}
      >
        <If when={lit()}>
          <Icon name={p()?.icon ?? 'panel-bottom'} size={18} tone="primary-foreground" />
        </If>
        <Text
          class={`text-(length:--type-label-large) leading-(--type-label-large-line) font-medium ${lit() ? 'text-primary-foreground' : 'text-on-primary-container'}`}
        >
          {lit() ? `松开，${p()?.title ?? ''}放在${DOCK_NAME[props.dock]}` : DOCK_NAME[props.dock]}
        </Text>
      </View>
    </View>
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

/**
 * A column of side panels (left or right of the preview): what is open there side by side, pinned ones first. The
 * slots stay (hidden when empty), since adding and removing slots moves the group's handles off their edges.
 */
const SLOTS = [0, 1];
const H_HANDLE = 'w-(--panel-gap) rounded-(--radius-full) hover:bg-primary/40 active:bg-primary';
const V_HANDLE = 'h-(--panel-gap) rounded-(--radius-full) hover:bg-primary/40 active:bg-primary';
function Column(props: { dock: 'left' | 'right' }) {
  return (
    <>
      {SLOTS.map((i) => (
        <ResizablePanel size={400} minSize={300} maxSize={640} fixed visible={!!inDock(props.dock)[i]} class="flex">
          {inDock(props.dock)[i] ? <Framed p={inDock(props.dock)[i]} /> : null}
        </ResizablePanel>
      ))}
    </>
  );
}

/** The panels docked under the preview, side by side. */
function Bottom() {
  return (
    <View class="flex-1 flex-row gap-(--panel-gap)">
      {inDock('bottom').map((p) => (
        <View class="flex-1">
          <Framed p={p} />
        </View>
      ))}
    </View>
  );
}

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
    .then(() => Promise.all([loadChats(), loadPlugins()]));
  return (
    <View
      class="flex-1 flex-row gap-(--panel-gap) bg-surface-container-highest p-(--panel-gap)"
      onLayout={(e) => windowSize.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      onMouseMove={(e) => {
        if (!draggingPanel()) return;
        dragAt.set(e.pagePosition);
        dropDock.set(dockAt(e.pagePosition));
      }}
    >
      <Rail />
      <ResizablePanelGroup axis="horizontal" class="flex-1 gap-(--panel-gap)" handleClass={H_HANDLE} handleAccessibilityLabel="调整面板宽度">
        <Column dock="left" />
        <ResizablePanel>
          {isOpen(PREVIEW) ? (
            <ResizablePanelGroup axis="vertical" class="flex-1 gap-(--panel-gap)" handleClass={V_HANDLE} handleAccessibilityLabel="调整子面板高度">
              <ResizablePanel minSize={300} class="flex">
                <PreviewPane />
              </ResizablePanel>
              {/* the panels under the preview, in a group of their own: an empty group takes no space at all */}
              {inDock('bottom').length ? (
                <ResizablePanel size={360} minSize={160} maxSize={640} class="flex">
                  <Bottom />
                </ResizablePanel>
              ) : null}
            </ResizablePanelGroup>
          ) : (
            // the preview put away: the panels under it have the whole height
            <Bottom />
          )}
        </ResizablePanel>
        {/* the right column, likewise a group of its own so that, empty, it leaves no gap */}
        {inDock('right').length ? (
          <ResizablePanel size={400 * inDock('right').length} minSize={300} fixed class="flex">
            <ResizablePanelGroup axis="horizontal" class="flex-1 gap-(--panel-gap)" handleClass={H_HANDLE} handleAccessibilityLabel="调整面板宽度">
              <Column dock="right" />
            </ResizablePanelGroup>
          </ResizablePanel>
        ) : null}
      </ResizablePanelGroup>
      <If when={draggingPanel()}>
        <View class="absolute inset-0 bg-surface-container-highest/50" style={{ pointerEvents: 'none' }}>
          <DropZone dock="left" />
          <DropZone dock="right" />
          <DropZone dock="bottom" />
          <SplitZone />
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
              <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-semibold text-primary-container">{n()!.action!.label}</Text>
            </Press>
          </If>
        </View>
      </View>
    </If>
  );
}

mount(() => (
  <Window id="main" title="MOGA Studio" defaultSize={{ width: 1440, height: 900 }}>
    <App />
  </Window>
));
