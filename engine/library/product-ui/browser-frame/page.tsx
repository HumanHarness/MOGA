export const params = {
  src: { type: 'string', default: '', group: 'Page' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Page' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Page' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Page' },
  width: { type: 'number', default: 1440, min: 1, group: 'Box' },
  height: { type: 'number', default: 860, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="page-shape"
      fill="#fff"
      h={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return height - bh;
      }}
      off={true}
      w={width}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return bh / 2;
      }}
    />
    <Image
      id="shot"
      fit="fill"
      h={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        const ph = height - bh;
        const k = width / max(1, srcW);
        const end = max(0, srcH - ph / k);
        return srcH * k;
      }}
      matte={ref('page-shape')}
      src={src}
      w={width}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        const ph = height - bh;
        const k = width / max(1, srcW);
        const end = max(0, srcH - ph / k);
        return -height / 2 + bh + (srcH * k) / 2 - clamp(scroll, 0, end) * k;
      }}
    />
  </Group>
);
