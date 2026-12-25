import CursorClickPointer from './pointer.tsx';

export const params = {
  stops: { type: 'list', default: ['700 420', '1180 520 click', '1240 760 click'], group: 'Path' },
  at: { type: 'list', default: ['0.4', '1.6', '2.8'], group: 'Path' },
  move: { type: 'number', default: 0.8, min: 0.15, max: 4, group: 'Timing' },
  look: { type: 'string', default: 'arrow', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  ring: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* the ring spreads from where each click lands */}
    {stops.map((stop, i) => (
      <Layer
        id="click"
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
        x={(t) => num(stop, 0)}
        y={(t) => num(stop, 1)}
      >
        <Ellipse
          id="ring-fill"
          fill={ring}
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
          opacity={0.27}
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
        />
        <Ellipse
          id="ring"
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
        />
        <Draw id="draw" in={[ref('ring-fill'), ref('ring')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
    <CursorClickPointer
      id="pointer"
      height={height}
      look={look}
      opacity={(t) => {
        const first = sum(stops, (s, j) => (j === 0 ? num(at[j]) : 0));
        const fin = duration > 0 ? clamp((duration - t) / 0.3, 0, 1) : 1;
        const op = min(clamp((t - max(0, first - 0.5)) / 0.25, 0, 1), fin);
        return op;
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
      size={size}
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
    />
  </Group>
);
