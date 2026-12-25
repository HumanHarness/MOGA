export const params = {
  direction: { type: 'string', default: 'left', group: 'Look' },
  strength: { type: 'number', default: 1, min: 0, max: 2, group: 'Look' },
  streaks: { type: 'number', default: 10, min: 0, max: 30, group: 'Look' },
  seed: { type: 'number', default: 3, group: 'Look' },
  hold: { type: 'number', default: 0.03, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Grade
      id="smear"
      blur={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
        return k > 0.01 ? k * clamp(strength, 0, 2) * 28 : 0;
      }}
      exposure={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
        return k > 0.01 ? 0.163 * k : 0;
      }}
    >
      <Rect id="under" fill="#000" h={1080} w={1920} x={960} y={540} />
    </Grade>
    <Repeat id="streaks" columns={1} count={clamp(round(streaks), 0, 30)} gap={0}>
      <Rect
        id="streak"
        fill={
          direction === 'up' || direction === 'down'
            ? 'linear-gradient(180deg, transparent, {md.sys.color.on-surface}, transparent)'
            : 'linear-gradient(90deg, transparent, {md.sys.color.on-surface}, transparent)'
        }
        h={(t, i) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
          const vertical = direction === 'up' || direction === 'down';
          const sign = direction === 'left' || direction === 'up' ? -1 : 1;
          const s = round(seed);
          const run = reveal > 0 ? 1 + reveal : cover;
          const lane = hash(s + i, 1);
          const len = mix(0.25, 0.7, hash(s + i, 2)) * (vertical ? 1080 : 1920);
          const thick = mix(2, 14, hash(s + i, 3) * hash(s + i, 3));
          const speed = mix(0.8, 1.4, hash(s + i, 4));
          const span = (vertical ? 1080 : 1920) + len;
          const along = (run / 2) * speed * span * 1.4 - len + (hash(s + i, 5) - 0.5) * span * 0.4;
          const pos = sign > 0 ? along : (vertical ? 1080 : 1920) - along - len;
          return vertical ? len : thick;
        }}
        opacity={(t, i) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
          const vertical = direction === 'up' || direction === 'down';
          const sign = direction === 'left' || direction === 'up' ? -1 : 1;
          const s = round(seed);
          const run = reveal > 0 ? 1 + reveal : cover;
          const lane = hash(s + i, 1);
          const len = mix(0.25, 0.7, hash(s + i, 2)) * (vertical ? 1080 : 1920);
          const thick = mix(2, 14, hash(s + i, 3) * hash(s + i, 3));
          const speed = mix(0.8, 1.4, hash(s + i, 4));
          const span = (vertical ? 1080 : 1920) + len;
          const along = (run / 2) * speed * span * 1.4 - len + (hash(s + i, 5) - 0.5) * span * 0.4;
          const pos = sign > 0 ? along : (vertical ? 1080 : 1920) - along - len;
          return k * clamp(strength, 0, 2) * mix(0.35, 0.9, hash(s + i, 6)) * 0.35;
        }}
        radius={999}
        w={(t, i) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
          const vertical = direction === 'up' || direction === 'down';
          const sign = direction === 'left' || direction === 'up' ? -1 : 1;
          const s = round(seed);
          const run = reveal > 0 ? 1 + reveal : cover;
          const lane = hash(s + i, 1);
          const len = mix(0.25, 0.7, hash(s + i, 2)) * (vertical ? 1080 : 1920);
          const thick = mix(2, 14, hash(s + i, 3) * hash(s + i, 3));
          const speed = mix(0.8, 1.4, hash(s + i, 4));
          const span = (vertical ? 1080 : 1920) + len;
          const along = (run / 2) * speed * span * 1.4 - len + (hash(s + i, 5) - 0.5) * span * 0.4;
          const pos = sign > 0 ? along : (vertical ? 1080 : 1920) - along - len;
          return vertical ? thick : len;
        }}
        x={(t, i) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
          const vertical = direction === 'up' || direction === 'down';
          const sign = direction === 'left' || direction === 'up' ? -1 : 1;
          const s = round(seed);
          const run = reveal > 0 ? 1 + reveal : cover;
          const lane = hash(s + i, 1);
          const len = mix(0.25, 0.7, hash(s + i, 2)) * (vertical ? 1080 : 1920);
          const thick = mix(2, 14, hash(s + i, 3) * hash(s + i, 3));
          const speed = mix(0.8, 1.4, hash(s + i, 4));
          const span = (vertical ? 1080 : 1920) + len;
          const along = (run / 2) * speed * span * 1.4 - len + (hash(s + i, 5) - 0.5) * span * 0.4;
          const pos = sign > 0 ? along : (vertical ? 1080 : 1920) - along - len;
          return vertical ? lane * 1920 + thick / 2 : pos + len / 2;
        }}
        y={(t, i) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const k = reveal > 0 ? pow(1 - reveal, 2.5) : pow(cover, 2.5);
          const vertical = direction === 'up' || direction === 'down';
          const sign = direction === 'left' || direction === 'up' ? -1 : 1;
          const s = round(seed);
          const run = reveal > 0 ? 1 + reveal : cover;
          const lane = hash(s + i, 1);
          const len = mix(0.25, 0.7, hash(s + i, 2)) * (vertical ? 1080 : 1920);
          const thick = mix(2, 14, hash(s + i, 3) * hash(s + i, 3));
          const speed = mix(0.8, 1.4, hash(s + i, 4));
          const span = (vertical ? 1080 : 1920) + len;
          const along = (run / 2) * speed * span * 1.4 - len + (hash(s + i, 5) - 0.5) * span * 0.4;
          const pos = sign > 0 ? along : (vertical ? 1080 : 1920) - along - len;
          return vertical ? pos + len / 2 : lane * 1080 + thick / 2;
        }}
      />
    </Repeat>
  </Group>
);
