// Which morph it is on and how far, and how far it has turned: each morph lands on a spring every BEAT seconds.
const BEAT = 0.65,
  SPIN = 50,
  TURN = 90;

export function frame(t, p, kit) {
  const shapes = p.shapes?.length >= 2 ? p.shapes : ['soft-burst', 'cookie-9', 'pentagon', 'pill', 'sunny', 'cookie-4', 'oval'];
  const phase = Math.max(0, p.phase);
  const i = Math.floor(phase / BEAT);
  // how many morphs have played: the finished ones, and the current one's spring
  let pos = 0;
  for (let k = i; k >= 0; k--) {
    const s = phase - k * BEAT;
    if (s > 3) {
      pos += k + 1;
      break;
    }
    pos += kit.spring(s, p.stiffness, p.damping);
  }
  const k = Math.floor(pos);
  return {
    from: shapes[k % shapes.length],
    to: shapes[(k + 1) % shapes.length],
    k: kit.clamp(pos - k),
    turn: (140 * i + SPIN * ((phase - i * BEAT) / BEAT) + TURN * (pos - i)) % 360,
    inner: p.size * 0.79 * (p.contained ? 0.8 : 1),
    bg: p.contained ? 1 : 0,
    fill: p.contained ? kit.role('on-primary-container') : p.color,
  };
}
