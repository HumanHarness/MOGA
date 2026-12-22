// <laptop-frame> (examples/product-ui/components/laptop-frame): a screenshot on a laptop: the lid (its screen 16 : 10)
// in one of five finishes on a base a little wider, the screenshot scrolled `scroll` px (at its own width), a camera
// and a soft glare, a shadow on the floor. It opens (the lid swinging up from flat), or rises, into place and can be
// tilted. It fills a `width` × `height` box centred where it is placed (the stage's element box), as large as fits.
//
// The screenshot is `src`, a path from the converted file, and `srcW` × `srcH` its size in pixels, which the
// converter reads from the file (`valued`, `implied` in engine/convert.ts). The lid turns about its hinge in its own
// perspective (the stage's is the whole box's, so the swing differs a little while it opens); its glare keeps the
// open lid's angle. Shadows are black at the opacity that darkens in linear light as the stage's sRGB blend does.
// prettier-ignore
export const meta = {"preview":{"duration":6}};
export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  finish: { type: 'string', default: 'silver', group: 'Look' },
  open: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  tiltX: { type: 'number', default: 0, group: 'Look' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'open', group: 'Timing' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 800, min: 1, group: 'Box' },
};

export default () => (
  <Group
    id="rig"
    y={(t) => {
      const lw = min(width, height / 0.66);
      const lidW = lw * 0.8;
      const lidH = lw * 0.8 * 0.655;
      const baseH = lw * 0.028;
      const top = -(lidH + baseH) / 2;
      const r = lidW * 0.026;
      const rr = enter === 'rise' ? ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1;
      return (1 - rr) * lidH * 0.15;
    }}
    opacity={(t) => {
      const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
      const o = clamp(open * k, 0, 1);
      const rr = enter === 'rise' ? ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1;
      return enter === 'none' ? 1 : clamp((enter === 'rise' ? rr : k + 0.4) * 1.6, 0, 1);
    }}
    rotateX={(t) => tiltX}
    perspective={2600}
  >
    {/* its shadow on the floor */}
    <Ellipse
      id="floor"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.88;
      }}
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 1.4;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.544), rgba(0, 0, 0, 0.867))"
      blur={18}
    />
    {/* the lid, swinging up about its hinge */}
    <Group
      id="lid"
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH;
      }}
      rotateX={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return -92 + 92 * o;
      }}
      perspective={2600}
      when={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return -92 + 92 * o > -90;
      }}
    >
      <Rect
        id="lid-graphite"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW;
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH;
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
        fill="linear-gradient(180deg, #8d9096, #4a4d52)"
      />
      <Rect
        id="bezel-graphite"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW - 2 * max(1, lidW * 0.0025);
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH - 2 * max(1, lidW * 0.0025);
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
        fill="#0b0b0c"
      />
      <Rect
        id="lid-silver"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW;
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH;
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
        fill="linear-gradient(180deg, #f4f5f7, #c9ccd1)"
      />
      <Rect
        id="bezel-silver"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW - 2 * max(1, lidW * 0.0025);
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH - 2 * max(1, lidW * 0.0025);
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
        fill="#0d0d0e"
      />
      <Rect
        id="lid-titanium"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW;
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH;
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
        fill="linear-gradient(180deg, #d9d2c7, #a59c8f)"
      />
      <Rect
        id="bezel-titanium"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW - 2 * max(1, lidW * 0.0025);
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH - 2 * max(1, lidW * 0.0025);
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
        fill="#0c0b0a"
      />
      <Rect
        id="lid-midnight"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW;
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH;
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
        fill="linear-gradient(180deg, #5a6273, #2b313d)"
      />
      <Rect
        id="bezel-midnight"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW - 2 * max(1, lidW * 0.0025);
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH - 2 * max(1, lidW * 0.0025);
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
        fill="#08090b"
      />
      <Rect
        id="lid-blue"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW;
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH;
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
        fill="linear-gradient(180deg, #9fb2c9, #5d7290)"
      />
      <Rect
        id="bezel-blue"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW - 2 * max(1, lidW * 0.0025);
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH - 2 * max(1, lidW * 0.0025);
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
        fill="#0a0c10"
      />
      <Group
        id="screen"
        mask="alpha"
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
        opacity={(t) => {
          const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
          const o = clamp(open * k, 0, 1);
          return clamp((o - 0.35) / 0.4, 0, 1);
        }}
      >
        <Rect
          id="screen-shape"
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
          radius={(t) => {
            const lw = min(width, height / 0.66);
            const lidW = lw * 0.8;
            const lidH = lw * 0.8 * 0.655;
            const baseH = lw * 0.028;
            const top = -(lidH + baseH) / 2;
            const r = lidW * 0.026;
            return r * 0.25;
          }}
          fill="#fff"
        />
        <Rect
          id="screen-fill"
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
          fill={screen}
        />
        <Image
          id="shot"
          when={!empty(src)}
          src={src}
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
            const k = sw / max(1, srcW);
            const end = max(0, srcH - sh / k);
            return srcH * k;
          }}
          fit="fill"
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
            const k = sw / max(1, srcW);
            const end = max(0, srcH - sh / k);
            return -sh / 2 + (srcH * k) / 2 - clamp(scroll, 0, end) * k;
          }}
        />
      </Group>
      <Ellipse
        id="camera"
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
        w={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW * 0.0075;
        }}
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidW * 0.0075;
        }}
        fill="#050608"
      />
      <Rect
        id="glare"
        y={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return -lidH / 2;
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
        h={(t) => {
          const lw = min(width, height / 0.66);
          const lidW = lw * 0.8;
          const lidH = lw * 0.8 * 0.655;
          const baseH = lw * 0.028;
          const top = -(lidH + baseH) / 2;
          const r = lidW * 0.026;
          return lidH;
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
        fill="linear-gradient(140deg, rgba(255, 255, 255, 1) 0%, rgba(255, 255, 255, 0) 38%)"
        opacity={(t) => {
          const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
          const o = clamp(open * k, 0, 1);
          return 0.1 + 0.06 * (1 - o);
        }}
      />
    </Group>
    {/* the base, its thumb scoop, and the lid's shade on it while it is closing */}
    <Rect
      id="base-graphite"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      h={(t) => {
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
      fill="linear-gradient(180deg, #8d9096 0%, #4a4d52 35%, #202225 100%)"
    />
    <Rect
      id="scoop-graphite"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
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
      fill="linear-gradient(180deg, #202225, #4a4d52)"
    />
    <Rect
      id="base-silver"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      h={(t) => {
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
      fill="linear-gradient(180deg, #f4f5f7 0%, #c9ccd1 35%, #8e9298 100%)"
    />
    <Rect
      id="scoop-silver"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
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
      fill="linear-gradient(180deg, #8e9298, #c9ccd1)"
    />
    <Rect
      id="base-titanium"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      h={(t) => {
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
      fill="linear-gradient(180deg, #d9d2c7 0%, #a59c8f 35%, #5f584f 100%)"
    />
    <Rect
      id="scoop-titanium"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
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
      fill="linear-gradient(180deg, #5f584f, #a59c8f)"
    />
    <Rect
      id="base-midnight"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      h={(t) => {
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
      fill="linear-gradient(180deg, #5a6273 0%, #2b313d 35%, #12151b 100%)"
    />
    <Rect
      id="scoop-midnight"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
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
      fill="linear-gradient(180deg, #12151b, #2b313d)"
    />
    <Rect
      id="base-blue"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw;
      }}
      h={(t) => {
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
      fill="linear-gradient(180deg, #9fb2c9 0%, #5d7290 35%, #2c3a50 100%)"
    />
    <Rect
      id="scoop-blue"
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
      w={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return lw * 0.14;
      }}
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
      fill="linear-gradient(180deg, #2c3a50, #5d7290)"
    />
    <Rect
      id="shade"
      y={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return top + lidH - baseH * 0.2;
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
      h={(t) => {
        const lw = min(width, height / 0.66);
        const lidW = lw * 0.8;
        const lidH = lw * 0.8 * 0.655;
        const baseH = lw * 0.028;
        const top = -(lidH + baseH) / 2;
        const r = lidW * 0.026;
        return baseH * 0.4;
      }}
      fill="linear-gradient(0deg, rgba(0, 0, 0, 1), rgba(0, 0, 0, 0))"
      opacity={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        return 1 - pow(1 - 0.25 * (1 - o), 2.2);
      }}
    />
  </Group>
);
