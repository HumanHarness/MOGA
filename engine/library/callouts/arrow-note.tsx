// <arrow-note> (examples/callouts/components/arrow-note): a note and a hand-drawn arrow to what it is about. The note
// pops in where it is placed, then a curved arrow draws from its edge toward the target, stopping just short, and its
// head flicks on at the end. Points are in frame pixels at 1080p (`lx`, `ly` the note's centre, `tx`, `ty` the
// target), in a 1920 × 1080 box centred where it is placed. Keyframe the target to point somewhere else and `focus` to
// push it back.
//
// The stage calls the start `start`: here it is `delay` (`renamed` in engine/convert.ts). The arrow is worked out each
// frame from the note's measured box: it leaves the box 22 px out toward the target, bows sideways by `bend` (a third of
// its length, with the stage's small fixed wobble from `hash`), and stops 28 px short. The note pops `delay` seconds
// in, the arrow draws 0.35 s later at a hand's pace; it holds 1.5 s at least (or `hold` seconds), then the note fades
// and the arrow retracts so they are gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  text: { type: 'string', default: 'New in 2.0', group: 'Text', translate: true },
  tx: { type: 'number', default: 1200, group: 'Target' },
  ty: { type: 'number', default: 790, group: 'Target' },
  lx: { type: 'number', default: 1500, group: 'Note' },
  ly: { type: 'number', default: 420, group: 'Note' },
  bend: { type: 'number', default: 0.4, min: -1, max: 1, group: 'Look' },
  look: { type: 'string', default: 'plain', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default function ArrowNote() {
  // where the arrow leaves the note: on its box's edge toward the target, 22 px out
  const dx = tx - lx;
  const dy = ty - ly;
  const out0 = 1 / max(max(abs(dx) / max(1, size('note').w / 2), abs(dy) / max(1, size('note').h / 2)), 0.000001);
  const dl = max(0.000001, hypot(dx, dy));
  const ax = lx + dx * out0 + (dx / dl) * 22;
  const ay = ly + dy * out0 + (dy / dl) * 22;
  // where it ends: short of the target, so it points at it rather than covering it
  const dist = max(0.000001, hypot(tx - ax, ty - ay));
  const stop = min(28, dist * 0.2);
  const bx = tx - ((tx - ax) / dist) * stop;
  const by = ty - ((ty - ay) / dist) * stop;
  // the curve's control point: bowed sideways, with a hand's small fixed wobble
  const al = max(0.000001, hypot(bx - ax, by - ay));
  const bow = (bend + (hash(round(tx), round(ty)) - 0.5) * 0.08) * al * 0.35;
  const cx = (ax + bx) / 2 - ((by - ay) / al) * bow;
  const cy = (ay + by) / 2 + ((bx - ax) / al) * bow;
  // the head: two strokes back along the curve's direction at its end
  const ang = atan2(by - cy, bx - cx);
  const h1x = bx - cos(ang - 0.5) * 34;
  const h1y = by - sin(ang - 0.5) * 34;
  const h2x = bx - cos(ang + 0.5) * 34;
  const h2y = by - sin(ang + 0.5) * 34;
  // the timeline
  const drawAt = delay + 0.35;
  const drawDur = clamp(0.45 + dist / 2400, 0.45, 0.9);
  const landed = drawAt + drawDur + 0.3;
  const leave = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
  const l = exit > 0 && t > leave ? clamp(ease('in(3)', t - leave, 0.4), 0, 1) : 0;
  const pop = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0));
  const k = clamp(ease('inOut(2)', t - drawAt, drawDur), 0, 1) * (1 - l);
  const hk = clamp(ease('out(3)', t - drawAt - drawDur * 0.9, 0.18), 0, 1) * (1 - l);
  const drift = clamp((t - landed) / max(1, leave - landed + 1), 0, 1);
  return (
    <Group
      id="stage"
      y={54}
      scale={(1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1))}
      opacity={0.3 + 0.7 * clamp(focus, 0, 1)}
      blur={(1 - clamp(focus, 0, 1)) * 10}
    >
      <Group id="frame" x={-960} y={-594}>
        <Path id="shaft" d={`M${ax},${ay} Q${cx},${cy} ${bx},${by}`} stroke="{md.sys.color.primary}" strokeWidth={7} trimEnd={k} opacity={k > 0.001 ? 1 : 0} />
        <Path
          id="head"
          d={`M${h1x},${h1y} L${bx},${by} L${h2x},${h2y}`}
          stroke="{md.sys.color.primary}"
          strokeWidth={7}
          trimEnd={hk}
          opacity={hk > 0.001 ? 1 : 0}
        />
        <Row
          id="note"
          x={lx}
          y={ly}
          paddingX={look === 'pill' ? 51.2 : 0}
          paddingY={look === 'pill' ? 20.48 : 0}
          radius={999}
          fill={look === 'pill' ? '{md.sys.color.primary}' : 'rgba(0, 0, 0, 0)'}
          scale={(0.6 + 0.4 * pop) * (1 - l * 0.2)}
          opacity={clamp(ease('out(2)', t - delay, 0.45), 0, 1) * (1 - l)}
        >
          <Text
            id="words"
            text={text}
            font="flex"
            tabular
            size={64}
            weight={700}
            lineHeight={1.15}
            letterSpacing={-0.01}
            w={620}
            wrap
            balance
            hug
            align="center"
            color={look === 'pill' ? '{md.sys.color.on-primary}' : '{md.sys.color.on-surface}'}
          />
        </Row>
      </Group>
    </Group>
  );
}
