// MOGA Studio, the desktop app: the conversation and the assets on the left; the live preview on the right with the
// timeline under it. Every panel is a ui/panel Panel: a rounded tonal block with a fixed-height header; one gap token
// (--panel-gap) separates them and shows the window's darker tone (no lines).
import { colorScheme, effect, mount } from 'nsh';
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { Tabs } from './ui/tabs';
import { Panel, PanelBody, PanelHeader } from './ui/panel';
import { ChatPane } from './features/chat';
import { AssetsPane } from './features/assets';
import { PreviewPane } from './features/preview';
import { TimelinePanel } from './features/timeline';
import { loadChats, loadProject, mode, tab } from './store';

function App() {
  effect(() => mode.set(colorScheme() === 'dark' ? 'dark' : 'light'));
  void loadProject().then(loadChats);
  return (
    <ResizablePanelGroup
      axis="horizontal"
      class="flex-1 gap-(--panel-gap) bg-surface-container-highest p-(--panel-gap)"
      handleClass="w-(--panel-gap) rounded-(--radius-full) hover:bg-primary/40 active:bg-primary"
      handleAccessibilityLabel="调整左栏宽度"
    >
      <ResizablePanel size={440} minSize={340} maxSize={640} class="flex">
        <Panel>
          <PanelHeader inset>
            <Tabs
              value={tab()}
              onChange={tab.set}
              items={[
                { value: 'chat', label: '对话', icon: 'message-square' },
                { value: 'assets', label: '素材', icon: 'shapes' },
              ]}
            />
          </PanelHeader>
          <PanelBody>{tab() === 'chat' ? <ChatPane /> : <AssetsPane />}</PanelBody>
        </Panel>
      </ResizablePanel>
      <ResizablePanel>
        <ResizablePanelGroup
          axis="vertical"
          class="flex-1 gap-(--panel-gap)"
          handleClass="h-(--panel-gap) rounded-(--radius-full) hover:bg-primary/40 active:bg-primary"
          handleAccessibilityLabel="调整时间线高度"
        >
          <ResizablePanel minSize={300} class="flex">
            <PreviewPane />
          </ResizablePanel>
          <ResizablePanel size={360} minSize={180} maxSize={600} class="flex">
            <TimelinePanel />
          </ResizablePanel>
        </ResizablePanelGroup>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

mount(() => (
  <Window id="main" title="MOGA Studio" defaultSize={{ width: 1440, height: 900 }}>
    <App />
  </Window>
));
