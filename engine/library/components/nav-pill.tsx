// <nav-pill> (examples/components/components/nav-pill): a navigation bar whose active indicator stretches as it moves,
// the M3 Expressive way: its leading edge runs ahead on the fast spatial spring and its trailing edge catches up on the
// slow one. `steps` says when it moves: each item is "at,to" (seconds, the tab it moves to), in time order, as the
// converter writes the stage's { at, to } steps. The bar is 260 px a tab and 144 high, scaled to fit its box (`boxW` ×
// `boxH`) and centred in it; it springs in `delay` in.
import NavPillBar from './nav-pill/bar.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  tabs: {
    type: 'list',
    default: ['Home', 'Library', 'Render', 'Share'],
    translate: true,
    group: 'Text',
  },
  steps: { type: 'list', default: ['1.2,2', '2.2,1', '3,3'], group: 'Timing' },
  delay: { type: 'number', default: 0.3, min: 0, group: 'Timing' },
  boxW: { type: 'number', default: 1072, min: 0, group: 'Box' },
  boxH: { type: 'number', default: 144, min: 0, group: 'Box' },
};

export default () => (
  <Group id="root">
    <NavPillBar
      id="bar"
      opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay, 1), 0, 1)}
      scale={(t) => {
        const natW = 32 + tabs.length * 260;
        const fit = min(boxW / natW, boxH / 144);
        return fit * (0.9 + 0.1 * ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 1));
      }}
      steps={steps}
      tabs={tabs}
      y={(t) => {
        const natW = 32 + tabs.length * 260;
        const fit = min(boxW / natW, boxH / 144);
        return (1 - ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 1)) * 60 * fit;
      }}
    />
  </Group>
);
