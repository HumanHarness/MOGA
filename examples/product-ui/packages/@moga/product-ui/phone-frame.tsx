// <phone-frame> (examples/product-ui/components/phone-frame): a screenshot on a phone: a metal band in one of five
// finishes, the glass bezel, the screen with the screenshot scrolled `scroll` px (at its own width), a dynamic island or
// a punch-hole camera, the side buttons and a soft glare. It rises (or scales) into place and can be tilted. It fills a
// `width` × `height` box centred where it is placed (the stage's element box), the phone 9 : 19.5 as large as fits.
//
// The screenshot is `src`, a path from the converted file, and `srcW` × `srcH` its size in pixels, which the
// converter reads from the file (`valued`, `implied` in engine/convert.ts). The stage paints the band, the buttons
// and the island's lens with gradients; here the band keeps its gradient (one per finish), the buttons are the
// finish's middle tone and the island is black. Its shadows are black at the opacity that darkens in linear light as
// the stage's sRGB blend does. A transparent screen (the stage's `screen: transparent`) is not drawn yet.
import PhoneFrameDevice from './phone-frame/device.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":6}};

export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  model: { type: 'string', default: 'island', group: 'Look' },
  finish: { type: 'string', default: 'graphite', group: 'Look' },
  tiltX: { type: 'number', default: 0, group: 'Look' },
  tiltY: { type: 'number', default: 0, group: 'Look' },
  glare: { type: 'number', default: 0.6, min: 0, max: 1, group: 'Look' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'rise', group: 'Timing' },
  width: { type: 'number', default: 400, min: 1, group: 'Box' },
  height: { type: 'number', default: 820, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <PhoneFrameDevice
      id="device"
      finish={finish}
      glare={glare}
      height={height}
      model={model}
      opacity={(t) => (enter === 'none' ? 1 : clamp(ease('outQuart', clamp(t / 0.9, 0, 1), 1) * 1.6, 0, 1))}
      perspective={2400}
      rotateX={(t) => tiltX}
      rotateY={(t) => tiltY}
      scale={(t) => (enter === 'scale' ? 0.86 + 0.14 * ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1)}
      screen={screen}
      scroll={scroll}
      shadow={shadow}
      src={src}
      srcH={srcH}
      srcW={srcW}
      tiltY={tiltY}
      width={width}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        const k = enter === 'none' ? 1 : ease('outQuart', clamp(t / 0.9, 0, 1), 1);
        return enter === 'rise' ? (1 - k) * ph * 0.18 : 0;
      }}
    />
  </Group>
);
