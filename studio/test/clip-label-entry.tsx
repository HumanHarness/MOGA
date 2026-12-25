// A test-only entry: a clip's whole menu over rows read already (clip-label.test.tsx). F7 puts the rows.
import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { clipMenu } from '../features/timeline-clip-menu';
import { rows } from '../features/timeline-rows';
import { openTab } from '../store';
import { RightMenu } from '../ui/menu';

setLocale('zh-CN');

const clip: RowClip = { element: 'main/a', type: 'Text', start: 0, end: 6, label: 'green' };
const put = () => rows.set({ version: null, layout: 'tracks', fps: 30, duration: 6, rows: [{ id: 'main', label: 'main', clips: [clip] }] });
// the tab opening reads its timeline, which this entry has no server for: F7 puts the rows back after it
keymap.bind({ f7: put }, { when: 'always' });

mount(() => {
  openTab({ kind: 'tsx', name: 'compositions/film.tsx' });
  put();
  return (
    <View class="flex-1 bg-background p-(--space-4)">
      <RightMenu items={() => clipMenu(clip, false)}>
        <Text testID="clip">a</Text>
      </RightMenu>
    </View>
  );
});
