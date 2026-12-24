// A test-only entry: a text clip's menu over rows read already, with a second captions track and a title beside a video
// (apply-look.test.tsx). F7 puts the rows.
import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { lookEntries } from '../features/apply-look-menu';
import { rows } from '../features/timeline-rows';
import { notice, openTab, selection } from '../store';
import { AskFirst } from '../ui/ask';
import { RightMenu } from '../ui/menu';

setLocale('zh-CN');

const text = (track: string, id: string, start: number): RowClip => ({ element: `${track}/${id}`, type: 'Text', start, end: start + 2 });
const captions: TimelineRow = { id: 'captions', label: 'captions', clips: [text('captions', 'c1', 0), text('captions', 'c2', 2), text('captions', 'c3', 4)] };
const second: TimelineRow = { id: 'captions-2', label: 'captions-2', clips: [text('captions-2', 'd1', 1)] };
const main: TimelineRow = {
  id: 'main',
  label: 'main',
  clips: [{ element: 'main/a', type: 'Video', sound: true, start: 0, end: 6, src: 'media/talk.mp4' }, text('main', 'title', 0)],
};

const put = () => rows.set({ version: null, layout: 'tracks', fps: 30, duration: 6, rows: [second, captions, main] });
// the tab opening reads its timeline, which this entry has no server for: F7 puts the rows back after it
keymap.bind({ f7: put }, { when: 'always' });

mount(() => {
  openTab({ kind: 'tsx', name: 'compositions/film.tsx' });
  selection.set(null);
  put();
  return (
    <View class="flex-1 gap-(--space-4) bg-background p-(--space-4)">
      <RightMenu items={() => [{ label: 'c1', icon: 'layers' }, ...lookEntries(captions.clips[0]!)]}>
        <Text testID="caption">c1</Text>
      </RightMenu>
      <Text testID="notice">{notice()?.text ?? ''}</Text>
      <AskFirst />
    </View>
  );
});
