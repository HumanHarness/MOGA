// <title-card> (examples/motion/components/title-card): one idea, centred. A short rule draws on, a kicker line fades
// up, the title rises out of its mask a word at a time (a character at a time in Chinese), the subtitle follows once
// the title has mostly landed. While it holds the card pushes in very slowly; it leaves in reverse, faster than it came.
// Sizes are at 1080p (1em = 1px); the converter scales an instance placed in a box of another height.
//
// Each expression repeats the card's timeline (when the title starts, lands and leaves), as the stage's renderAt
// computes it once a frame: the rule starts `delay` seconds in, the title a beat later, the subtitle once the title has mostly
// landed; it holds for its reading time (or `hold` seconds), then leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":5}};
export const params = {
  title: { type: 'string', default: 'Make it move', group: 'Text', translate: true },
  subtitle: { type: 'string', default: '', group: 'Text', translate: true },
  kicker: { type: 'string', default: '', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  tracking: { type: 'number', default: 0, min: -0.05, max: 0.2, group: 'Look' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Column
    id="block"
    align="center"
    scale={(t) => {
      const n = unitsOf(title);
      const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
      const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
      const titleIn = tTitle + each * (n - 1) + 0.56;
      const tSub = titleIn - 0.15;
      const landed = empty(subtitle) ? titleIn : tSub + 0.6;
      const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
      const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
      const leaving = exit > 0 ? t - out : -1;
      const drift = clamp((t - titleIn) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Rect
      id="rule"
      w={128}
      h={8}
      radius={9999}
      fill="{md.sys.color.primary}"
      scaleX={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const draw = ease('inOut(3)', t - delay, 0.7);
        const undraw = leaving > 0 ? ease('in(3)', leaving - 0.12, 0.38) : 0;
        return clamp(draw - undraw, 0, 1);
      }}
    />
    <Rect id="rule-gap" w={0} h={40} />
    <Text
      id="kicker"
      when={!empty(kicker)}
      text={kicker}
      font="flex"
      size={34}
      weight={600}
      lineHeight={1.27}
      letterSpacing={0.08}
      color="{md.sys.color.primary}"
      opacity={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const l = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
        return clamp(ease('out(2)', t - delay - 0.1, 0.45) - l, 0, 1);
      }}
      y={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const a = ease('out(3)', t - delay - 0.1, 0.6);
        const l = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
        return ((1 - a) * 0.4 - l * 0.3) * 34;
      }}
    />
    <Rect id="kicker-gap" when={!empty(kicker)} w={0} h={28.9} />
    <Text
      id="title"
      text={title}
      font="flex"
      size={len(title) <= 14 ? 128 : len(title) <= 28 ? 104 : 80}
      weight={800}
      lineHeight={1.08}
      letterSpacing={(t) => -0.02 + tracking}
      color="{md.sys.color.on-surface}"
      split="auto"
      unitMask
      unitY={(t, u, units) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const r = ease('out(4)', t - tTitle - u * each, 0.8);
        const l = leaving > 0 ? ease('in(3)', leaving - 0.04 - u * each * 0.25, 0.38) : 0;
        return ((1 - r) * 1.05 - l * 1.05) * 1.08 * (len(title) <= 14 ? 128 : len(title) <= 28 ? 104 : 80);
      }}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const l = leaving > 0 ? ease('in(3)', leaving - 0.04 - u * each * 0.25, 0.38) : 0;
        return clamp(ease('out(2)', t - tTitle - u * each, 0.45) - l, 0, 1);
      }}
    />
    <Rect id="sub-gap" when={!empty(subtitle)} w={0} h={36} />
    <Text
      id="sub"
      when={!empty(subtitle)}
      text={subtitle}
      font="flex"
      size={40}
      weight={450}
      lineHeight={1.3}
      letterSpacing={0}
      align="center"
      color="{md.sys.color.on-surface-variant}"
      opacity={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const l = leaving > 0 ? ease('in(3)', leaving + 0.06, 0.38) : 0;
        return clamp(ease('out(2)', t - tSub, 0.45) - l, 0, 1);
      }}
      y={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const tTitle = delay + (empty(kicker) ? 0.16 : 0.28);
        const titleIn = tTitle + each * (n - 1) + 0.56;
        const tSub = titleIn - 0.15;
        const landed = empty(subtitle) ? titleIn : tSub + 0.6;
        const cjkUnits = unitsOf(kicker) - words(kicker) + unitsOf(title) - words(title) + unitsOf(subtitle) - words(subtitle);
        const read = max(1.5, 0.6 + (words(kicker) + words(title) + words(subtitle)) / 3 + cjkUnits / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.6) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const a = ease('out(3)', t - tSub, 0.6);
        const l = leaving > 0 ? ease('in(3)', leaving + 0.06, 0.38) : 0;
        return ((1 - a) * 0.5 - l * 0.25) * 40;
      }}
    />
  </Column>
);
