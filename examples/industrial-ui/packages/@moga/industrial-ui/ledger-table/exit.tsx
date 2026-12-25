import LedgerTableBox from './box.tsx';

export const params = {
  fig: { type: 'string', default: 'FIG. 01-5 · 示意', group: 'Text', translate: true },
  title: { type: 'string', default: '// LEDGER', group: 'Text', translate: true },
  heads: { type: 'list', default: ['项目', '读数', '状态'], group: 'Text', translate: true },
  words: { type: 'list', default: ['数据库', '', '正常', '磁盘', '', ''], group: 'Text', translate: true },
  figs: { type: 'list', default: ['', '2.6 MB', '', '', '15.7 GB', '1.5 GB'], group: 'Text' },
  ncols: { type: 'number', default: 3, min: 1, group: 'Text' },
  rowHeight: { type: 'number', default: 120, min: 24, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 860, group: 'Box' },
  boxH: { type: 'number', default: 520, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <LedgerTableBox
      id="box"
      boxW={boxW}
      fig={fig}
      figs={figs}
      heads={heads}
      ink={ink}
      ink2={ink2}
      ncols={ncols}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      rate={rate}
      rowHeight={rowHeight}
      title={title}
      words={words}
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
