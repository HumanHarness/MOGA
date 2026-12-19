// <cursor-click> (examples/product-ui/components/cursor-click): a pointer that glides from stop to stop on a soft
// arc and clicks where it is told: it dips as it presses and a ring spreads from the tip. `look: touch` swaps the arrow
// for a fingertip. It is laid over its `width` × `height` box (the stage's element box), its stops in that box's
// pixels from its top left corner.
//
// Each stop is a string, "960 540" or "960 540 click"; `at` is when the pointer gets there, one for each stop, which
// the converter works out where the stage leaves them out (`listed` in engine/convert.ts). The tip is where the stop
// whose segment holds the time puts it (`sum` over the stops, each adding only its own while it is on). The press dips
// on the stage's felt spring (bounce 0.25, half a second); a click's press only shows while it settles, so two clicks
// closer than about half a second add their dips. Its shadows are black at the opacity that darkens in linear light as
// the stage's sRGB blend does, and the ring's fill its colour at 0.27 (the stage mixes 18 % in sRGB).
// prettier-ignore
export const meta = {"preview":{"duration":3.6}};
export const params = {
  stops: { type: 'list', default: ['700 420', '1180 520 click', '1240 760 click'], group: 'Path' },
  at: { type: 'list', default: ['0.4', '1.6', '2.8'], group: 'Path' },
  move: { type: 'number', default: 0.8, min: 0.15, max: 4, group: 'Timing' },
  look: { type: 'string', default: 'arrow', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  ring: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  width: { type: 'number', default: 1920, min: 1, group: 'Box' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="box" x={(t) => -width / 2} y={(t) => -height / 2}>
    {/* the ring spreads from where each click lands */}
    {stops.map((stop, i) => (
      <Group
        id="click"
        x={(t) => num(stop, 0)}
        y={(t) => num(stop, 1)}
        opacity={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
          const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
          const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
          const since = t - num(at[i]);
          const k = clamp(ease('outQuart', since, 0.55), 0, 1);
          const r = (4 + 30 * k) * sc;
          return has(stop, 'click') && since >= 0 ? (1 - clamp(since / 0.55, 0, 1)) * op : 0;
        }}
      >
        <Ellipse
          id="ring-fill"
          w={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
            const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
            const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
            const since = t - num(at[i]);
            const k = clamp(ease('outQuart', since, 0.55), 0, 1);
            const r = (4 + 30 * k) * sc;
            return 2 * r;
          }}
          h={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
            const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
            const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
            const since = t - num(at[i]);
            const k = clamp(ease('outQuart', since, 0.55), 0, 1);
            const r = (4 + 30 * k) * sc;
            return 2 * r;
          }}
          fill={ring}
          opacity={0.27}
        />
        <Ellipse
          id="ring"
          w={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
            const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
            const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
            const since = t - num(at[i]);
            const k = clamp(ease('outQuart', since, 0.55), 0, 1);
            const r = (4 + 30 * k) * sc;
            return max(0, 2 * r - 2.5 * sc);
          }}
          h={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
            const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
            const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
            const since = t - num(at[i]);
            const k = clamp(ease('outQuart', since, 0.55), 0, 1);
            const r = (4 + 30 * k) * sc;
            return max(0, 2 * r - 2.5 * sc);
          }}
          stroke={ring}
          strokeWidth={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 2.5 * sc;
          }}
        />
      </Group>
    ))}
    <Group
      id="pointer"
      x={(t) => {
        const mv = clamp(move, 0.15, 4);
        const x = sum(
          stops,
          (s, j) =>
            ((j === 0 || t >= num(at[j])) && (j >= stops.length - 1 || t < num(at[j + 1])) ? 1 : 0) *
            (num(s, 0) +
              (j >= stops.length - 1
                ? 0
                : (num(stops[j + 1], 0) - num(s, 0)) *
                    (j >= stops.length - 1
                      ? 0
                      : ease(
                          'inOutCubic',
                          clamp(
                            (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                              max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                            0,
                            1,
                          ),
                          1,
                        )) -
                  (num(stops[j + 1], 1) - num(s, 1)) *
                    sin(
                      PI *
                        (j >= stops.length - 1
                          ? 0
                          : ease(
                              'inOutCubic',
                              clamp(
                                (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                                  max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                                0,
                                1,
                              ),
                              1,
                            )),
                    ) *
                    0.1)),
        );
        const y = sum(
          stops,
          (s, j) =>
            ((j === 0 || t >= num(at[j])) && (j >= stops.length - 1 || t < num(at[j + 1])) ? 1 : 0) *
            (num(s, 1) +
              (j >= stops.length - 1
                ? 0
                : (num(stops[j + 1], 1) - num(s, 1)) *
                    (j >= stops.length - 1
                      ? 0
                      : ease(
                          'inOutCubic',
                          clamp(
                            (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                              max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                            0,
                            1,
                          ),
                          1,
                        )) +
                  (num(stops[j + 1], 0) - num(s, 0)) *
                    sin(
                      PI *
                        (j >= stops.length - 1
                          ? 0
                          : ease(
                              'inOutCubic',
                              clamp(
                                (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                                  max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                                0,
                                1,
                              ),
                              1,
                            )),
                    ) *
                    0.1)),
        );
        return x;
      }}
      y={(t) => {
        const mv = clamp(move, 0.15, 4);
        const x = sum(
          stops,
          (s, j) =>
            ((j === 0 || t >= num(at[j])) && (j >= stops.length - 1 || t < num(at[j + 1])) ? 1 : 0) *
            (num(s, 0) +
              (j >= stops.length - 1
                ? 0
                : (num(stops[j + 1], 0) - num(s, 0)) *
                    (j >= stops.length - 1
                      ? 0
                      : ease(
                          'inOutCubic',
                          clamp(
                            (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                              max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                            0,
                            1,
                          ),
                          1,
                        )) -
                  (num(stops[j + 1], 1) - num(s, 1)) *
                    sin(
                      PI *
                        (j >= stops.length - 1
                          ? 0
                          : ease(
                              'inOutCubic',
                              clamp(
                                (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                                  max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                                0,
                                1,
                              ),
                              1,
                            )),
                    ) *
                    0.1)),
        );
        const y = sum(
          stops,
          (s, j) =>
            ((j === 0 || t >= num(at[j])) && (j >= stops.length - 1 || t < num(at[j + 1])) ? 1 : 0) *
            (num(s, 1) +
              (j >= stops.length - 1
                ? 0
                : (num(stops[j + 1], 1) - num(s, 1)) *
                    (j >= stops.length - 1
                      ? 0
                      : ease(
                          'inOutCubic',
                          clamp(
                            (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                              max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                            0,
                            1,
                          ),
                          1,
                        )) +
                  (num(stops[j + 1], 0) - num(s, 0)) *
                    sin(
                      PI *
                        (j >= stops.length - 1
                          ? 0
                          : ease(
                              'inOutCubic',
                              clamp(
                                (t - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)) /
                                  max(0.05, num(at[j + 1]) - max(num(at[j]) + (has(s, 'click') ? 0.3 : 0), num(at[j + 1]) - mv)),
                                0,
                                1,
                              ),
                              1,
                            )),
                    ) *
                    0.1)),
        );
        return y;
      }}
      scale={(t) => {
        return (
          1 -
          0.16 *
            clamp(
              sum(stops, (s, j) =>
                has(s, 'click') && t >= num(at[j])
                  ? t - num(at[j]) < 0.09
                    ? (t - num(at[j])) / 0.09
                    : 1 -
                      (t - num(at[j]) - 0.09 <= 0
                        ? 0
                        : 1 -
                          pow(2.718281828, -9.42478 * (t - num(at[j]) - 0.09)) *
                            (cos(8.31187 * (t - num(at[j]) - 0.09)) + 1.13389 * sin(8.31187 * (t - num(at[j]) - 0.09))))
                  : 0,
              ),
              -0.4,
              1,
            )
        );
      }}
      opacity={(t) => {
        const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
        const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
        const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
        return op;
      }}
    >
      <Group
        id="arrow"
        when={look !== 'touch'}
        scale={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return (34 * sc) / 24;
        }}
      >
        <Path
          id="arrow-shadow"
          y={(t) => 2 / ((34 * clamp(size, 0.4, 4) * max(0.6, height / 1080)) / 24)}
          d="M0 0.04 L0 17.24 L4.5 12.94 L7.5 19.64 L10.6 18.34 L7.7 11.74 L13.9 11.74 Z"
          fill="rgba(0, 0, 0, 0.612)"
          blur={(t) => 1.5 / ((34 * clamp(size, 0.4, 4) * max(0.6, height / 1080)) / 24)}
        />
        <Path id="arrow-shape" d="M0 0.04 L0 17.24 L4.5 12.94 L7.5 19.64 L10.6 18.34 L7.7 11.74 L13.9 11.74 Z" fill="#111" stroke="#fff" strokeWidth={1.5} />
      </Group>
      <Group id="touch" when={look === 'touch'}>
        <Ellipse
          id="touch-shadow"
          y={2}
          w={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 46 * sc;
          }}
          h={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 46 * sc;
          }}
          fill="rgba(0, 0, 0, 0.544)"
          blur={5}
        />
        <Ellipse
          id="touch-dot"
          w={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 46 * sc - 2;
          }}
          h={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 46 * sc - 2;
          }}
          fill="rgba(255, 255, 255, 0.55)"
          stroke="rgba(255, 255, 255, 0.9)"
          strokeWidth={2}
        />
      </Group>
    </Group>
  </Group>
);
