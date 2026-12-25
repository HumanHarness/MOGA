// <spec-table> (examples/industrial-ui/components/spec-table): numbered rows divided by hairlines, the way a manual
// lists specifications: an ink index tag, then the row's cells (a wide English label, a bold Chinese name, values or a
// note) stepping in one after another; the current row's tag in the accent (`active`, keyable). Anchored at the top
// left of its box (`boxW` × `boxH`). The converter splits the stage's `rows` into `head` (a first row starting with
// #) and the cells a row at a time, each in the list its kind draws (`cn`, `en` or `v`; "" in the others), with
// a tag for each row in `tags`, and lays the columns out across the box (`x0`… their left edges, `w0`… widths).
import SpecTableExit from './spec-table/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.5}};

export const params = {
  head: { type: 'list', default: [], group: 'Text', translate: true },
  cn: { type: 'list', default: ['', '网页', '', '', '手机网页', '', '', 'iOS', '', '', '', ''], group: 'Text', translate: true },
  en: { type: 'list', default: ['WEB', '', '', 'MOBILE WEB', '', '', 'IOS', '', '', 'ANDROID', '', ''], group: 'Text', translate: true },
  v: { type: 'list', default: ['', '', '样式表直接引用', '', '', 'H5 与 PWA', '', '', 'SwiftUI 写法', '', 'Android', 'Compose 写法'], group: 'Text' },
  tags: { type: 'list', default: ['01', '02', '03', '04'], group: 'Text' },
  active: { type: 'number', default: -1, group: 'Look' },
  numbered: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  pace: { type: 'number', default: 0.1, min: 0.038, max: 2, group: 'Timing' },
  rowHeight: { type: 'number', default: 64, min: 24, max: 200, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  ncols: { type: 'number', default: 3, min: 1, max: 6, group: 'Columns' },
  x0: { type: 'number', default: 88, group: 'Columns' },
  x1: { type: 'number', default: 341, group: 'Columns' },
  x2: { type: 'number', default: 594, group: 'Columns' },
  x3: { type: 'number', default: 0, group: 'Columns' },
  x4: { type: 'number', default: 0, group: 'Columns' },
  x5: { type: 'number', default: 0, group: 'Columns' },
  w0: { type: 'number', default: 229, group: 'Columns' },
  w1: { type: 'number', default: 229, group: 'Columns' },
  w2: { type: 'number', default: 506, group: 'Columns' },
  w3: { type: 'number', default: 0, group: 'Columns' },
  w4: { type: 'number', default: 0, group: 'Columns' },
  w5: { type: 'number', default: 0, group: 'Columns' },
  boxW: { type: 'number', default: 1100, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <SpecTableExit
      id="exit"
      active={active}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      cn={cn}
      en={en}
      exit={exit}
      h={(t) => 3 * boxH}
      head={head}
      ink={ink}
      ink2={ink2}
      ncols={ncols}
      numbered={numbered}
      onSignal={onSignal}
      pace={pace}
      rate={rate}
      rowHeight={rowHeight}
      rule={rule}
      signal={signal}
      tagBg={tagBg}
      tagFg={tagFg}
      tags={tags}
      v={v}
      w={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return 2 * boxW - left;
      }}
      w0={w0}
      w1={w1}
      w2={w2}
      w3={w3}
      w4={w4}
      w5={w5}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
      }}
      x0={x0}
      x1={x1}
      x2={x2}
      x3={x3}
      x4={x4}
      x5={x5}
      y={(t) => -boxH / 2 - boxH}
      zoom={zoom}
    />
  </Group>
);
