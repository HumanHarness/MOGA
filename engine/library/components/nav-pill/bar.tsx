export const params = {
  tabs: {
    type: 'list',
    default: ['Home', 'Library', 'Render', 'Share'],
    translate: true,
    group: 'Text',
  },
  steps: { type: 'list', default: ['1.2,2', '2.2,1', '3,3'], group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Rect id="ground" fill="{md.sys.color.surface-container}" h={144} radius={72} w={(t) => 32 + tabs.length * 260} />
    <Rect
      id="pill"
      fill="{md.sys.color.primary}"
      h={112}
      radius={56}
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
    />
    <Group id="labels">
      {tabs.map((item, i) => (
        <Text
          id="label"
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          lineHeight={1}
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
          size={40}
          text={item}
          weight={600}
          x={(t) => -(32 + tabs.length * 260) / 2 + 16 + i * 260 + 130}
        />
      ))}
    </Group>
    <Group id="labels-on">
      {tabs.map((item, i) => (
        <Text
          id="label-on"
          color="{md.sys.color.on-primary}"
          font="flex"
          lineHeight={1}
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
          size={40}
          text={item}
          weight={600}
          x={(t) => -(32 + tabs.length * 260) / 2 + 16 + i * 260 + 130}
        />
      ))}
    </Group>
  </Group>
);
