import LaptopFrameLid from './lid.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  finish: { type: 'string', default: 'silver', group: 'Look' },
  open: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'open', group: 'Timing' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 800, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* its shadow on the floor */}
    <Ellipse
      id="floor"
      blur={18}
      fill="light-dark(rgba(0, 0, 0, 0.544), rgba(0, 0, 0, 0.867))"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 1.4;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.88;
      }}
      when={shadow > 0}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH * 0.6 + baseH * 0.7;
      }}
    />
    {/* the lid, swinging up about its hinge */}
    <LaptopFrameLid
      id="lid"
      enter={enter}
      finish={finish}
      height={height}
      open={open}
      perspective={2600}
      rotateX={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return -92 + 92 * o;
      }}
      screen={screen}
      scroll={scroll}
      src={src}
      srcH={srcH}
      srcW={srcW}
      when={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return -92 + 92 * o > -90;
      }}
      width={width}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH;
      }}
    />
    {/* the base, its thumb scoop, and the lid's shade on it while it is closing */}
    <Rect
      id="base-graphite"
      fill="linear-gradient(180deg, #8d9096 0%, #4a4d52 35%, #202225 100%)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH / 2;
      }}
    />
    <Rect
      id="scoop-graphite"
      fill="linear-gradient(180deg, #202225, #4a4d52)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.38;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH * 0.19;
      }}
    />
    <Rect
      id="base-silver"
      fill="linear-gradient(180deg, #f4f5f7 0%, #c9ccd1 35%, #8e9298 100%)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      when={finish === 'silver'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH / 2;
      }}
    />
    <Rect
      id="scoop-silver"
      fill="linear-gradient(180deg, #8e9298, #c9ccd1)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.38;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
      when={finish === 'silver'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH * 0.19;
      }}
    />
    <Rect
      id="base-titanium"
      fill="linear-gradient(180deg, #d9d2c7 0%, #a59c8f 35%, #5f584f 100%)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      when={finish === 'titanium'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH / 2;
      }}
    />
    <Rect
      id="scoop-titanium"
      fill="linear-gradient(180deg, #5f584f, #a59c8f)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.38;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
      when={finish === 'titanium'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH * 0.19;
      }}
    />
    <Rect
      id="base-midnight"
      fill="linear-gradient(180deg, #5a6273 0%, #2b313d 35%, #12151b 100%)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      when={finish === 'midnight'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH / 2;
      }}
    />
    <Rect
      id="scoop-midnight"
      fill="linear-gradient(180deg, #12151b, #2b313d)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.38;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
      when={finish === 'midnight'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH * 0.19;
      }}
    />
    <Rect
      id="base-blue"
      fill="linear-gradient(180deg, #9fb2c9 0%, #5d7290 35%, #2c3a50 100%)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH;
      }}
      radiusTopLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      radiusTopRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.15;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      when={finish === 'blue'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH / 2;
      }}
    />
    <Rect
      id="scoop-blue"
      fill="linear-gradient(180deg, #2c3a50, #5d7290)"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.38;
      }}
      radiusBottomLeft={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      radiusBottomRight={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.19;
      }}
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
      when={finish === 'blue'}
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH + baseH * 0.19;
      }}
    />
    <Rect
      id="shade"
      fill="linear-gradient(0deg, rgba(0, 0, 0, 1), rgba(0, 0, 0, 0))"
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.4;
      }}
      opacity={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return 1 - pow(1 - 0.25 * (1 - o), 2.2);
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
        return top + lidH - baseH * 0.2;
      }}
    />
  </Group>
);
