// <hub-spokes> (examples/callouts/components/hub-spokes): one thing at the centre and what connects to it. The hub
// pops in, then spokes draw out to the items around it one after another, clockwise from the top, each item popping in
// as its spoke arrives, and a small pulse runs out along each spoke while it holds. Keyframe `focus` to push it back.
// Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// The stage takes the items as one string ("Figma, Slack, Notion"); the converter passes them as a list (`listed` in
// engine/convert.ts). `items.map` draws each item with its spoke and pulse, seated on an ellipse by its own size. The
// hub's ring is the primary colour at 0.27, as light in linear light as the stage's 18 % sRGB mix. Each expression
// repeats the timeline: the hub pops `delay` seconds in, the spokes start 0.4 s later `every` seconds apart; it holds
// 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  center: { type: 'string', default: 'MOGA', group: 'Text', translate: true },
  items: { type: 'list', default: ['Figma', 'Slack', 'Notion', 'GitHub', 'Linear', 'Drive'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  every: { type: 'number', default: 0.18, min: 0.08, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group
    id="stage"
    y={(t) => {
      const each = max(0.08, every);
      const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return 54 + l * 40;
    }}
    scale={(t) => {
      const each = max(0.08, every);
      const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => {
      const each = max(0.08, every);
      const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Group id="ring" y={-54}>
      {items.map((item, i) => (
        <Group id="item">
          {/* the spoke, from the hub's edge to the item's, a little gap at each end */}
          <Rect
            id="spoke"
            x={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const k = clamp(ease('out(3)', t - at, 0.45), 0, 1) * (1 - l);
              const end = from + (to - from) * k;
              return ((from + end) / 2) * dx;
            }}
            y={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const k = clamp(ease('out(3)', t - at, 0.45), 0, 1) * (1 - l);
              const end = from + (to - from) * k;
              return ((from + end) / 2) * dy;
            }}
            w={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const k = clamp(ease('out(3)', t - at, 0.45), 0, 1) * (1 - l);
              const end = from + (to - from) * k;
              return max(0, (end - from) * len) + 5;
            }}
            h={5}
            radius={2.5}
            rotate={(t) => {
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const q = abs(dx) >= abs(dy) ? dy / (dx === 0 ? 0.000001 : dx) : dx / (dy === 0 ? 0.000001 : dy);
              const q2 = q * q;
              const an = q * (0.99997726 + q2 * (-0.33262347 + q2 * (0.19354346 + q2 * (-0.11643287 + q2 * (0.05265332 + q2 * -0.0117212)))));
              const r = abs(dx) >= abs(dy) ? an + (dx < 0 ? (dy >= 0 ? PI : -PI) : 0) : (dy >= 0 ? PI / 2 : -PI / 2) - an;
              return (r * 180) / PI;
            }}
            opacity={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const k = clamp(ease('out(3)', t - at, 0.45), 0, 1) * (1 - l);
              const end = from + (to - from) * k;
              return k > 0.001 ? 1 : 0;
            }}
            fill="{md.sys.color.outline-variant}"
          />
          {/* while it holds, a pulse runs out along it, staggered so they never all fire together */}
          <Ellipse
            id="pulse"
            x={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const ph = t - (at + 0.45 + 0.3) - i * (1.6 / max(1, n));
              const run = ph > 0 ? (ph % 1.6) / 1.6 : -1;
              const pr = from + (to - from) * clamp(run / 0.7, 0, 1);
              return pr * dx;
            }}
            y={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const ph = t - (at + 0.45 + 0.3) - i * (1.6 / max(1, n));
              const run = ph > 0 ? (ph % 1.6) / 1.6 : -1;
              const pr = from + (to - from) * clamp(run / 0.7, 0, 1);
              return pr * dy;
            }}
            w={16}
            h={16}
            opacity={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              const at = delay + 0.4 + i * max(0.08, every);
              const ph = t - (at + 0.45 + 0.3) - i * (1.6 / max(1, n));
              const run = ph > 0 ? (ph % 1.6) / 1.6 : -1;
              const pr = from + (to - from) * clamp(run / 0.7, 0, 1);
              return run >= 0 && run < 0.7 && l === 0 ? sin(PI * clamp(run / 0.7, 0, 1)) : 0;
            }}
            fill="{md.sys.color.primary}"
          />
          {/* the item pops as its spoke arrives */}
          <Row
            id="chip"
            x={(t) => {
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              return dx;
            }}
            y={(t) => {
              const n = items.length;
              const a = -PI / 2 + (PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / max(1, n);
              const iw = size('chip').w / 2;
              const ih = size('chip').h / 2;
              const hw = size('hub').w / 2;
              const hh = size('hub').h / 2;
              const dx = cos(a) * (1920 * 0.33 - iw * 0.6);
              const dy = sin(a) * (1080 * 0.34 - ih);
              const len = max(0.000001, sqrt(dx * dx + dy * dy));
              const from = 1 / max(max(abs(dx) / max(1, hw), abs(dy) / max(1, hh)), 0.000001) + 18 / len;
              const to = 1 - 1 / max(max(abs(dx) / max(1, iw), abs(dy) / max(1, ih)), 0.000001) - 18 / len;
              return dy;
            }}
            paddingX={41.4}
            paddingY={19.32}
            radius={999}
            fill="{md.sys.color.surface-container-high}"
            scale={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const at = delay + 0.4 + i * max(0.08, every);
              const ip = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at - 0.45 * 0.6, 0));
              return ip * (1 - l * 0.3);
            }}
            opacity={(t) => {
              const each = max(0.08, every);
              const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const at = delay + 0.4 + i * max(0.08, every);
              const ip = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at - 0.45 * 0.6, 0));
              return clamp(ip * 2, 0, 1) * (1 - l);
            }}
          >
            <Text id="name" text={item} font="flex" tabular size={46} weight={600} lineHeight={1.27} color="{md.sys.color.on-surface}" />
          </Row>
        </Group>
      ))}
      {/* the hub, a soft ring of its colour around it */}
      <Group
        id="hub-pop"
        scale={(t) => {
          const each = max(0.08, every);
          const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          const hp = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0));
          return (0.5 + 0.5 * hp) * (1 - l * 0.3);
        }}
        opacity={(t) => {
          const each = max(0.08, every);
          const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(ease('out(2)', t - delay, 0.45), 0, 1) * (1 - l);
        }}
      >
        <Rect id="hub-ring" w={(t) => size('hub').w + 68} h={(t) => size('hub').h + 68} radius={999} fill="{md.sys.color.primary}" opacity={0.27} />
        <Row id="hub" paddingX={68} paddingY={34} radius={999} fill="{md.sys.color.primary}">
          <Text
            id="center"
            text={center}
            font="flex"
            tabular
            size={68}
            weight={700}
            lineHeight={1.27}
            letterSpacing={-0.01}
            color="{md.sys.color.on-primary}"
          />
        </Row>
      </Group>
    </Group>
  </Group>
);
