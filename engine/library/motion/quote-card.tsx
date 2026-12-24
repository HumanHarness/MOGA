// <quote-card> (examples/motion/components/quote-card): a pull quote. The opening mark settles in on a spring, the
// words rise and sharpen in reading order, an underline sweeps under the marked words once the quote has landed (or
// follows `highlight` when it is keyed) and the attribution draws in beside a dash. It leaves lifting and fading, faster
// than it came. Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// Each expression repeats the card's timeline: the words from `delay` + 0.2 s, up to 2 s for the whole quote; the
// attribution as they land; it holds for its reading time (or `hold` seconds), then leaves with the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":7}};
export const params = {
  text: { type: 'string', default: 'Simple things should be simple, complex things should be possible.', group: 'Text', translate: true },
  by: { type: 'string', default: 'Alan Kay', group: 'Text', translate: true },
  mark: { type: 'string', default: '', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  highlight: { type: 'number', default: -1, group: 'Look' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Column
    id="block"
    align="center"
    y={(t) => {
      const nU = unitsOf(text);
      const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
      const tWords = delay + 0.2;
      const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
      const tBy = wordsIn;
      const tMark = wordsIn + 0.15;
      const landed = empty(by) ? wordsIn : tBy + 0.6;
      const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
      const leaving = exit > 0 ? t - out : -1;
      const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
      return -gone * 24;
    }}
    scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
    opacity={(t) => {
      const nU = unitsOf(text);
      const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
      const tWords = delay + 0.2;
      const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
      const tBy = wordsIn;
      const tMark = wordsIn + 0.15;
      const landed = empty(by) ? wordsIn : tBy + 0.6;
      const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
      const leaving = exit > 0 ? t - out : -1;
      const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - gone);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Group id="glyph-box" when={!cjk(text)} w={0} h={92.4}>
      <Group
        id="glyph"
        y={46.2}
        scale={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return 0.7 + 0.3 * ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 0);
        }}
        opacity={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return clamp(ease('out(2)', t - delay, 0.45) - gone, 0, 1);
        }}
      >
        <Text id="glyph-mark" y={19.8} text="“" font="flex" size={220} weight={800} lineHeight={0.6} color="{md.sys.color.primary}" />
      </Group>
    </Group>
    <Group id="glyph-cjk-box" when={cjk(text)} w={0} h={92.4}>
      <Group
        id="glyph-cjk"
        y={46.2}
        scale={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return 0.7 + 0.3 * ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay, 0);
        }}
        opacity={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return clamp(ease('out(2)', t - delay, 0.45) - gone, 0, 1);
        }}
      >
        <Text id="glyph-cjk-mark" y={19.8} text="「" font="flex" size={220} weight={800} lineHeight={0.6} color="{md.sys.color.primary}" />
      </Group>
    </Group>
    <Rect id="glyph-gap" w={0} h={17.6} />
    <Text
      id="body"
      text={text}
      font="flex"
      size={len(text) <= 40 ? 76 : len(text) <= 90 ? 60 : 48}
      weight={650}
      lineHeight={1.24}
      letterSpacing={-0.012}
      color="{md.sys.color.on-surface}"
      w={1382.4}
      wrap
      balance
      align="center"
      mark={mark}
      markColor="{md.sys.color.primary}"
      markProgress={(t) => {
        const nU = unitsOf(text);
        const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
        const tWords = delay + 0.2;
        const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
        const tBy = wordsIn;
        const tMark = wordsIn + 0.15;
        const landed = empty(by) ? wordsIn : tBy + 0.6;
        const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
        return highlight >= 0 ? clamp(highlight, 0, 1) : clamp(ease('inOut(3)', t - tMark, 0.7), 0, 1);
      }}
      split="auto"
      unitY={(t, u, units) => {
        const nU = unitsOf(text);
        const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
        const tWords = delay + 0.2;
        const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
        const tBy = wordsIn;
        const tMark = wordsIn + 0.15;
        const landed = empty(by) ? wordsIn : tBy + 0.6;
        const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
        return (1 - ease('out(3)', t - tWords - u * each, 0.6)) * 0.3 * (len(text) <= 40 ? 76 : len(text) <= 90 ? 60 : 48);
      }}
      unitOpacity={(t, u, units) => {
        const nU = unitsOf(text);
        const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
        const tWords = delay + 0.2;
        const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
        const tBy = wordsIn;
        const tMark = wordsIn + 0.15;
        const landed = empty(by) ? wordsIn : tBy + 0.6;
        const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
        return clamp(ease('out(2)', t - tWords - u * each, 0.45), 0, 1);
      }}
      unitBlur={(t, u, units) => {
        const nU = unitsOf(text);
        const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
        const tWords = delay + 0.2;
        const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
        const tBy = wordsIn;
        const tMark = wordsIn + 0.15;
        const landed = empty(by) ? wordsIn : tBy + 0.6;
        const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
        const r = ease('out(3)', t - tWords - u * each, 0.6);
        return r < 0.98 ? (1 - r) * 0.12 * (len(text) <= 40 ? 76 : len(text) <= 90 ? 60 : 48) : 0;
      }}
    />
    <Rect id="by-gap" when={!empty(by)} w={0} h={52} />
    <Row id="by" when={!empty(by)} gap={18}>
      <Rect
        id="dash"
        w={48}
        h={4}
        radius={9999}
        fill="{md.sys.color.outline}"
        scaleX={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return clamp(ease('inOut(3)', t - tBy, 0.7), 0, 1);
        }}
        x={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return 24 * (1 - clamp(ease('inOut(3)', t - tBy, 0.7), 0, 1));
        }}
      />
      <Text
        id="name"
        text={by}
        font="flex"
        size={34}
        weight={500}
        lineHeight={1.27}
        letterSpacing={0}
        color="{md.sys.color.on-surface-variant}"
        opacity={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return clamp(ease('out(2)', t - tBy - 0.12, 0.45), 0, 1);
        }}
        x={(t) => {
          const nU = unitsOf(text);
          const each = nU > 1 ? min(cjk(text) ? 0.035 : 0.055, 2 / (nU - 1)) : 0;
          const tWords = delay + 0.2;
          const wordsIn = tWords + each * max(0, nU - 1) + 0.36;
          const tBy = wordsIn;
          const tMark = wordsIn + 0.15;
          const landed = empty(by) ? wordsIn : tBy + 0.6;
          const read = max(1.5, 0.6 + (words(text) + words(by)) / 3 + (unitsOf(text) - words(text) + unitsOf(by) - words(by)) / 6);
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - 0.45) : landed + read;
          const leaving = exit > 0 ? t - out : -1;
          const gone = leaving > 0 ? ease('in(3)', leaving, 0.38) : 0;
          return (1 - ease('out(3)', t - tBy - 0.12, 0.6)) * -0.4 * 34;
        }}
      />
    </Row>
  </Column>
);
