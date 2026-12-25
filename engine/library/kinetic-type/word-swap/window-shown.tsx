export const params = {
  lead: { type: 'string', default: 'Make it', group: 'Text', translate: true },
  words: { type: 'list', default: ['faster', 'clearer', 'yours'], group: 'Text', translate: true },
  trail: { type: 'string', default: '', group: 'Text', translate: true },
  look: { type: 'string', default: 'plain', group: 'Look' },
  every: { type: 'number', default: 1.4, min: 0.6, group: 'Timing' },
  index: { type: 'number', default: -1, min: -1, group: 'Timing' },
  size: { type: 'number', default: 0, min: 0, max: 320, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    {words.map((item, i) => (
      <Text
        id="word"
        align="left"
        color={look === 'pill' ? '{md.sys.color.on-primary-container}' : '{md.sys.color.primary}'}
        font="flex"
        letterSpacing={-0.02}
        lineHeight={1.1}
        opacity={(t) => {
          const fs = size > 0 ? size : 112;
          const leadN = unitsOf(lead);
          const trailN = unitsOf(trail);
          const N = leadN + trailN + 1;
          const each = N > 1 ? min(cjk(lead) || cjk(trail) ? 0.035 : 0.055, 0.6 / (N - 1)) : 0;
          const slotIn = delay + each * leadN;
          const firstSwap = slotIn + 0.48;
          const n = words.length;
          const ev = max(0.6, every > 0 ? every : 1.4);
          const swapDur = min(0.7, ev * 0.6);
          const landed = firstSwap + ev * max(0, n - 1) + swapDur;
          const read = max(1.5, 0.6 + (words(lead) + words(trail) + 1) / 3 + (leadN + trailN - words(lead) - words(trail)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const l = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
          const s = t - firstSwap;
          const step = floor(s / ev);
          const ia = min(n - 1, step - 1);
          const into = s - step * ev;
          const keyed = index >= 0 && n > 1;
          const ik = min(n - 1, floor(index));
          const cur = keyed ? ik : n <= 1 || s < ev ? 0 : ia >= n - 1 ? n - 1 : into < swapDur ? ia : ia + 1;
          const f = keyed ? (ik >= n - 1 ? 0 : index - ik) : n <= 1 || s < ev || ia >= n - 1 || into >= swapDur ? 0 : into / swapDur;
          const g = f > 0 ? (keyed ? f : ease('{md.sys.motion.spring.expressive.spatial.default}', f * swapDur, 1)) : 0;
          return i === cur
            ? clamp(ease('out(2)', t - slotIn, 0.45), 0, 1) * (1 - clamp(g, 0, 1) * 0.6)
            : i === cur + 1 && f > 0
              ? clamp(ease('out(3)', f * swapDur, 0.3), 0, 1)
              : 0;
        }}
        size={size > 0 ? size : 112}
        text={item}
        w={2000}
        weight={800}
        x={(t) => 1000 + (size > 0 ? size : 112) * (look === 'pill' ? 0.28 : 0)}
        y={(t) => {
          const fs = size > 0 ? size : 112;
          const leadN = unitsOf(lead);
          const trailN = unitsOf(trail);
          const N = leadN + trailN + 1;
          const each = N > 1 ? min(cjk(lead) || cjk(trail) ? 0.035 : 0.055, 0.6 / (N - 1)) : 0;
          const slotIn = delay + each * leadN;
          const firstSwap = slotIn + 0.48;
          const n = words.length;
          const ev = max(0.6, every > 0 ? every : 1.4);
          const swapDur = min(0.7, ev * 0.6);
          const landed = firstSwap + ev * max(0, n - 1) + swapDur;
          const read = max(1.5, 0.6 + (words(lead) + words(trail) + 1) / 3 + (leadN + trailN - words(lead) - words(trail)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const l = leaving > 0 ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
          const s = t - firstSwap;
          const step = floor(s / ev);
          const ia = min(n - 1, step - 1);
          const into = s - step * ev;
          const keyed = index >= 0 && n > 1;
          const ik = min(n - 1, floor(index));
          const cur = keyed ? ik : n <= 1 || s < ev ? 0 : ia >= n - 1 ? n - 1 : into < swapDur ? ia : ia + 1;
          const f = keyed ? (ik >= n - 1 ? 0 : index - ik) : n <= 1 || s < ev || ia >= n - 1 || into >= swapDur ? 0 : into / swapDur;
          const g = f > 0 ? (keyed ? f : ease('{md.sys.motion.spring.expressive.spatial.default}', f * swapDur, 1)) : 0;
          const r = t < firstSwap ? ease('out(4)', t - slotIn, 0.8) : 1;
          const lv = leaving > 0 && i === cur ? clamp(ease('in(3)', leaving - 0.05, 0.38), 0, 1) * 105 : 0;
          const pct = i === cur ? (1 - r) * 105 - clamp(g, 0, 1) * 105 - lv : i === cur + 1 && f > 0 ? (1 - g) * 105 : 120;
          return fs * (look === 'pill' ? 0.59 : 0.61) + (pct / 100) * 1.1 * fs;
        }}
      />
    ))}
  </Group>
);
