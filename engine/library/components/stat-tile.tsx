// <stat-tile> (examples/components/components/stat-tile): a number that counts up on M3E's springs. The tile springs
// in (expressive spatial) from 0.86 and 80 px low, the number counts a beat later on a long decelerating curve and the
// bar fills with it. Sized by its box (designed at 560 px): `boxW` × `boxH`, centred where it is placed.
//
// The number is written with thousands separators as the stage's toLocaleString('en-US') does: a digit a text, each
// shown once the count reaches it, up to 9,999,999.
// prettier-ignore
export const meta = {"preview":{"duration":3.5}};
export const params = {
  label: { type: 'string', default: 'Videos rendered this week', group: 'Text', translate: true },
  target: { type: 'number', default: 12480, group: 'Text' },
  unit: { type: 'string', default: '', group: 'Text' },
  delay: { type: 'number', default: 0.3, min: 0, group: 'Timing' },
  boxW: { type: 'number', default: 560, min: 0, group: 'Box' },
  boxH: { type: 'number', default: 560, min: 0, group: 'Box' },
};

export default () => (
  <Column
    id="card"
    w={(t) => boxW}
    h={(t) => boxH}
    padding={(t) => 56 * max(0.3, min(boxW, boxH) / 560)}
    gap={(t) => 20 * max(0.3, min(boxW, boxH) / 560)}
    justify="end"
    align="start"
    radius={28}
    fill="{md.sys.color.surface-container-high}"
    clip
    originY={0.6}
    y={(t) => (1 - ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 1)) * 80}
    scale={(t) => 0.86 + 0.14 * ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 1)}
    opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay, 1), 0, 1)}
  >
    <Row id="num" align="end">
      <Text
        id="d6"
        text="{}"
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 1000000;
        }}
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 1000000) - floor(v / 10000000) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="comma6"
        text=","
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 1000000;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="d5"
        text="{}"
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 100000;
        }}
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 100000) - floor(v / 1000000) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="d4"
        text="{}"
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 10000;
        }}
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 10000) - floor(v / 100000) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="d3"
        text="{}"
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 1000;
        }}
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 1000) - floor(v / 10000) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="comma3"
        text=","
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 1000;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="d2"
        text="{}"
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 100;
        }}
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 100) - floor(v / 1000) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="d1"
        text="{}"
        when={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return v >= 10;
        }}
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 10) - floor(v / 100) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="d0"
        text="{}"
        value={(t) => {
          const c = clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1);
          const v = floor(c * target + 0.5);
          return floor(v / 1) - floor(v / 10) * 10;
        }}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
      <Text
        id="unit"
        when={!empty(unit)}
        text={unit}
        font="flex"
        size={(t) => 132 * max(0.3, min(boxW, boxH) / 560)}
        weight={700}
        lineHeight={1}
        letterSpacing={-0.02}
        color="{md.sys.color.primary}"
      />
    </Row>
    <Text
      id="label"
      text={label}
      font="flex"
      size={(t) => 40 * max(0.3, min(boxW, boxH) / 560)}
      weight={400}
      lineHeight={1.2}
      w={(t) => boxW - 112 * max(0.3, min(boxW, boxH) / 560)}
      wrap
      align="left"
      color="{md.sys.color.on-surface-variant}"
    />
    <Row
      id="track"
      w={(t) => boxW - 112 * max(0.3, min(boxW, boxH) / 560)}
      h={(t) => 20 * max(0.3, min(boxW, boxH) / 560)}
      radius={9999}
      fill="{md.sys.color.secondary-container}"
      clip
      justify="start"
    >
      <Rect
        id="fill"
        w={(t) => boxW - 112 * max(0.3, min(boxW, boxH) / 560)}
        h={(t) => 20 * max(0.3, min(boxW, boxH) / 560)}
        radius={9999}
        fill="{md.sys.color.primary}"
        scaleX={(t) => clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1)}
        x={(t) => (-(1 - clamp(ease('outQuart', t - delay - 0.2, 1.8), 0, 1)) * (boxW - 112 * max(0.3, min(boxW, boxH) / 560))) / 2}
      />
    </Row>
  </Column>
);
