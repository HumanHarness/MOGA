export const params = {
  text: { type: 'string', default: 'Simple things should be simple, complex things should be possible.', group: 'Text', translate: true },
  by: { type: 'string', default: 'Alan Kay', group: 'Text', translate: true },
  mark: { type: 'string', default: '', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Layer
      id="glyph-cjk"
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
      y={46.2}
    >
      <Text id="glyph-cjk-mark" color="{md.sys.color.primary}" font="flex" lineHeight={0.6} size={220} text="「" weight={800} y={19.8} />
      <Draw id="draw" in={[ref('glyph-cjk-mark')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
