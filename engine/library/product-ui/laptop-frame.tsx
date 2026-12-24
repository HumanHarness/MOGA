// <laptop-frame> (examples/product-ui/components/laptop-frame): a screenshot on a laptop: the lid (its screen 16 : 10)
// in one of five finishes on a base a little wider, the screenshot scrolled `scroll` px (at its own width), a camera
// and a soft glare, a shadow on the floor. It opens (the lid swinging up from flat), or rises, into place and can be
// tilted. It fills a `width` × `height` box centred where it is placed (the stage's element box), as large as fits.
//
// The screenshot is `src`, a path from the converted file, and `srcW` × `srcH` its size in pixels, which the
// converter reads from the file (`valued`, `implied` in engine/convert.ts). The lid turns about its hinge in its own
// perspective (the stage's is the whole box's, so the swing differs a little while it opens); its glare keeps the
// open lid's angle. Shadows are black at the opacity that darkens in linear light as the stage's sRGB blend does.
import LaptopFrameRig from './laptop-frame/rig.tsx';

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
  <Group id="root">
    <LaptopFrameRig
      id="rig"
      enter={enter}
      finish={finish}
      height={height}
      opacity={(t) => {
        const k = enter === 'open' ? ease('outQuart', clamp((t - 0.1) / 1.3, 0, 1), 1) : 1;
        const o = clamp(open * k, 0, 1);
        const rr = enter === 'rise' ? ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1;
        return enter === 'none' ? 1 : clamp((enter === 'rise' ? rr : k + 0.4) * 1.6, 0, 1);
      }}
      open={open}
      perspective={2600}
      rotateX={(t) => tiltX}
      screen={screen}
      scroll={scroll}
      shadow={shadow}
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
        const rr = enter === 'rise' ? ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1;
        return (1 - rr) * lidH * 0.15;
      }}
    />
  </Group>
);
