// <kinetic-line> (examples/kinetic-type/components/kinetic-line): one headline that enters with a named effect, holds
// while it is read, and leaves faster than it came. The line is split into units (a word in Latin, a character in CJK)
// that move in reading order: pop springs each up from nothing, slam hits each word from far in front, rise lifts each
// out of its own mask, blur-in focuses from the centre out, tracking closes the letters in from wide. Sizes are at
// 1080p (200 px for a few words down to 60 for a sentence, unless `size`), set across the title-safe width (1536 px)
// and centred where it is placed.
//
// Each expression repeats the line's timeline (each unit's stagger and how long it takes to land, by effect; the hold
// for its reading time). Texts carry it: the one with a mask under each unit shows for rise, and flip's own turns each unit
// up on its baseline (unitRotateX about 85% of its height). `accent` is a mark with no line: that run in primary.
// prettier-ignore
export const meta = {"preview":{"duration":3.2}};

export const params = {
  text: { type: 'string', default: 'Make it move', group: 'Text', translate: true },
  effect: { type: 'string', default: 'pop', group: 'Look' },
  accent: { type: 'string', default: '', group: 'Text', translate: true },
  size: { type: 'number', default: 0, min: 0, max: 320, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  tracking: { type: 'number', default: 0, min: -0.05, max: 0.3, group: 'Look' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Layer
    id="block"
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    scale={(t) => {
      const n = unitsOf(text);
      const base = cjk(text) ? 0.035 : 0.055;
      const each =
        effect === 'slam'
          ? n > 1
            ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
            : 0
          : effect === 'tracking'
            ? 0
            : effect === 'blur-in'
              ? n > 1
                ? min(base, 0.35 / (n - 1))
                : 0
              : effect === 'flip'
                ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                : effect === 'pop'
                  ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                  : n > 1
                    ? min(base, 0.6 / (n - 1))
                    : 0;
      const land =
        effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
      const landed = delay + each * max(0, n - 1) + land;
      const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
      const leaving = exit > 0 ? t - out : -1;
      const fs =
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
  >
    <Text
      id="line"
      align="center"
      balance={true}
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return -0.02 + tracking + extra;
      }}
      lineHeight={1.08}
      mark={accent}
      markColor="{md.sys.color.primary}"
      markLine={0}
      size={
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60
      }
      split="auto"
      text={text}
      unitBlur={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'slam'
          ? ((1 - clamp(ease('outExpo', s, 0.32), 0, 1)) * 0.12 + l * 0.06) * fs
          : effect === 'blur-in'
            ? ((1 - clamp(ease('out(4)', s, 0.9), 0, 1)) * 0.18 + l * 0.12) * fs
            : effect === 'tracking'
              ? l * 0.08 * fs
              : 0;
      }}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'pop'
          ? clamp(ease('out(2)', s, 0.2), 0, 1) * (1 - l)
          : effect === 'slam'
            ? clamp(s / 0.06, 0, 1) * (1 - l)
            : effect === 'rise'
              ? clamp(ease('out(2)', s, 0.45), 0, 1) * (1 - l * 0.5)
              : effect === 'blur-in'
                ? clamp(ease('out(2)', s, 0.6), 0, 1) * (1 - l)
                : effect === 'tracking'
                  ? clamp(ease('out(2)', s, 0.8), 0, 1) * (1 - l)
                  : clamp(ease('out(2)', s, 0.25), 0, 1) * (1 - l);
      }}
      unitScale={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
        const give = s > 0.16 ? 1 - 0.06 * (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', s - 0.16, 1), 0, 1)) : 1;
        return effect === 'pop'
          ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1)) * (1 - l * 0.4)
          : effect === 'slam'
            ? (3.2 - 2.2 * hit) * give * (1 + l * 0.15)
            : effect === 'blur-in'
              ? 1.06 - 0.06 * clamp(ease('out(4)', s, 0.9), 0, 1)
              : 1;
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
        const r = ease('out(4)', s, 0.8);
        return effect === 'pop' ? (1 - g) * 0.12 * fs + 0.324 * fs * (1 - g * (1 - l * 0.4)) : effect === 'rise' ? ((1 - r) * 1.05 - l * 1.05) * 1.08 * fs : 0;
      }}
      w={1536}
      weight={800}
      when={effect !== 'rise' && effect !== 'flip' && align !== 'left'}
      wrap={true}
      x={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return align !== 'left' && extra - 0.02 + tracking > 0 ? ((extra - 0.02 + tracking) * fs) / 2 : 0;
      }}
    />
    <Text
      id="line-masked"
      align="center"
      balance={true}
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return -0.02 + tracking + extra;
      }}
      lineHeight={1.08}
      mark={accent}
      markColor="{md.sys.color.primary}"
      markLine={0}
      size={
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60
      }
      split="auto"
      text={text}
      unitBlur={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'slam'
          ? ((1 - clamp(ease('outExpo', s, 0.32), 0, 1)) * 0.12 + l * 0.06) * fs
          : effect === 'blur-in'
            ? ((1 - clamp(ease('out(4)', s, 0.9), 0, 1)) * 0.18 + l * 0.12) * fs
            : effect === 'tracking'
              ? l * 0.08 * fs
              : 0;
      }}
      unitMask={true}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'pop'
          ? clamp(ease('out(2)', s, 0.2), 0, 1) * (1 - l)
          : effect === 'slam'
            ? clamp(s / 0.06, 0, 1) * (1 - l)
            : effect === 'rise'
              ? clamp(ease('out(2)', s, 0.45), 0, 1) * (1 - l * 0.5)
              : effect === 'blur-in'
                ? clamp(ease('out(2)', s, 0.6), 0, 1) * (1 - l)
                : effect === 'tracking'
                  ? clamp(ease('out(2)', s, 0.8), 0, 1) * (1 - l)
                  : clamp(ease('out(2)', s, 0.25), 0, 1) * (1 - l);
      }}
      unitScale={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
        const give = s > 0.16 ? 1 - 0.06 * (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', s - 0.16, 1), 0, 1)) : 1;
        return effect === 'pop'
          ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1)) * (1 - l * 0.4)
          : effect === 'slam'
            ? (3.2 - 2.2 * hit) * give * (1 + l * 0.15)
            : effect === 'blur-in'
              ? 1.06 - 0.06 * clamp(ease('out(4)', s, 0.9), 0, 1)
              : 1;
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
        const r = ease('out(4)', s, 0.8);
        return effect === 'pop' ? (1 - g) * 0.12 * fs + 0.324 * fs * (1 - g * (1 - l * 0.4)) : effect === 'rise' ? ((1 - r) * 1.05 - l * 1.05) * 1.08 * fs : 0;
      }}
      w={1536}
      weight={800}
      when={effect === 'rise' && align !== 'left'}
      wrap={true}
      x={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return align !== 'left' && extra - 0.02 + tracking > 0 ? ((extra - 0.02 + tracking) * fs) / 2 : 0;
      }}
    />
    <Text
      id="line-left"
      align="left"
      balance={true}
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return -0.02 + tracking + extra;
      }}
      lineHeight={1.08}
      mark={accent}
      markColor="{md.sys.color.primary}"
      markLine={0}
      size={
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60
      }
      split="auto"
      text={text}
      unitBlur={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'slam'
          ? ((1 - clamp(ease('outExpo', s, 0.32), 0, 1)) * 0.12 + l * 0.06) * fs
          : effect === 'blur-in'
            ? ((1 - clamp(ease('out(4)', s, 0.9), 0, 1)) * 0.18 + l * 0.12) * fs
            : effect === 'tracking'
              ? l * 0.08 * fs
              : 0;
      }}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'pop'
          ? clamp(ease('out(2)', s, 0.2), 0, 1) * (1 - l)
          : effect === 'slam'
            ? clamp(s / 0.06, 0, 1) * (1 - l)
            : effect === 'rise'
              ? clamp(ease('out(2)', s, 0.45), 0, 1) * (1 - l * 0.5)
              : effect === 'blur-in'
                ? clamp(ease('out(2)', s, 0.6), 0, 1) * (1 - l)
                : effect === 'tracking'
                  ? clamp(ease('out(2)', s, 0.8), 0, 1) * (1 - l)
                  : clamp(ease('out(2)', s, 0.25), 0, 1) * (1 - l);
      }}
      unitScale={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
        const give = s > 0.16 ? 1 - 0.06 * (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', s - 0.16, 1), 0, 1)) : 1;
        return effect === 'pop'
          ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1)) * (1 - l * 0.4)
          : effect === 'slam'
            ? (3.2 - 2.2 * hit) * give * (1 + l * 0.15)
            : effect === 'blur-in'
              ? 1.06 - 0.06 * clamp(ease('out(4)', s, 0.9), 0, 1)
              : 1;
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
        const r = ease('out(4)', s, 0.8);
        return effect === 'pop' ? (1 - g) * 0.12 * fs + 0.324 * fs * (1 - g * (1 - l * 0.4)) : effect === 'rise' ? ((1 - r) * 1.05 - l * 1.05) * 1.08 * fs : 0;
      }}
      w={1536}
      weight={800}
      when={effect !== 'rise' && effect !== 'flip' && align === 'left'}
      wrap={true}
      x={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return align !== 'left' && extra - 0.02 + tracking > 0 ? ((extra - 0.02 + tracking) * fs) / 2 : 0;
      }}
    />
    <Text
      id="line-left-masked"
      align="left"
      balance={true}
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return -0.02 + tracking + extra;
      }}
      lineHeight={1.08}
      mark={accent}
      markColor="{md.sys.color.primary}"
      markLine={0}
      size={
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60
      }
      split="auto"
      text={text}
      unitBlur={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'slam'
          ? ((1 - clamp(ease('outExpo', s, 0.32), 0, 1)) * 0.12 + l * 0.06) * fs
          : effect === 'blur-in'
            ? ((1 - clamp(ease('out(4)', s, 0.9), 0, 1)) * 0.18 + l * 0.12) * fs
            : effect === 'tracking'
              ? l * 0.08 * fs
              : 0;
      }}
      unitMask={true}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'pop'
          ? clamp(ease('out(2)', s, 0.2), 0, 1) * (1 - l)
          : effect === 'slam'
            ? clamp(s / 0.06, 0, 1) * (1 - l)
            : effect === 'rise'
              ? clamp(ease('out(2)', s, 0.45), 0, 1) * (1 - l * 0.5)
              : effect === 'blur-in'
                ? clamp(ease('out(2)', s, 0.6), 0, 1) * (1 - l)
                : effect === 'tracking'
                  ? clamp(ease('out(2)', s, 0.8), 0, 1) * (1 - l)
                  : clamp(ease('out(2)', s, 0.25), 0, 1) * (1 - l);
      }}
      unitScale={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
        const give = s > 0.16 ? 1 - 0.06 * (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', s - 0.16, 1), 0, 1)) : 1;
        return effect === 'pop'
          ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1)) * (1 - l * 0.4)
          : effect === 'slam'
            ? (3.2 - 2.2 * hit) * give * (1 + l * 0.15)
            : effect === 'blur-in'
              ? 1.06 - 0.06 * clamp(ease('out(4)', s, 0.9), 0, 1)
              : 1;
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
        const r = ease('out(4)', s, 0.8);
        return effect === 'pop' ? (1 - g) * 0.12 * fs + 0.324 * fs * (1 - g * (1 - l * 0.4)) : effect === 'rise' ? ((1 - r) * 1.05 - l * 1.05) * 1.08 * fs : 0;
      }}
      w={1536}
      weight={800}
      when={effect === 'rise' && align === 'left'}
      wrap={true}
      x={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return align !== 'left' && extra - 0.02 + tracking > 0 ? ((extra - 0.02 + tracking) * fs) / 2 : 0;
      }}
    />
    <Text
      id="line-flip"
      align="center"
      balance={true}
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return -0.02 + tracking + extra;
      }}
      lineHeight={1.08}
      mark={accent}
      markColor="{md.sys.color.primary}"
      markLine={0}
      size={
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60
      }
      split="auto"
      text={text}
      unitBlur={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'slam'
          ? ((1 - clamp(ease('outExpo', s, 0.32), 0, 1)) * 0.12 + l * 0.06) * fs
          : effect === 'blur-in'
            ? ((1 - clamp(ease('out(4)', s, 0.9), 0, 1)) * 0.18 + l * 0.12) * fs
            : effect === 'tracking'
              ? l * 0.08 * fs
              : 0;
      }}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'pop'
          ? clamp(ease('out(2)', s, 0.2), 0, 1) * (1 - l)
          : effect === 'slam'
            ? clamp(s / 0.06, 0, 1) * (1 - l)
            : effect === 'rise'
              ? clamp(ease('out(2)', s, 0.45), 0, 1) * (1 - l * 0.5)
              : effect === 'blur-in'
                ? clamp(ease('out(2)', s, 0.6), 0, 1) * (1 - l)
                : effect === 'tracking'
                  ? clamp(ease('out(2)', s, 0.8), 0, 1) * (1 - l)
                  : clamp(ease('out(2)', s, 0.25), 0, 1) * (1 - l);
      }}
      unitOriginY={0.85}
      unitRotateX={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const r = ease('{md.sys.motion.spring.expressive.spatial.default}', s, 1);
        return effect === 'flip' ? (1 - r) * -95 + l * 95 : 0;
      }}
      unitScale={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
        const give = s > 0.16 ? 1 - 0.06 * (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', s - 0.16, 1), 0, 1)) : 1;
        return effect === 'pop'
          ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1)) * (1 - l * 0.4)
          : effect === 'slam'
            ? (3.2 - 2.2 * hit) * give * (1 + l * 0.15)
            : effect === 'blur-in'
              ? 1.06 - 0.06 * clamp(ease('out(4)', s, 0.9), 0, 1)
              : 1;
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
        const r = ease('out(4)', s, 0.8);
        return effect === 'pop' ? (1 - g) * 0.12 * fs + 0.324 * fs * (1 - g * (1 - l * 0.4)) : effect === 'rise' ? ((1 - r) * 1.05 - l * 1.05) * 1.08 * fs : 0;
      }}
      w={1536}
      weight={800}
      when={effect === 'flip' && align !== 'left'}
      wrap={true}
      x={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return align !== 'left' && extra - 0.02 + tracking > 0 ? ((extra - 0.02 + tracking) * fs) / 2 : 0;
      }}
    />
    <Text
      id="line-left-flip"
      align="left"
      balance={true}
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return -0.02 + tracking + extra;
      }}
      lineHeight={1.08}
      mark={accent}
      markColor="{md.sys.color.primary}"
      markLine={0}
      size={
        size > 0
          ? size
          : len(text) * (cjk(text) ? 1.8 : 1) <= 10
            ? 200
            : len(text) * (cjk(text) ? 1.8 : 1) <= 18
              ? 160
              : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                ? 112
                : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                  ? 80
                  : 60
      }
      split="auto"
      text={text}
      unitBlur={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'slam'
          ? ((1 - clamp(ease('outExpo', s, 0.32), 0, 1)) * 0.12 + l * 0.06) * fs
          : effect === 'blur-in'
            ? ((1 - clamp(ease('out(4)', s, 0.9), 0, 1)) * 0.18 + l * 0.12) * fs
            : effect === 'tracking'
              ? l * 0.08 * fs
              : 0;
      }}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        return effect === 'pop'
          ? clamp(ease('out(2)', s, 0.2), 0, 1) * (1 - l)
          : effect === 'slam'
            ? clamp(s / 0.06, 0, 1) * (1 - l)
            : effect === 'rise'
              ? clamp(ease('out(2)', s, 0.45), 0, 1) * (1 - l * 0.5)
              : effect === 'blur-in'
                ? clamp(ease('out(2)', s, 0.6), 0, 1) * (1 - l)
                : effect === 'tracking'
                  ? clamp(ease('out(2)', s, 0.8), 0, 1) * (1 - l)
                  : clamp(ease('out(2)', s, 0.25), 0, 1) * (1 - l);
      }}
      unitOriginY={0.85}
      unitRotateX={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const r = ease('{md.sys.motion.spring.expressive.spatial.default}', s, 1);
        return effect === 'flip' ? (1 - r) * -95 + l * 95 : 0;
      }}
      unitScale={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const hit = clamp(ease('outExpo', s, 0.32), 0, 1);
        const give = s > 0.16 ? 1 - 0.06 * (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', s - 0.16, 1), 0, 1)) : 1;
        return effect === 'pop'
          ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1)) * (1 - l * 0.4)
          : effect === 'slam'
            ? (3.2 - 2.2 * hit) * give * (1 + l * 0.15)
            : effect === 'blur-in'
              ? 1.06 - 0.06 * clamp(ease('out(4)', s, 0.9), 0, 1)
              : 1;
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const mid = (n - 1) / 2;
        const s = t - delay - (effect === 'blur-in' ? (abs(u - mid) / max(1, mid)) * (n - 1) : u) * each;
        const l = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
        const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
        const r = ease('out(4)', s, 0.8);
        return effect === 'pop' ? (1 - g) * 0.12 * fs + 0.324 * fs * (1 - g * (1 - l * 0.4)) : effect === 'rise' ? ((1 - r) * 1.05 - l * 1.05) * 1.08 * fs : 0;
      }}
      w={1536}
      weight={800}
      when={effect === 'flip' && align === 'left'}
      wrap={true}
      x={(t) => {
        const n = unitsOf(text);
        const base = cjk(text) ? 0.035 : 0.055;
        const each =
          effect === 'slam'
            ? n > 1
              ? min(cjk(text) ? 0.09 : 0.16, 1.2 / (n - 1))
              : 0
            : effect === 'tracking'
              ? 0
              : effect === 'blur-in'
                ? n > 1
                  ? min(base, 0.35 / (n - 1))
                  : 0
                : effect === 'flip'
                  ? (n > 1 ? min(base, 0.5 / (n - 1)) : 0) * 1.2
                  : effect === 'pop'
                    ? (n > 1 ? min(base, 0.6 / (n - 1)) : 0) * 1.6
                    : n > 1
                      ? min(base, 0.6 / (n - 1))
                      : 0;
        const land =
          effect === 'pop' ? 0.55 : effect === 'slam' ? 0.42 : effect === 'blur-in' ? 0.9 : effect === 'tracking' ? 1.4 : effect === 'flip' ? 0.6 : 0.8;
        const landed = delay + each * max(0, n - 1) + land;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.5) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const fs =
          size > 0
            ? size
            : len(text) * (cjk(text) ? 1.8 : 1) <= 10
              ? 200
              : len(text) * (cjk(text) ? 1.8 : 1) <= 18
                ? 160
                : len(text) * (cjk(text) ? 1.8 : 1) <= 30
                  ? 112
                  : len(text) * (cjk(text) ? 1.8 : 1) <= 48
                    ? 80
                    : 60;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        const L = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const extra =
          effect === 'tracking'
            ? 0.35 * (1 - clamp(ease('out(3)', t - delay, 2), 0, 1)) + 0.025 * (0.5 - cos(PI * drift) / 2) + L * 0.2
            : effect === 'blur-in'
              ? (1 - clamp(ease('out(4)', t - delay, 1.1), 0, 1)) * 0.3
              : 0;
        return align !== 'left' && extra - 0.02 + tracking > 0 ? ((extra - 0.02 + tracking) * fs) / 2 : 0;
      }}
    />
    <Draw id="draw" in={[ref('line'), ref('line-masked'), ref('line-left'), ref('line-left-masked'), ref('line-flip'), ref('line-left-flip')]} />
    <Output id="out" in={ref('draw')} />
  </Layer>
);
