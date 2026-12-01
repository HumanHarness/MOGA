// MOGA Studio, the desktop app. The Control Rail on the left switches the side panel (the conversation, the library,
// settings, a project's plugins); the live preview fills the rest, with its sub panels (the timeline, plugins) under it.
// Every panel is a ui/panel Panel: a rounded tonal block with a fixed-height header of icon + label; one gap token
// (--panel-gap) separates them and shows the window's darker tone (no lines). Panels come from the registry in
// panels.tsx, so a plugin can add one or replace a built-in.
import { colorScheme, effect, mount, Storage, Text, View } from 'nsh';
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { dockAt, Panel, PanelBody, PanelHeader, windowSize } from './ui/panel';
import { IconButton } from './ui/button';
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
import { draggingPanel, dropDock, inDock, isOpen, isPinned, PREVIEW, registerPanel, togglePin, type Dock, type PanelDef } from './panels';
import { error, loadChats, loadProject, mode, notice } from './store';
import { projectId } from './api';
import { bindShortcuts } from './shortcuts';
import { FormatDialog } from './features/format';

registerPanel({ id: 'projects', title: '工程', icon: 'folder-open', place: 'side', order: 5, render: () => <ProjectsPane /> });
registerPanel({ id: 'chat', title: '对话', icon: 'message-square', place: 'side', order: 10, render: () => <ChatPane /> });
registerPanel({ id: 'library', title: '素材', icon: 'shapes', place: 'side', order: 20, render: () => <AssetsPane /> });
registerPanel({ id: 'comments', title: '反馈', icon: 'sticky-note', place: 'side', order: 25, render: () => <CommentsPane /> });
registerPanel({ id: 'history', title: '历史', icon: 'rotate-ccw-clock', place: 'side', order: 30, render: () => <HistoryPane /> });
registerPanel({ id: 'settings', title: '设置', icon: 'settings', place: 'side', order: 90, bottom: true, render: () => <SettingsPane /> });
registerPanel({ id: 'timeline', title: '时间线', icon: 'panel-bottom', place: 'sub', order: 10, chrome: false, render: () => <TimelinePanel /> });

function Framed(props: { p: PanelDef }) {
  if (props.p.chrome === false) return props.p.render();
  return (
    <Panel testID={`panel-${props.p.id}`}>
      <PanelHeader icon={props.p.icon} title={props.p.title} handle={props.p.id}>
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
      <PanelBody>{props.p.render()}</PanelBody>
    </Panel>
  );
}

/** Where a dragged panel would land, lit while the pointer is over it. */
function DropZone(props: { dock: Dock }) {
  return (
    <If when={draggingPanel()}>
      <View
        class={`absolute rounded-(--radius-lg) ${dropDock() === props.dock ? 'bg-primary/30' : 'bg-primary/10'}`}
        style={{
          pointerEvents: 'none',
          ...(props.dock === 'left'
            ? { left: 0, top: 0, bottom: 0, width: '30%' }
            : props.dock === 'right'
              ? { right: 0, top: 0, bottom: 0, width: '25%' }
              : { left: '30%', right: '25%', bottom: 0, height: '45%' }),
        }}
        testID={`drop-${props.dock}`}
      />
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
      onMouseMove={(e) => draggingPanel() && dropDock.set(dockAt(e.pagePosition))}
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
        <View class="absolute inset-0" style={{ pointerEvents: 'none' }}>
          <DropZone dock="left" />
          <DropZone dock="right" />
          <DropZone dock="bottom" />
        </View>
      </If>
      <FormatDialog />
      {/* what a shortcut just did (撤回了…), for a moment, over the bottom of the window */}
      {notice() ? (
        <View class="absolute inset-x-0 bottom-(--space-6) items-center" style={{ pointerEvents: 'none' }}>
          <View class="rounded-(--radius) bg-inverse-surface px-(--space-5) py-(--space-3) shadow-lg" testID="notice">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-inverse-on-surface">{notice()}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

mount(() => (
  <Window id="main" title="MOGA Studio" defaultSize={{ width: 1440, height: 900 }}>
    <App />
  </Window>
));
