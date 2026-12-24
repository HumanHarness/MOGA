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
      id="screen-fill"
      fill={screen}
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
    <Image
      id="shot"
      fit="fill"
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
      when={!empty(src)}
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
);
