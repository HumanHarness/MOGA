import LaptopFrameScreen from './screen.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  finish: { type: 'string', default: 'silver', group: 'Look' },
  open: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'open', group: 'Timing' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 800, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="lid-graphite"
      fill="linear-gradient(180deg, #8d9096, #4a4d52)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW;
      }}
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="bezel-graphite"
      fill="#0b0b0c"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH - 2 * max(1, lidW * 0.0025);
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW - 2 * max(1, lidW * 0.0025);
      }}
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="lid-silver"
      fill="linear-gradient(180deg, #f4f5f7, #c9ccd1)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW;
      }}
      when={finish === 'silver'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="bezel-silver"
      fill="#0d0d0e"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH - 2 * max(1, lidW * 0.0025);
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW - 2 * max(1, lidW * 0.0025);
      }}
      when={finish === 'silver'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="lid-titanium"
      fill="linear-gradient(180deg, #d9d2c7, #a59c8f)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW;
      }}
      when={finish === 'titanium'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="bezel-titanium"
      fill="#0c0b0a"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH - 2 * max(1, lidW * 0.0025);
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW - 2 * max(1, lidW * 0.0025);
      }}
      when={finish === 'titanium'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="lid-midnight"
      fill="linear-gradient(180deg, #5a6273, #2b313d)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW;
      }}
      when={finish === 'midnight'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="bezel-midnight"
      fill="#08090b"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH - 2 * max(1, lidW * 0.0025);
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW - 2 * max(1, lidW * 0.0025);
      }}
      when={finish === 'midnight'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="lid-blue"
      fill="linear-gradient(180deg, #9fb2c9, #5d7290)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW;
      }}
      when={finish === 'blue'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <Rect
      id="bezel-blue"
      fill="#0a0c10"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH - 2 * max(1, lidW * 0.0025);
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return max(0, r * 0.25 - max(1, lidW * 0.0025));
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r - max(1, lidW * 0.0025);
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW - 2 * max(1, lidW * 0.0025);
      }}
      when={finish === 'blue'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
    <LaptopFrameScreen
      id="screen"
      height={height}
      opacity={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return clamp((o - 0.35) / 0.4, 0, 1);
      }}
      screen={screen}
      scroll={scroll}
      src={src}
      srcH={srcH}
      srcW={srcW}
      width={width}
      y={(t) => {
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
        return -lidH + sTop + sh / 2;
      }}
    />
    <Ellipse
      id="camera"
      fill="#050608"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW * 0.0075;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW * 0.0075;
      }}
      y={(t) => {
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
        return -lidH + sTop / 2;
      }}
    />
    <Rect
      id="glare"
      fill="linear-gradient(140deg, rgba(255, 255, 255, 1) 0%, rgba(255, 255, 255, 0) 38%)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidH;
      }}
      opacity={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return 0.1 + 0.06 * (1 - o);
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r * 0.25;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return r;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lidW;
      }}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return -lidH / 2;
      }}
    />
  </Group>
);
