// <keyword-captions> (examples/kinetic-type/components/keyword-captions): captions that land word by word as they are
// said, one caption at a time, with the [bracketed] keywords set 18 % larger, popping in on a fast spring and swept with
// a highlighter. Each caption starts on its cue (or once the one before has been said) and is cut by the next; the last
// fades as the element ends. 72 px at 1080p unless `size`, 11 % above the foot of the frame or centred (`place`, the
// stage's position), raised `lift`
// lines.
//
// The converter does the stage's parsing and timing: `units` is every caption's words in order (a keyword without its
// brackets), `info` each unit's "caption,said at,keyword,space before" and `spans` each caption's "from,to" in seconds.
// One Row lays out the caption on screen (the others' units are not drawn, so they take no room); a unit is a Row of
// its own (its space and a keyword's margins as padding) around its word and, for a keyword, the highlighter.
// prettier-ignore
export const meta = {"preview":{"duration":6}};

export const params = {
  units: { type: 'list', default: [], group: 'Text' },
  info: { type: 'list', default: [], group: 'Text' },
  spans: { type: 'list', default: [], group: 'Timing' },
  size: { type: 'number', default: 72, min: 0, max: 320, group: 'Look' },
  place: { type: 'string', default: 'bottom', group: 'Look' },
  lift: { type: 'number', default: 0, group: 'Look' },
};

export default () => (
  <Group id="captions">
    <Text id="space" font="flex" letterSpacing={-0.01} opacity={0} size={(t) => (size > 0 ? size : 72)} text="M M" weight={800} />
    <Text id="nospace" font="flex" letterSpacing={-0.01} opacity={0} size={(t) => (size > 0 ? size : 72)} text="MM" weight={800} />
    <Row
      id="line"
      align="center"
      opacity={(t) => {
        const cur = sum(spans, (sp, j) => (num(sp, 0) <= t && t < num(sp, 1) ? j + 1 : 0)) - 1;
        const l =
          cur === spans.length - 1 && duration > 0 ? clamp(ease('in(3)', t - (sum(spans, (sp, j) => (j === cur ? num(sp, 1) : 0)) - 0.35), 0.38), 0, 1) : 0;
        return 1 - l;
      }}
      y={(t) => (place === 'center' ? 0 : 421 - (size > 0 ? size : 72) * 0.625) - lift * (size > 0 ? size : 72)}
    >
      {units.map((item, i) => (
        <Row
          id="unit"
          paddingLeft={(t) =>
            (num(info[i], 3) > 0 ? size('space').w - size('nospace').w : 0) + (num(info[i], 2) > 0 ? (size > 0 ? size : 72) * 1.18 * 0.16 : 0)
          }
          paddingRight={(t) => (num(info[i], 2) > 0 ? (size > 0 ? size : 72) * 1.18 * 0.16 : 0)}
          when={(t) => {
            const cur = sum(spans, (sp, j) => (num(sp, 0) <= t && t < num(sp, 1) ? j + 1 : 0)) - 1;
            return num(info[i], 0) === cur;
          }}
        >
          <Layer id="box" h={(t) => (size > 0 ? size : 72) * 1.25} w={(t) => size('word').w}>
            <Rect
              id="mark"
              fill="{md.sys.color.primary-container}"
              h={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
                return fs * 1.18 * 0.96 * (0.5 + 0.5 * g);
              }}
              opacity={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                return clamp(ease('out(2)', s, 0.12), 0, 1);
              }}
              radius={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
                return fs * 1.18 * 0.18 * (0.5 + 0.5 * g);
              }}
              w={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
                const m = clamp(ease('out(3)', s - 0.06, 0.3), 0, 1);
                return (size('word').w + fs * 1.18 * 0.28) * m * (0.5 + 0.5 * g);
              }}
              when={num(info[i], 2) > 0}
              x={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1));
                const m = clamp(ease('out(3)', s - 0.06, 0.3), 0, 1);
                const w = (size('word').w + fs * 1.18 * 0.28) * m;
                return size('word').w / 2 + (-fs * 1.18 * 0.14 + w / 2 - size('word').w / 2) * (0.5 + 0.5 * g);
              }}
              y={(t) => (size > 0 ? size : 72) * (0.625 + 1.18 * 0.03 - 0.063)}
            />
            <Text
              id="word"
              color={num(info[i], 2) > 0 ? '{md.sys.color.on-primary-container}' : '{md.sys.color.on-surface}'}
              font="flex"
              hug={true}
              letterSpacing={-0.01}
              opacity={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                return clamp(ease('out(2)', s, key > 0 ? 0.12 : 0.15), 0, 1);
              }}
              scale={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                return key > 0
                  ? 0.5 + 0.5 * max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 1))
                  : 0.85 + 0.15 * min(1.05, max(0, ease('{md.sys.motion.spring.expressive.spatial.default}', s, 1)));
              }}
              size={(t) => (size > 0 ? size : 72) * (num(info[i], 2) > 0 ? 1.18 : 1)}
              text={item}
              weight={800}
              x={(t) => size('word').w / 2}
              y={(t) => {
                const fs = size > 0 ? size : 72;
                const key = num(info[i], 2);
                const s = t - num(info[i], 1);
                const g = max(0, ease('{md.sys.motion.spring.expressive.spatial.default}', s, 1));
                return key > 0 ? fs * (0.625 - 0.063) : fs * 0.625 + (1 - min(1, g)) * 0.25 * fs;
              }}
            />
            <Draw id="draw" in={[ref('mark'), ref('word')]} />
            <Output id="out" in={ref('draw')} />
          </Layer>
        </Row>
      ))}
    </Row>
  </Group>
);
