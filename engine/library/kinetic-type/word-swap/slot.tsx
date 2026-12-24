import WordSwapWindow from './window.tsx';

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
      <Text id="sizer" font="flex" letterSpacing={-0.02} opacity={0} size={size > 0 ? size : 112} text={item} weight={800} />
    ))}
    <Rect
      id="pill"
      fill="{md.sys.color.primary-container}"
      h={(t) => (size > 0 ? size : 112) * 1.06}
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
        const pg = clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - slotIn + 0.1, 1), 0, 1.1);
        return clamp(pg * (1 - l), 0, 1);
      }}
      radius={(t) => (size > 0 ? size : 112) * 0.53}
      w={(t) => {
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
        const wNow = sum(words, (item, j) => (j === cur ? size('sizer').w : 0));
        const wNext = sum(words, (item, j) => (j === min(n - 1, cur + 1) ? size('sizer').w : 0));
        const sw = wNow + (wNext - wNow) * clamp(g, 0, 1.08);
        const pg = clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - slotIn + 0.1, 1), 0, 1.1);
        return (sw + fs * 0.56) * pg * (1 - l);
      }}
      when={look === 'pill'}
      x={(t) => {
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
        const wNow = sum(words, (item, j) => (j === cur ? size('sizer').w : 0));
        const wNext = sum(words, (item, j) => (j === min(n - 1, cur + 1) ? size('sizer').w : 0));
        const sw = wNow + (wNext - wNow) * clamp(g, 0, 1.08);
        return sw / 2;
      }}
      y={(t) => (size > 0 ? size : 112) * 0.49}
    />
    <WordSwapWindow
      id="window"
      delay={delay}
      every={every}
      exit={exit}
      hold={hold}
      index={index}
      lead={lead}
      look={look}
      size={size}
      trail={trail}
      words={words}
      x={(t) => -(size > 0 ? size : 112) * (look === 'pill' ? 0.28 : 0)}
      y={(t) => -(size > 0 ? size : 112) * (look === 'pill' ? 0.04 : 0.06)}
    />
  </Group>
);
