// <end-card> (examples/motion/components/end-card): the last card. The title rises out of its mask a word at a time,
// the action button springs up under it and the note follows; it holds with a very slow push in. `press` (keyed 0 → 1 →
// 0) squishes the button and shows its state layer. Sizes are at 1080p (1em = 1px), centred where it is placed.
//
// Each expression repeats the card's timeline: the title from `delay`, the button once the title has mostly landed,
// the note 0.35 s after it.
// prettier-ignore
export const meta = {"preview":{"duration":5}};
export const params = {
  title: { type: 'string', default: 'MOGA', group: 'Text', translate: true },
  action: { type: 'string', default: 'Try it free', group: 'Text', translate: true },
  note: { type: 'string', default: 'trymoga.app', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  press: { type: 'number', default: 0, group: 'Look' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Column
    id="block"
    align="center"
    scale={(t) => {
      const n = unitsOf(title);
      const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
      const titleIn = delay + each * max(0, n - 1) + 0.48;
      const tButton = titleIn;
      const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
      const drift = clamp((t - titleIn) / 6, 0, 1);
      return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Text
      id="title"
      text={title}
      font="flex"
      size={len(title) <= 12 ? 136 : len(title) <= 24 ? 104 : 80}
      weight={800}
      lineHeight={1.06}
      letterSpacing={-0.025}
      color="{md.sys.color.on-surface}"
      split="auto"
      unitMask
      unitY={(t, u, units) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return (1 - ease('out(4)', t - delay - u * each, 0.8)) * 1.05 * 1.06 * (len(title) <= 12 ? 136 : len(title) <= 24 ? 104 : 80);
      }}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return clamp(ease('out(2)', t - delay - u * each, 0.45), 0, 1);
      }}
    />
    <Rect id="button-gap" when={!empty(action)} w={0} h={64} />
    <Group id="button" when={!empty(action)} w={(t) => size('pill').w} h={104}>
      <Row
        id="pill"
        x={(t) => size('pill').w / 2}
        y={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          const g = ease('{md.sys.motion.spring.expressive.spatial.default}', t - tButton, 0);
          return 52 + (1 - g) * 24;
        }}
        h={104}
        paddingX={56}
        radius={9999}
        fill="{md.sys.color.primary}"
        scale={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          const g = ease('{md.sys.motion.spring.expressive.spatial.default}', t - tButton, 0);
          return (0.6 + 0.4 * g) * (1 - 0.06 * clamp(press, 0, 1));
        }}
        opacity={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          return clamp(ease('out(2)', t - tButton, 0.45), 0, 1);
        }}
      >
        <Text
          id="label"
          text={action}
          font="flex"
          size={40}
          weight={650}
          letterSpacing={0.005}
          color="{md.sys.color.on-primary}"
          opacity={(t) => {
            const n = unitsOf(title);
            const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
            const titleIn = delay + each * max(0, n - 1) + 0.48;
            const tButton = titleIn;
            const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
            return clamp(ease('out(2)', t - tButton - 0.12, 0.45), 0, 1);
          }}
        />
      </Row>
      {/* the state layer: on-primary over the fill, 12 % at a full press */}
      <Rect
        id="state"
        x={(t) => size('pill').w / 2}
        y={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          const g = ease('{md.sys.motion.spring.expressive.spatial.default}', t - tButton, 0);
          return 52 + (1 - g) * 24;
        }}
        w={(t) => size('pill').w}
        h={104}
        radius={9999}
        fill="{md.sys.color.on-primary}"
        scale={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          const g = ease('{md.sys.motion.spring.expressive.spatial.default}', t - tButton, 0);
          return (0.6 + 0.4 * g) * (1 - 0.06 * clamp(press, 0, 1));
        }}
        opacity={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          return 0.12 * clamp(press, 0, 1) * clamp(ease('out(2)', t - tButton, 0.45), 0, 1);
        }}
      />
    </Group>
    <Rect id="note-gap" when={!empty(note)} w={0} h={41.6} />
    <Text
      id="note"
      when={!empty(note)}
      text={note}
      font="flex"
      size={32}
      weight={450}
      lineHeight={1.27}
      letterSpacing={0}
      color="{md.sys.color.on-surface-variant}"
      opacity={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return clamp(ease('out(2)', t - tNote, 0.45), 0, 1);
      }}
      y={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return (1 - ease('out(3)', t - tNote, 0.6)) * 0.5 * 32;
      }}
    />
  </Column>
);
