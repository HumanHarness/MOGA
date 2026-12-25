// <wide-title> (examples/industrial-ui/components/wide-title): a wordmark: a wide solid line whose letters rise out of a
// slot, a hollow second line wiping in behind it, a Chinese title with part of it on the accent (`subM`; `subA` and
// `subB` the words round it), a note beside it, an address and small print under them; and, with `frame`, a
// cut-corner hairline frame closing round it, a hatched shadow, and label|value lines (`metaLabels`, `metaValues`) at
// its top right. Anchored at the top left of its box.
import WideTitleExit from './wide-title/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  line1: { type: 'string', default: 'INDUSTRIAL', group: 'Text', translate: true },
  line2: { type: 'string', default: '-UI-KIT', group: 'Text', translate: true },
  sub: { type: 'string', default: '工业风格界面', group: 'Text', translate: true },
  subA: { type: 'string', default: '', group: 'Text' },
  subM: { type: 'string', default: '工业风格界面', group: 'Text' },
  subB: { type: 'string', default: '', group: 'Text' },
  noteEyebrow: { type: 'string', default: '// A MOTION KIT FOR MOGA', group: 'Text', translate: true },
  note: { type: 'string', default: '纸与墨、一种强调色、切角和细线\n给 MOGA 视频用的一套部件', group: 'Text', translate: true },
  url: { type: 'string', default: '', group: 'Text' },
  credits: { type: 'string', default: '', group: 'Text', translate: true },
  frame: { type: 'number', default: 0, min: 0, max: 1, group: 'Frame' },
  frameAt: { type: 'number', default: 1.2, min: 0, group: 'Frame' },
  metaLabels: { type: 'list', default: ['No', 'DATE', 'BUILD'], group: 'Frame', translate: true },
  metaValues: { type: 'list', default: ['001', '2026.12.04', '1.0.0'], group: 'Frame', translate: true },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1300, group: 'Box' },
  boxH: { type: 'number', default: 560, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22, 22, 22, 0.22), rgba(237, 237, 237, 0.22))', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <WideTitleExit
      id="exit"
      boxH={boxH}
      boxW={boxW}
      clip={true}
      credits={credits}
      exit={exit}
      frame={frame}
      frameAt={frameAt}
      h={(t) => 3 * boxH}
      hatchLine={hatchLine}
      ink={ink}
      ink2={ink2}
      line1={line1}
      line2={line2}
      metaLabels={metaLabels}
      metaValues={metaValues}
      note={note}
      noteEyebrow={noteEyebrow}
      onSignal={onSignal}
      rate={rate}
      signal={signal}
      sub={sub}
      subA={subA}
      subB={subB}
      subM={subM}
      url={url}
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
