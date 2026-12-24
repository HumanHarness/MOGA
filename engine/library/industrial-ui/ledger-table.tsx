// <ledger-table> (examples/industrial-ui/components/ledger-table): a figure label and a title over a heavy rule, then a
// table ruled in hairlines that draw out row by row, then column by column, its words decoding into each cell from the
// top left: the first row names the columns (`heads`), the first column the rows; figures in the wide face (`figs`),
// words in bold Chinese (`words`; each "" where the other draws). Anchored at the top left of its box (`boxW` wide).
import LedgerTableExit from './ledger-table/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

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
    <LedgerTableExit
      id="exit"
      boxH={boxH}
      boxW={boxW}
      clip={true}
      exit={exit}
      fig={fig}
      figs={figs}
      h={(t) => 3 * boxH}
      heads={heads}
      ink={ink}
      ink2={ink2}
      ncols={ncols}
      rate={rate}
      rowHeight={rowHeight}
      title={title}
      w={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return 2 * boxW - left;
      }}
      words={words}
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
