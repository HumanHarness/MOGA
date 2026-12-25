import MarkerTextBlock from './block.tsx';

export const params = {
  text: { type: 'string', default: 'Edit once, ship everywhere', group: 'Text', translate: true },
  marks: { type: 'list', default: ['once', 'everywhere'], group: 'Text', translate: true },
  style: { type: 'string', default: 'highlight', group: 'Look' },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 0.6, min: 0.2, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <MarkerTextBlock
      id="block"
      align={align}
      delay={delay}
      exit={exit}
      gap={gap}
      hold={hold}
      marks={marks}
      opacity={clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
      size={size}
      style={style}
      text={text}
      y={-54}
    />
  </Group>
);
