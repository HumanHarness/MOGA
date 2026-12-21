// A test-only entry (market-import.test.tsx): two pictures of one Marketplace package, a third of another, and a package's
// own card action, each to import.
import { mount, signal, View } from 'nsh';
import { projectId } from '../api';
import { ItemGrid, type HubItem } from '../features/market-items';
import { CardAction, type HubCard, type Online } from '../features/online';
import { here, ScopeContext } from '../scope';

// the window the app opened with: a press in it works there
const w = here();
projectId.of(w).set('editor');

const pack = (name: string, title: string, kind = 'media'): HubCard => ({
  name,
  tag: name.split('/')[1]!,
  title,
  description: '',
  version: '1.0.0',
  imports: 12,
  kind,
  previews: {},
  publisher: { name: 'MOGA' },
});
const looks = pack('@moga/looks', '调色');
const item = (name: string, title: string, from: HubCard): HubItem => ({ kind: 'lut', name, title, description: '', package: from });
const found = signal<HubItem[] | null>([item('warm', '暖阳', looks), item('cool', '冷调', looks), item('film', '胶片', pack('@moga/film', '胶片感'))]);
const card = pack('@moga/callouts', '标注', 'bundle');
const o = { found: signal<HubCard[] | null>([card]) } as unknown as Online;

mount(() => (
  <ScopeContext.Provider value={w}>
    <View class="flex-1 gap-(--space-4) bg-surface-container-low p-(--space-4)">
      <ItemGrid m={{ found }} items={found()!} testID="grid" />
      <View class="flex-row items-center rounded-(--radius-lg) bg-surface-container-high p-(--space-3)">
        <CardAction o={o} c={o.found()![0]!} />
      </View>
    </View>
  </ScopeContext.Provider>
));
