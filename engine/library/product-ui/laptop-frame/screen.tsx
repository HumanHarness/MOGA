import LaptopFrameScreenShown from './screen-shown.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 800, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="screen-shape"
      fill="#fff"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        const side = lidW * 0.018;
        const sTop = lidW * 0.026;
        const sw = lidW - 2 * side;
        const sh = lidH - sTop - lidW * 0.03;
        return sh;
      }}
      off={true}
      radius={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        const side = lidW * 0.018;
        const sTop = lidW * 0.026;
        const sw = lidW - 2 * side;
        const sh = lidH - sTop - lidW * 0.03;
        return sw;
      }}
    />
    <LaptopFrameScreenShown
      id="screen-shown"
      height={height}
      matte={ref('screen-shape')}
      screen={screen}
      scroll={scroll}
      src={src}
      srcH={srcH}
      srcW={srcW}
      width={width}
    />
  </Group>
);
