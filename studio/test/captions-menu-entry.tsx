// A test-only entry: a cut track's and a clip's menu over rows read already. F5 ends the recording's transcription, F6
// fails it, F7 puts captions on the timeline, F8 lets a subtitle file go on clip a (1.5 s), F9 lets it go past the last
// clip heard (5 s), F10 says another transcription of the recording is done (captions.test.tsx).
import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { clipCaptions, heardAt, placeSubtitles, trackCaptions, trackSubtitles } from '../features/captions';
import { exportSuccess } from '../features/export-delivery';
import { rows } from '../features/timeline-rows';
import { heardTranscription, transcriptions } from '../features/transcribe';
import { TranscribeJobs } from '../features/transcribe-jobs';
import { notice, openTab, selection } from '../store';
import { AskFirst } from '../ui/ask';
import { RightMenu } from '../ui/menu';

setLocale('zh-CN');

const clip = (id: string, start: number, more: Partial<RowClip> = {}): RowClip => ({
  element: `main/${id}`,
  type: 'Video',
  sound: true,
  start,
  end: start + 2,
  src: 'media/talk.mp4',
  ...more,
});
const main: TimelineRow = { id: 'main', label: 'main', clips: [clip('a', 0), clip('b', 2), clip('quiet', 4, { muted: true })] };
const pictures: TimelineRow = { id: 'pictures', label: 'pictures', clips: [clip('p', 0, { type: 'Image', sound: false, src: 'media/p.png' })] };
const captions: TimelineRow = { id: 'captions', label: 'captions', clips: [clip('caption', 0, { type: 'Text', sound: false, src: undefined })] };
const job = {
  id: 'transcribe-1',
  kind: 'transcribe',
  input: { media: 'media:talk', src: 'media/talk.mp4' },
  done: 0,
  total: 0,
  started: '2026-12-20',
} as const;
/** The job on the recording now: a retry is a new one. */
const going = () => transcriptions()[0]?.id ?? job.id;
const put = (r: TimelineRow[]) => rows.set({ version: null, layout: 'tracks', fps: 30, duration: 6, rows: r });
keymap.bind(
  {
    f5: () => heardTranscription({ ...job, id: going(), status: 'done' }),
    f6: () => heardTranscription({ ...job, id: going(), status: 'failed', error: 'no sound in it' }),
    f10: () => heardTranscription({ ...job, id: 'transcribe-later', status: 'done' }),
    f7: () => put([captions, main, pictures]),
    f8: () => void placeSubtitles(['media/talk.srt'], 1.5, heardAt('main', 1.5)),
    f9: () => void placeSubtitles(['media/talk.ass'], 5, heardAt('main', 5)),
  },
  { when: 'always' },
);

mount(() => {
  openTab({ kind: 'tsx', name: 'compositions/film.tsx' });
  selection.set(null);
  put([main, pictures]);
  return (
    <View class="flex-1 gap-(--space-4) bg-background p-(--space-4)">
      <RightMenu items={() => [{ label: 'main', icon: 'layers' }, ...trackCaptions(main)]}>
        <Text testID="track">main</Text>
      </RightMenu>
      <RightMenu items={() => [{ label: 'pictures', icon: 'layers' }, ...trackCaptions(pictures)]}>
        <Text testID="pictures">pictures</Text>
      </RightMenu>
      <RightMenu items={() => [{ label: 'a', icon: 'layers' }, ...clipCaptions(main.clips[0]!)]}>
        <Text testID="clip">a</Text>
      </RightMenu>
      <RightMenu items={() => [{ label: 'captions', icon: 'layers' }, ...trackSubtitles(captions)]}>
        <Text testID="captions">captions</Text>
      </RightMenu>
      <Text testID="notice">{notice()?.text ?? ''}</Text>
      <Text testID="saved">{exportSuccess()?.path ?? ''}</Text>
      <TranscribeJobs />
      <AskFirst />
    </View>
  );
});
