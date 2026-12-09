// The rows at time t: each one's text, height, corners and colours, `selected` of the way to its selected look.
export function frame(t, p, kit) {
  const R = kit.role;
  const n = p.items.length;
  return {
    gap: p.segmented ? 2 : 0,
    rows: p.items.map((item, i) => {
      const [icon = '', head = '', sub = ''] = String(item).split('|');
      const s = kit.clamp(p.selected?.[i] ?? 0);
      const top = kit.lerp(i === 0 ? 20 : 4, 28, s),
        bottom = kit.lerp(i === n - 1 ? 20 : 4, 28, s);
      return {
        icon,
        head,
        sub,
        h: sub ? 72 : 56,
        radius: p.segmented ? [top, top, bottom, bottom] : [0, 0, 0, 0],
        bg: kit.mix(p.segmented ? R('surface-container') : R('surface'), R('secondary-container'), s),
        tile: kit.mix(R('primary-container'), R('primary'), s),
        tileRadius: kit.lerp(20, 12, s),
        tileFg: kit.mix(R('on-primary-container'), R('on-primary'), s),
      };
    }),
  };
}
