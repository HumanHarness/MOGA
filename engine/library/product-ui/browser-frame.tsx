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
import BrowserFrameWindow from './browser-frame/window.tsx';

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
  <Group id="root">
    <BrowserFrameWindow
      id="window"
      height={height}
      opacity={(t) => (enter === 'none' ? 1 : clamp(ease('outQuart', clamp(t / 0.9, 0, 1), 1) * 1.6, 0, 1))}
      perspective={2600}
      rotateX={(t) => tiltX}
      rotateY={(t) => tiltY}
      scale={(t) => (enter === 'scale' ? 0.92 + 0.08 * ease('outQuart', clamp(t / 0.9, 0, 1), 1) : 1)}
      screen={screen}
      scroll={scroll}
      shadow={shadow}
      src={src}
      srcH={srcH}
      srcW={srcW}
      title={title}
      typeAt={typeAt}
      typed={typed}
      url={url}
      width={width}
      y={(t) => {
        const k = enter === 'none' ? 1 : ease('outQuart', clamp(t / 0.9, 0, 1), 1);
        return enter === 'rise' ? (1 - k) * height * 0.08 : 0;
      }}
    />
  </Group>
);
