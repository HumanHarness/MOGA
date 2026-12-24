// <list-reveal> (examples/motion/components/list-reveal): a list that builds one point at a time. The heading rises in,
// then each item's marker pops on the fast spring and its line rises a beat later, the next item only once the eye has
// read the last (its reading time, 0.5–1.2 s, unless `pace` says otherwise). Keyframe `active` to walk through the items
// as a voice talks about each: the one spoken of keeps full strength on a tonal pill, the others step back. Sizes are at
// 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// `items.map` draws a row for each item (row-0, row-1, …); `sum(items, …)` adds up what the items before one take, which
// is when it starts. Each expression repeats the list's timeline: the heading `delay` seconds in, the first item half a
// second later; it holds to read the list again (or `hold` seconds), then leaves top first so it is gone at the
// element's end.
import ListRevealFrame from './list-reveal/frame.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":7.5}};

export const params = {
  items: { type: 'list', default: ['Place one element', 'Key what it exposes', 'Tweak it from feedback'], group: 'Text', translate: true },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  marker: { type: 'string', default: 'dot', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  pace: { type: 'number', default: 0, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  active: { type: 'number', default: -1, group: 'Look' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Column
    id="block"
    align="center"
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
    opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
    scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
  >
    <Text
      id="head"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={-0.02}
      lineHeight={1.1}
      size={72}
      split="auto"
      text={title}
      unitMask={true}
      unitOpacity={(t, u, units) => {
        const base = delay + (empty(title) ? 0 : 0.5);
        const landed =
          base +
          sum(items, (it, j) =>
            j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
          ) +
          0.8;
        const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const l = leaving > 0 ? ease('in(3)', leaving - 0.04 * items.length, 0.38) : 0;
        return clamp(ease('out(2)', t - delay - u * 0.05, 0.45) - l, 0, 1);
      }}
      unitY={(t, u, units) => {
        const base = delay + (empty(title) ? 0 : 0.5);
        const landed =
          base +
          sum(items, (it, j) =>
            j < items.length - 1 ? (pace > 0 ? pace : clamp(max(1.5, 0.6 + words(it) / 3 + (unitsOf(it) - words(it)) / 6) * 0.6, 0.5, 1.2)) : 0,
          ) +
          0.8;
        const read = max(2, 0.6 * max(1.5, 0.6 + sum(items, (it, j) => words(it)) / 3 + sum(items, (it, j) => unitsOf(it) - words(it)) / 6));
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + min(read, 1.5), duration - (0.45 + 0.04 * items.length)) : landed + read;
        const leaving = exit > 0 ? t - out : -1;
        const l = leaving > 0 ? ease('in(3)', leaving - 0.04 * items.length, 0.38) : 0;
        const r = ease('out(4)', t - delay - u * 0.05, 0.8);
        return ((1 - r) * 1.05 - l * 1.05) * 1.1 * 72;
      }}
      w={1536}
      weight={800}
      when={!empty(title)}
      wrap={true}
    />
    <Rect id="head-gap" h={50.4} w={0} when={!empty(title)} />
    <ListRevealFrame
      id="frame"
      active={active}
      delay={delay}
      exit={exit}
      h={(t) => size('frame/list').h}
      hold={hold}
      items={items}
      marker={marker}
      pace={pace}
      title={title}
      w={(t) => size('frame/list').w}
    />
  </Column>
);
