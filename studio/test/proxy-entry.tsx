import { cleanup, keymap, mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { PreviewQuality } from '../features/preview-quality-menu';
import { followProxies, heardProxy, restoreProxies, type ProxyJob } from '../features/proxy';
import { rows, rowsOf } from '../features/timeline-rows';
import { playhead, tabs } from '../store';

const film = 'compositions/main.tsx';
setLocale('zh-CN');
tabs.set([{ kind: 'tsx', name: film }]);
rowsOf.set(film);
rows.set({
  version: 'v1',
  layout: 'tracks',
  fps: 30,
  duration: 10,
  rows: [
    {
      id: '1',
      label: '1',
      clips: [
        { element: 'a', type: 'video', src: '/media/river.mp4', start: 0, end: 5 },
        { element: 'b', type: 'video', src: 'media/birds.mp4', start: 5, end: 10 },
      ],
    },
    { id: '2', label: '2', clips: [{ element: 'c', type: 'video', src: 'media/river.mp4', start: 2, end: 4 }] },
    { id: '3', label: '3', off: true, clips: [{ element: 'd', type: 'video', src: 'media/hidden.mp4', start: 0, end: 10 }] },
  ],
});

const job: ProxyJob = {
  id: 'proxy-1',
  kind: 'proxy',
  input: { src: 'media/river.mp4', size: 720, format: 'h264' },
  status: 'running',
  done: 0,
  total: 100,
  started: '2026-12-15',
};
keymap.bind(
  {
    f5: () => heardProxy({ ...job, stage: 'encoding', done: 42 }),
    f6: () => heardProxy({ ...job, stage: 'validating', done: 100 }),
    f7: () => heardProxy({ ...job, status: 'done', done: 100, result: { width: 1280, height: 720 } }),
    f8: () => playhead.set(6),
    f9: () => restoreProxies(),
  },
  { when: 'always' },
);

mount(() => {
  cleanup(followProxies('test-window'));
  restoreProxies();
  return (
    <View class="flex-1 items-end bg-surface-container p-(--space-5)">
      <PreviewQuality />
    </View>
  );
});
