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

export default () => {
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
  return (
    <Group id="root">
      <Layer id="frame" opacity={0.3 + 0.7 * clamp(focus, 0, 1)} x={-960} y={-594}>
        <Path id="shaft" d={`M${ax},${ay} Q${cx},${cy} ${bx},${by}`} opacity={k > 0.001 ? 1 : 0} stroke="{md.sys.color.primary}" strokeWidth={7} trimEnd={k} />
        <Path
          id="head"
          d={`M${h1x},${h1y} L${bx},${by} L${h2x},${h2y}`}
          opacity={hk > 0.001 ? 1 : 0}
          stroke="{md.sys.color.primary}"
          strokeWidth={7}
          trimEnd={hk}
        />
        <Row
          id="note"
          fill={look === 'pill' ? '{md.sys.color.primary}' : 'rgba(0, 0, 0, 0)'}
          opacity={clamp(ease('out(2)', t - delay, 0.45), 0, 1) * (1 - l)}
          paddingX={look === 'pill' ? 51.2 : 0}
          paddingY={look === 'pill' ? 20.48 : 0}
          radius={999}
          scale={(0.6 + 0.4 * pop) * (1 - l * 0.2)}
          x={lx}
          y={ly}
        >
          <Text
            id="words"
            align="center"
            balance={true}
            color={look === 'pill' ? '{md.sys.color.on-primary}' : '{md.sys.color.on-surface}'}
            font="flex"
            hug={true}
            letterSpacing={-0.01}
            lineHeight={1.15}
            size={64}
            tabular={true}
            text={text}
            w={620}
            weight={700}
            wrap={true}
          />
        </Row>
        <Draw id="draw" in={[ref('shaft'), ref('head'), ref('note')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Group>
  );
};
