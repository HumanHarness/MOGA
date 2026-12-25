import SectionHeadBox from './box.tsx';

export const params = {
  number: { type: 'string', default: '01', group: 'Text' },
  eyebrow: { type: 'string', default: '// RULE 01', group: 'Text', translate: true },
  title: { type: 'string', default: 'ONE ACCENT', group: 'Text', translate: true },
  cn: { type: 'string', default: '使用唯一强调色', group: 'Text', translate: true },
  body: { type: 'string', default: '', group: 'Text', translate: true },
  mark: { type: 'string', default: '', group: 'Text', translate: true },
  markOn: { type: 'string', default: 'body', group: 'Text' },
  layout: { type: 'string', default: 'stack', group: 'Look' },
  bodyStyle: { type: 'string', default: 'plain', group: 'Look' },
  entrance: { type: 'string', default: 'roll', group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.1, group: 'Look' },
  exit: { type: 'string', default: 'wipe', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 1000, group: 'Box' },
  boxH: { type: 'number', default: 300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  bodyColor: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <SectionHeadBox
      id="box"
      body={body}
      bodyColor={bodyColor}
      bodyStyle={bodyStyle}
      boxW={boxW}
      cn={cn}
      entrance={entrance}
      exit={exit}
      eyebrow={eyebrow}
      ink={ink}
      layout={layout}
      mark={mark}
      markOn={markOn}
      number={number}
      onSignal={onSignal}
      rate={rate}
      signal={signal}
      title={title}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
      zoom={zoom}
    />
  </Group>
);
