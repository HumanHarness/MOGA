// <chapter-card> (examples/callouts/components/chapter-card): a section break. The chapter number hits hard and huge in
// the primary colour, a rule draws out from it, and the kicker and title rise out of their masks beside it (or under
// it, centred); it holds with a slow push and leaves to the left. Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box
// centred where it is placed.
//
// The stage uppercases the kicker with CSS; here the converter passes it uppercased (`valued` in engine/convert.ts).
// Each expression repeats the card's timeline: the number hits `delay` seconds in, the rule draws 0.25 s later, the
// kicker and title rise 0.4 and 0.5 s in; it holds 1.5 s at least (or `hold` seconds) and leaves so it is gone at
// the element's end. The layout comes from the type sizes and the words as the stage measures them (on a canvas:
// without letter spacing or tabular figures, `measures`).
// prettier-ignore
export const meta = {"preview":{"duration":3.5}};
export const params = {
  number: { type: 'string', default: '02', group: 'Text', translate: true },
  title: { type: 'string', default: 'Render in the cloud', group: 'Text', translate: true },
  kicker: { type: 'string', default: 'CHAPTER', group: 'Text', translate: true },
  align: { type: 'string', default: 'left', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group
    id="stage"
    y={54}
    scale={(t) => {
      const landed = delay + 1.3;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
      const f = clamp(focus, 0, 1);
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * f);
    }}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    {/* the number, kicker and title measured as the stage measures them (on a canvas: no letter spacing, not tabular) */}
    <Group id="measures" opacity={0}>
      <Text id="digits-m" text={number} font="flex" size={340} weight={800} lineHeight={0.8} />
      <Text id="kicker-m" text={kicker} font="flex" size={34} weight={600} lineHeight={1.2} />
      <Text id="title-m" text={title} font="flex" size={min(104, (960 / max(6, len(title))) * 1.9)} weight={700} lineHeight={1.05} />
    </Group>
    {/* the number, scaled down when it would take more than 40 % of the width */}
    <Group
      id="number"
      x={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return (align === 'center' ? -numW / 2 : -768) - l * 120;
      }}
      y={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return (align === 'center' ? -total / 2 - numPx * 0.04 : -numPx * 0.4) - 54;
      }}
      scale={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return fit;
      }}
      opacity={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        return clamp((t - delay) / 0.06, 0, 1) * (1 - l);
      }}
    >
      <Row
        id="hit"
        x={(t) => size('digits').w / 2}
        y={136}
        originX={0.3}
        originY={0.6}
        scale={(t) => {
          const hit = clamp(ease('outExpo', t - delay, 0.35), 0, 1);
          const give = t - delay > 0.21 ? 1 - 0.05 * (1 - clamp(ease('out(3)', t - delay - 0.21, 0.6), 0, 1)) : 1;
          return (2.6 - 1.6 * hit) * give;
        }}
        blur={(t) => {
          const hit = clamp(ease('outExpo', t - delay, 0.35), 0, 1);
          const give = t - delay > 0.21 ? 1 - 0.05 * (1 - clamp(ease('out(3)', t - delay - 0.21, 0.6), 0, 1)) : 1;
          const fit = min(1, 768 / max(1, size('digits-m').w));
          return ((1 - hit) * 18) / fit;
        }}
      >
        <Text id="digits" text={number} font="flex" tabular size={340} weight={800} lineHeight={0.8} letterSpacing={-0.04} color="{md.sys.color.primary}" />
      </Row>
    </Group>
    {/* the rule draws out from the number (from its middle when centred) */}
    <Rect
      id="rule"
      x={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        const r = clamp(ease('inOut(2)', t - delay - 0.25, 0.7), 0, 1) * (1 - l);
        return align === 'center' ? 0 : tx + (min(textW, textBox) * r) / 2;
      }}
      y={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return groupTop + kickH + 3 - 54;
      }}
      w={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return min(textW, textBox);
      }}
      h={6}
      radius={9999}
      fill="{md.sys.color.primary}"
      scaleX={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        const r = clamp(ease('inOut(2)', t - delay - 0.25, 0.7), 0, 1) * (1 - l);
        return r;
      }}
    />
    <Group
      id="kicker-mask"
      when={!empty(kicker)}
      clip
      x={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return tx;
      }}
      y={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return groupTop - 54;
      }}
      w={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return max(textBox, size('kicker').w);
      }}
      h={40.8}
    >
      <Text
        id="kicker"
        text={kicker}
        font="flex"
        tabular
        size={34}
        weight={600}
        lineHeight={1.2}
        letterSpacing={0.14}
        color="{md.sys.color.on-surface-variant}"
        x={(t) => {
          const fit = min(1, 768 / max(1, size('digits-m').w));
          const numPx = 340 * fit;
          const numW = size('digits-m').w * fit;
          const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
          const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
          const kickH = empty(kicker) ? 0 : 54.8;
          const inkTop = empty(kicker) ? 0 : 8.5;
          const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
          const total = numPx * 0.72 + 44 + inkH;
          const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
          const tx0 = -768 + numW + 56;
          const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
          const tx = align === 'center' ? -textBox / 2 : tx0;
          return align === 'center' ? textBox / 2 : size('kicker').w / 2;
        }}
        y={(t) => {
          const landed = delay + 1.3;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
          const k = clamp(ease('out(4)', t - delay - 0.4, 0.8), 0, 1);
          return 20.4 + ((1 - k) * 1.1 - l * 1.1) * 40.8;
        }}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1)}
      />
    </Group>
    <Group
      id="title-mask"
      clip
      x={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return tx;
      }}
      y={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return groupTop + kickH + 32 - 54;
      }}
      w={(t) => {
        const fit = min(1, 768 / max(1, size('digits-m').w));
        const numPx = 340 * fit;
        const numW = size('digits-m').w * fit;
        const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
        const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
        const kickH = empty(kicker) ? 0 : 54.8;
        const inkTop = empty(kicker) ? 0 : 8.5;
        const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
        const total = numPx * 0.72 + 44 + inkH;
        const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
        const tx0 = -768 + numW + 56;
        const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
        const tx = align === 'center' ? -textBox / 2 : tx0;
        return max(textBox, size('title').w);
      }}
      h={min(104, (960 / max(6, len(title))) * 1.9) * 1.05}
    >
      <Text
        id="title"
        text={title}
        font="flex"
        tabular
        size={min(104, (960 / max(6, len(title))) * 1.9)}
        weight={700}
        lineHeight={1.05}
        letterSpacing={-0.02}
        color="{md.sys.color.on-surface}"
        x={(t) => {
          const fit = min(1, 768 / max(1, size('digits-m').w));
          const numPx = 340 * fit;
          const numW = size('digits-m').w * fit;
          const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
          const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
          const kickH = empty(kicker) ? 0 : 54.8;
          const inkTop = empty(kicker) ? 0 : 8.5;
          const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
          const total = numPx * 0.72 + 44 + inkH;
          const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
          const tx0 = -768 + numW + 56;
          const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
          const tx = align === 'center' ? -textBox / 2 : tx0;
          return align === 'center' ? textBox / 2 : size('title').w / 2;
        }}
        y={(t) => {
          const landed = delay + 1.3;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
          const fit = min(1, 768 / max(1, size('digits-m').w));
          const numPx = 340 * fit;
          const numW = size('digits-m').w * fit;
          const titlePx = min(104, (960 / max(6, len(title))) * 1.9);
          const textW = min(921.6, max(size('title-m').w, size('kicker-m').w));
          const kickH = empty(kicker) ? 0 : 54.8;
          const inkTop = empty(kicker) ? 0 : 8.5;
          const inkH = kickH + 32 + titlePx * 1.05 - titlePx * 0.22 - inkTop;
          const total = numPx * 0.72 + 44 + inkH;
          const groupTop = align === 'center' ? -total / 2 + numPx * 0.72 + 44 - inkTop : -inkH / 2 - inkTop;
          const tx0 = -768 + numW + 56;
          const textBox = align === 'center' ? min(1536, max(textW, numW)) : min(768 - tx0, max(textW, 576));
          const tx = align === 'center' ? -textBox / 2 : tx0;
          const k = clamp(ease('out(4)', t - delay - 0.5, 0.9), 0, 1);
          return titlePx * 1.05 * (0.5 + (1 - k) * 1.1 - l * 1.1);
        }}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.5, 0.45), 0, 1)}
      />
    </Group>
  </Group>
);
