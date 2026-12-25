import BrowserFrameWinShown from './win-shown.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Page' },
  srcW: { type: 'number', default: 1, min: 1, group: 'Page' },
  srcH: { type: 'number', default: 1, min: 1, group: 'Page' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Page' },
  screen: { type: 'color', default: '{md.sys.color.surface}', group: 'Page' },
  url: { type: 'string', default: 'example.com', group: 'Content' },
  title: { type: 'string', default: 'Home', group: 'Content', translate: true },
  typed: { type: 'number', default: 1, min: 0, max: 1, group: 'Content' },
  typeAt: { type: 'number', default: -1, min: -1, group: 'Timing' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  width: { type: 'number', default: 1440, min: 1, group: 'Box' },
  height: { type: 'number', default: 860, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="shadow"
      blur={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 30 * sc;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.354), rgba(0, 0, 0, 0.782))"
      h={height}
      radius={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 12 * sc;
      }}
      w={width}
      when={shadow > 0}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 24 * sc;
      }}
    />
    {/* the hairline around it */}
    <Rect
      id="outline"
      fill="{md.sys.color.outline-variant}"
      h={height + 2}
      radius={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 12 * sc + 1;
      }}
      w={width + 2}
    />
    <Group id="win">
      <Rect
        id="win-shape"
        fill="#fff"
        h={height}
        off={true}
        radius={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 12 * sc;
        }}
        w={width}
      />
      <BrowserFrameWinShown
        id="win-shown"
        height={height}
        matte={ref('win-shape')}
        screen={screen}
        scroll={scroll}
        src={src}
        srcH={srcH}
        srcW={srcW}
        title={title}
        typeAt={typeAt}
        typed={typed}
        url={url}
        width={width}
      />
    </Group>
  </Group>
);
