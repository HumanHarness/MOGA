// <lower-third> (examples/motion/components/lower-third): who is speaking, at the bottom left (or right) of the
// title-safe area, on a plate that keeps it legible over any footage. The accent bar grows first, the plate wipes open
// from it, the name rises out of its mask a beat later and the role after it. It holds long enough to read both twice,
// then leaves in reverse, faster than it came: the words drop away, the plate wipes shut into the bar, the bar shrinks
// right behind it. Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// Each expression repeats the strap's timeline: the name `delay` + 0.22 s in, the role 0.14 s later; it holds to read
// both twice (or `hold` seconds), then leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":7.5}};
export const params = {
  name: { type: 'string', default: 'Ada Lovelace', group: 'Text', translate: true },
  role: { type: 'string', default: 'Analyst, Analytical Engine', group: 'Text', translate: true },
  side: { type: 'string', default: 'left', group: 'Look' },
  accent: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group
    id="strap"
    x={side === 'right' ? 844.8 : -844.8}
    y={410.4}
    scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
    opacity={(t) => 0.35 + 0.65 * clamp(focus, 0, 1)}
  >
    <Group
      id="wipe"
      clip
      x={(t) => {
        const tName = delay + 0.22;
        const tRole = delay + 0.36;
        const landed = (empty(role) ? tName : tRole) + 0.8;
        const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const open = clamp(ease('out(4)', t - delay - 0.08, 0.65) - (leaving > 0 ? ease('in(3)', leaving - 0.12, 0.38) : 0), 0, 1);
        return side === 'right' ? -open * size('row').w : 0;
      }}
      y={(t) => -size('row').h}
      w={(t) => {
        const tName = delay + 0.22;
        const tRole = delay + 0.36;
        const landed = (empty(role) ? tName : tRole) + 0.8;
        const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const open = clamp(ease('out(4)', t - delay - 0.08, 0.65) - (leaving > 0 ? ease('in(3)', leaving - 0.12, 0.38) : 0), 0, 1);
        return open * size('row').w;
      }}
      h={(t) => size('row').h}
    >
      {/* its elevation (level 2), seen only where the clip's square corners leave the rounded plate */}
      <Rect
        id="shade"
        x={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const open = clamp(ease('out(4)', t - delay - 0.08, 0.65) - (leaving > 0 ? ease('in(3)', leaving - 0.12, 0.38) : 0), 0, 1);
          return size('row').w / 2 - (side === 'right' ? (1 - open) * size('row').w : 0);
        }}
        y={(t) => size('row').h / 2 + 1}
        w={(t) => size('row').w}
        h={(t) => size('row').h}
        radius={16}
        fill="rgba(0, 0, 0, 0.3)"
        blur={1}
      />
      <Rect
        id="shade-wide"
        x={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const open = clamp(ease('out(4)', t - delay - 0.08, 0.65) - (leaving > 0 ? ease('in(3)', leaving - 0.12, 0.38) : 0), 0, 1);
          return size('row').w / 2 - (side === 'right' ? (1 - open) * size('row').w : 0);
        }}
        y={(t) => size('row').h / 2 + 2}
        w={(t) => size('row').w + 4}
        h={(t) => size('row').h + 4}
        radius={18}
        fill="rgba(0, 0, 0, 0.15)"
        blur={3}
      />
      <Rect
        id="plate"
        x={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const open = clamp(ease('out(4)', t - delay - 0.08, 0.65) - (leaving > 0 ? ease('in(3)', leaving - 0.12, 0.38) : 0), 0, 1);
          return size('row').w / 2 - (side === 'right' ? (1 - open) * size('row').w : 0);
        }}
        y={(t) => size('row').h / 2}
        w={(t) => size('row').w}
        h={(t) => size('row').h}
        radius={16}
        fill="{md.sys.color.surface-container-highest}"
      />
    </Group>
    <Row
      id="row"
      x={(t) => ((side === 'right' ? -1 : 1) * size('row').w) / 2}
      y={(t) => -size('row').h / 2}
      paddingLeft={side === 'right' ? 0 : 20}
      paddingRight={side === 'right' ? 20 : 0}
    >
      <Rect
        id="bar"
        when={side !== 'right'}
        w={10}
        h={empty(role) ? 67 : 110.5}
        radius={9999}
        fill={accent}
        scaleY={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const grow = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0);
          const shrink = leaving > 0 ? ease('in(3)', leaving - 0.16, 0.38) : 0;
          const k = max(0, grow - shrink);
          return k;
        }}
        y={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const grow = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0);
          const shrink = leaving > 0 ? ease('in(3)', leaving - 0.16, 0.38) : 0;
          const k = max(0, grow - shrink);
          return ((empty(role) ? 67 : 110.5) * (1 - k)) / 2;
        }}
        opacity={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const shrink = leaving > 0 ? ease('in(3)', leaving - 0.16, 0.38) : 0;
          return t - delay >= 0 ? clamp(1 - shrink, 0, 1) : 0;
        }}
      />
      <Column
        id="words"
        align={side}
        gap={6}
        paddingTop={26}
        paddingBottom={26}
        paddingLeft={side === 'right' ? 40 : 26}
        paddingRight={side === 'right' ? 26 : 40}
      >
        <Text
          id="name"
          text={name}
          font="flex"
          size={50}
          weight={700}
          lineHeight={1.1}
          letterSpacing={-0.01}
          color="{md.sys.color.on-surface}"
          split="words"
          stagger={0}
          unitMask
          unitY={(t, u, units) => {
            const tName = delay + 0.22;
            const tRole = delay + 0.36;
            const landed = (empty(role) ? tName : tRole) + 0.8;
            const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
            const leaving = exit > 0 ? t - out : -1;
            const r = ease('out(4)', t - tName, 0.8);
            const l = leaving > 0 ? ease('in(3)', leaving - 0.05, 0.38) : 0;
            return ((1 - r) * 1.05 + l * 1.05) * 1.1 * 50;
          }}
          unitOpacity={(t, u, units) => {
            const tName = delay + 0.22;
            const tRole = delay + 0.36;
            const landed = (empty(role) ? tName : tRole) + 0.8;
            const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
            const leaving = exit > 0 ? t - out : -1;
            const l = leaving > 0 ? ease('in(3)', leaving - 0.05, 0.38) : 0;
            return clamp(ease('out(2)', t - tName, 0.45) - l, 0, 1);
          }}
        />
        <Text
          id="role"
          when={!empty(role)}
          text={role}
          font="flex"
          size={30}
          weight={450}
          lineHeight={1.25}
          letterSpacing={0}
          color="{md.sys.color.on-surface-variant}"
          split="words"
          stagger={0}
          unitMask
          unitY={(t, u, units) => {
            const tName = delay + 0.22;
            const tRole = delay + 0.36;
            const landed = (empty(role) ? tName : tRole) + 0.8;
            const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
            const leaving = exit > 0 ? t - out : -1;
            const r = ease('out(4)', t - tRole, 0.8);
            const l = leaving > 0 ? ease('in(3)', leaving - 0, 0.38) : 0;
            return ((1 - r) * 1.05 + l * 1.05) * 1.25 * 30;
          }}
          unitOpacity={(t, u, units) => {
            const tName = delay + 0.22;
            const tRole = delay + 0.36;
            const landed = (empty(role) ? tName : tRole) + 0.8;
            const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
            const leaving = exit > 0 ? t - out : -1;
            const l = leaving > 0 ? ease('in(3)', leaving - 0, 0.38) : 0;
            return clamp(ease('out(2)', t - tRole, 0.45) - l, 0, 1);
          }}
        />
      </Column>
      <Rect
        id="bar-end"
        when={side === 'right'}
        w={10}
        h={empty(role) ? 67 : 110.5}
        radius={9999}
        fill={accent}
        scaleY={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const grow = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0);
          const shrink = leaving > 0 ? ease('in(3)', leaving - 0.16, 0.38) : 0;
          const k = max(0, grow - shrink);
          return k;
        }}
        y={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const grow = ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0);
          const shrink = leaving > 0 ? ease('in(3)', leaving - 0.16, 0.38) : 0;
          const k = max(0, grow - shrink);
          return ((empty(role) ? 67 : 110.5) * (1 - k)) / 2;
        }}
        opacity={(t) => {
          const tName = delay + 0.22;
          const tRole = delay + 0.36;
          const landed = (empty(role) ? tName : tRole) + 0.8;
          const read = max(3, 2 * max(1.5, 0.6 + (words(name) + words(role)) / 3 + (unitsOf(name) - words(name) + unitsOf(role) - words(role)) / 6));
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.56) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const shrink = leaving > 0 ? ease('in(3)', leaving - 0.16, 0.38) : 0;
          return t - delay >= 0 ? clamp(1 - shrink, 0, 1) : 0;
        }}
      />
    </Row>
  </Group>
);
