export const params = {
  src: { type: 'string', default: '', group: 'Screen' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Screen' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Screen' },
  scroll: { type: 'number', default: 0, group: 'Screen' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Screen' },
  width: { type: 'number', default: 400, min: 1, group: 'Box' },
  height: { type: 'number', default: 820, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="screen-fill"
      fill={screen}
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
    <Image
      id="shot"
      fit="fill"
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
      when={!empty(src)}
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
);
