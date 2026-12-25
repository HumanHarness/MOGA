import ScreenCardBox from './box.tsx';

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
    <ScreenCardBox
      id="box"
      bar={bar}
      barText={barText}
      boxH={boxH}
      boxW={boxW}
      fit={fit}
      imageH={imageH}
      imageW={imageW}
      ink={ink}
      label={label}
      look={look}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      panel={panel}
      rate={rate}
      rec={rec}
      scroll={scroll}
      shadow={shadow}
      signal={signal}
      src={src}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    />
  </Group>
);
