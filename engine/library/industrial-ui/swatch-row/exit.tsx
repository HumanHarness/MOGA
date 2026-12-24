import SwatchRowBox from './box.tsx';

export const params = {
  labels: { type: 'list', default: ['yellow', 'ice', 'amber', 'lime'], group: 'Swatches' },
  colours: { type: 'list', default: ['#FFFA00', '#7DE6FF', '#FFB31F', '#B8FF3D'], group: 'Swatches' },
  active: { type: 'number', default: -1, group: 'Look' },
  showNames: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  side: { type: 'number', default: 140, group: 'Box' },
  gap: { type: 'number', default: 28, group: 'Box' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 200, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <SwatchRowBox
      id="box"
      active={active}
      colours={colours}
      gap={gap}
      ink2={ink2}
      labels={labels}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      rate={rate}
      showNames={showNames}
      side={side}
      trace={trace}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    />
  </Group>
);
