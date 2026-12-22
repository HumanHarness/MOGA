// <claim-slam> (examples/launch/components/claim-slam): a launch claim hit out one phrase at a time ("Faster. Simpler.
// Yours."): each phrase fills the frame and slams in from in front of it, sharp, with a jolt of the camera, on its own
// beat; the ground flips to the primary colour on every other hit (`flip`), so each lands as a cut. The last phrase
// holds with a slow push, then leaves (`exit`) `hold` seconds after it landed, or so it is gone at the element's end.
//
// `phrases` is the claim split after . ! ? or at | (the converter splits the stage's `text`). Every phrase is set the
// same size: 300 px at 1080p, or smaller so the widest (measured by the unseen `measure` column) fills 84 % of the
// width. The box clips, as the stage's does.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  phrases: { type: 'list', default: ['Faster.', 'Simpler.', 'Yours.'], group: 'Text' },
  beat: { type: 'number', default: 0.6, min: 0.25, group: 'Timing' },
  flip: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="claim" w={1920} h={1080} x={-960} y={-540} clip>
    <Column id="measure" opacity={0}>
      {phrases.map((item, i) => (
        <Text id="m" text={item} font="flex" size={300} weight={800} />
      ))}
    </Column>
    <Rect
      id="ground"
      x={960}
      y={540}
      w={1920}
      h={1080}
      fill="{md.sys.color.primary}"
      when={(t) => {
        const b = max(0.25, beat);
        const cur = t < delay ? -1 : min(phrases.length - 1, floor((t - delay) / b));
        return flip > 0 && cur >= 0 && cur - floor(cur / 2) * 2 === 0;
      }}
      opacity={(t) => {
        const b = max(0.25, beat);
        const landed = delay + b * max(0, phrases.length - 1) + 0.32;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return 1 - l;
      }}
    />
    {phrases.map((item, i) => (
      <Text
        id="word"
        text={item}
        font="flex"
        size={(t) => 300 * min(1, 1612.8 / max(1, size('measure').w))}
        weight={800}
        letterSpacing={-0.035}
        lineHeight={1}
        color={flip > 0 && i - floor(i / 2) * 2 === 0 ? '{md.sys.color.on-primary}' : '{md.sys.color.on-surface}'}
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
        blur={(t) => {
          const s = t - delay - i * max(0.25, beat);
          const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
          return hit < 0.999 ? (1 - hit) * 16 : 0;
        }}
        opacity={(t) => {
          const b = max(0.25, beat);
          const s = t - delay - i * b;
          const landed = delay + b * max(0, phrases.length - 1) + 0.32;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(s / 0.05, 0, 1) * (1 - l);
        }}
      />
    ))}
  </Group>
);
