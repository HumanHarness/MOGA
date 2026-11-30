// MOGA Studio, the desktop app: the conversation and the assets on the left, the live preview on the right.
import { colorScheme, effect, mount, View } from 'nsh';
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { Window } from 'nsh/desktop';
import { Tabs } from './ui/tabs';
import { ChatPane } from './features/chat';
import { AssetsPane } from './features/assets';
import { PreviewPane } from './features/preview';
import { loadChats, loadProject, mode, tab } from './store';

function App() {
  effect(() => mode.set(colorScheme() === 'dark' ? 'dark' : 'light'));
  void loadProject().then(loadChats);
  return (
    <ResizablePanelGroup
      axis="horizontal"
      class="flex-1 bg-background"
      handleClass="w-1 hover:bg-ring/40 active:bg-primary"
      handleAccessibilityLabel="调整左栏宽度"
    >
      <ResizablePanel size={440} minSize={340} maxSize={640} class="bg-background">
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
        <PreviewPane />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

mount(() => (
  <Window id="main" title="MOGA Studio" defaultSize={{ width: 1440, height: 900 }}>
    <App />
  </Window>
));
