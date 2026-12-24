// <type-writer> (examples/kinetic-type/components/type-writer): text typed out key by key with a caret, as plain
// type, in a search field or on a terminal line. The keystrokes keep a human rhythm (0.7–1.3 of 1/cps each, a beat
// longer after a space or a stop), the caret holds solid while typing and blinks once it rests, and it leaves by
// fading or by erasing back at a held backspace's pace. Sizes are at 1080p (96 or 72 px plain, 64 in a box, unless
// `size`).
//
// `keys` is each character's keystroke in seconds from the start of typing: the converter works it out from the text
// and `cps` with the stage's own hash, so the rhythm is the stage's; it also sets `theme`. The text is a `typed` Text, one for each look's
// font and weight (its last character half shown on its keystroke, whole three frames later); the caret follows its
// width, and the box is as wide as the whole text (an unseen copy, `full-…`) from the start, as the stage's is.
// prettier-ignore
export const meta = {"preview":{"duration":4.2}};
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
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="block" scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)} opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)} blur={(t) => (1 - clamp(focus, 0, 1)) * 10}>
    <Group
      id="box"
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
    >
      <Rect
        id="ground"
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
        h={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * (look === 'field' ? 2.3 : 2.6)}
        radius={(t) => (look === 'field' ? (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * 1.15 : 16)}
        fill={
          look === 'field'
            ? '{md.sys.color.surface-container-high}'
            : theme === 'dark'
              ? '{md.sys.color.surface-container-highest}'
              : '{md.sys.color.inverse-surface}'
        }
      />
      <Group
        id="icon"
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
        scale={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) / 24}
      >
        <Path
          id="lens"
          d="M17 10.5 A6.5 6.5 0 1 1 4 10.5 A6.5 6.5 0 1 1 17 10.5 M15.5 15.5 L20.5 20.5"
          stroke="{md.sys.color.on-surface-variant}"
          strokeWidth={2.2}
        />
      </Group>
      <Text
        id="mark"
        when={look === 'terminal'}
        text="›"
        font="mono"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={500}
        lineHeight={1.2}
        hug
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
        color={theme === 'dark' ? '{md.sys.color.primary}' : '{md.sys.color.inverse-primary}'}
      />
      <Text
        id="full-plain"
        when={look === 'plain'}
        text={text}
        font="flex"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={700}
        letterSpacing={-0.01}
        opacity={0}
      />
      <Text
        id="text-plain"
        when={look === 'plain'}
        text={text}
        font="flex"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={700}
        lineHeight={1.2}
        letterSpacing={-0.01}
        hug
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
        color={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.on-surface}' : '{md.sys.color.inverse-on-surface}') : '{md.sys.color.on-surface}'}
      />
      <Text
        id="full-field"
        when={look === 'field'}
        text={text}
        font="flex"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={500}
        letterSpacing={-0.01}
        opacity={0}
      />
      <Text
        id="text-field"
        when={look === 'field'}
        text={text}
        font="flex"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={500}
        lineHeight={1.2}
        letterSpacing={-0.01}
        hug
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
        color={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.on-surface}' : '{md.sys.color.inverse-on-surface}') : '{md.sys.color.on-surface}'}
      />
      <Text
        id="full-terminal"
        when={look === 'terminal'}
        text={text}
        font="mono"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={500}
        letterSpacing={0}
        opacity={0}
      />
      <Text
        id="text-terminal"
        when={look === 'terminal'}
        text={text}
        font="mono"
        size={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        weight={500}
        lineHeight={1.2}
        letterSpacing={0}
        hug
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
        color={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.on-surface}' : '{md.sys.color.inverse-on-surface}') : '{md.sys.color.on-surface}'}
      />
      <Rect
        id="caret"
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
        w={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * (look === 'terminal' ? 0.55 : 0.07)}
        h={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64)}
        radius={(t) => (size > 0 ? size : look === 'plain' ? (len(text) * (cjk(text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64) * 0.04}
        fill={look === 'terminal' ? (theme === 'dark' ? '{md.sys.color.primary}' : '{md.sys.color.inverse-primary}') : '{md.sys.color.primary}'}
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
      />
    </Group>
  </Group>
);
