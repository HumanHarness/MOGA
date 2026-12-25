export const params = {
  center: { type: 'string', default: 'MOGA', group: 'Text', translate: true },
  items: { type: 'list', default: ['Figma', 'Slack', 'Notion', 'GitHub', 'Linear', 'Drive'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  every: { type: 'number', default: 0.18, min: 0.08, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    {items.map((item, i) => (
      <Group id="item">
        {/* the spoke, from the hub's edge to the item's, a little gap at each end */}
        <Rect
          id="spoke"
          fill="{md.sys.color.outline-variant}"
          h={5}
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
        />
        {/* while it holds, a pulse runs out along it, staggered so they never all fire together */}
        <Ellipse
          id="pulse"
          fill="{md.sys.color.primary}"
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
          w={16}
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
        />
        {/* the item pops as its spoke arrives */}
        <Row
          id="chip"
          fill="{md.sys.color.surface-container-high}"
          opacity={(t) => {
            const each = max(0.08, every);
            const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            const at = delay + 0.4 + i * max(0.08, every);
            const ip = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at - 0.45 * 0.6, 0));
            return clamp(ip * 2, 0, 1) * (1 - l);
          }}
          paddingX={41.4}
          paddingY={19.32}
          radius={999}
          scale={(t) => {
            const each = max(0.08, every);
            const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            const at = delay + 0.4 + i * max(0.08, every);
            const ip = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - at - 0.45 * 0.6, 0));
            return ip * (1 - l * 0.3);
          }}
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
        >
          <Text id="name" color="{md.sys.color.on-surface}" font="flex" lineHeight={1.27} size={46} tabular={true} text={item} weight={600} />
        </Row>
      </Group>
    ))}
    {/* the hub, a soft ring of its colour around it */}
    <Layer
      id="hub-pop"
      opacity={(t) => {
        const each = max(0.08, every);
        const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return clamp(ease('out(2)', t - delay, 0.45), 0, 1) * (1 - l);
      }}
      scale={(t) => {
        const each = max(0.08, every);
        const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const hp = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0));
        return (0.5 + 0.5 * hp) * (1 - l * 0.3);
      }}
    >
      <Rect id="hub-ring" fill="{md.sys.color.primary}" h={(t) => size('hub').h + 68} opacity={0.27} radius={999} w={(t) => size('hub').w + 68} />
      <Row id="hub" fill="{md.sys.color.primary}" paddingX={68} paddingY={34} radius={999}>
        <Text
          id="center"
          color="{md.sys.color.on-primary}"
          font="flex"
          letterSpacing={-0.01}
          lineHeight={1.27}
          size={68}
          tabular={true}
          text={center}
          weight={700}
        />
      </Row>
      <Draw id="draw" in={[ref('hub-ring'), ref('hub')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
