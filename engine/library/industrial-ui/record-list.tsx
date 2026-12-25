// <record-list> (examples/industrial-ui/components/record-list): a counter over a list of records (a number tag, a
// date, a name, a count), stepping in one after another; the current one's tag in the accent and a trace bar at its
// left; totals under them counting up. Anchored at the top left of its box (`boxW` × `boxH`). The converter splits
// the stage's `rows` into `tags`, `dates`, `names` and `counts`, and `totals` into `tlabels`, `tunits` and
// `tfinal` (the value as written), with the first four values as numbers (`tv0`…, `td0`… their decimals); the
// counter is written `counterText` ("{}" after the zeros that pad it to `digits`).
import RecordListExit from './record-list/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.5}};

export const params = {
  label: { type: 'string', default: '// RECORDS 记录', group: 'Text', translate: true },
  from: { type: 'number', default: 2600, group: 'Counter' },
  to: { type: 'number', default: 2780, group: 'Counter' },
  counterText: { type: 'string', default: '00{}', group: 'Counter' },
  tags: { type: 'list', default: ['No.024', 'No.023', 'No.022', 'No.021'], group: 'Text' },
  dates: { type: 'list', default: ['2026.10.17', '2026.10.10', '2026.10.08', '2026.09.29'], group: 'Text' },
  names: { type: 'list', default: ['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整', '写给新成员的工具说明'], group: 'Text', translate: true },
  counts: { type: 'list', default: ['6,380 字', '9,102 字', '4,577 字', '3,214 字'], group: 'Text' },
  current: { type: 'number', default: 0, group: 'Look' },
  tlabels: { type: 'list', default: ['RECORDS', 'WORDS', 'DAYS', 'DONE'], group: 'Totals', translate: true },
  tunits: { type: 'list', default: ['篇', '字', '天', '%'], group: 'Totals', translate: true },
  tfinal: { type: 'list', default: ['24', '48,210', '214', '63'], group: 'Totals' },
  tv0: { type: 'number', default: 24, group: 'Totals' },
  tv1: { type: 'number', default: 48210, group: 'Totals' },
  tv2: { type: 'number', default: 214, group: 'Totals' },
  tv3: { type: 'number', default: 63, group: 'Totals' },
  td0: { type: 'number', default: 0, group: 'Totals' },
  td1: { type: 'number', default: 0, group: 'Totals' },
  td2: { type: 'number', default: 0, group: 'Totals' },
  td3: { type: 'number', default: 0, group: 'Totals' },
  pace: { type: 'number', default: 0.38, min: 0.038, max: 2, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 820, group: 'Box' },
  boxH: { type: 'number', default: 520, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <RecordListExit
      id="exit"
      boxH={boxH}
      boxW={boxW}
      clip={true}
      counterText={counterText}
      counts={counts}
      current={current}
      dates={dates}
      exit={exit}
      from={from}
      h={(t) => 3 * boxH}
      ink={ink}
      ink2={ink2}
      label={label}
      names={names}
      onSignal={onSignal}
      pace={pace}
      rate={rate}
      rule={rule}
      signal={signal}
      tagBg={tagBg}
      tagFg={tagFg}
      tags={tags}
      td0={td0}
      td1={td1}
      td2={td2}
      td3={td3}
      tfinal={tfinal}
      tlabels={tlabels}
      to={to}
      trace={trace}
      tunits={tunits}
      tv0={tv0}
      tv1={tv1}
      tv2={tv2}
      tv3={tv3}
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
