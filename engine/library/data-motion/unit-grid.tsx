// <unit-grid> (examples/data-motion/components/unit-grid): a share as cells of a grid, 73 of 100 filled. The empty grid
// ripples in from its top-left corner along its diagonals, then the filled cells pop their ink in reading order while
// the number beside it (or under it, in a tall box) counts with them; its label under the number. Keyframe `focus` to
// push it back. It fills a `width` × `height` box centred where it is placed (the stage's element box), its type
// scaled with the box (designed at 1600 × 900).
//
// The stage calls the share `value` and the start `start`: here they are `amount` and `delay` (`renamed` in
// engine/convert.ts). Each expression repeats the timeline: the grid ripples in `delay` seconds in, the cells fill
// from 0.55 s over up to 1.4 s (longer for more cells), the number fades up 0.3 s in and counts as they fill; it holds
// 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  amount: { type: 'number', default: 73, min: 0, group: 'Data' },
  total: { type: 'number', default: 100, min: 1, max: 400, group: 'Data' },
  columns: { type: 'number', default: 10, min: 1, group: 'Look' },
  shape: { type: 'string', default: 'square', group: 'Look' },
  suffix: { type: 'string', default: '%', group: 'Text' },
  label: { type: 'string', default: 'of renders finish under a minute', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group
    id="stage"
    y={height * 0.05}
    scale={(t) => {
      const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
      const spread = min(1.4, 0.4 + filled * 0.012);
      const landed = delay + 0.55 + spread + 0.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => {
      const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
      const spread = min(1.4, 0.4 + filled * 0.012);
      const landed = delay + 0.55 + spread + 0.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10 * max(0.25, min(width / 1600, height / 900))}
  >
    <Group
      id="body"
      y={(t) => {
        const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
        const spread = min(1.4, 0.4 + filled * 0.012);
        const landed = delay + 0.55 + spread + 0.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return l * 40 * max(0.25, min(width / 1600, height / 900)) - height * 0.05;
      }}
    >
      {/* the grid takes the box's height (or 55 % of its width), the number and label the room beside it */}
      <Repeat
        id="grid"
        x={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const n = max(1, min(400, floor(total + 0.5)));
          const cols = max(1, min(n, floor(columns + 0.5)));
          const rows = floor((n + cols - 1) / cols);
          const stacked = width < height * 1.25;
          const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
          const cell = gw / cols;
          const gh = cell * rows;
          const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
          const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
          return stacked ? 0 : gw / 2 - width / 2;
        }}
        y={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const n = max(1, min(400, floor(total + 0.5)));
          const cols = max(1, min(n, floor(columns + 0.5)));
          const rows = floor((n + cols - 1) / cols);
          const stacked = width < height * 1.25;
          const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
          const cell = gw / cols;
          const gh = cell * rows;
          const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
          const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
          return stacked ? gh / 2 - height / 2 : 0;
        }}
        count={max(1, min(400, floor(total + 0.5)))}
        columns={max(1, min(max(1, min(400, floor(total + 0.5))), floor(columns + 0.5)))}
        gap={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const n = max(1, min(400, floor(total + 0.5)));
          const cols = max(1, min(n, floor(columns + 0.5)));
          const rows = floor((n + cols - 1) / cols);
          const stacked = width < height * 1.25;
          const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
          const cell = gw / cols;
          const gh = cell * rows;
          const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
          const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
          return cw + cell * 0.16;
        }}
        gapY={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const n = max(1, min(400, floor(total + 0.5)));
          const cols = max(1, min(n, floor(columns + 0.5)));
          const rows = floor((n + cols - 1) / cols);
          const stacked = width < height * 1.25;
          const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
          const cell = gw / cols;
          const gh = cell * rows;
          const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
          const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
          return ch + cell * 0.16;
        }}
      >
        <Group
          id="cell"
          scale={(t, i) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = max(1, min(400, floor(total + 0.5)));
            const cols = max(1, min(n, floor(columns + 0.5)));
            const rows = floor((n + cols - 1) / cols);
            const stacked = width < height * 1.25;
            const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
            const cell = gw / cols;
            const gh = cell * rows;
            const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
            const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
            const x = i - floor(i / cols) * cols;
            const y = floor(i / cols);
            const k = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay - ((x + y) / max(1, cols + rows - 2)) * 0.45, 0));
            const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
            const spread = min(1.4, 0.4 + filled * 0.012);
            const landed = delay + 0.55 + spread + 0.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            return k * (1 - l * 0.3);
          }}
          opacity={(t, i) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = max(1, min(400, floor(total + 0.5)));
            const cols = max(1, min(n, floor(columns + 0.5)));
            const rows = floor((n + cols - 1) / cols);
            const stacked = width < height * 1.25;
            const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
            const cell = gw / cols;
            const gh = cell * rows;
            const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
            const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
            const x = i - floor(i / cols) * cols;
            const y = floor(i / cols);
            const k = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay - ((x + y) / max(1, cols + rows - 2)) * 0.45, 0));
            return clamp(k * 1.4, 0, 1);
          }}
        >
          <Rect
            id="empty"
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              return cw;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              return ch;
            }}
            radius={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              return shape === 'circle' ? min(cw, ch) / 2 : cell * 0.84 * 0.22;
            }}
            fill="{md.sys.color.surface-container-highest}"
          />
          <Rect
            id="ink"
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              return cw;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              return ch;
            }}
            radius={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              return shape === 'circle' ? min(cw, ch) / 2 : cell * 0.84 * 0.22;
            }}
            fill="{md.sys.color.primary}"
            scale={(t, i) => {
              const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
              const spread = min(1.4, 0.4 + filled * 0.012);
              const f =
                i < filled
                  ? max(
                      0,
                      ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay - 0.55 - (filled > 1 ? spread * pow(i / (filled - 1), 1.15) : 0), 0),
                    )
                  : 0;
              return f;
            }}
            opacity={(t, i) => {
              const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
              const spread = min(1.4, 0.4 + filled * 0.012);
              const f =
                i < filled
                  ? max(
                      0,
                      ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay - 0.55 - (filled > 1 ? spread * pow(i / (filled - 1), 1.15) : 0), 0),
                    )
                  : 0;
              return f > 0 ? 1 : 0;
            }}
          />
        </Group>
      </Repeat>
      {/* the number counts with the cells, the label under it */}
      <Column
        id="side"
        align="start"
        gap={0.3 * max(0.25, min(width / 1600, height / 900))}
        x={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const n = max(1, min(400, floor(total + 0.5)));
          const cols = max(1, min(n, floor(columns + 0.5)));
          const rows = floor((n + cols - 1) / cols);
          const stacked = width < height * 1.25;
          const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
          const cell = gw / cols;
          const gh = cell * rows;
          const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
          const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
          const room = stacked ? width : width - gw - 72 * sc;
          const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
          const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
          const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
          return stacked ? 0 : gw + 72 * sc + size('side').w / 2 - width / 2;
        }}
        y={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const n = max(1, min(400, floor(total + 0.5)));
          const cols = max(1, min(n, floor(columns + 0.5)));
          const rows = floor((n + cols - 1) / cols);
          const stacked = width < height * 1.25;
          const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
          const cell = gw / cols;
          const gh = cell * rows;
          const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
          const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
          const room = stacked ? width : width - gw - 72 * sc;
          const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
          const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
          const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
          return stacked ? gh + 32 * sc + (height - gh - 32 * sc) / 2 - height / 2 : 0;
        }}
      >
        <Row
          id="number"
          x={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = max(1, min(400, floor(total + 0.5)));
            const cols = max(1, min(n, floor(columns + 0.5)));
            const rows = floor((n + cols - 1) / cols);
            const stacked = width < height * 1.25;
            const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
            const cell = gw / cols;
            const gh = cell * rows;
            const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
            const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
            const room = stacked ? width : width - gw - 72 * sc;
            const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
            const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
            const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
            return stacked ? (room - size('number').w) / 2 : 0;
          }}
          y={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const na = clamp(ease('out(2)', t - delay - 0.3, 0.45), 0, 1);
            return (1 - na) * 24 * sc;
          }}
          opacity={(t) => clamp(ease('out(2)', t - delay - 0.3, 0.45), 0, 1)}
        >
          <Text
            id="count"
            text="{}"
            value={(t) => {
              const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
              const spread = min(1.4, 0.4 + filled * 0.012);
              return amount * clamp(ease('out(2)', t - delay - 0.55, spread + 0.3), 0, 1);
            }}
            digits={0}
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              const room = stacked ? width : width - gw - 72 * sc;
              const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
              const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
              const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
              return numPx;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
          />
          <Text
            id="suffix"
            when={!empty(suffix)}
            text={suffix}
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = max(1, min(400, floor(total + 0.5)));
              const cols = max(1, min(n, floor(columns + 0.5)));
              const rows = floor((n + cols - 1) / cols);
              const stacked = width < height * 1.25;
              const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
              const cell = gw / cols;
              const gh = cell * rows;
              const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
              const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
              const room = stacked ? width : width - gw - 72 * sc;
              const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
              const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
              const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
              return numPx;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
          />
        </Row>
        <Text
          id="label"
          when={!empty(label) && width >= height * 1.25}
          text={label}
          font="flex"
          tabular
          size={46 * max(0.25, min(width / 1600, height / 900))}
          weight={400}
          lineHeight={1.2}
          w={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = max(1, min(400, floor(total + 0.5)));
            const cols = max(1, min(n, floor(columns + 0.5)));
            const rows = floor((n + cols - 1) / cols);
            const stacked = width < height * 1.25;
            const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
            const cell = gw / cols;
            const gh = cell * rows;
            const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
            const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
            const room = stacked ? width : width - gw - 72 * sc;
            const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
            const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
            const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
            return max(1, room);
          }}
          wrap
          balance
          align="left"
          color="{md.sys.color.on-surface-variant}"
          opacity={(t) => clamp(ease('out(2)', t - delay - 0.5, 0.45), 0, 1)}
        />
        <Text
          id="label-centred"
          when={!empty(label) && width < height * 1.25}
          text={label}
          font="flex"
          tabular
          size={46 * max(0.25, min(width / 1600, height / 900))}
          weight={400}
          lineHeight={1.2}
          w={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = max(1, min(400, floor(total + 0.5)));
            const cols = max(1, min(n, floor(columns + 0.5)));
            const rows = floor((n + cols - 1) / cols);
            const stacked = width < height * 1.25;
            const gw = stacked ? min(width, (height * 0.62 * cols) / rows) : min(width * 0.55, (height * cols) / rows);
            const cell = gw / cols;
            const gh = cell * rows;
            const cw = cell - (cell * 0.16 * (cols - 1)) / cols;
            const ch = cell - (cell * 0.16 * (rows - 1)) / rows;
            const room = stacked ? width : width - gw - 72 * sc;
            const roomH = stacked ? height - gh - 32 * sc - 40 * 1.2 * sc * 2.5 : height * 0.45;
            const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + len(suffix);
            const numPx = max(24, min(280 * sc, min(roomH, (room / max(2, chars)) * 1.7)));
            return max(1, room);
          }}
          wrap
          balance
          align="center"
          color="{md.sys.color.on-surface-variant}"
          opacity={(t) => clamp(ease('out(2)', t - delay - 0.5, 0.45), 0, 1)}
        />
      </Column>
    </Group>
  </Group>
);
