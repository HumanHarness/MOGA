import PhoneFrameScreenShown from './screen-shown.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  model: { type: 'string', default: 'island', group: 'Look' },
  finish: { type: 'string', default: 'graphite', group: 'Look' },
  tiltY: { type: 'number', default: 0, group: 'Look' },
  glare: { type: 'number', default: 0.6, min: 0, max: 1, group: 'Look' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  width: { type: 'number', default: 400, min: 1, group: 'Box' },
  height: { type: 'number', default: 820, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* its shadows, under the band */}
    <Rect
      id="shadow-far"
      blur={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.07;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.515), rgba(0, 0, 0, 0.827))"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={shadow > 0}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.05;
      }}
    />
    <Rect
      id="shadow-near"
      blur={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.0125;
      }}
      fill="rgba(0, 0, 0, 0.469)"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={shadow > 0}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw * 0.012;
      }}
    />
    {/* the side buttons, behind the band's edge */}
    <Rect
      id="button-action-graphite"
      fill="#4a4d52"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-action-silver"
      fill="#c9ccd1"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-action-titanium"
      fill="#a59c8f"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-action-midnight"
      fill="#2b313d"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-action-blue"
      fill="#5d7290"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.045;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-up-graphite"
      fill="#4a4d52"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-up-silver"
      fill="#c9ccd1"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-up-titanium"
      fill="#a59c8f"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-up-midnight"
      fill="#2b313d"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-up-blue"
      fill="#5d7290"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-down-graphite"
      fill="#4a4d52"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-down-silver"
      fill="#c9ccd1"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-down-titanium"
      fill="#a59c8f"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-down-midnight"
      fill="#2b313d"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-down-blue"
      fill="#5d7290"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.075;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-side-graphite"
      fill="#4a4d52"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-side-silver"
      fill="#c9ccd1"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-side-titanium"
      fill="#a59c8f"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-side-midnight"
      fill="#2b313d"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    <Rect
      id="button-side-blue"
      fill="#5d7290"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return ph * 0.11;
      }}
      radius={2}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return band * 1.6;
      }}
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
    />
    {/* the band: metal, lit at its edges, a fine light line inside it */}
    <Rect
      id="band-graphite"
      fill="linear-gradient(90deg, #202225 0%, #8d9096 2.2%, #4a4d52 6%, #4a4d52 94%, #8d9096 97.8%, #202225 100%)"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
    />
    <Rect
      id="glass-graphite"
      fill="#0b0b0c"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      when={finish === 'graphite' || (finish !== 'silver' && finish !== 'titanium' && finish !== 'midnight' && finish !== 'blue')}
    />
    <Rect
      id="band-silver"
      fill="linear-gradient(90deg, #8e9298 0%, #f4f5f7 2.2%, #c9ccd1 6%, #c9ccd1 94%, #f4f5f7 97.8%, #8e9298 100%)"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={finish === 'silver'}
    />
    <Rect
      id="glass-silver"
      fill="#0d0d0e"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      when={finish === 'silver'}
    />
    <Rect
      id="band-titanium"
      fill="linear-gradient(90deg, #5f584f 0%, #d9d2c7 2.2%, #a59c8f 6%, #a59c8f 94%, #d9d2c7 97.8%, #5f584f 100%)"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={finish === 'titanium'}
    />
    <Rect
      id="glass-titanium"
      fill="#0c0b0a"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      when={finish === 'titanium'}
    />
    <Rect
      id="band-midnight"
      fill="linear-gradient(90deg, #12151b 0%, #5a6273 2.2%, #2b313d 6%, #2b313d 94%, #5a6273 97.8%, #12151b 100%)"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={finish === 'midnight'}
    />
    <Rect
      id="glass-midnight"
      fill="#08090b"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      when={finish === 'midnight'}
    />
    <Rect
      id="band-blue"
      fill="linear-gradient(90deg, #2c3a50 0%, #9fb2c9 2.2%, #5d7290 6%, #5d7290 94%, #9fb2c9 97.8%, #2c3a50 100%)"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw;
      }}
      when={finish === 'blue'}
    />
    <Rect
      id="glass-blue"
      fill="#0a0c10"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - 2 * band;
      }}
      when={finish === 'blue'}
    />
    <Rect
      id="band-line"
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
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return pw - band * 0.35;
      }}
    />
    {/* the screen: its colour, the screenshot at its width scrolled, inside its rounded corners */}
    <Group id="screen">
      <Rect
        id="screen-shape"
        fill="#fff"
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
        off={true}
        radius={(t) => {
          const pw = min(width, height * (9 / 19.5));
          const ph = pw * (19.5 / 9);
          const band = pw * 0.012;
          const inset = band + pw * 0.034;
          const r = pw * 0.16;
          return r - inset * 0.75;
        }}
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
      />
      <PhoneFrameScreenShown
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
    <Rect
      id="island"
      fill="#000"
      h={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return model !== 'punch' ? pw * 0.088 : pw * 0.062;
      }}
      radius={9999}
      w={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return model !== 'punch' ? pw * 0.29 : pw * 0.062;
      }}
      y={(t) => {
        const pw = min(width, height * (9 / 19.5));
        const ph = pw * (19.5 / 9);
        const band = pw * 0.012;
        const inset = band + pw * 0.034;
        const r = pw * 0.16;
        return -ph / 2 + inset + pw * 0.028 + (model !== 'punch' ? pw * 0.088 : pw * 0.062) / 2;
      }}
    />
    {/* a soft glare across the glass, brighter as it turns toward the light (screened in linear light it brightens more */}
    {/* than the stage's sRGB screen: at 0.45 of its opacity it matches) */}
    <Layer id="glare" blend="screen" opacity={(t) => 0.45 * clamp(glare * (1 + tiltY / 40), 0, 1)}>
      <Rect
        id="glare-light"
        fill="linear-gradient(118deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.06) 28%, rgba(255, 255, 255, 0) 42%)"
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
      />
      <Draw id="draw" in={[ref('glare-light')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
