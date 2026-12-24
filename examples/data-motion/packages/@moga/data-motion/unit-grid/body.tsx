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
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* the grid takes the box's height (or 55 % of its width), the number and label the room beside it */}
    <Repeat
      id="grid"
      columns={max(1, min(max(1, min(400, floor(total + 0.5))), floor(columns + 0.5)))}
      count={max(1, min(400, floor(total + 0.5)))}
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
    >
      <Layer
        id="cell"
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
      >
        <Rect
          id="empty"
          fill="{md.sys.color.surface-container-highest}"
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
        />
        <Rect
          id="ink"
          fill="{md.sys.color.primary}"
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
          opacity={(t, i) => {
            const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
            const spread = min(1.4, 0.4 + filled * 0.012);
            const f =
              i < filled
                ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay - 0.55 - (filled > 1 ? spread * pow(i / (filled - 1), 1.15) : 0), 0))
                : 0;
            return f > 0 ? 1 : 0;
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
          scale={(t, i) => {
            const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
            const spread = min(1.4, 0.4 + filled * 0.012);
            const f =
              i < filled
                ? max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay - 0.55 - (filled > 1 ? spread * pow(i / (filled - 1), 1.15) : 0), 0))
                : 0;
            return f;
          }}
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
        />
        <Draw id="draw" in={[ref('empty'), ref('ink')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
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
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.3, 0.45), 0, 1)}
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
      >
        <Text
          id="count"
          color="{md.sys.color.primary}"
          digits={0}
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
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
          tabular={true}
          text="{}"
          value={(t) => {
            const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
            const spread = min(1.4, 0.4 + filled * 0.012);
            return amount * clamp(ease('out(2)', t - delay - 0.55, spread + 0.3), 0, 1);
          }}
          weight={700}
        />
        <Text
          id="suffix"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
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
          tabular={true}
          text={suffix}
          weight={700}
          when={!empty(suffix)}
        />
      </Row>
      <Text
        id="label"
        align="left"
        balance={true}
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        lineHeight={1.2}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.5, 0.45), 0, 1)}
        size={46 * max(0.25, min(width / 1600, height / 900))}
        tabular={true}
        text={label}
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
        weight={400}
        when={!empty(label) && width >= height * 1.25}
        wrap={true}
      />
      <Text
        id="label-centred"
        align="center"
        balance={true}
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        lineHeight={1.2}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.5, 0.45), 0, 1)}
        size={46 * max(0.25, min(width / 1600, height / 900))}
        tabular={true}
        text={label}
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
        weight={400}
        when={!empty(label) && width < height * 1.25}
        wrap={true}
      />
    </Column>
  </Group>
);
