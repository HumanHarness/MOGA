export const params = {
  items: { type: 'list', default: ['Write', 'Render', 'Share'], group: 'Text', translate: true },
  details: { type: 'list', default: ['a sentence', 'in the cloud', 'one link'], group: 'Text', translate: true },
  room: { type: 'number', default: 1, min: 0, max: 1, group: 'Text' },
  every: { type: 'number', default: 0.8, min: 0.3, group: 'Timing' },
  active: { type: 'number', default: -1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 600, min: 1, group: 'Box' },
};

export default () => {
  const sc = max(0.25, min(width / 1600, height / 600));
  const n = items.length;
  const col = width / max(1, n);
  const d = min(150 * sc, col * 0.42);
  const blockH = d + 28 * sc + 56 * sc * 1.2 + (room > 0 ? 12 * sc + 38 * sc * 1.25 * 2 : 0);
  const cy = (height - blockH) / 2 + d / 2;
  const each = max(0.3, every);
  const runAt = delay + 0.2 + n * 0.1 + 0.35;
  // how far the flow has run: -1 before the first step lights, n - 1 once the last has
  const prog =
    active >= 0 ? min(n - 1, active) : sum(items, (item, j) => clamp(ease('inOut(2)', t - runAt - j * each, j === 0 ? 0.25 : min(0.6, each * 0.7)), 0, 1)) - 1;
  return (
    <Group id="root">
      {items.map((item, i) => (
        <Group id="step">
          {/* the line on to the next step, filling as the flow runs along it */}
          <Layer id="track" opacity={clamp(ease('out(2)', t - (delay + i * 0.1) - 0.1, 0.45), 0, 1)} when={i < n - 1}>
            <Rect
              id="track-bed"
              fill="{md.sys.color.surface-container-highest}"
              h={8 * sc}
              radius={999}
              w={max(0, col - d - 36 * sc)}
              x={col * (i + 1)}
              y={cy}
            />
            <Rect
              id="track-fill"
              fill="{md.sys.color.primary}"
              h={8 * sc}
              radius={999}
              w={max(0, col - d - 36 * sc) * clamp(prog - i, 0, 1)}
              x={col * (i + 0.5) + d / 2 + 18 * sc + (max(0, col - d - 36 * sc) * clamp(prog - i, 0, 1)) / 2}
              y={cy}
            />
            <Draw id="draw" in={[ref('track-bed'), ref('track-fill')]} />
            <Output id="out" in={ref('draw')} />
          </Layer>
          {/* the node: unlit until the flow reaches it, then it springs */}
          <Layer
            id="node"
            opacity={clamp(ease('out(2)', t - (delay + i * 0.1), 0.45), 0, 1)}
            scale={
              max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - (delay + i * 0.1), 0)) *
              (prog >= i - 0.001
                ? 0.88 +
                  0.12 *
                    (active >= 0
                      ? 1
                      : max(
                          0,
                          ease('{md.sys.motion.spring.expressive.spatial.fast}', t - (runAt + i * each + (i === 0 ? 0.25 : min(0.6, each * 0.7))) + 0.12, 0),
                        ))
                : 1)
            }
            x={col * (i + 0.5)}
            y={cy}
          >
            <Ellipse id="disc" fill={(t) => (prog >= i - 0.001 ? '{md.sys.color.primary}' : '{md.sys.color.surface-container-highest}')} h={d} w={d} />
            <Text
              id="number"
              color={(t) => (prog >= i - 0.001 ? '{md.sys.color.on-primary}' : '{md.sys.color.on-surface-variant}')}
              digits={0}
              font="flex"
              lineHeight={1.27}
              size={d * 0.46}
              tabular={true}
              text="{}"
              value={i + 1}
              weight={700}
            />
            <Draw id="draw" in={[ref('disc'), ref('number')]} />
            <Output id="out" in={ref('draw')} />
          </Layer>
          <Text
            id="label"
            align="center"
            balance={true}
            color="{md.sys.color.on-surface}"
            font="flex"
            lineHeight={1.27}
            opacity={clamp(ease('out(2)', t - (delay + i * 0.1), 0.45), 0, 1) * (prog >= i - 0.001 ? 1 : 0.82)}
            size={56 * sc}
            tabular={true}
            text={item}
            w={col * 0.96}
            weight={700}
            wrap={true}
            x={col * (i + 0.5)}
            y={cy + d / 2 + 28 * sc + size('label').h / 2}
          />
        </Group>
      ))}
      {details.map((detail, i) => (
        <Text
          id="detail"
          align="center"
          balance={true}
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          lineHeight={1.25}
          opacity={clamp(ease('out(2)', t - (delay + i * 0.1) - 0.15, 0.45), 0, 1)}
          size={38 * sc}
          tabular={true}
          text={detail}
          w={col * 0.92}
          weight={400}
          wrap={true}
          x={col * (i + 0.5)}
          y={cy + d / 2 + 28 * sc + 56 * sc * 1.2 + 12 * sc + size('detail').h / 2}
        />
      ))}
    </Group>
  );
};
