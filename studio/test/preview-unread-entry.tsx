// The preview on its own, with nothing open: f1 reads the project, which has no composition (preview-unread.test.tsx).
import { keymap, mount, View } from 'nsh';
import { PreviewPane } from '../features/preview';
import { info } from '../store';

keymap.bind({ f1: () => info.set({ id: 'p', dir: 'p', name: 'p', compositions: [], assets: [], langs: [], tokens: 0 }) }, { when: 'always' });

mount(() => (
  <View class="flex-1 bg-background">
    <PreviewPane />
  </View>
));
