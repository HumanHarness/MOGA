import { keymap } from 'nsh';
import { setTabs } from '../features/tab-layout';
import { rpc } from '../api';
import { loadProject } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';
import colors from './fixtures/orbit-colors.json';

const circle = (id: string, start: number, end: number, x: string, size: number, fill: string) =>
  `<Ellipse id="${id}" start={${start}} duration={${end - start}} x=${x} y={360} w={${size}} h={${size}} fill="${fill}" />`;
const DEMO = `export const meta = { title: 'Orbit' };
export default (
  <Composition id="tab-range-demo" width={1280} height={720} fps={30} duration={12} background="${colors.background}" timeline="tracks">
    <Track id="sky" displayName="Sky">
      ${circle('opener', 0, 2, '{640}', 160, colors.orbit)}
      ${circle('orbit', 2, 6, '{[{ at: 0, value: 600 }, { at: 1, value: 640 }]}', 320, colors.orbit)}
      ${circle('night', 6, 10, '{640}', 260, colors.night)}
    </Track>
    <Track id="light" displayName="Light">
      ${circle('sun', 1, 10, '{640}', 176, colors.sun)}
    </Track>
    <Track id="title" displayName="Type">
      ${circle('end', 8, 10, '{260}', 72, colors.end)}
    </Track>
  </Composition>
);`;
keymap.bind(
  {
    f8: () => setTabs({ width: 192 }),
    f9: () => setTabs({ width: 290 }),
    f6: () =>
      void rpc('put_composition', { name: 'tab-range-demo', tsx: DEMO })
        .then(() => loadProject())
        .then(() => openComposition('tab-range-demo')),
    f7: () => void rpc('delete_composition', { name: 'tab-range-demo' }).then(() => loadProject()),
  },
  { when: 'always' },
);
