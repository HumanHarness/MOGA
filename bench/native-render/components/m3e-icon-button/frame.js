export function frame(t, p, kit) {
  const s = kit.m3e.sizes[p.size] ?? kit.m3e.sizes.s;
  const c = kit.m3e.buttonColors(p.variant, p.selected, p.toggle, kit.role);
  return {
    w: p.width === 'narrow' ? s.narrow : p.width === 'wide' ? s.wide : s.h,
    h: s.h,
    radius: kit.m3e.buttonCorner(p.size, p.shape, p.selected, p.toggle, p.pressed),
    bg: kit.over(c.bg, c.fg, p.pressed * 0.1),
    fg: c.fg,
    border: c.border,
    outline: c.border === 'transparent' ? 0 : s.outline,
    iconSize: s.icon,
  };
}
