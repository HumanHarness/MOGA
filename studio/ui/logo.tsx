// The MOGA mark, drawn: the M3 Expressive soft-burst. While `playing`, it is the M3E loading indicator (ui/indicator.ts):
// it morphs through the indicator's shapes (soft-burst → cookie-9 → pentagon → pill → sunny → cookie-4 → oval) as it
// turns. When it stops, it morphs from wherever it is back to the soft-burst and turns on to a resting angle, never
// snapping.
import { Canvas, cleanup, effect, signal, token, untracked, type Accessor } from 'nsh';
import { indicatorAt, indicatorNow, lerp, MORPH, PTS, REST, springy } from './indicator';

/** How much larger than the mark its canvas is. */
const BLEED = 1.5;

export function LogoMark(props: {
  size: number;
  playing: Accessor<boolean>;
  /** Play on the wall clock, as the web page's loading tile (web/src/boot-tile.ts) does: the mark shows the frame that
   * tile would show now, so it takes over from it without a jump. */
  clock?: boolean;
  tone?: 'primary' | 'on-primary-container' | 'on-tertiary-container' | 'primary-foreground';
  testID?: string;
}) {
  // what is drawn: the outline (0..1 points) and the angle
  const first = props.clock ? indicatorNow() : { shape: PTS['soft-burst'], angle: 0 };
  const shape = signal<number[]>(first.shape);
  const angle = signal(first.angle);
  let raf = 0;
  // playing: when it started (off the clock), and the shape and angle it starts from, morphed out of over MORPH
  let play: { at: number; from: number[]; turn: number } | null = null;
  // stopping: back to the soft-burst at a resting angle
  let stopping: { at: number; from: number[]; a0: number; a1: number } | null = null;

  const frame = (now: number) => {
    if (stopping) {
      if (stopping.at < 0) stopping.at = now;
      const s = Math.min(1, (now - stopping.at) / MORPH);
      const e = springy(s);
      shape.set(lerp(stopping.from, PTS['soft-burst'], e));
      angle.set(stopping.a0 + (stopping.a1 - stopping.a0) * e);
      if (s >= 1) {
        raf = 0;
        angle.set(stopping.a1 % 360);
        stopping = null;
        return;
      }
    } else if (play) {
      if (play.at < 0) play.at = now;
      const f = props.clock ? indicatorNow() : indicatorAt(now - play.at);
      const e = springy(Math.min(1, (now - play.at) / MORPH));
      shape.set(e >= 1 ? f.shape : lerp(play.from, f.shape, e));
      angle.set(f.angle + play.turn);
    }
    raf = requestAnimationFrame(frame);
  };

  cleanup(() => raf && cancelAnimationFrame(raf));
  effect(() => {
    const on = props.playing();
    if (on) {
      stopping = null;
      // off the clock it plays from the angle it rests at; on the clock, at the clock's
      play = {
        at: -1,
        from: untracked(shape),
        turn: props.clock ? 0 : untracked(angle),
      };
      if (!raf) raf = requestAnimationFrame(frame);
    } else if (play) {
      play = null;
      // back to the soft-burst from wherever it is, turning on to the next resting angle
      const a = untracked(angle);
      stopping = {
        at: -1,
        from: untracked(shape),
        a0: a,
        a1: Math.ceil((a + 8) / REST) * REST,
      };
      if (!raf) raf = requestAnimationFrame(frame);
    }
  });

  return (
    // the canvas is larger than the mark: a shape turned or springing past its size is drawn whole, not cut at the edge
    <Canvas
      style={{
        width: props.size * BLEED,
        height: props.size * BLEED,
        margin: (-props.size * (BLEED - 1)) / 2,
      }}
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
