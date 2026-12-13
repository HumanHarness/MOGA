globalThis.gesture = (() => {
  const end = 4000;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const point = (ms, kind, x, y) => ({ ms, kind, x: clamp(x), y: clamp(y) });
  const demo = {
    from: 0,
    to: end,
    points: [
      point(0, 'down', 0.17, 0.27),
      point(80, 'move', 0.21, 0.28),
      point(160, 'move', 0.31, 0.31),
      point(240, 'move', 0.44, 0.39),
      point(320, 'move', 0.59, 0.58),
      point(400, 'move', 0.72, 0.73),
      point(480, 'move', 0.82, 0.77),
      point(560, 'move', 0.85, 0.69),
      point(640, 'move', 0.8, 0.55),
      point(720, 'move', 0.69, 0.49),
      point(800, 'move', 0.54, 0.49),
      point(1450, 'move', 0.51, 0.52),
      point(1540, 'move', 0.42, 0.68),
      point(1630, 'move', 0.39, 0.81),
      point(1710, 'up', 0.41, 0.86),
      point(2220, 'down', 0.2, 0.7),
      point(2310, 'move', 0.15, 0.55),
      point(2400, 'move', 0.16, 0.45),
      point(2490, 'move', 0.22, 0.34),
      point(2580, 'move', 0.35, 0.23),
      point(2670, 'move', 0.51, 0.18),
      point(2760, 'move', 0.64, 0.19),
      point(2850, 'move', 0.72, 0.24),
      point(2940, 'move', 0.76, 0.31),
      point(3030, 'move', 0.77, 0.4),
      point(3120, 'move', 0.73, 0.53),
      point(3210, 'move', 0.65, 0.6),
      point(3300, 'up', 0.54, 0.61),
    ],
  };
  function read(takes, ms) {
    const source = takes.findLastIndex((t) => t.from <= ms && (ms < t.to || (ms === end && t.to === end)));
    const { points } = takes[source];
    const index = points.findLastIndex((p) => p.ms <= ms);
    const a = points[index],
      b = points[index + 1];
    const pressed = a.kind !== 'up';
    // Keep long rests, allowing motion only in the last 100 ms before a new point.
    const span = b && pressed && b.kind !== 'down' ? Math.min(100, b.ms - a.ms) : 0;
    const mix = span ? clamp(1 - (b.ms - ms) / span) : 0;
    const at = (key) => (mix ? a[key] + (b[key] - a[key]) * mix : a[key]);
    return { x: at('x'), y: at('y'), pressed, source };
  }
  function pose({ x, y, pressed }, gain, petals) {
    const energy = clamp(gain * y);
    return {
      angle: 360 * x,
      radius: 23 + 36 * energy,
      petals,
      bars: Array.from({ length: 13 }, (_, i) => 6 + energy * 105 * Math.exp(-((i / 12 - x) ** 2) * 22)),
      accent: pressed,
    };
  }
  const frame = (takes, n, fps) => read(takes, (n * 1000) / fps);
  return { end, point, demo, read, pose, frame };
})();
