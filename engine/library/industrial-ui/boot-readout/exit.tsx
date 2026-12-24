import BootReadoutBox from './box.tsx';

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
    <BootReadoutBox
      id="box"
      boxW={boxW}
      cjkVals={cjkVals}
      heading={heading}
      ink={ink}
      ink2={ink2}
      labels={labels}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      pace={pace}
      rate={rate}
      rule={rule}
      tagBg={tagBg}
      tagFg={tagFg}
      tags={tags}
      vals={vals}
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
