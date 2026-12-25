import TypeWriterBox from './box.tsx';

export const params = {
  text: { type: 'string', default: 'trymoga.app', group: 'Text', translate: true },
  keys: { type: 'list', default: [], group: 'Timing' },
  look: { type: 'string', default: 'plain', group: 'Look' },
  cps: { type: 'number', default: 14, min: 4, max: 40, group: 'Timing' },
  size: { type: 'number', default: 0, min: 0, max: 320, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'string', default: 'fade', group: 'Timing' },
  theme: { type: 'string', default: 'light', group: 'Look' },
};

export default () => (
  <Group id="root">
    <TypeWriterBox
      id="box"
      align={align}
      cps={cps}
      delay={delay}
      exit={exit}
      hold={hold}
      keys={keys}
      look={look}
      opacity={(t) => {
        const fs = size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64;
        const N = keys.length;
        const beat = 1 / clamp(cps > 0 ? cps : 14, 4, 40);
        const s0 = delay + (look === 'plain' ? 0 : 0.35);
        const typedEnd = s0 + sum(keys, (item, j) => (j === N - 1 ? num(item) : 0)) + beat;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const exitLen = exit === 'erase' ? min(1.2, N * 0.03 + 0.3) : 0.4;
        const out = hold > 0 ? typedEnd + hold : duration > 0 ? max(typedEnd + min(read, 1.5), duration - exitLen) : typedEnd + read;
        const leaving = exit !== 'none' ? t - out : -1;
        const typedNow = sum(keys, (item, j) => (num(item) <= t - s0 + 0.000001 ? 1 : 0));
        const shown = exit === 'erase' && leaving > 0 ? max(0, N - floor(leaving / 0.03)) : typedNow;
        const l = leaving > 0 && exit === 'fade' ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        const gone = exit === 'erase' && leaving > 0 ? clamp(ease('in(3)', leaving - N * 0.03 - 0.1, 0.38), 0, 1) : 0;
        return clamp(ease('out(2)', t - delay, 0.45), 0, 1) * (1 - l) * (look === 'plain' ? 1 : 1 - gone);
      }}
      size={size}
      text={text}
      theme={theme}
      y={(t) => {
        const fs = size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64;
        const N = keys.length;
        const beat = 1 / clamp(cps > 0 ? cps : 14, 4, 40);
        const s0 = delay + (look === 'plain' ? 0 : 0.35);
        const typedEnd = s0 + sum(keys, (item, j) => (j === N - 1 ? num(item) : 0)) + beat;
        const read = max(1.5, 0.6 + words(text) / 3 + (unitsOf(text) - words(text)) / 6);
        const exitLen = exit === 'erase' ? min(1.2, N * 0.03 + 0.3) : 0.4;
        const out = hold > 0 ? typedEnd + hold : duration > 0 ? max(typedEnd + min(read, 1.5), duration - exitLen) : typedEnd + read;
        const leaving = exit !== 'none' ? t - out : -1;
        const typedNow = sum(keys, (item, j) => (num(item) <= t - s0 + 0.000001 ? 1 : 0));
        const shown = exit === 'erase' && leaving > 0 ? max(0, N - floor(leaving / 0.03)) : typedNow;
        const l = leaving > 0 && exit === 'fade' ? clamp(ease('in(3)', leaving, 0.38), 0, 1) : 0;
        return ((1 - ease('out(2)', t - delay, 0.45)) * 0.3 + l * 0.2) * fs;
      }}
    />
  </Group>
);
