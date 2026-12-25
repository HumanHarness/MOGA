import ScreenCardBodyShown from './body-shown.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Picture' },
  look: { type: 'string', default: 'window', group: 'Look' },
  label: { type: 'string', default: 'FIG. 01  /  SCREEN', group: 'Text', translate: true },
  rec: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Picture' },
  fit: { type: 'string', default: 'width', group: 'Picture' },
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
    <Path
      id="corner"
      d="M-1,0H0V1Z"
      fill="#fff"
      off={true}
      scale={(t) => {
        const ko = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1));
        return look === 'phone' && ko >= 1 ? 26 * (look === 'phone' ? boxW / 390 : boxW / 1280) : 0.0001;
      }}
      x={(t) => boxW}
    />
    <ScreenCardBodyShown
      id="body-shown"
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
      matte={ref('corner')}
      matteMode="inverse"
      panel={panel}
      rate={rate}
      rec={rec}
      scroll={scroll}
      signal={signal}
      src={src}
    />
  </Group>
);
