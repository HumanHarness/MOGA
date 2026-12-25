import StepFlowBox from './box.tsx';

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

export default () => {
  const n = items.length;
  const each = max(0.3, every);
  const runAt = delay + 0.2 + n * 0.1 + 0.35;
  const landed = active >= 0 ? delay + 1 : runAt + each * (n - 1) + 0.6;
  const leave = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
  const l = exit > 0 && t > leave ? clamp(ease('in(3)', t - leave, 0.4), 0, 1) : 0;
  return (
    <Group id="root">
      <StepFlowBox
        id="box"
        active={active}
        delay={delay}
        details={details}
        every={every}
        height={height}
        items={items}
        opacity={(0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l)}
        room={room}
        width={width}
        x={-width / 2}
        y={-height / 2 - height * 0.05}
      />
    </Group>
  );
};
