// <callout-note> (examples/product-ui/components/callout-note): an annotation that points at something: a dot pops on
// the target, a line draws out from it, and a label lands at the line's end. The target pulses softly while it is
// shown; everything folds away over the last 0.35 s. Put it over the whole frame: it fills a `width` × `height` box
// centred where it is placed, and its target (`tx`, `ty`) and the label's anchor (`lx`, `ly`) are in that box's pixels
// from its top-left corner, as the stage's are; both keyable.
//
// `accent` is a colour (the primary colour unless given); the label's ink on it is `onAccent`, white on a colour of
// one's own, which the converter works out (`implied` in engine/convert.ts). The dot and label pop on the stage's felt
// spring (bounce 0.25 over half a second), the line draws 0.12 s in over 0.5 s, the label lands 0.42 s in.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  text: { type: 'string', default: 'Live preview', group: 'Text', translate: true },
  tx: { type: 'number', default: 900, group: 'Points' },
  ty: { type: 'number', default: 560, group: 'Points' },
  lx: { type: 'number', default: 1180, group: 'Points' },
  ly: { type: 'number', default: 420, group: 'Points' },
  look: { type: 'string', default: 'pill', group: 'Look' },
  accent: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  onAccent: { type: 'color', default: '{md.sys.color.on-primary}', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  pulse: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  width: { type: 'number', default: 1920, min: 1, group: 'Box' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="note" x={-width / 2} y={-height / 2}>
    {/* a soft pulse every 1.6 s once it has landed */}
    <Ellipse
      id="halo"
      x={(t) => tx}
      y={(t) => ty}
      w={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const ph = pulse <= 0 || t < 0.5 ? 1 : (t - 0.5 - floor((t - 0.5) / 1.6) * 1.6) / 1.6;
        return 2 * 7 * sc * (1 + 2.6 * ease('outQuart', ph, 1));
      }}
      h={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const ph = pulse <= 0 || t < 0.5 ? 1 : (t - 0.5 - floor((t - 0.5) / 1.6) * 1.6) / 1.6;
        return 2 * 7 * sc * (1 + 2.6 * ease('outQuart', ph, 1));
      }}
      fill={accent}
      opacity={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const ph = pulse <= 0 || t < 0.5 ? 1 : (t - 0.5 - floor((t - 0.5) / 1.6) * 1.6) / 1.6;
        return 0.35 * (1 - ph) * (1 - out);
      }}
    />
    <Group
      id="dot"
      x={(t) => tx}
      y={(t) => ty}
      scale={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        return max(0, (t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t))) * (1 - out));
      }}
    >
      <Ellipse
        id="dot-ring"
        w={(14 + 6) * clamp(size, 0.4, 4) * max(0.6, height / 1080)}
        h={(14 + 6) * clamp(size, 0.4, 4) * max(0.6, height / 1080)}
        fill="{md.sys.color.surface}"
      />
      <Ellipse id="dot-fill" w={14 * clamp(size, 0.4, 4) * max(0.6, height / 1080)} h={14 * clamp(size, 0.4, 4) * max(0.6, height / 1080)} fill={accent} />
    </Group>
    {/* the line stops short of the dot, its round ends on its two points */}
    <Rect
      id="line"
      x={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const dx = lx - tx;
        const dy = ly - ty;
        const len = max(0.000001, sqrt(dx * dx + dy * dy));
        const x0 = tx + (dx / len) * 7 * sc * 1.6;
        const y0 = ty + (dy / len) * 7 * sc * 1.6;
        const k = clamp(ease('outQuart', t - 0.12, 0.5), 0, 1) * (1 - out);
        const x1 = x0 + (lx - x0) * k;
        const y1 = y0 + (ly - y0) * k;
        return (x0 + x1) / 2;
      }}
      y={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const dx = lx - tx;
        const dy = ly - ty;
        const len = max(0.000001, sqrt(dx * dx + dy * dy));
        const x0 = tx + (dx / len) * 7 * sc * 1.6;
        const y0 = ty + (dy / len) * 7 * sc * 1.6;
        const k = clamp(ease('outQuart', t - 0.12, 0.5), 0, 1) * (1 - out);
        const x1 = x0 + (lx - x0) * k;
        const y1 = y0 + (ly - y0) * k;
        return (y0 + y1) / 2;
      }}
      w={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const dx = lx - tx;
        const dy = ly - ty;
        const len = max(0.000001, sqrt(dx * dx + dy * dy));
        const x0 = tx + (dx / len) * 7 * sc * 1.6;
        const y0 = ty + (dy / len) * 7 * sc * 1.6;
        const k = clamp(ease('outQuart', t - 0.12, 0.5), 0, 1) * (1 - out);
        const x1 = x0 + (lx - x0) * k;
        const y1 = y0 + (ly - y0) * k;
        return sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)) + 2.5 * sc;
      }}
      h={2.5 * clamp(size, 0.4, 4) * max(0.6, height / 1080)}
      radius={9999}
      rotate={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const dx = lx - tx;
        const dy = ly - ty;
        const len = max(0.000001, sqrt(dx * dx + dy * dy));
        const x0 = tx + (dx / len) * 7 * sc * 1.6;
        const y0 = ty + (dy / len) * 7 * sc * 1.6;
        const k = clamp(ease('outQuart', t - 0.12, 0.5), 0, 1) * (1 - out);
        const x1 = x0 + (lx - x0) * k;
        const y1 = y0 + (ly - y0) * k;
        const q = abs(dx) >= abs(dy) ? dy / (dx === 0 ? 0.000001 : dx) : dx / (dy === 0 ? 0.000001 : dy);
        const q2 = q * q;
        const at = q * (0.99997726 + q2 * (-0.33262347 + q2 * (0.19354346 + q2 * (-0.11643287 + q2 * (0.05265332 + q2 * -0.0117212)))));
        const a = abs(dx) >= abs(dy) ? at + (dx < 0 ? (dy >= 0 ? PI : -PI) : 0) : (dy >= 0 ? PI / 2 : -PI / 2) - at;
        return (a * 180) / PI;
      }}
      fill={accent}
      opacity={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const dx = lx - tx;
        const dy = ly - ty;
        const len = max(0.000001, sqrt(dx * dx + dy * dy));
        const x0 = tx + (dx / len) * 7 * sc * 1.6;
        const y0 = ty + (dy / len) * 7 * sc * 1.6;
        const k = clamp(ease('outQuart', t - 0.12, 0.5), 0, 1) * (1 - out);
        const x1 = x0 + (lx - x0) * k;
        const y1 = y0 + (ly - y0) * k;
        return k > 0.001 ? 1 : 0;
      }}
    />
    {/* the label beyond the line's end, on the side away from the target, growing from that side */}
    <Group
      id="label"
      x={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        return lx + (lx >= tx ? 6 : -6) * sc;
      }}
      y={(t) => ly}
      scale={(t) =>
        0.85 + 0.15 * (t - 0.42 <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * (t - 0.42)) * (cos(8.31187 * (t - 0.42)) + 1.13389 * sin(8.31187 * (t - 0.42))))
      }
      opacity={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        return min(clamp((t - 0.42) / 0.15, 0, 1), 1 - out);
      }}
    >
      {/* pill */}
      <Group id="pill" when={look === 'pill'}>
        <Row
          id="pill-row"
          x={(t) => {
            return ((lx >= tx ? 1 : -1) * size('pill-row').w) / 2;
          }}
          paddingX={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 22 * sc;
          }}
          paddingY={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 11 * sc;
          }}
          radius={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 9999;
          }}
          fill={accent}
        >
          <Text
            id="pill-text"
            text={text}
            font="flex"
            size={(t) => {
              const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
              return 28 * sc;
            }}
            weight={600}
            color={onAccent}
          />
        </Row>
      </Group>
      {/* card */}
      <Group id="card" when={look === 'card'}>
        <Rect
          id="card-shadow"
          x={(t) => {
            return ((lx >= tx ? 1 : -1) * size('card-row').w) / 2;
          }}
          y={10}
          w={(t) => size('card-row').w}
          h={(t) => size('card-row').h}
          radius={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 14 * sc;
          }}
          fill="rgba(0, 0, 0, 0.354)"
          blur={14}
        />
        <Rect
          id="card-ring"
          x={(t) => {
            return ((lx >= tx ? 1 : -1) * size('card-row').w) / 2;
          }}
          w={(t) => size('card-row').w + 1}
          h={(t) => size('card-row').h + 1}
          radius={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 14 * sc + 0.5;
          }}
          stroke="{md.sys.color.outline-variant}"
          strokeWidth={1}
        />
        <Row
          id="card-row"
          x={(t) => {
            return ((lx >= tx ? 1 : -1) * size('card-row').w) / 2;
          }}
          paddingX={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 20 * sc;
          }}
          paddingY={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 11 * sc;
          }}
          radius={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 14 * sc;
          }}
          fill="{md.sys.color.surface-container-highest}"
        >
          <Text
            id="card-text"
            text={text}
            font="flex"
            size={(t) => {
              const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
              return 28 * sc;
            }}
            weight={600}
            color="{md.sys.color.on-surface}"
          />
        </Row>
      </Group>
      {/* tag */}
      <Group id="tag" when={look === 'tag'}>
        <Row
          id="tag-row"
          x={(t) => {
            return ((lx >= tx ? 1 : -1) * size('tag-row').w) / 2;
          }}
          paddingX={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 0 * sc;
          }}
          paddingY={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 0;
          }}
          radius={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 9999;
          }}
        >
          <Text
            id="tag-text"
            text={text}
            font="flex"
            size={(t) => {
              const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
              return 28 * sc;
            }}
            weight={600}
            color="{md.sys.color.on-surface}"
          />
        </Row>
      </Group>
    </Group>
  </Group>
);
