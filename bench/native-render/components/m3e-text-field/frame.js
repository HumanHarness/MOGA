// A text field at time t: how much of the value is typed, where the label floats, the outline's colour and width,
// and whether the caret shows (it blinks twice a second on `phase` while focused).
export function frame(t, p, kit) {
  const R = kit.role;
  const f = kit.clamp(p.focused);
  const chars = [...String(p.value)];
  const shown = chars.slice(0, Math.round(kit.clamp(p.typed) * chars.length)).join('');
  const up = kit.clamp(Math.max(f, +(shown.length > 0)));
  const filled = p.variant === 'filled';
  const left = p.icon ? 52 : 16;
  const accent = (c) => kit.mix(R(c), R('primary'), f);
  return {
    filled,
    shown,
    left,
    radius: filled ? [4, 4, 0, 0] : 4,
    fill: filled ? R('surface-container-highest') : 'transparent',
    ring: filled ? 'transparent' : accent('outline'),
    ringWidth: filled ? 0 : kit.lerp(1, 2, f),
    lineWidth: kit.lerp(1, 2, f),
    lineY: 56 - kit.lerp(1, 2, f),
    lineColor: accent('on-surface-variant'),
    labelX: left - (filled ? 0 : 4 * up),
    labelY: filled ? kit.lerp(16, 8, up) : kit.lerp(16, -9, up),
    labelPad: filled ? 0 : 4 * up,
    labelBg: !filled && up > 0 ? R('surface') : 'transparent',
    labelRole: up > 0.5 ? 'body-small' : 'body-large',
    labelSize: kit.lerp(16, 12, up),
    labelColor: accent('on-surface-variant'),
    valueY: filled ? 24 : 16,
    caret: f > 0.5 && Math.floor(p.phase * 2) % 2 === 0 ? R('primary') : 'transparent',
  };
}
