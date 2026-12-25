export const params = {
  target: { type: 'number', default: 12480, group: 'Data' },
  places: { type: 'number', default: -1, min: -1, max: 2, group: 'Data' },
  prefix: { type: 'string', default: '', group: 'Text' },
  suffix: { type: 'string', default: '+', group: 'Text' },
  label: { type: 'string', default: 'videos rendered this week', group: 'Text', translate: true },
  look: { type: 'string', default: 'plain', group: 'Look' },
  roll: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 600, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect id="tile" fill="{md.sys.color.surface-container-high}" h={height} radius={28} w={width} when={look === 'tile'} />
    <Column
      id="p-content"
      align="center"
      gap={28 * max(0.25, min(width / 1200, height / 600))}
      when={look !== 'tile'}
      x={(t) => {
        const sc = max(0.25, min(width / 1200, height / 600));
        return 0;
      }}
      y={(t) => {
        const sc = max(0.25, min(width / 1200, height / 600));
        return 0;
      }}
    >
      <Row
        id="p-row"
        align="center"
        scale={(t) => {
          const sc = max(0.25, min(width / 1200, height / 600));
          const px = 280 * sc;
          const pad = 0;
          const labelH = empty(label) ? 0 : 48 * sc * 1.25 * 2 + 28 * sc;
          const tall = (height - 2 * pad - labelH - 0) / 1.05;
          const fit = min(1, min((width - 2 * pad) / max(1, size('p-row').w), tall / px));
          return fit;
        }}
      >
        <Text
          id="p-prefix"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          size={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          tabular={true}
          text={prefix}
          weight={700}
          when={!empty(prefix)}
        />
        <Layer
          id="p-d6"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 6;
          }}
        >
          <Text
            id="p-d6-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d6-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d6-a'), ref('p-d6-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="p-comma6"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          size={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          tabular={true}
          text=","
          weight={700}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 6;
          }}
        />
        <Layer
          id="p-d5"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 5;
          }}
        >
          <Text
            id="p-d5-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d5-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d5-a'), ref('p-d5-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="p-d4"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 4;
          }}
        >
          <Text
            id="p-d4-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d4-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d4-a'), ref('p-d4-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="p-d3"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 3;
          }}
        >
          <Text
            id="p-d3-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d3-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d3-a'), ref('p-d3-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="p-comma3"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          size={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          tabular={true}
          text=","
          weight={700}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 3;
          }}
        />
        <Layer
          id="p-d2"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 2;
          }}
        >
          <Text
            id="p-d2-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d2-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d2-a'), ref('p-d2-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="p-d1"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 1;
          }}
        >
          <Text
            id="p-d1-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d1-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d1-a'), ref('p-d1-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="p-d0"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return 1;
          }}
        >
          <Text
            id="p-d0-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-d0-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-d0-a'), ref('p-d0-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="p-point"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          size={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          tabular={true}
          text="."
          weight={700}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return pl > 0;
          }}
        />
        <Layer
          id="p-f1"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return pl >= 1;
          }}
        >
          <Text
            id="p-f1-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-f1-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-f1-a'), ref('p-f1-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="p-f2"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return pl >= 2;
          }}
        >
          <Text
            id="p-f2-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="p-f2-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('p-f2-a'), ref('p-f2-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="p-suffix"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          size={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            const px = 280 * sc;
            return px;
          }}
          tabular={true}
          text={suffix}
          weight={700}
          when={!empty(suffix)}
        />
      </Row>
      <Text
        id="p-label"
        align="center"
        balance={true}
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        lineHeight={1.2}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.45, 0.45), 0, 1)}
        size={48 * max(0.25, min(width / 1200, height / 600))}
        tabular={true}
        text={label}
        w={(t) => {
          const sc = max(0.25, min(width / 1200, height / 600));
          return width - 2 * 0;
        }}
        weight={400}
        when={!empty(label)}
        wrap={true}
      />
    </Column>
    <Column
      id="t-content"
      align="start"
      gap={20 * max(0.25, min(width / 640, height / 560))}
      when={look === 'tile'}
      x={(t) => {
        const sc = max(0.25, min(width / 640, height / 560));
        return -width / 2 + 56 * sc + size('t-content').w / 2;
      }}
      y={(t) => {
        const sc = max(0.25, min(width / 640, height / 560));
        return height / 2 - 56 * sc - size('t-content').h / 2;
      }}
    >
      <Row
        id="t-row"
        align="center"
        scale={(t) => {
          const sc = max(0.25, min(width / 640, height / 560));
          const px = 140 * sc;
          const pad = 56 * sc;
          const labelH = empty(label) ? 0 : 40 * sc * 1.25 * 2 + 28 * sc;
          const tall = (height - 2 * pad - labelH - 38 * sc) / 1.05;
          const fit = min(1, min((width - 2 * pad) / max(1, size('t-row').w), tall / px));
          return fit;
        }}
      >
        <Text
          id="t-prefix"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          size={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          tabular={true}
          text={prefix}
          weight={700}
          when={!empty(prefix)}
        />
        <Layer
          id="t-d6"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 6;
          }}
        >
          <Text
            id="t-d6-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d6-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 6) + 0.000001) - floor(x / pow(10, 7) + 0.000001) * 10;
              const col = n - 1 - 6;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d6-a'), ref('t-d6-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="t-comma6"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          size={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          tabular={true}
          text=","
          weight={700}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 6;
          }}
        />
        <Layer
          id="t-d5"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 5;
          }}
        >
          <Text
            id="t-d5-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d5-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 5) + 0.000001) - floor(x / pow(10, 6) + 0.000001) * 10;
              const col = n - 1 - 5;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d5-a'), ref('t-d5-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="t-d4"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 4;
          }}
        >
          <Text
            id="t-d4-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d4-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 4) + 0.000001) - floor(x / pow(10, 5) + 0.000001) * 10;
              const col = n - 1 - 4;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d4-a'), ref('t-d4-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="t-d3"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 3;
          }}
        >
          <Text
            id="t-d3-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d3-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 3) + 0.000001) - floor(x / pow(10, 4) + 0.000001) * 10;
              const col = n - 1 - 3;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d3-a'), ref('t-d3-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="t-comma3"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          size={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          tabular={true}
          text=","
          weight={700}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 3;
          }}
        />
        <Layer
          id="t-d2"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 2;
          }}
        >
          <Text
            id="t-d2-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d2-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 2) + 0.000001) - floor(x / pow(10, 3) + 0.000001) * 10;
              const col = n - 1 - 2;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d2-a'), ref('t-d2-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="t-d1"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return nx > 1;
          }}
        >
          <Text
            id="t-d1-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d1-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 1) + 0.000001) - floor(x / pow(10, 2) + 0.000001) * 10;
              const col = n - 1 - 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d1-a'), ref('t-d1-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="t-d0"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return 1;
          }}
        >
          <Text
            id="t-d0-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-d0-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x / pow(10, 0) + 0.000001) - floor(x / pow(10, 1) + 0.000001) * 10;
              const col = n - 1 - 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-d0-a'), ref('t-d0-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="t-point"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          size={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          tabular={true}
          text="."
          weight={700}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return pl > 0;
          }}
        />
        <Layer
          id="t-f1"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return pl >= 1;
          }}
        >
          <Text
            id="t-f1-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-f1-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 1) + 0.000001) - floor(x * pow(10, 0) + 0.000001) * 10;
              const col = n + 0;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-f1-a'), ref('t-f1-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Layer
          id="t-f2"
          clip={true}
          h={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px * 0.62;
          }}
          when={(t) => {
            const a = abs(target);
            const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
            const pl = places >= 0 ? floor(places + 0.5) : dec;
            const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
            const n =
              1 +
              (fin >= 10 ? 1 : 0) +
              (fin >= 100 ? 1 : 0) +
              (fin >= 1000 ? 1 : 0) +
              (fin >= 10000 ? 1 : 0) +
              (fin >= 100000 ? 1 : 0) +
              (fin >= 1000000 ? 1 : 0);
            const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
            const nx = 1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
            return pl >= 2;
          }}
        >
          <Text
            id="t-f2-a"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 0 - floor((floor(pos) + 0) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 0 - (pos - floor(pos)));
            }}
          />
          <Text
            id="t-f2-b"
            blur={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              const next = (20 + col * 10 + d) * clamp(ease('out(4)', s + 1 / 30, 1.125 + col * 0.18), 0, 1);
              const speed = roll > 0 ? abs(next - at) : 0;
              return speed > 0.05 ? min(0.06, speed * 0.02) * px : 0;
            }}
            color="{md.sys.color.primary}"
            digits={0}
            font="flex"
            letterSpacing={-0.02}
            lineHeight={1}
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            tabular={true}
            text="{}"
            value={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return floor(pos) + 1 - floor((floor(pos) + 1) / 10) * 10;
            }}
            weight={700}
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.31;
            }}
            y={(t) => {
              const a = abs(target);
              const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
              const pl = places >= 0 ? floor(places + 0.5) : dec;
              const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
              const n =
                1 +
                (fin >= 10 ? 1 : 0) +
                (fin >= 100 ? 1 : 0) +
                (fin >= 1000 ? 1 : 0) +
                (fin >= 10000 ? 1 : 0) +
                (fin >= 100000 ? 1 : 0) +
                (fin >= 1000000 ? 1 : 0);
              const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              const x = roll > 0 ? fin : floor(a * c * pow(10, pl) + 0.5) / pow(10, pl);
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              const d = floor(x * pow(10, 2) + 0.000001) - floor(x * pow(10, 1) + 0.000001) * 10;
              const col = n + 1;
              const s = t - delay - 0.4;
              const at = (20 + col * 10 + d) * clamp(ease('out(4)', s, 1.125 + col * 0.18), 0, 1);
              const pos = roll > 0 ? at - floor(at / 10) * 10 : d;
              return px * (0.5 + 1 - (pos - floor(pos)));
            }}
          />
          <Draw id="draw" in={[ref('t-f2-a'), ref('t-f2-b')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text
          id="t-suffix"
          color="{md.sys.color.primary}"
          font="flex"
          letterSpacing={-0.02}
          lineHeight={1}
          size={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const px = 140 * sc;
            return px;
          }}
          tabular={true}
          text={suffix}
          weight={700}
          when={!empty(suffix)}
        />
      </Row>
      <Text
        id="t-label"
        align="left"
        balance={true}
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        lineHeight={1.2}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.45, 0.45), 0, 1)}
        size={40 * max(0.25, min(width / 640, height / 560))}
        tabular={true}
        text={label}
        w={(t) => {
          const sc = max(0.25, min(width / 640, height / 560));
          return width - 2 * 56 * sc;
        }}
        weight={400}
        when={!empty(label)}
        wrap={true}
      />
      {/* the bar fills with the count */}
      <Layer
        id="t-track"
        h={18 * max(0.25, min(width / 640, height / 560))}
        w={(t) => {
          const sc = max(0.25, min(width / 640, height / 560));
          return width - 2 * 56 * sc;
        }}
      >
        <Rect
          id="t-bar"
          fill="{md.sys.color.secondary-container}"
          h={18 * max(0.25, min(width / 640, height / 560))}
          radius={9999}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            return width - 2 * 56 * sc;
          }}
          x={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            return (width - 2 * 56 * sc) / 2;
          }}
          y={9 * max(0.25, min(width / 640, height / 560))}
        />
        <Rect
          id="t-fill"
          fill="{md.sys.color.primary}"
          h={18 * max(0.25, min(width / 640, height / 560))}
          radius={9999}
          scaleX={(t) => clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1)}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            return width - 2 * 56 * sc;
          }}
          x={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
            return ((width - 2 * 56 * sc) * c) / 2;
          }}
          y={9 * max(0.25, min(width / 640, height / 560))}
        />
        <Draw id="draw" in={[ref('t-bar'), ref('t-fill')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Column>
  </Group>
);
