// <browser-frame> (examples/product-ui/components/browser-frame): a desktop browser window in the scheme's own
// surfaces: three window dots, a tab with its title, an address bar whose address can type itself in (`typeAt`, or
// keyed with `typed`) and the page, a screenshot scrolled `scroll` px (at its own width). It rises (or scales) into
// place and can be tilted. It fills the `width` × `height` box centred where it is placed, its bar 64 px tall at
// 1440 px wide.
//
// The screenshot is `src`, a path from the converted file, and `srcW` × `srcH` its size in pixels, which the
// converter reads from the file. The stage types about 14 characters a second with a person's uneven rhythm; here
// they land evenly, 14 a second, and the caret is the text's own (its colour, not primary). Its shadow is black at the
// opacity that darkens in linear light as the stage's sRGB blend does. A transparent page is not drawn yet.
// prettier-ignore
export const meta = {"preview":{"duration":8}};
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
  tiltX: { type: 'number', default: 0, min: -30, max: 30, group: 'Look' },
  tiltY: { type: 'number', default: 0, min: -45, max: 45, group: 'Look' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'rise', group: 'Timing' },
  width: { type: 'number', default: 1440, min: 1, group: 'Box' },
  height: { type: 'number', default: 860, min: 1, group: 'Box' },
};

export default () => (
  <Group
    id="window"
    y={(t) => {
      const k = enter === 'none' ? 1 : ease('outQuart', clamp(t / 0.9, 0, 1), 1);
      return enter === 'rise' ? (1 - k) * height * 0.08 : 0;
    }}
    scale={(t) => (enter === 'scale' ? 0.92 + 0.08 * ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1)}
    opacity={(t) => (enter === 'none' ? 1 : clamp(ease('outQuart', clamp(t / 0.9, 0, 1), 1) * 1.6, 0, 1))}
    rotateX={(t) => tiltX}
    rotateY={(t) => tiltY}
    perspective={2600}
  >
    <Rect
      id="shadow"
      when={shadow > 0}
      y={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 24 * sc;
      }}
      w={width}
      h={height}
      radius={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 12 * sc;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.354), rgba(0, 0, 0, 0.782))"
      blur={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 30 * sc;
      }}
    />
    {/* the hairline around it */}
    <Rect
      id="outline"
      w={width + 2}
      h={height + 2}
      radius={(t) => {
        const bh = max(36, (width * 64) / 1440);
        const sc = bh / 44;
        return 12 * sc + 1;
      }}
      fill="{md.sys.color.outline-variant}"
    />
    <Group id="win" mask="alpha">
      <Rect
        id="win-shape"
        w={width}
        h={height}
        radius={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 12 * sc;
        }}
        fill="#fff"
      />
      <Rect id="win-fill" w={width} h={height} fill="{md.sys.color.surface-container}" />
      {/* the bar: dots, the tab, the address */}
      <Rect
        id="bar-fill"
        y={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return -height / 2 + bh / 2;
        }}
        w={width}
        h={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return bh;
        }}
        fill="{md.sys.color.surface-container-high}"
      />
      <Row
        id="bar"
        y={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return -height / 2 + bh / 2;
        }}
        w={width}
        h={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return bh;
        }}
        paddingX={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 14 * sc;
        }}
        gap={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return 14 * sc;
        }}
        justify="start"
        align="center"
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
            w={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 12 * sc;
            }}
            h={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 12 * sc;
            }}
            fill="{md.sys.color.outline-variant}"
          />
          <Ellipse
            id="dot-2"
            w={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 12 * sc;
            }}
            h={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 12 * sc;
            }}
            fill="{md.sys.color.outline-variant}"
          />
          <Ellipse
            id="dot-3"
            w={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 12 * sc;
            }}
            h={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 12 * sc;
            }}
            fill="{md.sys.color.outline-variant}"
          />
        </Row>
        <Row
          id="tab"
          y={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 4 * sc;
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
          gap={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 8 * sc;
          }}
          align="center"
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
          fill="{md.sys.color.surface-container}"
        >
          <Rect
            id="fav"
            w={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 14 * sc;
            }}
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
            fill="{md.sys.color.primary}"
          />
          <Text
            id="tab-title"
            text={title}
            font="flex"
            weight={400}
            size={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 16.5 * sc;
            }}
            lineHeight={1.27}
            color="{md.sys.color.on-surface}"
          />
        </Row>
        <Row
          id="address"
          w={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return max(0, width - 28 * sc - 28 * sc - 60 * sc - size('tab').w);
          }}
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return bh - 14 * sc;
          }}
          paddingX={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 14 * sc;
          }}
          gap={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return 8 * sc;
          }}
          justify="start"
          align="center"
          radius={999}
          fill="{md.sys.color.surface-container-lowest}"
        >
          <Rect
            id="lock"
            w={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 7.5 * sc;
            }}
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
          />
          <Text
            id="url"
            text={url}
            font="flex"
            weight={400}
            size={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              return 16.5 * sc;
            }}
            lineHeight={1.27}
            color="{md.sys.color.on-surface-variant}"
            typed={(t) => {
              const bh = max(36, (width * 64) / 1440);
              const sc = bh / 44;
              const s0 = t - typeAt;
              const n = typeAt >= 0 ? clamp(floor(14 * s0), 0, len(url)) : floor(len(url) * clamp(typed, 0, 1) + 0.5);
              return n;
            }}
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
          />
        </Row>
      </Row>
      {/* the page: its colour, the screenshot at its width scrolled, under the bar */}
      <Rect
        id="page-fill"
        y={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return bh / 2;
        }}
        w={width}
        h={(t) => {
          const bh = max(36, (width * 64) / 1440);
          const sc = bh / 44;
          return height - bh;
        }}
        fill={screen}
      />
      <Group id="page" when={!empty(src)} mask="alpha">
        <Rect
          id="page-shape"
          y={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return bh / 2;
          }}
          w={width}
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            return height - bh;
          }}
          fill="#fff"
        />
        <Image
          id="shot"
          src={src}
          w={width}
          h={(t) => {
            const bh = max(36, (width * 64) / 1440);
            const sc = bh / 44;
            const ph = height - bh;
            const k = width / max(1, srcW);
            const end = max(0, srcH - ph / k);
            return srcH * k;
          }}
          fit="fill"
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
    </Group>
  </Group>
);
