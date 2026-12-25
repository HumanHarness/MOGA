export const params = {
  number: { type: 'string', default: '02', group: 'Text', translate: true },
  title: { type: 'string', default: 'Render in the cloud', group: 'Text', translate: true },
  kicker: { type: 'string', default: 'CHAPTER', group: 'Text', translate: true },
  align: { type: 'string', default: 'left', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    {/* the number, kicker and title measured as the stage measures them (on a canvas: no letter spacing, not tabular) */}
    <Layer id="measures" opacity={0}>
      <Text id="digits-m" font="flex" lineHeight={0.8} size={340} text={number} weight={800} />
      <Text id="kicker-m" font="flex" lineHeight={1.2} size={34} text={kicker} weight={600} />
      <Text id="title-m" font="flex" lineHeight={1.05} size={min(104, (960 / max(6, len(title))) * 1.9)} text={title} weight={700} />
      <Draw id="draw" in={[ref('digits-m'), ref('kicker-m'), ref('title-m')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    {/* the number, scaled down when it would take more than 40 % of the width */}
    <Layer
      id="number"
      opacity={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        return clamp((t - delay) / 0.06, 0, 1) * (1 - l);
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
    >
      <Row
        id="hit"
        blur={(t) => {
          const hit = clamp(ease('outExpo', t - delay, 0.35), 0, 1);
          const give = t - delay > 0.21 ? 1 - 0.05 * (1 - clamp(ease('out(3)', t - delay - 0.21, 0.6), 0, 1)) : 1;
          const fit = min(1, 768 / max(1, size('digits-m').w));
          return ((1 - hit) * 18) / fit;
        }}
        originX={0.3}
        originY={0.6}
        scale={(t) => {
          const hit = clamp(ease('outExpo', t - delay, 0.35), 0, 1);
          const give = t - delay > 0.21 ? 1 - 0.05 * (1 - clamp(ease('out(3)', t - delay - 0.21, 0.6), 0, 1)) : 1;
          return (2.6 - 1.6 * hit) * give;
        }}
        x={(t) => size('digits').w / 2}
        y={136}
      >
        <Text
          id="digits"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.04}
          lineHeight={0.8}
          size={340}
          tabular={true}
          text={number}
          weight={800}
        />
      </Row>
      <Draw id="draw" in={[ref('hit')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    {/* the rule draws out from the number (from its middle when centred) */}
    <Rect
      id="rule"
      fill="{md.sys.color.primary}"
      h={6}
      radius={9999}
      scaleX={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        const r = clamp(ease('inOut(2)', t - delay - 0.25, 0.7), 0, 1) * (1 - l);
        return r;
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
    />
    <Layer
      id="kicker-mask"
      clip={true}
      h={40.8}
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
      when={!empty(kicker)}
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
    >
      <Text
        id="kicker"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        letterSpacing={0.14}
        lineHeight={1.2}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1)}
        size={34}
        tabular={true}
        text={kicker}
        weight={600}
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
      />
      <Draw id="draw" in={[ref('kicker')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer
      id="title-mask"
      clip={true}
      h={min(104, (960 / max(6, len(title))) * 1.9) * 1.05}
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
    >
      <Text
        id="title"
        color="{md.sys.color.on-surface}"
        font="flex"
        letterSpacing={-0.02}
        lineHeight={1.05}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.5, 0.45), 0, 1)}
        size={min(104, (960 / max(6, len(title))) * 1.9)}
        tabular={true}
        text={title}
        weight={700}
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
      />
      <Draw id="draw" in={[ref('title')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
