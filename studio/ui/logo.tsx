// The MOGA mark, drawn: the M3 Expressive soft-burst. While `playing`, it is the M3E loading indicator: it morphs
// through the indicator's shapes (soft-burst → cookie-9 → pentagon → pill → sunny → cookie-4 → oval) as it turns. When
// it stops, it morphs from wherever it is back to the soft-burst and turns on to a resting angle, never snapping.
// The shapes are m3e-kit's own (scripts: rendered by m3e-shape), 120 points each from the top, so they morph point to
// point.
import { Canvas, cleanup, effect, signal, token, untracked, type Accessor } from 'nsh';
import shapes from '../art/m3e-shapes.json';

const SEQUENCE = ['soft-burst', 'cookie-9', 'pentagon', 'pill', 'sunny', 'cookie-4', 'oval'] as const;
const RAW = shapes as Record<(typeof SEQUENCE)[number], number[]>;
/** Twice the area inside an outline (shoelace). */
const area2 = (p: number[]) => {
  let a = 0;
  for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n;
    a += p[2 * i]! * p[2 * j + 1]! - p[2 * j]! * p[2 * i + 1]!;
  }
  return Math.abs(a);
};
/** Each shape scaled about the middle to the soft-burst's area, as the M3E indicator keeps them one size: drawn as
 * rendered, the cookie-4 and the oval are a third larger than the mark and grow out of the tile on the way. */
const PTS = Object.fromEntries(
  SEQUENCE.map((k) => {
    const s = Math.sqrt(area2(RAW['soft-burst']) / area2(RAW[k]));
    return [k, RAW[k].map((v) => 0.5 + (v - 0.5) * s)];
  }),
) as Record<(typeof SEQUENCE)[number], number[]>;
/** One shape's time on screen, the morph to the next included (the M3E indicator's pace). */
const STEP = 650;
const MORPH = 450;
/** Degrees a second it turns, and a little more on each morph, as the indicator does. */
const SPIN = 140;
/** Degrees it turns further over each morph. */
const KICK = 20;
/** The angle a mark turning since the epoch has now. */
const clockAngle = () => ((Date.now() * SPIN) / 1000) % 360;
/** The soft-burst has ten lobes: at rest it sits at a multiple of this. */
const REST = 36;
/** How much larger than the mark its canvas is. */
const BLEED = 1.5;

/** M3E's spatial spring, as an easing over a fixed time: a quick rise and a small settle past the end. */
const springy = (t: number) => (t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(7 * t));
const lerp = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);

export function LogoMark(props: {
  size: number;
  playing: Accessor<boolean>;
  /** Start at the angle the wall clock gives, so it continues a mark that has been turning since the page opened. */
  clock?: boolean;
  tone?: 'primary' | 'on-primary-container' | 'on-tertiary-container' | 'primary-foreground';
  testID?: string;
}) {
  // what is drawn: the outline (0..1 points) and the angle
  const shape = signal<number[]>(PTS['soft-burst']);
  // on the clock, the mark turns as if it had been turning since the page opened: it picks up where the web page's
  // loading tile (web/vite.config.ts bootTile), turning on the same clock, leaves off
  const angle = signal(props.clock ? clockAngle() : 0);
  let raf = 0;
  let from = PTS['soft-burst'];
  let to = PTS['soft-burst'];
  let i = 0;
  let morphAt = 0;
  let stopping: { at: number; from: number; to: number } | null = null;
  let last = 0;
  // how far the current morph's extra turn has been given, and whether this morph has one (the first does not)
  let eased = 0;
  let kicking = false;

  const frame = (now: number) => {
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    // a change asked for between frames starts on this one
    if (morphAt < 0) morphAt = now;
    if (stopping && stopping.at < 0) stopping.at = now;
    const t = Math.min(1, (now - morphAt) / MORPH);
    shape.set(lerp(from, to, springy(t)));
    if (stopping) {
      const s = Math.min(1, (now - stopping.at) / MORPH);
      angle.set(stopping.from + (stopping.to - stopping.from) * springy(s));
      if (s >= 1 && t >= 1) {
        raf = 0;
        last = 0;
        angle.set(stopping.to % 360);
        stopping = null;
        return;
      }
    } else {
      // it turns steadily, and a little more with each morph, eased in with the morph rather than in one jump
      const e = springy(t);
      angle.set(angle() + (SPIN * dt) / 1000 + (kicking ? KICK * (e - eased) : 0));
      eased = e;
      if (now - morphAt >= STEP) {
        // on to the next shape, from the one now showing
        from = to;
        i = (i + 1) % SEQUENCE.length;
        to = PTS[SEQUENCE[i]!];
        morphAt = now;
        kicking = true;
        eased = 0;
      }
    }
    raf = requestAnimationFrame(frame);
  };

  cleanup(() => raf && cancelAnimationFrame(raf));
  effect(() => {
    const on = props.playing();
    if (on) {
      stopping = null;
      if (!raf) {
        from = untracked(shape);
        // on the clock it carries on from a soft-burst that has only been turning: the first morph waits its turn
        i = props.clock ? 0 : (SEQUENCE.indexOf('soft-burst') + 1) % SEQUENCE.length;
        to = PTS[SEQUENCE[i]!];
        morphAt = -1;
        kicking = false;
        eased = 0;
        raf = requestAnimationFrame(frame);
      }
    } else if (raf) {
      // back to the soft-burst from wherever it is, turning on to the next resting angle
      from = untracked(shape);
      to = PTS['soft-burst'];
      morphAt = -1;
      const a = untracked(angle);
      stopping = { at: -1, from: a, to: Math.ceil((a + 8) / REST) * REST };
    }
  });

  return (
    // the canvas is larger than the mark: a shape turned or springing past its size is drawn whole, not cut at the edge
    <Canvas
      style={{ width: props.size * BLEED, height: props.size * BLEED, margin: (-props.size * (BLEED - 1)) / 2 }}
      testID={props.testID}
      draw={(cx, size) => {
        const p = shape();
        const w = size.width / BLEED;
        const h = size.height / BLEED;
        cx.clearRect(0, 0, size.width, size.height);
        cx.save();
        cx.translate(size.width / 2, size.height / 2);
        cx.rotate((angle() * Math.PI) / 180);
        cx.translate(-w / 2, -h / 2);
        cx.beginPath();
        cx.moveTo(p[0]! * w, p[1]! * h);
        for (let k = 2; k < p.length; k += 2) cx.lineTo(p[k]! * w, p[k + 1]! * h);
        cx.closePath();
        cx.fillStyle = token(props.tone ?? 'primary') as string;
        cx.fill();
        cx.restore();
      }}
    />
  );
}
