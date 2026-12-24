// <count-up> (examples/data-motion/components/count-up): one big number that lands on its value. `roll` spins each
// digit like a slot reel, the columns settling left to right with a little motion blur while they spin; off, it counts
// on a long decelerating curve. `look: tile` sets it on a card with a bar that fills with it; `plain` sets it on the
// frame. A prefix ($) and a suffix (%, k, +) sit beside it, the label under it. Keyframe `focus` to push it back. It
// fills a `width` × `height` box centred where it is placed (the stage's element box), its type scaled with the box
// (designed at 1200 × 600 plain, 640 × 560 as a tile).
//
// The number is a row of slots, right-aligned as the stage's are: seven integer digits with their thousands commas, a
// point and two decimals, each shown while the number has it (so up to 9,999,999.99). A reel shows the digit standing
// and the one coming, and slides between them. The number shrinks to fit its box by scaling the row as laid out.
// The stage's `start` is `delay` here (`renamed` in engine/convert.ts). Each expression repeats the timeline: the
// card springs in `delay` seconds in, the count runs from 0.4 s over 1.5 s (the reels 0.18 s more a column), the label
// fades up 0.45 s in; it holds 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  target: { type: 'number', default: 12480, group: 'Data' },
  places: { type: 'number', default: -1, min: -1, max: 2, group: 'Data' },
  prefix: { type: 'string', default: '', group: 'Text' },
  suffix: { type: 'string', default: '+', group: 'Text' },
  label: { type: 'string', default: 'videos rendered this week', group: 'Text', translate: true },
  look: { type: 'string', default: 'plain', group: 'Look' },
  roll: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 600, min: 1, group: 'Box' },
};

