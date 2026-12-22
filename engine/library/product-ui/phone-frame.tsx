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
  <Group
    id="device"
    y={(t) => {
      const pw = min(width, height * (9 / 19.5));
      const ph = pw * (19.5 / 9);
      const band = pw * 0.012;
      const inset = band + pw * 0.034;
      const r = pw * 0.16;
      const k = enter === 'none' ? 1 : ease('outQuart', clamp(t / 0.9, 0, 1), 1);
      return enter === 'rise' ? (1 - k) * ph * 0.18 : 0;
    }}
    scale={(t) => (enter === 'scale' ? 0.86 + 0.14 * ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1)}
    opacity={(t) => (enter === 'none' ? 1 : clamp(ease('outQuart', clamp(t / 0.9, 0, 1), 1) * 1.6, 0, 1))}
    rotateX={(t) => tiltX}
    rotateY={(t) => tiltY}
    perspective={2400}
  >
    {/* its shadows, under the band */}
    <Rect
      id="shadow-far"
      when={shadow > 0}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.05;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.515), rgba(0, 0, 0, 0.827))"
      blur={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.07;
      }}
    />
    <Rect
      id="shadow-near"
      when={shadow > 0}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.012;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="rgba(0, 0, 0, 0.469)"
      blur={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.0125;
      }}
    />
    {/* the side buttons, behind the band's edge */}
    <Rect
      id="button-action-graphite"
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.17 + (ph * 0.045) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      fill="#4a4d52"
    />
    <Rect
      id="button-action-silver"
      when={finish === 'silver'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.17 + (ph * 0.045) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      fill="#c9ccd1"
    />
    <Rect
      id="button-action-titanium"
      when={finish === 'titanium'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.17 + (ph * 0.045) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      fill="#a59c8f"
    />
    <Rect
      id="button-action-midnight"
      when={finish === 'midnight'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.17 + (ph * 0.045) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      fill="#2b313d"
    />
    <Rect
      id="button-action-blue"
      when={finish === 'blue'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.17 + (ph * 0.045) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      fill="#5d7290"
    />
    <Rect
      id="button-up-graphite"
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.245 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#4a4d52"
    />
    <Rect
      id="button-up-silver"
      when={finish === 'silver'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.245 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#c9ccd1"
    />
    <Rect
      id="button-up-titanium"
      when={finish === 'titanium'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.245 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#a59c8f"
    />
    <Rect
      id="button-up-midnight"
      when={finish === 'midnight'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.245 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#2b313d"
    />
    <Rect
      id="button-up-blue"
      when={finish === 'blue'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.245 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#5d7290"
    />
    <Rect
      id="button-down-graphite"
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.335 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#4a4d52"
    />
    <Rect
      id="button-down-silver"
      when={finish === 'silver'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.335 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#c9ccd1"
    />
    <Rect
      id="button-down-titanium"
      when={finish === 'titanium'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.335 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#a59c8f"
    />
    <Rect
      id="button-down-midnight"
      when={finish === 'midnight'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.335 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#2b313d"
    />
    <Rect
      id="button-down-blue"
      when={finish === 'blue'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -pw / 2 - band * 1.6 * 0.7 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.335 + (ph * 0.075) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      fill="#5d7290"
    />
    <Rect
      id="button-side-graphite"
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw / 2 - band * 1.6 * 0.3 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.27 + (ph * 0.11) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      fill="#4a4d52"
    />
    <Rect
      id="button-side-silver"
      when={finish === 'silver'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw / 2 - band * 1.6 * 0.3 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.27 + (ph * 0.11) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      fill="#c9ccd1"
    />
    <Rect
      id="button-side-titanium"
      when={finish === 'titanium'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw / 2 - band * 1.6 * 0.3 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.27 + (ph * 0.11) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      fill="#a59c8f"
    />
    <Rect
      id="button-side-midnight"
      when={finish === 'midnight'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw / 2 - band * 1.6 * 0.3 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.27 + (ph * 0.11) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      fill="#2b313d"
    />
    <Rect
      id="button-side-blue"
      when={finish === 'blue'}
      x={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw / 2 - band * 1.6 * 0.3 + band * 0.8;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + ph * 0.27 + (ph * 0.11) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      fill="#5d7290"
    />
    {/* the band: metal, lit at its edges, a fine light line inside it */}
    <Rect
      id="band-graphite"
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="linear-gradient(90deg, #202225 0%, #8d9096 2.2%, #4a4d52 6%, #4a4d52 94%, #8d9096 97.8%, #202225 100%)"
    />
    <Rect
      id="glass-graphite"
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph - 2 * band;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r - band;
      }}
      fill="#0b0b0c"
    />
    <Rect
      id="band-silver"
      when={finish === 'silver'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="linear-gradient(90deg, #8e9298 0%, #f4f5f7 2.2%, #c9ccd1 6%, #c9ccd1 94%, #f4f5f7 97.8%, #8e9298 100%)"
    />
    <Rect
      id="glass-silver"
      when={finish === 'silver'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph - 2 * band;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r - band;
      }}
      fill="#0d0d0e"
    />
    <Rect
      id="band-titanium"
      when={finish === 'titanium'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="linear-gradient(90deg, #5f584f 0%, #d9d2c7 2.2%, #a59c8f 6%, #a59c8f 94%, #d9d2c7 97.8%, #5f584f 100%)"
    />
    <Rect
      id="glass-titanium"
      when={finish === 'titanium'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph - 2 * band;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r - band;
      }}
      fill="#0c0b0a"
    />
    <Rect
      id="band-midnight"
      when={finish === 'midnight'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="linear-gradient(90deg, #12151b 0%, #5a6273 2.2%, #2b313d 6%, #2b313d 94%, #5a6273 97.8%, #12151b 100%)"
    />
    <Rect
      id="glass-midnight"
      when={finish === 'midnight'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph - 2 * band;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r - band;
      }}
      fill="#08090b"
    />
    <Rect
      id="band-blue"
      when={finish === 'blue'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r;
      }}
      fill="linear-gradient(90deg, #2c3a50 0%, #9fb2c9 2.2%, #5d7290 6%, #5d7290 94%, #9fb2c9 97.8%, #2c3a50 100%)"
    />
    <Rect
      id="glass-blue"
      when={finish === 'blue'}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph - 2 * band;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r - band;
      }}
      fill="#0a0c10"
    />
    <Rect
      id="band-line"
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - band * 0.35;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph - band * 0.35;
      }}
      radius={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return r - band * 0.175;
      }}
      stroke="rgba(255, 255, 255, 0.18)"
      strokeWidth={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 0.35;
      }}
    />
    {/* the screen: its colour, the screenshot at its width scrolled, inside its rounded corners */}
    <Group id="screen" mask="alpha">
      <Rect
        id="screen-shape"
        w={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sw;
        }}
        h={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sh;
        }}
        radius={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          return r - inset * 0.75;
        }}
        fill="#fff"
      />
      <Rect
        id="screen-fill"
        w={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sw;
        }}
        h={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sh;
        }}
        fill={screen}
      />
      <Image
        id="shot"
        when={!empty(src)}
        src={src}
        w={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sw;
        }}
        h={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          const k = sw / max(1, srcW);
          const end = max(0, srcH - sh / k);
          return srcH * k;
        }}
        fit="fill"
        y={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          const k = sw / max(1, srcW);
          const end = max(0, srcH - sh / k);
          return -sh / 2 + (srcH * k) / 2 - clamp(scroll, 0, end) * k;
        }}
      />
    </Group>
    <Rect
      id="island"
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + inset + pw * 0.028 + (model !== 'punch' ? pw * 0.088 : pw * 0.062) / 2;
      }}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return model !== 'punch' ? pw * 0.29 : pw * 0.062;
      }}
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return model !== 'punch' ? pw * 0.088 : pw * 0.062;
      }}
      radius={9999}
      fill="#000"
    />
    {/* a soft glare across the glass, brighter as it turns toward the light (screened in linear light it brightens more
        than the stage's sRGB screen: at 0.45 of its opacity it matches) */}
    <Group id="glare" blend="screen" opacity={(t) => 0.45 * clamp(glare * (1 + tiltY / 40), 0, 1)}>
      <Rect
        id="glare-light"
        w={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sw;
        }}
        h={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          const sw = pw - 2 * inset;
          const sh = ph - 2 * inset;
          return sh;
        }}
        radius={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          return r - inset * 0.75;
        }}
        fill="linear-gradient(118deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.06) 28%, rgba(255, 255, 255, 0) 42%)"
      />
    </Group>
  </Group>
);
