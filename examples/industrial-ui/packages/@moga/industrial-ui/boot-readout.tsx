// <boot-readout> (examples/industrial-ui/components/boot-readout): a heading over rows that come up one after another
// as a machine boots: an index tag, a wide label with its Chinese name, and under them a big value decoding (a
// Chinese one wiped on instead). Anchored at the top left of its box (`boxW` × `boxH`). The converter splits the
// stage's `rows` (`LABEL|中文|value`) into `labels` (`LABEL 中文`, an en and a thin space apart) and the values in `vals` or, when Chinese, `cjkVals`
// ("" in the other), with a tag for each row in `tags`.
import BootReadoutExit from './boot-readout/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4.5}};

export const params = {
  heading: { type: 'string', default: '// BOOT SEQUENCE 进程 · 冷启动', group: 'Text', translate: true },
  tags: { type: 'list', default: ['01', '02', '03', '04'], group: 'Text' },
  labels: { type: 'list', default: ['NAME  名称', 'VERSION  版本', 'DATE  日期', 'PARTS  部件'], group: 'Text', translate: true },
  vals: { type: 'list', default: ['industrial-ui', '1.0.0', '2026.12.04', ''], group: 'Text', translate: true },
  cjkVals: { type: 'list', default: ['', '', '', '16 个'], group: 'Text', translate: true },
  pace: { type: 'number', default: 0.9, min: 0.038, max: 4, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 760, group: 'Box' },
  boxH: { type: 'number', default: 560, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <BootReadoutExit
      id="exit"
      boxH={boxH}
      boxW={boxW}
      cjkVals={cjkVals}
      clip={true}
      exit={exit}
      h={(t) => 3 * boxH}
      heading={heading}
      ink={ink}
      ink2={ink2}
      labels={labels}
      pace={pace}
      rate={rate}
      rule={rule}
      tagBg={tagBg}
      tagFg={tagFg}
      tags={tags}
      vals={vals}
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
