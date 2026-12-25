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
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    scale={(t) => {
      const n = unitsOf(title);
      const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
      const titleIn = delay + each * max(0, n - 1) + 0.48;
      const tButton = titleIn;
      const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
      const drift = clamp((t - titleIn) / 6, 0, 1);
      return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
  >
    <Text
      id="title"
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={-0.025}
      lineHeight={1.06}
      size={len(title) <= 12 ? 136 : len(title) <= 24 ? 104 : 80}
      split="auto"
      text={title}
      unitMask={true}
      unitOpacity={(t, u, units) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return clamp(ease('out(2)', t - delay - u * each, 0.45), 0, 1);
      }}
      unitY={(t, u, units) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return (1 - ease('out(4)', t - delay - u * each, 0.8)) * 1.05 * 1.06 * (len(title) <= 12 ? 136 : len(title) <= 24 ? 104 : 80);
      }}
      weight={800}
    />
    <Rect id="button-gap" h={64} w={0} when={!empty(action)} />
    <Layer id="button" h={104} w={(t) => size('pill').w} when={!empty(action)}>
      <Row
        id="pill"
        fill="{md.sys.color.primary}"
        h={104}
        opacity={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          return clamp(ease('out(2)', t - tButton, 0.45), 0, 1);
        }}
        paddingX={56}
        radius={9999}
        scale={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          const g = ease('{md.sys.motion.spring.expressive.spatial.default}', t - tButton, 0);
          return (0.6 + 0.4 * g) * (1 - 0.06 * clamp(press, 0, 1));
        }}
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
      >
        <Text
          id="label"
          color="{md.sys.color.on-primary}"
          font="flex"
          letterSpacing={0.005}
          opacity={(t) => {
            const n = unitsOf(title);
            const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
            const titleIn = delay + each * max(0, n - 1) + 0.48;
            const tButton = titleIn;
            const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
            return clamp(ease('out(2)', t - tButton - 0.12, 0.45), 0, 1);
          }}
          size={40}
          text={action}
          weight={650}
        />
      </Row>
      {/* the state layer: on-primary over the fill, 12 % at a full press */}
      <Rect
        id="state"
        fill="{md.sys.color.on-primary}"
        h={104}
        opacity={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          return 0.12 * clamp(press, 0, 1) * clamp(ease('out(2)', t - tButton, 0.45), 0, 1);
        }}
        radius={9999}
        scale={(t) => {
          const n = unitsOf(title);
          const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
          const titleIn = delay + each * max(0, n - 1) + 0.48;
          const tButton = titleIn;
          const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
          const g = ease('{md.sys.motion.spring.expressive.spatial.default}', t - tButton, 0);
          return (0.6 + 0.4 * g) * (1 - 0.06 * clamp(press, 0, 1));
        }}
        w={(t) => size('pill').w}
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
      />
      <Draw id="draw" in={[ref('pill'), ref('state')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Rect id="note-gap" h={41.6} w={0} when={!empty(note)} />
    <Text
      id="note"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      letterSpacing={0}
      lineHeight={1.27}
      opacity={(t) => {
        const n = unitsOf(title);
        const each = n > 1 ? min(cjk(title) ? 0.035 : 0.055, 0.6 / (n - 1)) : 0;
        const titleIn = delay + each * max(0, n - 1) + 0.48;
        const tButton = titleIn;
        const tNote = (empty(action) ? titleIn : tButton + 0.3) + 0.05;
        return clamp(ease('out(2)', t - tNote, 0.45), 0, 1);
      }}
      size={32}
      text={note}
      weight={450}
      when={!empty(note)}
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
