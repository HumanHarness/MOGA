// <section-head> (examples/industrial-ui/components/section-head): the name of a section or a rule, as a development
// manual prints it. A huge wide number (its digits rolling up into place one after another, or drawn hollow and filled
// from the bottom like a gauge: `entrance` fill), a `//` eyebrow, a wide upper-case English title over a bold Chinese
// one, and a line of body text; any part can be left empty. `mark` lays the accent behind a few words of the Chinese
// title or the body (`markOn`, which the converter works out), wiping in once the words have landed. Three layouts:
// stack (number above the words), side (number to the left, words beside it) and text (no number). Anchored at the top
// left of its box (`boxW` × `boxH`, which the converter passes), drawn at `zoom` (the stage's `scale`); a label never goes under 20 px.
//
// The number is measured once out of the layout and drawn over its slot, so it can roll, wipe and fill without moving
// the words. Generated: both layouts write the words out once each.
import SectionHeadExit from './section-head/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.5}};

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
  outline: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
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
    <SectionHeadExit
      id="exit"
      body={body}
      bodyColor={bodyColor}
      bodyStyle={bodyStyle}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      cn={cn}
      entrance={entrance}
      exit={exit}
      eyebrow={eyebrow}
      h={(t) => 3 * boxH}
      ink={ink}
      layout={layout}
      mark={mark}
      markOn={markOn}
      number={number}
      onSignal={onSignal}
      rate={rate}
      signal={signal}
      title={title}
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
      zoom={zoom}
    />
  </Group>
);
