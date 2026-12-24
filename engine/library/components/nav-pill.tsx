// <nav-pill> (examples/components/components/nav-pill): a navigation bar whose active indicator stretches as it moves,
// the M3 Expressive way: its leading edge runs ahead on the fast spatial spring and its trailing edge catches up on the
// slow one. `steps` says when it moves: each item is "at,to" (seconds, the tab it moves to), in time order, as the
// converter writes the stage's { at, to } steps. The bar is 260 px a tab and 144 high, scaled to fit its box (`boxW` ×
// `boxH`) and centred in it; it springs in `delay` in.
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
  <Group
    id="bar"
    y={(t) => {
      const natW = 32 + tabs.length * 260;
      const fit = min(boxW / natW, boxH / 144);
      return (1 - ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 1)) * 60 * fit;
    }}
    scale={(t) => {
      const natW = 32 + tabs.length * 260;
      const fit = min(boxW / natW, boxH / 144);
      return fit * (0.9 + 0.1 * ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 1));
    }}
    opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay, 1), 0, 1)}
  >
    <Rect id="ground" w={(t) => 32 + tabs.length * 260} h={144} radius={72} fill="{md.sys.color.surface-container}" />
    <Rect
      id="pill"
      x={(t) => {
        const L = sum(steps, (st, j) => (num(st, 0) <= t ? 1 : 0)) - 1;
        const at = sum(steps, (st, j) => (j === L ? num(st, 0) : 0));
        const to = sum(steps, (st, j) => (j === L ? num(st, 1) : 0));
        const from = sum(steps, (st, j) => (j === L - 1 ? num(st, 1) : 0));
        const lead = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at, 1);
        const trail = ease('{md.sys.motion.spring.expressive.spatial.slow}', t - at, 1);
        const left = L < 0 ? 0 : from + (to - from) * (to > from ? trail : lead);
        const right = L < 0 ? 1 : from + 1 + (to - from) * (to > from ? lead : trail);
        return -(32 + tabs.length * 260) / 2 + 16 + ((left + right) / 2) * 260;
      }}
      w={(t) => {
        const L = sum(steps, (st, j) => (num(st, 0) <= t ? 1 : 0)) - 1;
        const at = sum(steps, (st, j) => (j === L ? num(st, 0) : 0));
        const to = sum(steps, (st, j) => (j === L ? num(st, 1) : 0));
        const from = sum(steps, (st, j) => (j === L - 1 ? num(st, 1) : 0));
        const lead = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at, 1);
        const trail = ease('{md.sys.motion.spring.expressive.spatial.slow}', t - at, 1);
        const left = L < 0 ? 0 : from + (to - from) * (to > from ? trail : lead);
        const right = L < 0 ? 1 : from + 1 + (to - from) * (to > from ? lead : trail);
        return (right - left) * 260;
      }}
      h={112}
      radius={56}
      fill="{md.sys.color.primary}"
    />
    <Group id="labels">
      {tabs.map((item, i) => (
        <Text
          id="label"
          text={item}
          font="flex"
          size={40}
          weight={600}
          lineHeight={1}
          x={(t) => -(32 + tabs.length * 260) / 2 + 16 + i * 260 + 130}
          color="{md.sys.color.on-surface-variant}"
          opacity={(t) => {
            const L = sum(steps, (st, j) => (num(st, 0) <= t ? 1 : 0)) - 1;
            const at = sum(steps, (st, j) => (j === L ? num(st, 0) : 0));
            const to = sum(steps, (st, j) => (j === L ? num(st, 1) : 0));
            const from = sum(steps, (st, j) => (j === L - 1 ? num(st, 1) : 0));
            const lead = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at, 1);
            const trail = ease('{md.sys.motion.spring.expressive.spatial.slow}', t - at, 1);
            const left = L < 0 ? 0 : from + (to - from) * (to > from ? trail : lead);
            const right = L < 0 ? 1 : from + 1 + (to - from) * (to > from ? lead : trail);
            const cover = clamp(min(right, i + 1) - max(left, i), 0, 1);
            return 1 - cover;
          }}
        />
      ))}
    </Group>
    <Group id="labels-on">
      {tabs.map((item, i) => (
        <Text
          id="label-on"
          text={item}
          font="flex"
          size={40}
          weight={600}
          lineHeight={1}
          x={(t) => -(32 + tabs.length * 260) / 2 + 16 + i * 260 + 130}
          color="{md.sys.color.on-primary}"
          opacity={(t) => {
            const L = sum(steps, (st, j) => (num(st, 0) <= t ? 1 : 0)) - 1;
            const at = sum(steps, (st, j) => (j === L ? num(st, 0) : 0));
            const to = sum(steps, (st, j) => (j === L ? num(st, 1) : 0));
            const from = sum(steps, (st, j) => (j === L - 1 ? num(st, 1) : 0));
            const lead = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at, 1);
            const trail = ease('{md.sys.motion.spring.expressive.spatial.slow}', t - at, 1);
            const left = L < 0 ? 0 : from + (to - from) * (to > from ? trail : lead);
            const right = L < 0 ? 1 : from + 1 + (to - from) * (to > from ? lead : trail);
            const cover = clamp(min(right, i + 1) - max(left, i), 0, 1);
            return cover;
          }}
        />
      ))}
    </Group>
  </Group>
);
