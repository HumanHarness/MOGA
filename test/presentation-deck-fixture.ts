import type { Doc } from '../core/types.ts';

export const doc: Doc = {
  version: 2,
  meta: { title: 'Unsafe </script><script>window.injected=true</script>', width: 640, height: 360, fps: 20, duration: 4, background: '#F4EEDF' },
  elements: [
    {
      id: 'a',
      type: 'composition',
      start: 0,
      end: 2,
      elements: [
        {
          id: 'moving-title',
          type: 'text',
          props: { text: '原动画第一页', x: 340, y: 180, w: 420, fontSize: 42, color: '#142C28' },
          anim: [{ prop: 'x', at: 0, from: 145, to: 340, dur: 1 }],
        },
      ],
    },
    {
      id: 'b',
      type: 'composition',
      start: 2,
      end: 4,
      elements: [{ id: 'second-title', type: 'text', props: { text: '第二页保持到翻页', x: 340, y: 180, w: 420, fontSize: 42, color: '#142C28' } }],
    },
  ],
};
