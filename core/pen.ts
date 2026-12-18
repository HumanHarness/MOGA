import { apply, invert, type Mat, type Pt } from './preview-boxes.ts';
export type XY = Pt;
export type Anchor = { point: XY; incoming: XY; outgoing: XY };

/** Layer coordinates start at its anchor. The preview matrix starts at the box's top left. */
export function inLayer(points: Anchor[], matrix: Mat, origin: XY) {
  const inverse = invert(matrix);
  if (!inverse) return null;
  const local = (p: XY): XY => {
    const [x, y] = apply(inverse, p);
    return [x - origin[0], y - origin[1]];
  };
  return points.map((a) => ({ point: local(a.point), incoming: local(a.incoming), outgoing: local(a.outgoing) }));
}

export function anchor(point: XY, dx = 0, dy = 0, alt = false, shift = false): Anchor {
  if (shift) {
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const length = Math.hypot(dx, dy);
    dx = length * Math.cos(angle);
    dy = length * Math.sin(angle);
  }
  const [x, y] = point;
  return { point, incoming: alt ? point : [x - dx, y - dy], outgoing: [x + dx, y + dy] };
}

/** The same cubics for the canvas and the file. Include the closing handles before Z. */
export function segments(points: Anchor[], closed: boolean) {
  return (closed ? points : points.slice(1)).map((_, i) => {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!;
    return [a.point, a.outgoing, b.incoming, b.point] as const;
  });
}

export const defaultPen = {
  fill: '{md.sys.color.primary-container}',
  stroke: '{md.sys.color.primary}',
  strokeWidth: 4,
  fillOn: true,
  strokeOn: true,
};
export type PenStyle = typeof defaultPen;

export function pathAttrs(points: Anchor[], closed: boolean, style: PenStyle = defaultPen) {
  const curves = segments(points, closed);
  // Find the bounds of the curve, including extrema between anchors.
  const centre = (axis: 0 | 1) => {
    const values = points.map((p) => p.point[axis]);
    for (const curve of curves) {
      const [a, b, c, d] = curve.map((p) => p[axis]) as [number, number, number, number];
      const u = -a + 3 * b - 3 * c + d,
        v = a - 2 * b + c,
        w = b - a;
      const r = Math.sqrt(v * v - u * w);
      for (const t of u === 0 ? [-w / (2 * v)] : [(-v + r) / u, (-v - r) / u]) if (t > 0 && t < 1) values.push(a + t * (3 * w + t * (3 * v + t * u)));
    }
    return +((Math.min(...values) + Math.max(...values)) / 2).toFixed(4);
  };
  const x = centre(0),
    y = centre(1);
  const pair = ([a, b]: XY) => `${+(a - x).toFixed(4)} ${+(b - y).toFixed(4)}`;
  const d = ['M' + pair(points[0]!.point), ...curves.map(([, b, c, d]) => 'C' + [b, c, d].map(pair).join(' ')), ...(closed ? ['Z'] : [])].join(' ');
  return {
    x: '{' + x + '}',
    y: '{' + y + '}',
    d: JSON.stringify(d),
    ...paintAttrs(closed, style),
  };
}

export function paintAttrs(closed: boolean, style: PenStyle) {
  const filled = closed && style.fillOn;
  return {
    ...(filled ? { fill: JSON.stringify(style.fill) } : {}),
    ...(!filled || style.strokeOn ? { stroke: JSON.stringify(style.stroke), strokeWidth: '{' + style.strokeWidth + '}' } : {}),
  };
}
