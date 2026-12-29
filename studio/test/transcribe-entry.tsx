import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { menuOf } from '../features/assets-actions';
import { picked, type Row } from '../features/assets-library';
import { heardTranscription, restoreTranscriptions, type TranscribeJob } from '../features/transcribe';
import { TranscribeJobs } from '../features/transcribe-jobs';
import { clipMenu } from '../features/timeline-clip-menu';
import { notice } from '../store';
import { RightMenu } from '../ui/menu';

setLocale('zh-CN');

const job = (name: string): TranscribeJob => ({
  id: `transcribe-${name}`,
  kind: 'transcribe',
  input: { media: `media:${name}`, src: `media/${name}` },
  status: 'running',
  done: 0,
  total: 0,
  started: '2026-12-20',
});
const row = (name: string, more: Partial<Row> = {}): Row => ({
  kind: 'reference',
  name: `media/${name}`,
  title: name,
  detail: '',
  folder: '',
  tags: [],
  media: 'video',
  ...more,
});
keymap.bind(
  {
    f5: () => heardTranscription({ ...job('talk.mp4'), stage: 'fetching', done: 60e6, total: 240e6 }),
    f6: () => heardTranscription({ ...job('talk.mp4'), stage: 'queued', reason: 'memory', done: 0, total: 100 }),
    f7: () => heardTranscription({ ...job('talk.mp4'), stage: 'transcribing', done: 42, total: 100 }),
    f8: () => heardTranscription({ ...job('talk.mp4'), status: 'done' }),
    f10: () => heardTranscription({ ...job('talk.mp4'), status: 'done', result: { quiet: [[3, 7]] } }),
    f11: () => heardTranscription({ ...job('walk.mp4'), status: 'done', result: {} }),
    f9: () => heardTranscription({ ...job('walk.mp4'), status: 'failed', error: 'no sound in it' }),
  },
  { when: 'always' },
);
picked.set([]);

mount(() => {
  restoreTranscriptions();
  return (
    <View class="flex-1 gap-(--space-4) bg-background p-(--space-4)">
      <TranscribeJobs />
      <RightMenu items={menuOf(row('talk.mp4'))}>
        <Text testID="fresh">talk.mp4</Text>
      </RightMenu>
      <RightMenu items={menuOf(row('done.mp4', { transcript: true }))}>
        <Text testID="written">done.mp4</Text>
      </RightMenu>
      <RightMenu items={menuOf(row('photo.png', { kind: 'media', media: 'image' }))}>
        <Text testID="picture">photo.png</Text>
      </RightMenu>
      <RightMenu
        items={() =>
          clipMenu(
            { element: 'shot', type: 'video', sound: true, start: 0, end: 2, src: 'media/talk.mp4', wave: { src: 'media/talk.mp4', offset: 5, speed: 1 } },
            false,
          )
        }
      >
        <Text testID="clip">shot</Text>
      </RightMenu>
      <Text testID="notice">{notice()?.text ?? ''}</Text>
    </View>
  );
});
