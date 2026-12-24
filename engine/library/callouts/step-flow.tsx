// <step-flow> (examples/callouts/components/step-flow): a process as numbered steps in a row. Each step pops in unlit,
// left to right; then a line runs from one to the next, lighting each as it arrives. Keyframe `active` (0, 1, 2…) to
// walk through the steps with a voice instead, and `focus` to push it back. It fills a `width` × `height` box centred
// where it is placed (the stage's element box), its type scaled with the box (designed at 1600 × 600).
//
// The stage takes its steps as one string ("Write: a sentence, Render: in the cloud"); the converter splits it into
// `items` (the labels) and `details` (`listed` in engine/convert.ts). The steps and their details are two `map`s, as a
// text is only ever its own list's item; `room` is 1 when any step has a detail (`implied`). The stage's start is
// `delay`. Each step pops in 0.1 s after the one before from `delay` seconds in, the flow starts once they have and
// reaches a step every `every` seconds on an in-out glide; it holds 1.5 s at least (or `hold` seconds) and leaves so it
// is gone at the element's end. An unlit label is at 0.82, as light in linear light as the stage's 0.62 in sRGB.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  items: { type: 'list', default: ['Write', 'Render', 'Share'], group: 'Text', translate: true },
  details: { type: 'list', default: ['a sentence', 'in the cloud', 'one link'], group: 'Text', translate: true },
  room: { type: 'number', default: 1, min: 0, max: 1, group: 'Text' },
  every: { type: 'number', default: 0.8, min: 0.3, group: 'Timing' },
  active: { type: 'number', default: -1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 600, min: 1, group: 'Box' },
};

export default function StepFlow() {
  const sc = max(0.25, min(width / 1600, height / 600));
  const n = items.length;
  const col = width / max(1, n);
  const d = min(150 * sc, col * 0.42);
  const blockH = d + 28 * sc + 56 * sc * 1.2 + (room > 0 ? 12 * sc + 38 * sc * 1.25 * 2 : 0);
  const cy = (height - blockH) / 2 + d / 2;
  const each = max(0.3, every);
  const runAt = delay + 0.2 + n * 0.1 + 0.35;
  const landed = active >= 0 ? delay + 1 : runAt + each * (n - 1) + 0.6;
  const leave = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
  const l = exit > 0 && t > leave ? clamp(ease('in(3)', t - leave, 0.4), 0, 1) : 0;
  const drift = clamp((t - landed) / max(1, leave - landed + 1), 0, 1);
  // how far the flow has run: -1 before the first step lights, n - 1 once the last has
  const prog =
    active >= 0 ? min(n - 1, active) : sum(items, (item, j) => clamp(ease('inOut(2)', t - runAt - j * each, j === 0 ? 0.25 : min(0.6, each * 0.7)), 0, 1)) - 1;
  return (
    <Group
      id="stage"
      y={height * 0.05 + l * 40 * sc}
      scale={(1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1))}
      opacity={(0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l)}
      blur={(1 - clamp(focus, 0, 1)) * 10 * sc}
    >
      <Group id="box" x={-width / 2} y={-height / 2 - height * 0.05}>
        {items.map((item, i) => (
          <Group id="step">
            {/* the line on to the next step, filling as the flow runs along it */}
            <Group id="track" when={i < n - 1} opacity={clamp(ease('out(2)', t - (delay + i * 0.1) - 0.1, 0.45), 0, 1)}>
              <Rect
                id="track-bed"
                x={col * (i + 1)}
                y={cy}
                w={max(0, col - d - 36 * sc)}
                h={8 * sc}
                radius={999}
                fill="{md.sys.color.surface-container-highest}"
              />
              <Rect
                id="track-fill"
                x={col * (i + 0.5) + d / 2 + 18 * sc + (max(0, col - d - 36 * sc) * clamp(prog - i, 0, 1)) / 2}
                y={cy}
                w={max(0, col - d - 36 * sc) * clamp(prog - i, 0, 1)}
                h={8 * sc}
                radius={999}
                fill="{md.sys.color.primary}"
              />
            </Group>
            {/* the node: unlit until the flow reaches it, then it springs */}
            <Group
              id="node"
              x={col * (i + 0.5)}
              y={cy}
              scale={
                max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - (delay + i * 0.1), 0)) *
                (prog >= i - 0.001
                  ? 0.88 +
                    0.12 *
                      (active >= 0
                        ? 1
                        : max(
                            0,
                            ease('{md.sys.motion.spring.expressive.spatial.fast}', t - (runAt + i * each + (i === 0 ? 0.25 : min(0.6, each * 0.7))) + 0.12, 0),
                          ))
                  : 1)
              }
              opacity={clamp(ease('out(2)', t - (delay + i * 0.1), 0.45), 0, 1)}
            >
              <Ellipse id="disc" w={d} h={d} fill={(t) => (prog >= i - 0.001 ? '{md.sys.color.primary}' : '{md.sys.color.surface-container-highest}')} />
              <Text
                id="number"
                text="{}"
                value={i + 1}
                digits={0}
                font="flex"
                tabular
                size={d * 0.46}
                weight={700}
                lineHeight={1.27}
                color={(t) => (prog >= i - 0.001 ? '{md.sys.color.on-primary}' : '{md.sys.color.on-surface-variant}')}
              />
            </Group>
            <Text
              id="label"
              text={item}
              font="flex"
              tabular
              size={56 * sc}
              weight={700}
              lineHeight={1.27}
              w={col * 0.96}
              wrap
              balance
              align="center"
              color="{md.sys.color.on-surface}"
              x={col * (i + 0.5)}
              y={cy + d / 2 + 28 * sc + size('label').h / 2}
              opacity={clamp(ease('out(2)', t - (delay + i * 0.1), 0.45), 0, 1) * (prog >= i - 0.001 ? 1 : 0.82)}
            />
          </Group>
        ))}
        {details.map((detail, i) => (
          <Text
            id="detail"
            text={detail}
            font="flex"
            tabular
            size={38 * sc}
            weight={400}
            lineHeight={1.25}
            w={col * 0.92}
            wrap
            balance
            align="center"
            color="{md.sys.color.on-surface-variant}"
            x={col * (i + 0.5)}
            y={cy + d / 2 + 28 * sc + 56 * sc * 1.2 + 12 * sc + size('detail').h / 2}
            opacity={clamp(ease('out(2)', t - (delay + i * 0.1) - 0.15, 0.45), 0, 1)}
          />
        ))}
      </Group>
    </Group>
  );
}
