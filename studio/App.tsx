// MOGA Studio, the desktop app. The Control Rail on the left switches the side panel (the conversation, the library,
// settings, a project's plugins); the live preview fills the rest, with its sub panels (the timeline, plugins) under it.
// Every panel is a ui/panel Panel: a rounded tonal block with a fixed-height header of icon + label; one gap token
// (--panel-gap) separates them and shows the window's darker tone (no lines). Panels come from the registry in
// panels.tsx, so a plugin can add one or replace a built-in.
import { colorScheme, computed, effect, mount, Storage, View } from 'nsh';
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { Panel, PanelBody, PanelHeader } from './ui/panel';
import { ChatPane } from './features/chat';
import { AssetsPane } from './features/assets';
import { HistoryPane } from './features/history';
import { ProjectsPane } from './features/projects';
import { PreviewPane } from './features/preview';
import { TimelinePanel } from './features/timeline';
import { SettingsPane } from './features/settings';
import { Rail } from './features/rail';
import { loadPlugins } from './features/plugins';
import { panels, registerPanel, side, subs, toggleSide, toggleSub, type PanelDef } from './panels';
import { error, loadChats, loadProject, mode } from './store';
import { projectId } from './api';

registerPanel({ id: 'projects', title: '工程', icon: 'folder-open', place: 'side', order: 5, render: () => <ProjectsPane /> });
registerPanel({ id: 'chat', title: '对话', icon: 'message-square', place: 'side', order: 10, render: () => <ChatPane /> });
registerPanel({ id: 'library', title: '素材', icon: 'shapes', place: 'side', order: 20, render: () => <AssetsPane /> });
registerPanel({ id: 'history', title: '历史', icon: 'rotate-ccw-clock', place: 'side', order: 30, render: () => <HistoryPane /> });
registerPanel({ id: 'settings', title: '设置', icon: 'settings', place: 'side', order: 90, bottom: true, render: () => <SettingsPane /> });
registerPanel({ id: 'timeline', title: '时间线', icon: 'panel-bottom', place: 'sub', order: 10, chrome: false, render: () => <TimelinePanel /> });

function Framed(props: { p: PanelDef; onClose: () => void }) {
  if (props.p.chrome === false) return props.p.render();
  return (
    <Panel testID={`panel-${props.p.id}`}>
      <PanelHeader icon={props.p.icon} title={props.p.title} onClose={props.onClose}>
        <View class="flex-1" />
      </PanelHeader>
      <PanelBody>{props.p.render()}</PanelBody>
    </Panel>
  );
}

function App() {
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
  const shown = computed(() => panels().find((p) => p.place === 'side' && p.id === side()));
  const below = computed(() => panels().filter((p) => p.place === 'sub' && subs()[p.id]));
  return (
    <View class="flex-1 flex-row gap-(--panel-gap) bg-surface-container-highest p-(--panel-gap)">
      <Rail />
      <ResizablePanelGroup
        axis="horizontal"
        class="flex-1 gap-(--panel-gap)"
        handleClass="w-(--panel-gap) rounded-(--radius-full) hover:bg-primary/40 active:bg-primary"
        handleAccessibilityLabel="调整侧边栏宽度"
      >
        {/* always one side panel, hidden when none is open: swapping the panel itself moves the group's handle off its edge */}
        <ResizablePanel size={420} minSize={320} maxSize={640} fixed visible={!!shown()} class="flex">
          {shown() ? <Framed p={shown()!} onClose={() => toggleSide(shown()!.id)} /> : null}
        </ResizablePanel>
        <ResizablePanel>
          <ResizablePanelGroup
            axis="vertical"
            class="flex-1 gap-(--panel-gap)"
            handleClass="h-(--panel-gap) rounded-(--radius-full) hover:bg-primary/40 active:bg-primary"
            handleAccessibilityLabel="调整子面板高度"
          >
            <ResizablePanel minSize={300} class="flex">
              <PreviewPane />
            </ResizablePanel>
            {below().map((p) => (
              <ResizablePanel size={360} minSize={160} maxSize={640} class="flex">
                <Framed p={p} onClose={() => toggleSub(p.id)} />
              </ResizablePanel>
            ))}
          </ResizablePanelGroup>
        </ResizablePanel>
      </ResizablePanelGroup>
    </View>
  );
}

mount(() => (
  <Window id="main" title="MOGA Studio" defaultSize={{ width: 1440, height: 900 }}>
    <App />
  </Window>
));
