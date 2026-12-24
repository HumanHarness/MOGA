import BrowserFramePage from './page.tsx';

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
  width: { type: 'number', default: 1440, min: 1, group: 'Box' },
  height: { type: 'number', default: 860, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect id="win-fill" fill="{md.sys.color.surface-container}" h={height} w={width} />
    {/* the bar: dots, the tab, the address */}
    <Rect
      id="bar-fill"
      fill="{md.sys.color.surface-container-high}"
      h={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return bh;
      }}
      w={width}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return -height / 2 + bh / 2;
      }}
    />
    <Row
      id="bar"
      align="center"
      gap={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 14 * sc;
      }}
      h={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return bh;
      }}
      justify="start"
      paddingX={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 14 * sc;
      }}
      w={width}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return -height / 2 + bh / 2;
      }}
    >
      <Row
        id="dots"
        gap={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 8 * sc;
        }}
        paddingRight={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 8 * sc;
        }}
      >
        <Ellipse
          id="dot-1"
          fill="{md.sys.color.outline-variant}"
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 12 * sc;
          }}
          w={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 12 * sc;
          }}
        />
        <Ellipse
          id="dot-2"
          fill="{md.sys.color.outline-variant}"
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 12 * sc;
          }}
          w={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 12 * sc;
          }}
        />
        <Ellipse
          id="dot-3"
          fill="{md.sys.color.outline-variant}"
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 12 * sc;
          }}
          w={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 12 * sc;
          }}
        />
      </Row>
      <Row
        id="tab"
        align="center"
        fill="{md.sys.color.surface-container}"
        gap={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 8 * sc;
        }}
        h={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return bh - 8 * sc;
        }}
        paddingX={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 14 * sc;
        }}
        radiusTopLeft={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 10 * sc;
        }}
        radiusTopRight={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 10 * sc;
        }}
        y={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 4 * sc;
        }}
      >
        <Rect
          id="fav"
          fill="{md.sys.color.primary}"
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 14 * sc;
          }}
          radius={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 14 * sc * 0.3;
          }}
          w={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 14 * sc;
          }}
        />
        <Text
          id="tab-title"
          color="{md.sys.color.on-surface}"
          font="flex"
          lineHeight={1.27}
          size={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 16.5 * sc;
          }}
          text={title}
          weight={400}
        />
      </Row>
      <Row
        id="address"
        align="center"
        fill="{md.sys.color.surface-container-lowest}"
        gap={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 8 * sc;
        }}
        h={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return bh - 14 * sc;
        }}
        justify="start"
        paddingX={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 14 * sc;
        }}
        radius={999}
        w={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return max(0, width - 28 * sc - 28 * sc - 60 * sc - size('tab').w);
        }}
      >
        <Rect
          id="lock"
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 6.5 * sc;
          }}
          radius={1.25}
          stroke="{md.sys.color.on-surface-variant}"
          strokeWidth={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 1.5 * sc;
          }}
          w={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 7.5 * sc;
          }}
        />
        <Text
          id="url"
          caret={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            const s0 = t - typeAt;
            const n = typeAt >= 0 ? clamp(floor(14 * s0), 0, len(url)) : floor(len(url) * clamp(typed, 0, 1) + 0.5);
            const done = n >= len(url) ? s0 - len(url) / 14 : -1;
            return typeAt >= 0
              ? s0 >= 0 && n < len(url)
                ? 1
                : (s0 >= -0.6 && s0 < 0 && floor(s0 * 2.4) % 2 === 0) || (done >= 0 && done < 1 && floor(done * 2.4) % 2 === 0)
                  ? 1
                  : 0
              : n > 0 && n < len(url)
                ? 1
                : 0;
          }}
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          lineHeight={1.27}
          size={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 16.5 * sc;
          }}
          text={url}
          typed={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            const s0 = t - typeAt;
            const n = typeAt >= 0 ? clamp(floor(14 * s0), 0, len(url)) : floor(len(url) * clamp(typed, 0, 1) + 0.5);
            return n;
          }}
          weight={400}
        />
      </Row>
    </Row>
    {/* the page: its colour, the screenshot at its width scrolled, under the bar */}
    <Rect
      id="page-fill"
      fill={screen}
      h={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return height - bh;
      }}
      w={width}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return bh / 2;
      }}
    />
    <BrowserFramePage id="page" height={height} scroll={scroll} src={src} srcH={srcH} srcW={srcW} when={!empty(src)} width={width} />
  </Group>
);
