// <list-reveal> (examples/motion/components/list-reveal): a list that builds one point at a time. The heading rises in,
// then each item's marker pops on the fast spring and its line rises a beat later, the next item only once the eye has
// read the last (its reading time, 0.5–1.2 s, unless `pace` says otherwise). Keyframe `active` to walk through the items
// as a voice talks about each: the one spoken of keeps full strength on a tonal pill, the others step back. Sizes are at
// 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// `items.map` draws a row for each item (row-0, row-1, …); `sum(items, …)` adds up what the items before one take, which
// is when it starts. Each expression repeats the list's timeline: the heading `delay` seconds in, the first item half a
// second later; it holds to read the list again (or `hold` seconds), then leaves top first so it is gone at the
// element's end.
// prettier-ignore
export const meta = {"preview":{"duration":7.5}};
export const params = {
  items: { type: 'list', default: ['Place one element', 'Key what it exposes', 'Tweak it from feedback'], group: 'Text', translate: true },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  marker: { type: 'string', default: 'dot', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  pace: { type: 'number', default: 0, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  active: { type: 'number', default: -1, group: 'Look' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Column
    id="block"
    align="center"
    scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Text
      id="head"
      when={!empty(title)}
      text={title}
      font="flex"
      size={72}
      weight={800}
      lineHeight={1.1}
      letterSpacing={-0.02}
      align="center"
      w={1536}
      wrap
      color="{md.sys.color.on-surface}"
      split="auto"
      unitMask
      unitY={(t, u, units) => {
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
        const l = leaving > 0 ? ease('in(3)', leaving - 0.04 * items.length, 0.38) : 0;
        const r = ease('out(4)', t - delay - u * 0.05, 0.8);
        return ((1 - r) * 1.05 - l * 1.05) * 1.1 * 72;
      }}
      unitOpacity={(t, u, units) => {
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
        const l = leaving > 0 ? ease('in(3)', leaving - 0.04 * items.length, 0.38) : 0;
        return clamp(ease('out(2)', t - delay - u * 0.05, 0.45) - l, 0, 1);
      }}
    />
    <Rect id="head-gap" when={!empty(title)} w={0} h={50.4} />
    <Group id="frame" w={(t) => size('list').w} h={(t) => size('list').h}>
      {/* the pill: under the active row, between two while the keyframes move it */}
      <Rect
        id="pill"
        x={(t) => size('list').w / 2}
        y={(t) => size('list').h / 2 + sum(items, (it, j) => size('row').y * max(0, 1 - abs(clamp(active, 0, items.length - 1) - j)))}
        w={(t) => size('list').w}
        h={(t) => sum(items, (it, j) => size('row').h * max(0, 1 - abs(clamp(active, 0, items.length - 1) - j)))}
        radius={9999}
        fill="{md.sys.color.secondary-container}"
        scaleX={(t) => 0.94 + 0.06 * clamp(active + 1, 0, 1)}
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
          return (
            clamp(active + 1, 0, 1) * clamp(ease('out(2)', t - here - 0.15, 0.45), 0, 1) * (leaving > 0 ? 1 - clamp(ease('in(3)', leaving, 0.38), 0, 1) : 1)
          );
        }}
      />
      <Column id="list" x={(t) => size('list').w / 2} y={(t) => size('list').h / 2} align="left" gap={items.length > 4 ? 14 : 22}>
        {items.map((item, i) => (
          <Row
            id="row"
            gap={marker === 'dot' ? 45 : 32}
            paddingLeft={marker === 'dot' ? 37 : 24}
            paddingRight={40}
            paddingTop={14}
            paddingBottom={14}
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
          >
            <Group id="mark" w={marker === 'dot' ? 22 : 64} h={marker === 'dot' ? 22 : 64}>
              <Rect
                id="disc"
                x={marker === 'dot' ? 11 : 32}
                y={marker === 'dot' ? 11 : 32}
                w={marker === 'dot' ? 22 : 64}
                h={marker === 'dot' ? 22 : 64}
                radius={9999}
                fill="{md.sys.color.primary}"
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
                    sum(items, (it, j) =>
                      j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                    );
                  const s = t - at;
                  const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
                  const engaged = clamp(active + 1, 0, 1);
                  const on = clamp(1 - abs(active - i), 0, 1);
                  const pop = ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0);
                  return max(0, pop * (1 + 0.12 * on * engaged) * (1 - l));
                }}
              />
              <Text
                id="number"
                when={marker === 'number'}
                x={32}
                y={32}
                text="{}"
                value={i + 1}
                font="flex"
                size={32}
                weight={700}
                align="center"
                color="{md.sys.color.on-primary}"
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
                    sum(items, (it, j) =>
                      j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                    );
                  const s = t - at;
                  const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
                  const engaged = clamp(active + 1, 0, 1);
                  const on = clamp(1 - abs(active - i), 0, 1);
                  const pop = ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0);
                  return max(0, pop * (1 + 0.12 * on * engaged) * (1 - l));
                }}
              />
              <Text
                id="check"
                when={marker === 'check'}
                x={32}
                y={32}
                text="✓"
                font="flex"
                size={32}
                weight={700}
                align="center"
                color="{md.sys.color.on-primary}"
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
                    sum(items, (it, j) =>
                      j < i ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
                    );
                  const s = t - at;
                  const l = leaving > 0 ? ease('in(3)', leaving - i * 0.04, 0.38) : 0;
                  const engaged = clamp(active + 1, 0, 1);
                  const on = clamp(1 - abs(active - i), 0, 1);
                  const pop = ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0);
                  return max(0, pop * (1 + 0.12 * on * engaged) * (1 - l));
                }}
              />
            </Group>
            <Text
              id="text"
              text={item}
              font="flex"
              size={items.length > 4 ? 44 : 52}
              weight={600}
              lineHeight={1.2}
              w={marker === 'dot' ? 1315.2 : 1299.2}
              wrap
              balance
              hug
              color="{md.sys.color.on-surface}"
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
            />
          </Row>
        ))}
      </Column>
    </Group>
  </Column>
);
