// <word-swap> (examples/kinetic-type/components/word-swap): one line whose key word swaps: "Make it [faster → clearer
// → yours]". The lead rises in word by word, the first word with it, then every `every` seconds the word in the slot
// leaves through the top as the next rises in on a spring, the slot easing to its width (or a keyed `index` picks the
// word: its whole part the word, its fraction the swap under way). `look` pill sets the word in a primary-container
// pill. Sizes are at 1080p (112 px unless `size`; the converter gives the stage's size for the line's length).
//
// The slot is a box in a Row, its words shown through a mask (rounded for the pill),
// between the lead and the trail; its width is read from an unseen copy of each word
// (`sizer`), and the space beside it from an unseen "M M" less "MM".
// prettier-ignore
export const meta = {"preview":{"duration":6}};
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
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="block" scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)} opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)} blur={(t) => (1 - clamp(focus, 0, 1)) * 10}>
    <Text id="space" text="M M" font="flex" size={size > 0 ? size : 112} weight={800} letterSpacing={-0.02} opacity={0} />
    <Text id="nospace" text="MM" font="flex" size={size > 0 ? size : 112} weight={800} letterSpacing={-0.02} opacity={0} />
    {words.map((item, i) => (
      <Text id="sizer" text={item} font="flex" size={size > 0 ? size : 112} weight={800} letterSpacing={-0.02} opacity={0} />
    ))}
    <Row id="line" align="start">
      <Text
        id="lead"
        when={!empty(lead)}
        text={lead}
        font="flex"
        size={size > 0 ? size : 112}
        weight={800}
        lineHeight={1.1}
        letterSpacing={-0.02}
        hug
        color="{md.sys.color.on-surface}"
        split="auto"
        unitMask
        unitY={(t, u, units) => {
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
          const at = delay + u * each;
          const lv = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
          return ((1 - ease('out(4)', t - at, 0.8)) * 1.05 - lv * 1.05) * 1.1 * fs;
        }}
        unitOpacity={(t, u, units) => {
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
          const at = delay + u * each;
          const lv = leaving > 0 ? clamp(ease('in(3)', leaving - u * each * 0.25, 0.38), 0, 1) : 0;
          return clamp(ease('out(2)', t - at, 0.45) - lv, 0, 1);
        }}
      />
      <Rect
        id="gap-a"
        when={!empty(lead)}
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
          const sp = size('space').w - size('nospace').w;
          return sp + (look === 'pill' ? fs * 0.3 : 0);
        }}
        h={0}
      />
      <Group
        id="slot"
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
          return sw;
        }}
        h={(t) => (size > 0 ? size : 112) * 1.1}
      >
        <Rect
          id="pill"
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
          h={(t) => (size > 0 ? size : 112) * 1.06}
          radius={(t) => (size > 0 ? size : 112) * 0.53}
          fill="{md.sys.color.primary-container}"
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
        />
        <Group
          id="window"
          x={(t) => -(size > 0 ? size : 112) * (look === 'pill' ? 0.28 : 0)}
          y={(t) => -(size > 0 ? size : 112) * (look === 'pill' ? 0.04 : 0.06)}
          mask="alpha"
        >
          <Rect
            id="window-shape"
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
              return (sw + (look === 'pill' ? fs * 0.56 : 0)) / 2;
            }}
            y={(t) => (size > 0 ? size : 112) * (look === 'pill' ? 0.53 : 0.55)}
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
              return sw + (look === 'pill' ? fs * 0.56 : 0);
            }}
            h={(t) => (size > 0 ? size : 112) * (look === 'pill' ? 1.06 : 1.1)}
            radius={(t) => (look === 'pill' ? (size > 0 ? size : 112) * 0.53 : 0)}
            fill="#000000"
          />
          {words.map((item, i) => (
            <Text
              id="word"
              text={item}
              font="flex"
              size={size > 0 ? size : 112}
              weight={800}
              lineHeight={1.1}
              letterSpacing={-0.02}
              w={2000}
              align="left"
              x={(t) => 1000 + (size > 0 ? size : 112) * (look === 'pill' ? 0.28 : 0)}
              color={look === 'pill' ? '{md.sys.color.on-primary-container}' : '{md.sys.color.primary}'}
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
            />
          ))}
        </Group>
      </Group>
      <Rect
        id="gap-b"
        when={!empty(trail) || look === 'pill'}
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
          const sp = size('space').w - size('nospace').w;
          return (empty(trail) ? 0 : sp) + (look === 'pill' ? fs * 0.3 : 0);
        }}
        h={0}
      />
      <Text
        id="trail"
        when={!empty(trail)}
        text={trail}
        font="flex"
        size={size > 0 ? size : 112}
        weight={800}
        lineHeight={1.1}
        letterSpacing={-0.02}
        hug
        color="{md.sys.color.on-surface}"
        split="auto"
        unitMask
        unitY={(t, u, units) => {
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
          const at = slotIn + (u + 1) * each;
          const lv = leaving > 0 ? clamp(ease('in(3)', leaving - (leadN + u) * each * 0.25, 0.38), 0, 1) : 0;
          return ((1 - ease('out(4)', t - at, 0.8)) * 1.05 - lv * 1.05) * 1.1 * fs;
        }}
        unitOpacity={(t, u, units) => {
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
          const at = slotIn + (u + 1) * each;
          const lv = leaving > 0 ? clamp(ease('in(3)', leaving - (leadN + u) * each * 0.25, 0.38), 0, 1) : 0;
          return clamp(ease('out(2)', t - at, 0.45) - lv, 0, 1);
        }}
      />
    </Row>
  </Group>
);
