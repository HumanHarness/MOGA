// A test-only entry: params-entry.tsx (F6 writes the params demo and opens its code element's tab, F7 deletes it), plus
// F8, which says things about that composition: a comment on a stretch (0.4 – 1.8 s), a good and a bad note side by
// side at 1.5 s, and a comment at 3.2 s, so the play bar shows what was said over its keyframes (playbar-rows.test.tsx).
import { keymap } from 'nsh';
import { rpc } from '../api';
import { here } from '../scope';
import { loadProject } from '../store';
import './params-entry';

const NOTES = [
  { t: 0.4, to: 1.8, text: '旋转这段太快，看不清' },
  { t: 1.5, text: '转到 90° 停一下很好', verdict: 'good' },
  { t: 1.5, text: '这里颜色太跳', verdict: 'bad' },
  { t: 3.2, text: '结尾再大一点' },
] as const;

keymap.bind(
  {
    f8: async () => {
      const w = here();
      for (const n of NOTES) await rpc('add_note', { composition: 'params-demo', ...n }, w);
      await w.run(loadProject);
    },
  },
  { when: 'always' },
);