export default () => (
  <Group
    id="stage"
    y={height * 0.05}
    scale={(t) => {
      const a = abs(target);
      const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
      const pl = places >= 0 ? floor(places + 0.5) : dec;
      const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
      const n =
        1 + (fin >= 10 ? 1 : 0) + (fin >= 100 ? 1 : 0) + (fin >= 1000 ? 1 : 0) + (fin >= 10000 ? 1 : 0) + (fin >= 100000 ? 1 : 0) + (fin >= 1000000 ? 1 : 0);
      const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
      const s0 = delay + 0.15;
      const landed = s0 + 1.75 + (roll > 0 ? 0.18 * chars : 0);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => {
      const a = abs(target);
      const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
      const pl = places >= 0 ? floor(places + 0.5) : dec;
      const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
      const n =
        1 + (fin >= 10 ? 1 : 0) + (fin >= 100 ? 1 : 0) + (fin >= 1000 ? 1 : 0) + (fin >= 10000 ? 1 : 0) + (fin >= 100000 ? 1 : 0) + (fin >= 1000000 ? 1 : 0);
      const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
      const s0 = delay + 0.15;
      const landed = s0 + 1.75 + (roll > 0 ? 0.18 * chars : 0);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10 * (look === 'tile' ? max(0.25, min(width / 640, height / 560)) : max(0.25, min(width / 1200, height / 600)))}
  >
    <Group
      id="card"
      y={(t) => {
        const a = abs(target);
        const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
        const pl = places >= 0 ? floor(places + 0.5) : dec;
        const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
        const n =
          1 + (fin >= 10 ? 1 : 0) + (fin >= 100 ? 1 : 0) + (fin >= 1000 ? 1 : 0) + (fin >= 10000 ? 1 : 0) + (fin >= 100000 ? 1 : 0) + (fin >= 1000000 ? 1 : 0);
        const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
        const s0 = delay + 0.15;
        const landed = s0 + 1.75 + (roll > 0 ? 0.18 * chars : 0);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (
          l * 40 * (look === 'tile' ? max(0.25, min(width / 640, height / 560)) : max(0.25, min(width / 1200, height / 600))) -
          height * 0.05 +
          (1 - max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))) *
            60 *
            (look === 'tile' ? max(0.25, min(width / 640, height / 560)) : max(0.25, min(width / 1200, height / 600)))
        );
      }}
      scale={(t) => 0.88 + 0.12 * max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))}
      opacity={(t) => clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
    >
      <Rect id="tile" when={look === 'tile'} w={width} h={height} radius={28} fill="{md.sys.color.surface-container-high}" />
      <Column
        id="p-content"
        when={look !== 'tile'}
        align="center"
        gap={28 * max(0.25, min(width / 1200, height / 600))}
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
            when={!empty(prefix)}
            text={prefix}
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
          />
          <Group
            id="p-d6"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 6;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d6-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d6-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="p-comma6"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 6;
            }}
            text=","
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
            opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          />
          <Group
            id="p-d5"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 5;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d5-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d5-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="p-d4"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 4;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d4-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d4-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="p-d3"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 3;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d3-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d3-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="p-comma3"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 3;
            }}
            text=","
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
            opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          />
          <Group
            id="p-d2"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 2;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d2-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d2-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="p-d1"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 1;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d1-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d1-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="p-d0"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return 1;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-d0-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-d0-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="p-point"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return pl > 0;
            }}
            text="."
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
            opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          />
          <Group
            id="p-f1"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return pl >= 1;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-f1-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-f1-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="p-f2"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return pl >= 2;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
          >
            <Text
              id="p-f2-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="p-f2-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 1200, height / 600));
                const px = 280 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="p-suffix"
            when={!empty(suffix)}
            text={suffix}
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 1200, height / 600));
              const px = 280 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
          />
        </Row>
        <Text
          id="p-label"
          when={!empty(label)}
          text={label}
          font="flex"
          tabular
          size={48 * max(0.25, min(width / 1200, height / 600))}
          weight={400}
          lineHeight={1.2}
          w={(t) => {
            const sc = max(0.25, min(width / 1200, height / 600));
            return width - 2 * 0;
          }}
          wrap
          balance
          align="center"
          color="{md.sys.color.on-surface-variant}"
          opacity={(t) => clamp(ease('out(2)', t - delay - 0.45, 0.45), 0, 1)}
        />
      </Column>
      <Column
        id="t-content"
        when={look === 'tile'}
        align="start"
        gap={20 * max(0.25, min(width / 640, height / 560))}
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
            when={!empty(prefix)}
            text={prefix}
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
          />
          <Group
            id="t-d6"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 6;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d6-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d6-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="t-comma6"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 6;
            }}
            text=","
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
            opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          />
          <Group
            id="t-d5"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 5;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d5-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d5-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="t-d4"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 4;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d4-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d4-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="t-d3"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 3;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d3-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d3-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="t-comma3"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 3;
            }}
            text=","
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
            opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          />
          <Group
            id="t-d2"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 2;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d2-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d2-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="t-d1"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return nx > 1;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d1-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d1-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="t-d0"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return 1;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-d0-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-d0-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="t-point"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return pl > 0;
            }}
            text="."
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
            opacity={(t) => (roll > 0 ? clamp(ease('out(2)', t - delay - 0.4, 0.45), 0, 1) : 1)}
          />
          <Group
            id="t-f1"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return pl >= 1;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-f1-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-f1-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Group
            id="t-f2"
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
              const nx =
                1 + (x >= 10 ? 1 : 0) + (x >= 100 ? 1 : 0) + (x >= 1000 ? 1 : 0) + (x >= 10000 ? 1 : 0) + (x >= 100000 ? 1 : 0) + (x >= 1000000 ? 1 : 0);
              return pl >= 2;
            }}
            clip
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px * 0.62;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
          >
            <Text
              id="t-f2-a"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
            <Text
              id="t-f2-b"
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
              digits={0}
              font="flex"
              tabular
              size={(t) => {
                const sc = max(0.25, min(width / 640, height / 560));
                const px = 140 * sc;
                return px;
              }}
              weight={700}
              lineHeight={1}
              letterSpacing={-0.02}
              color="{md.sys.color.primary}"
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
            />
          </Group>
          <Text
            id="t-suffix"
            when={!empty(suffix)}
            text={suffix}
            font="flex"
            tabular
            size={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const px = 140 * sc;
              return px;
            }}
            weight={700}
            lineHeight={1}
            letterSpacing={-0.02}
            color="{md.sys.color.primary}"
          />
        </Row>
        <Text
          id="t-label"
          when={!empty(label)}
          text={label}
          font="flex"
          tabular
          size={40 * max(0.25, min(width / 640, height / 560))}
          weight={400}
          lineHeight={1.2}
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            return width - 2 * 56 * sc;
          }}
          wrap
          balance
          align="left"
          color="{md.sys.color.on-surface-variant}"
          opacity={(t) => clamp(ease('out(2)', t - delay - 0.45, 0.45), 0, 1)}
        />
        {/* the bar fills with the count */}
        <Group
          id="t-track"
          w={(t) => {
            const sc = max(0.25, min(width / 640, height / 560));
            return width - 2 * 56 * sc;
          }}
          h={18 * max(0.25, min(width / 640, height / 560))}
        >
          <Rect
            id="t-bar"
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              return (width - 2 * 56 * sc) / 2;
            }}
            y={9 * max(0.25, min(width / 640, height / 560))}
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              return width - 2 * 56 * sc;
            }}
            h={18 * max(0.25, min(width / 640, height / 560))}
            radius={9999}
            fill="{md.sys.color.secondary-container}"
          />
          <Rect
            id="t-fill"
            x={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              const c = clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1);
              return ((width - 2 * 56 * sc) * c) / 2;
            }}
            y={9 * max(0.25, min(width / 640, height / 560))}
            w={(t) => {
              const sc = max(0.25, min(width / 640, height / 560));
              return width - 2 * 56 * sc;
            }}
            h={18 * max(0.25, min(width / 640, height / 560))}
            radius={9999}
            fill="{md.sys.color.primary}"
            scaleX={(t) => clamp(ease('out(4)', t - delay - 0.4, 1.5), 0, 1)}
          />
        </Group>
      </Column>
    </Group>
  </Group>
);
