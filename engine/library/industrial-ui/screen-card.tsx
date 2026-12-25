// <screen-card> (examples/industrial-ui/components/screen-card): a screenshot shown as a figure in a manual. window:
// a dark title bar with the figure's label and a recording light whose clock counts the seconds it has been on, the
// three-colour strip under it, the picture below; phone: the same picture in a slim ink body with its top right corner
// cut. It opens like a shutter, top to bottom, and can carry a hatched shadow. Key `scroll` (px of the picture at its
// own width) to move down a long page. Fills its box (`boxW` × `boxH`); the converter passes the box and the
// picture's own size (`imageW` × `imageH`), and the palette's colours.
import ScreenCardExit from './screen-card/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.5}};

export const params = {
  src: { type: 'string', default: '', group: 'Picture' },
  look: { type: 'string', default: 'window', group: 'Look' },
  label: { type: 'string', default: 'FIG. 01  /  SCREEN', group: 'Text', translate: true },
  rec: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Picture' },
  shadow: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  fit: { type: 'string', default: 'width', group: 'Picture' },
  exit: { type: 'string', default: 'wipe', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 960, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  imageW: { type: 'number', default: 1280, group: 'Picture' },
  imageH: { type: 'number', default: 800, group: 'Picture' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  bar: { type: 'color', default: '#161616', group: 'Colour' },
  barText: { type: 'color', default: '#EDEDED', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <ScreenCardExit
      id="exit"
      bar={bar}
      barText={barText}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      exit={exit}
      fit={fit}
      h={(t) => 3 * boxH}
      imageH={imageH}
      imageW={imageW}
      ink={ink}
      label={label}
      look={look}
      panel={panel}
      rate={rate}
      rec={rec}
      scroll={scroll}
      shadow={shadow}
      signal={signal}
      src={src}
      w={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return 2 * boxW - left;
      }}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
      }}
      y={(t) => -boxH / 2 - boxH}
    />
  </Group>
);
