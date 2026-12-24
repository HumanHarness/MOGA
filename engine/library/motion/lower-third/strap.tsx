export const params = {
  name: { type: 'string', default: 'Ada Lovelace', group: 'Text', translate: true },
  role: { type: 'string', default: 'Analyst, Analytical Engine', group: 'Text', translate: true },
  side: { type: 'string', default: 'left', group: 'Look' },
  accent: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Layer
      id="wipe"
      clip={true}
      h={(t) => size('row').h}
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
    >
      {/* its elevation (level 2), seen only where the clip's square corners leave the rounded plate */}
      <Rect
        id="shade"
        blur={1}
        fill="rgba(0, 0, 0, 0.3)"
        h={(t) => size('row').h}
        radius={16}
        w={(t) => size('row').w}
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
      />
      <Rect
        id="shade-wide"
        blur={3}
        fill="rgba(0, 0, 0, 0.15)"
        h={(t) => size('row').h + 4}
        radius={18}
        w={(t) => size('row').w + 4}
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
      />
      <Rect
        id="plate"
        fill="{md.sys.color.surface-container-highest}"
        h={(t) => size('row').h}
        radius={16}
        w={(t) => size('row').w}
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
      />
      <Draw id="draw" in={[ref('shade'), ref('shade-wide'), ref('plate')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Row
      id="row"
      paddingLeft={side === 'right' ? 0 : 20}
      paddingRight={side === 'right' ? 20 : 0}
      x={(t) => ((side === 'right' ? -1 : 1) * size('row').w) / 2}
      y={(t) => -size('row').h / 2}
    >
      <Rect
        id="bar"
        fill={accent}
        h={empty(role) ? 67 : 110.5}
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
        radius={9999}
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
        w={10}
        when={side !== 'right'}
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
      />
      <Column
        id="words"
        align={side}
        gap={6}
        paddingBottom={26}
        paddingLeft={side === 'right' ? 40 : 26}
        paddingRight={side === 'right' ? 26 : 40}
        paddingTop={26}
      >
        <Text
          id="name"
          color="{md.sys.color.on-surface}"
          font="flex"
          letterSpacing={-0.01}
          lineHeight={1.1}
          size={50}
          split="words"
          stagger={0}
          text={name}
          unitMask={true}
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
          weight={700}
        />
        <Text
          id="role"
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          letterSpacing={0}
          lineHeight={1.25}
          size={30}
          split="words"
          stagger={0}
          text={role}
          unitMask={true}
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
          weight={450}
          when={!empty(role)}
        />
      </Column>
      <Rect
        id="bar-end"
        fill={accent}
        h={empty(role) ? 67 : 110.5}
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
        radius={9999}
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
        w={10}
        when={side === 'right'}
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
      />
    </Row>
  </Group>
);
