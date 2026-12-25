import { keymap } from 'nsh';
import { setTabs } from '../features/tab-layout';
import { rpc } from '../api';
import { loadProject } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';
import colors from './fixtures/orbit-colors.json';

const circle = (id: string, track: string, start: number, end: number, x: number, y: number, size: number, fill: string) => ({
  id,
  type: 'shape',
  track,
  start,
  end,
  props: { x, y, w: size, h: size, radius: size / 2, fill },
});
const demo = {
  version: 2,
  meta: { title: 'Orbit', width: 1280, height: 720, fps: 30, duration: 12, background: colors.background },
  timeline: 'tracks',
  tracks: [
    { id: 'sky', name: 'Sky' },
    { id: 'light', name: 'Light' },
    { id: 'title', name: 'Type' },
  ],
  elements: [
    circle('opener', 'sky', 0, 2, 640, 360, 160, colors.orbit),
    { ...circle('orbit', 'sky', 2, 6, 640, 360, 320, colors.orbit), anim: [{ prop: 'x', at: 0, from: 600, to: 640, dur: 1 }] },
    circle('night', 'sky', 6, 10, 640, 360, 260, colors.night),
    circle('sun', 'light', 1, 10, 640, 360, 176, colors.sun),
    circle('end', 'title', 8, 10, 260, 360, 72, colors.end),
  ],
};
keymap.bind(
  {
    f8: () => setTabs({ width: 192 }),
    f9: () => setTabs({ width: 290 }),
    f6: () =>
      void rpc('put_composition', { name: 'tab-range-demo', composition: demo })
        .then(() => loadProject())
        .then(() => openComposition('tab-range-demo')),
    f7: () => void rpc('delete_composition', { name: 'tab-range-demo' }).then(() => loadProject()),
  },
  { when: 'always' },
);
