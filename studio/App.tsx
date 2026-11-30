// MOGA Studio, the desktop app: the conversation and the assets on the left; the live preview on the right with the
// timeline under it. Panels are rounded tonal blocks; the gaps between them show the window's darker tone (no lines).
import { colorScheme, effect, mount, View } from 'nsh';
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { Tabs } from './ui/tabs';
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
      class="flex-1 bg-surface-container-highest p-(--space-3)"
      handleClass="w-2 rounded-(--radius-full) hover:bg-primary/40 active:bg-primary"
      handleAccessibilityLabel="调整左栏宽度"
    >
      <ResizablePanel size={440} minSize={340} maxSize={640} class="overflow-hidden rounded-(--radius-lg) bg-surface-container-low">
        <Tabs
          value={tab()}
          onChange={tab.set}
          items={[
            { value: 'chat', label: '对话', icon: 'message-square' },
            { value: 'assets', label: '素材', icon: 'shapes' },
          ]}
        />
        <View class="flex-1">{tab() === 'chat' ? <ChatPane /> : <AssetsPane />}</View>
      </ResizablePanel>
      <ResizablePanel>
        <ResizablePanelGroup
          axis="vertical"
          class="flex-1"
          handleClass="h-2 rounded-(--radius-full) hover:bg-primary/40 active:bg-primary"
          handleAccessibilityLabel="调整时间线高度"
        >
          <ResizablePanel minSize={300} class="overflow-hidden rounded-(--radius-lg)">
            <PreviewPane />
          </ResizablePanel>
          <ResizablePanel size={360} minSize={180} maxSize={600} class="overflow-hidden rounded-(--radius-lg) bg-surface-container-low">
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
