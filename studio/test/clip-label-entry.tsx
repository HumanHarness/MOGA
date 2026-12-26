// A test-only entry: the whole menu of clips over rows read already (clip-label.test.tsx, clip-menu-picked.test.tsx).
// F7 puts the rows; 1 to 4 add a clip to what is picked, 0 lets go of all; F8 says what the locked one's own row labels.
import { keymap, mount, signal, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { pickMany, picksOf } from '../features/feedback';
import { clipMenu, clipsWith, idsOf } from '../features/timeline-clip-menu';
import { rows } from '../features/timeline-rows';
import { openTab, selection } from '../store';
import { RightMenu } from '../ui/menu';

setLocale('zh-CN');

const clip = (element: string, start: number, more: Partial<RowClip> = {}): RowClip => ({ element, type: 'Text', start, end: start + 2, ...more });
const main = [clip('main/a', 0, { label: 'green' }), clip('main/b', 2, { type: 'Video', sound: true })];
const top = [clip('top/c', 0, { type: 'Audio', sound: true })];
const locked = [clip('locked/d', 0)];
const all = [...main, ...top, ...locked];
const put = () =>
  rows.set({
    version: null,
    layout: 'tracks',
    fps: 30,
    duration: 6,
    rows: [
      { id: 'locked', label: 'locked', locked: true, clips: locked },
      { id: 'top', label: 'top', clips: top },
      { id: 'main', label: 'main', clips: main },
    ],
  });
const said = signal('');
const add = (n: number) => () => pickMany([...picksOf(selection()), { scene: '', layer: all[n]!.element }]);
// the tab opening reads its timeline, which this entry has no server for: F7 puts the rows back after it
keymap.bind(
  {
    f7: put,
    '0': () => selection.set(null),
    '1': add(0),
    '2': add(1),
    '3': add(2),
    '4': add(3),
    f8: () => said.set(idsOf(clipsWith(locked[0]!)).sort().join(' ')),
  },
  { when: 'always' },
);

mount(() => {
  openTab({ kind: 'tsx', name: 'compositions/film.tsx' });
  put();
  return (
    <View class="flex-1 bg-background p-(--space-4)">
      {[...main, ...top].map((c) => (
        <RightMenu items={() => clipMenu(c, false)}>
          <Text testID={`clip-${c.element}`}>{c.element}</Text>
        </RightMenu>
      ))}
      <Text>{said()}</Text>
    </View>
  );
});
