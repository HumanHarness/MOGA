import CalloutNoteLabel from './label.tsx';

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
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* a soft pulse every 1.6 s once it has landed */}
    <Ellipse
      id="halo"
      fill={accent}
      h={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const ph = pulse <= 0 || t < 0.5 ? 1 : (t - 0.5 - floor((t - 0.5) / 1.6) * 1.6) / 1.6;
        return 2 * 7 * sc * (1 + 2.6 * ease('outQuart', ph, 1));
      }}
      opacity={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        const ph = pulse <= 0 || t < 0.5 ? 1 : (t - 0.5 - floor((t - 0.5) / 1.6) * 1.6) / 1.6;
        return 0.35 * (1 - ph) * (1 - out);
      }}
      w={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        const ph = pulse <= 0 || t < 0.5 ? 1 : (t - 0.5 - floor((t - 0.5) / 1.6) * 1.6) / 1.6;
        return 2 * 7 * sc * (1 + 2.6 * ease('outQuart', ph, 1));
      }}
      x={(t) => tx}
      y={(t) => ty}
    />
    <Layer
      id="dot"
      scale={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        return max(0, (t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t))) * (1 - out));
      }}
      x={(t) => tx}
      y={(t) => ty}
    >
      <Ellipse
        id="dot-ring"
        fill="{md.sys.color.surface}"
        h={(14 + 6) * clamp(size, 0.4, 4) * max(0.6, height / 1080)}
        w={(14 + 6) * clamp(size, 0.4, 4) * max(0.6, height / 1080)}
      />
      <Ellipse id="dot-fill" fill={accent} h={14 * clamp(size, 0.4, 4) * max(0.6, height / 1080)} w={14 * clamp(size, 0.4, 4) * max(0.6, height / 1080)} />
      <Draw id="draw" in={[ref('dot-ring'), ref('dot-fill')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    {/* the line stops short of the dot, its round ends on its two points */}
    <Rect
      id="line"
      fill={accent}
      h={2.5 * clamp(size, 0.4, 4) * max(0.6, height / 1080)}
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
    />
    {/* the label beyond the line's end, on the side away from the target, growing from that side */}
    <CalloutNoteLabel
      id="label"
      accent={accent}
      height={height}
      look={look}
      lx={lx}
      onAccent={onAccent}
      opacity={(t) => {
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.35), 0.35), 0, 1) : 0;
        return min(clamp((t - 0.42) / 0.15, 0, 1), 1 - out);
      }}
      scale={(t) =>
        0.85 + 0.15 * (t - 0.42 <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * (t - 0.42)) * (cos(8.31187 * (t - 0.42)) + 1.13389 * sin(8.31187 * (t - 0.42))))
      }
      size={size}
      text={text}
      tx={tx}
      x={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        return lx + (lx >= tx ? 6 : -6) * sc;
      }}
      y={(t) => ly}
    />
  </Group>
);
