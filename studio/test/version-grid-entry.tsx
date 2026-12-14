// A disposable project for the grid journey. F6 writes four actual versions with different
// durations, frame rates and motion, then opens their composition. F7 removes the fixture.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { loadProject, loadVersions, openTab, playhead } from '../store';
import '../App';

const name = 'version-grid-demo';
async function seed() {
  for (const k of [0, 1, 2, 3]) {
    const duration = 4 + k;
    const meta = { title: '节奏练习', width: 1920, height: 1080, fps: k % 2 === 0 ? 24 : 60, duration, background: '{md.sys.color.surface}' };
    const elements = Array.from({ length: 17 }, (_, i) => {
      const phase = (i - 8) * 0.51 + k * 1.2;
      const fill = ['primary', 'secondary', 'tertiary', 'primary'][k];
      return {
        id: `ribbon-${i}`,
        type: 'shape',
        start: 0,
        end: duration,
        props: { x: 320 + i * 80, y: 540, w: 64, h: 235 + 155 * Math.cos(phase * 2), radius: 32, fill: `{md.sys.color.${fill}}`, rotate: k * 10 },
        anim: [{ prop: 'y', from: 540 + 250 * Math.sin(phase), to: 540 + 250 * Math.cos(phase), at: 0, dur: duration, ease: 'linear' }],
      };
    });
    const music = { id: 'music', type: 'audio', start: 0, end: duration, props: { src: '/media/music.mp3', in: k, volume: 0.2 } };
    await rpc('put_composition', { name, composition: { version: 2, meta, elements: [...elements, music] } });
  }
  await loadProject();
  await loadVersions();
  openTab({ kind: 'composition', name });
  playhead.set(0);
}
keymap.bind(
  {
    f6: () => void seed(),
    f7: () => {
      openTab({ kind: 'composition', name: 'teaser' });
      void rpc('delete_composition', { name }).then(() => loadProject());
    },
  },
  { when: 'always' },
);
