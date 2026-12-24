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
    <Rect
      id="ground"
      fill={
        look === 'field'
          ? '{md.sys.color.surface-container-high}'
          : theme === 'dark'
            ? '{md.sys.color.surface-container-highest}'
            : '{md.sys.color.inverse-surface}'
      }
      h={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * (look === 'field' ? 2.3 : 2.6)}
      radius={(t) => (look === 'field' ? (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * 1.15 : 16)}
      w={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return W;
      }}
      when={look !== 'plain'}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + W / 2;
      }}
    />
    <Layer
      id="icon"
      scale={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) / 24}
      when={look === 'field'}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + padL;
      }}
      y={(t) => -(size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) / 2}
    >
      <Path
        id="lens"
        d="M17 10.5 A6.5 6.5 0 1 1 4 10.5 A6.5 6.5 0 1 1 17 10.5 M15.5 15.5 L20.5 20.5"
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={2.2}
      />
      <Draw id="draw" in={[ref('lens')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Text
      id="mark"
      color={theme === 'dark' ? '{md.sys.color.primary}' : '{md.sys.color.inverse-primary}'}
      font="mono"
      hug={true}
      lineHeight={1.2}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text="›"
      weight={500}
      when={look === 'terminal'}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + padL + markW / 2;
      }}
    />
    <Text
      id="full-plain"
      font="flex"
      letterSpacing={-0.01}
      opacity={0}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text={text}
      weight={700}
      when={look === 'plain'}
    />
    <Text
      id="text-plain"
      color={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.on-surface}' : '{md.sys.color.inverse-on-surface}') : '{md.sys.color.on-surface}'}
      font="flex"
      hug={true}
      letterSpacing={-0.01}
      lineHeight={1.2}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text={text}
      typed={(t) => {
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
        const since = shown > 0 ? t - s0 - sum(keys, (item, j) => (j === shown - 1 ? num(item) : 0)) : 1;
        return shown > 0 && !(leaving > 0) ? shown - 1 + 0.5 + 0.5 * clamp(since / 0.1, 0, 1) : shown;
      }}
      weight={700}
      when={look === 'plain'}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + padL + markW + gapW + tw / 2;
      }}
    />
    <Text
      id="full-field"
      font="flex"
      letterSpacing={-0.01}
      opacity={0}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text={text}
      weight={500}
      when={look === 'field'}
    />
    <Text
      id="text-field"
      color={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.on-surface}' : '{md.sys.color.inverse-on-surface}') : '{md.sys.color.on-surface}'}
      font="flex"
      hug={true}
      letterSpacing={-0.01}
      lineHeight={1.2}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text={text}
      typed={(t) => {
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
        const since = shown > 0 ? t - s0 - sum(keys, (item, j) => (j === shown - 1 ? num(item) : 0)) : 1;
        return shown > 0 && !(leaving > 0) ? shown - 1 + 0.5 + 0.5 * clamp(since / 0.1, 0, 1) : shown;
      }}
      weight={500}
      when={look === 'field'}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + padL + markW + gapW + tw / 2;
      }}
    />
    <Text
      id="full-terminal"
      font="mono"
      letterSpacing={0}
      opacity={0}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text={text}
      weight={500}
      when={look === 'terminal'}
    />
    <Text
      id="text-terminal"
      color={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.on-surface}' : '{md.sys.color.inverse-on-surface}') : '{md.sys.color.on-surface}'}
      font="mono"
      hug={true}
      letterSpacing={0}
      lineHeight={1.2}
      size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
      text={text}
      typed={(t) => {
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
        const since = shown > 0 ? t - s0 - sum(keys, (item, j) => (j === shown - 1 ? num(item) : 0)) : 1;
        return shown > 0 && !(leaving > 0) ? shown - 1 + 0.5 + 0.5 * clamp(since / 0.1, 0, 1) : shown;
      }}
      weight={500}
      when={look === 'terminal'}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + padL + markW + gapW + tw / 2;
      }}
    />
    <Rect
      id="caret"
      fill={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.primary}' : '{md.sys.color.inverse-primary}') : '{md.sys.color.primary}'}
      h={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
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
        const sinceKey = shown > 0 && shown <= N ? t - s0 - sum(keys, (item, j) => (j === shown - 1 ? num(item) : 0)) : t - s0;
        const typing = (t >= s0 && shown < N) || sinceKey < 0.5;
        const on = typing || floor((t - s0) / 0.53) - floor(floor((t - s0) / 0.53) / 2) * 2 === 0;
        const caretGone = exit === 'erase' && leaving > 0 && shown === 0 && leaving > N * 0.03 + 0.25;
        return (on && !caretGone && t >= delay + (look === 'plain' ? 0 : 0.175) ? 1 : 0) * (look === 'terminal' ? 0.85 : 1);
      }}
      radius={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * 0.04}
      w={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * (look === 'terminal' ? 0.55 : 0.07)}
      x={(t) => {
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
        const padL = fs * (look === 'field' ? 0.9 : look === 'terminal' ? 1.1 : 0);
        const padR = fs * (look === 'plain' ? 0 : 1.1);
        const markW = look === 'field' ? fs : look === 'terminal' ? size('mark').w : 0;
        const gapW = look === 'plain' ? 0 : fs * 0.5;
        const tw = look === 'plain' ? size('text-plain').w : look === 'field' ? size('text-field').w : size('text-terminal').w;
        const fw = look === 'plain' ? size('full-plain').w : look === 'field' ? size('full-field').w : size('full-terminal').w;
        const W = max(look === 'field' ? fs * 12 : 0, padL + markW + gapW + fw + padR);
        const left = (align === 'left' ? -768 + W / 2 : 0) - W / 2;
        return left + padL + markW + gapW + tw + fs * (look === 'terminal' ? 0.02 + 0.275 : 0.04 + 0.035);
      }}
      y={(t) => -(size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * 0.02}
    />
  </Group>
);
