export const params = {
  phrases: { type: 'list', default: ['Faster.', 'Simpler.', 'Yours.'], group: 'Text' },
  beat: { type: 'number', default: 0.6, min: 0.25, group: 'Timing' },
  flip: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Column id="measure" opacity={0}>
      {phrases.map((item, i) => (
        <Text id="m" font="flex" size={300} text={item} weight={800} />
      ))}
    </Column>
    <Rect
      id="ground"
      fill="{md.sys.color.primary}"
      h={1080}
      opacity={(t) => {
        const b = max(0.25, beat);
        const landed = delay + b * max(0, phrases.length - 1) + 0.32;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return 1 - l;
      }}
      w={1920}
      when={(t) => {
        const b = max(0.25, beat);
        const cur = t < delay ? -1 : min(phrases.length - 1, floor((t - delay) / b));
        return flip > 0 && cur >= 0 && cur - floor(cur / 2) * 2 === 0;
      }}
      x={960}
      y={540}
    />
    {phrases.map((item, i) => (
      <Text
        id="word"
        blur={(t) => {
          const s = t - delay - i * max(0.25, beat);
          const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
          return hit < 0.999 ? (1 - hit) * 16 : 0;
        }}
        color={flip > 0 && i - floor(i / 2) * 2 === 0 ? '{md.sys.color.on-primary}' : '{md.sys.color.on-surface}'}
        font="flex"
        letterSpacing={-0.035}
        lineHeight={1}
        opacity={(t) => {
          const b = max(0.25, beat);
          const s = t - delay - i * b;
          const landed = delay + b * max(0, phrases.length - 1) + 0.32;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(s / 0.05, 0, 1) * (1 - l);
        }}
        scale={(t) => {
          const b = max(0.25, beat);
          const s = t - delay - i * b;
          const landed = delay + b * max(0, phrases.length - 1) + 0.32;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
          const give = s > 0.192 ? 1 - 0.04 * (1 - clamp(ease('out(3)', s - 0.192, 0.6), 0, 1)) : 1;
          const drift = i === phrases.length - 1 ? clamp((t - landed) / max(1, out - landed + 1), 0, 1) : 0;
          const push = 1 + 0.03 * (0.5 - cos(PI * drift) / 2);
          return mix(2.4, 1, hit) * give * push * (1 - l * 0.08);
        }}
        size={(t) => 300 * min(1, 1612.8 / max(1, size('measure').w))}
        text={item}
        weight={800}
        when={(t) => {
          const b = max(0.25, beat);
          const cur = t < delay ? -1 : min(phrases.length - 1, floor((t - delay) / b));
          return cur === i;
        }}
        x={(t) => {
          const s = t - delay - i * max(0.25, beat);
          const jolt = s < 0.35 ? pow(2.718281828, -s * 14) * sin(s * 70) * 10 : 0;
          return 960 + jolt * 0.6;
        }}
        y={(t) => {
          const s = t - delay - i * max(0.25, beat);
          const jolt = s < 0.35 ? pow(2.718281828, -s * 14) * sin(s * 70) * 10 : 0;
          return 540 + jolt;
        }}
      />
    ))}
  </Group>
);
