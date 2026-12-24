export const params = {
  items: { type: 'list', default: ['Place one element', 'Key what it exposes', 'Tweak it from feedback'], group: 'Text', translate: true },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  marker: { type: 'string', default: 'dot', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  pace: { type: 'number', default: 0, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  active: { type: 'number', default: -1, group: 'Look' },
};

export default () => (
  <Group id="root">
    {/* the pill: under the active row, between two while the keyframes move it */}
    <Rect
      id="pill"
      fill="{md.sys.color.secondary-container}"
      h={(t) => sum(items, (it, j) => size('row').h * max(0, 1 - abs(clamp(active, 0, items.length - 1) - j)))}
      opacity={(t) => {
        const base = delay + (empty(title) ? 0 : 0.5);
        const landed =
          base +
          sum(items, (it, j) =>
            j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
          ) +
          0.8;
        const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const here =
          base +
          sum(items, (it, j) =>
            j < clamp(floor(active + 0.5), 0, items.length - 1)
              ? pace > 0
                ? pace
                : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)
              : 0,
          );
        return clamp(active + 1, 0, 1) * clamp(ease('out(2)', t - here - 0.15, 0.45), 0, 1) * (leaving > 0 ? 1 - clamp(ease('in(3)', leaving, 0.38), 0, 1) : 1);
      }}
      radius={9999}
      scaleX={(t) => 0.94 + 0.06 * clamp(active + 1, 0, 1)}
      w={(t) => size('list').w}
      x={(t) => size('list').w / 2}
      y={(t) => size('list').h / 2 + sum(items, (it, j) => size('row').y * max(0, 1 - abs(clamp(active, 0, items.length - 1) - j)))}
    />
    <Column id="list" align="left" gap={items.length > 4 ? 14 : 22} x={(t) => size('list').w / 2} y={(t) => size('list').h / 2}>
      {items.map((item, i) => (
        <Row
          id="row"
          gap={marker === 'dot' ? 45 : 32}
          opacity={(t) => {
            const base = delay + (empty(title) ? 0 : 0.5);
            const landed =
              base +
              sum(items, (it, j) =>
                j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
              ) +
              0.8;
            const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
            const leaving = exit > 0 ? t - out : -1;
            const at =
              base +
              sum(items, (it, j) => (j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0));
            const s = t - at;
            const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
            const engaged = clamp(active + 1, 0, 1);
            const on = clamp(1 - abs(active - i), 0, 1);
            return clamp(ease('out(2)', s - 0.07, 0.45), 0, 1) * (1 - clamp(active + 1, 0, 1) * (1 - on) * 0.55) * (1 - l);
          }}
          paddingBottom={14}
          paddingLeft={marker === 'dot' ? 37 : 24}
          paddingRight={40}
          paddingTop={14}
        >
          <Layer id="mark" h={marker === 'dot' ? 22 : 64} w={marker === 'dot' ? 22 : 64}>
            <Rect
              id="disc"
              fill="{md.sys.color.primary}"
              h={marker === 'dot' ? 22 : 64}
              radius={9999}
              scale={(t) => {
                const base = delay + (empty(title) ? 0 : 0.5);
                const landed =
                  base +
                  sum(items, (it, j) =>
                    j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                  ) +
                  0.8;
                const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
                const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
                const leaving = exit > 0 ? t - out : -1;
                const at =
                  base +
                  sum(items, (it, j) => (j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0));
                const s = t - at;
                const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
                const engaged = clamp(active + 1, 0, 1);
                const on = clamp(1 - abs(active - i), 0, 1);
                const pop = ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0);
                return max(0, pop * (1 + 0.12 * on * engaged) * (1 - l));
              }}
              w={marker === 'dot' ? 22 : 64}
              x={marker === 'dot' ? 11 : 32}
              y={marker === 'dot' ? 11 : 32}
            />
            <Text
              id="number"
              align="center"
              color="{md.sys.color.on-primary}"
              font="flex"
              scale={(t) => {
                const base = delay + (empty(title) ? 0 : 0.5);
                const landed =
                  base +
                  sum(items, (it, j) =>
                    j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                  ) +
                  0.8;
                const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
                const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
                const leaving = exit > 0 ? t - out : -1;
                const at =
                  base +
                  sum(items, (it, j) => (j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0));
                const s = t - at;
                const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
                const engaged = clamp(active + 1, 0, 1);
                const on = clamp(1 - abs(active - i), 0, 1);
                const pop = ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0);
                return max(0, pop * (1 + 0.12 * on * engaged) * (1 - l));
              }}
              size={32}
              text="{}"
              value={i + 1}
              weight={700}
              when={marker === 'number'}
              x={32}
              y={32}
            />
            <Text
              id="check"
              align="center"
              color="{md.sys.color.on-primary}"
              font="flex"
              scale={(t) => {
                const base = delay + (empty(title) ? 0 : 0.5);
                const landed =
                  base +
                  sum(items, (it, j) =>
                    j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                  ) +
                  0.8;
                const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
                const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
                const leaving = exit > 0 ? t - out : -1;
                const at =
                  base +
                  sum(items, (it, j) => (j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0));
                const s = t - at;
                const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
                const engaged = clamp(active + 1, 0, 1);
                const on = clamp(1 - abs(active - i), 0, 1);
                const pop = ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0);
                return max(0, pop * (1 + 0.12 * on * engaged) * (1 - l));
              }}
              size={32}
              text="✓"
              weight={700}
              when={marker === 'check'}
              x={32}
              y={32}
            />
            <Draw id="draw" in={[ref('disc'), ref('number'), ref('check')]} />
            <Output id="out" in={ref('draw')} />
          </Layer>
          <Text
            id="text"
            balance={true}
            blur={(t) => {
              const base = delay + (empty(title) ? 0 : 0.5);
              const landed =
                base +
                sum(items, (it, j) =>
                  j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                ) +
                0.8;
              const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
              const leaving = exit > 0 ? t - out : -1;
              const at =
                base +
                sum(items, (it, j) => (j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0));
              const s = t - at;
              const r = ease('out(3)', s - 0.07, 0.6);
              return r < 0.98 ? (1 - r) * 6 : 0;
            }}
            color="{md.sys.color.on-surface}"
            font="flex"
            hug={true}
            lineHeight={1.2}
            size={items.length > 4 ? 44 : 52}
            text={item}
            w={marker === 'dot' ? 1315.2 : 1299.2}
            weight={600}
            wrap={true}
            y={(t) => {
              const base = delay + (empty(title) ? 0 : 0.5);
              const landed =
                base +
                sum(items, (it, j) =>
                  j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                ) +
                0.8;
              const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
              const leaving = exit > 0 ? t - out : -1;
              const at =
                base +
                sum(items, (it, j) => (j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0));
              const s = t - at;
              const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
              const r = ease('out(3)', s - 0.07, 0.6);
              return ((1 - r) * 0.45 - l * 0.3) * (items.length > 4 ? 44 : 52);
            }}
          />
        </Row>
      ))}
    </Column>
  </Group>
);
