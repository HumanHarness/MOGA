// A chip at time t: its colours, the check's width as it grows in, and the state layer while pressed.
export function frame(t, p, kit) {
  const R = kit.role;
  const toggles = p.kind === 'filter' || p.kind === 'input';
  const k = toggles ? kit.clamp(p.selected) : 0;
  const base = p.elevated ? R('surface-container-low') : 'transparent';
  const on = R('secondary-container');
  const bg = k > 0 ? kit.mix(base === 'transparent' ? kit.alpha(on, 0) : base, on, k) : base;
  const fg = k > 0 ? kit.mix(R('on-surface-variant'), R('on-secondary-container'), k) : p.kind === 'assist' ? R('on-surface') : R('on-surface-variant');
  const lead = p.kind === 'filter' ? 'check' : p.icon;
  const w = p.kind === 'filter' ? 18 * k : p.icon ? 18 : 0;
  const border = kit.mix(R('outline-variant'), kit.alpha(R('outline-variant'), 0), k);
  return {
    pad: [0, w > 0 ? 8 : 16, p.kind === 'input' ? 8 : 16],
    gap: w > 0 ? 8 * Math.min(1, w / 18) : 0,
    bg: kit.over(bg, fg, p.pressed * 0.1),
    fg,
    border: p.elevated ? 'transparent' : border,
    outline: p.elevated ? 0 : 1,
    shadows: p.elevated ? kit.m3e.elevation[1] : undefined,
    lead: w > 0 ? lead : '',
    leadWidth: w,
    leadColor: p.kind === 'assist' ? R('primary') : fg,
    trail: p.kind === 'input' ? 'x' : '',
  };
}
