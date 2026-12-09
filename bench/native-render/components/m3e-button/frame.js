export function frame(t, p, kit) {
  const s = kit.m3e.sizes[p.size] ?? kit.m3e.sizes.s;
  const c = kit.m3e.buttonColors(p.variant, p.selected, p.toggle, kit.role);
  return {
    h: s.h,
    pad: s.pad,
    gap: s.gap,
    type: s.type,
    iconSize: s.icon,
    radius: kit.m3e.buttonCorner(p.size, p.shape, p.selected, p.toggle, p.pressed),
    bg: kit.over(c.bg === 'transparent' ? 'transparent' : c.bg, c.fg, p.hovered * 0.08 + p.pressed * 0.1),
    fg: c.fg,
    border: c.border,
    outline: c.border === 'transparent' ? 0 : s.outline,
    shadows: kit.m3e.elevation[c.shadow] ?? [],
  };
}
