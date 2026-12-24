// generates engine/library/industrial-ui/ledger-table.tsx
import { EYEBROW, MECH, RATE, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const label = 'max(24 * zoom, 20)';
// a line of Saira, and one that holds Chinese too (Noto Sans SC's ascent over Saira's descent): its height and where
// Saira's middle falls in it
const line = (s: string) => `(cjk(${s}) ? 1.599 : 1.574)`;
const mid = (s: string) => `(cjk(${s}) ? 0.812 : 0.787)`;
const figH = `(empty(fig) ? 0 : ${label} * ${line('fig')})`;
const titleTop = `(${figH} + 24 * zoom)`;
const titleH = `(${label} * ${line('title')})`;
const ruleTop = `(${titleTop} + ${titleH} + 14 * zoom)`;
const gridTop = `(${ruleTop} + 42 * zoom)`;
const headH = `(${label} * 1.15 + 14 * zoom)`;
const nc = 'max(1, ncols)';
const nr = `floor(words.length / ${nc} + 0.5)`;
const unit = `(boxW / (${nc} - 0.2))`;
const colX = (j: string) => `(${j} === 0 ? 0 : (${j} - 0.2) * ${unit})`;
const colW = (j: string) => `(${j} === 0 ? 0.8 : 1) * ${unit}`;
// a body cell (i over words and figs): its row (from 1) and column
const r = `(floor(i / ${nc}) + 1)`;
const j = `(i % ${nc})`;
const rowTop = `(${gridTop} + ${headH} + (${r} - 1) * rowHeight * zoom)`;
const kt = step(`0.2 + ${r} * 0.06`, 0.42, MECH);
const kl = step(`0.36 + ${j} * 0.06 + ${r} * 0.03`, 0.36, MECH);
const dec = (row: string, n: string) => decode(`clamp((t - (0.6 + ${row} * 0.1 + ${j} * 0.045)) / 0.36, 0, 1)`, `50 + ${n}`);
ind(
  0,
  `// <ledger-table> (examples/industrial-ui/components/ledger-table): a figure label and a title over a heavy rule, then a
// table ruled in hairlines that draw out row by row, then column by column, its words decoding into each cell from the
// top left: the first row names the columns (\`heads\`), the first column the rows; figures in the wide face (\`figs\`),
// words in bold Chinese (\`words\`; each "" where the other draws). Anchored at the top left of its box (\`boxW\` wide).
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
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  ind(
    3,
    `<Text id="fig" text={fig} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={1.574} color={ink2} x={(t) => size('fig').w / 2} y={(t) => ${label} * ${mid('fig')}} ${decode('clamp(t / 0.36, 0, 1)', 3)} />`,
  );
  ind(
    3,
    `<Text id="title" text={title} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={1.574} color={ink} x={(t) => size('title').w / 2} y={(t) => ${titleTop} + ${label} * ${mid('title')}} ${decode('clamp((t - 0.08) / 0.36, 0, 1)', 5)} />`,
  );
  const kh = step(0.1, 0.42, MECH);
  ind(3, `<Rect id="heavy" fill={ink} h={(t) => 2 * zoom} y={(t) => ${ruleTop} + zoom} w={(t) => ${kh} * boxW} x={(t) => (${kh} * boxW) / 2} />`);
  // the hairlines: a cell's top, and its left past the first column
  ind(3, `<Group id="tops" opacity={0.75}>`);
  ind(3, `{words.map((w, i) => (`);
  ind(4, `<Rect id="top" fill={ink} h={1} y={(t) => ${rowTop} + 0.5} w={(t) => ${kt} * ${colW(j)}} x={(t) => ${colX(j)} + (${kt} * ${colW(j)}) / 2} />`);
  ind(3, `))}`);
  ind(3, `</Group>`);
  ind(3, `<Group id="lefts" opacity={0.75}>`);
  ind(3, `{words.map((w, i) => (`);
  ind(
    4,
    `<Rect id="left" when={i % max(1, ncols) > 0} fill={ink} w={1} x={(t) => ${colX(j)} + 0.5} h={(t) => ${kl} * rowHeight * zoom} y={(t) => ${rowTop} + (${kl} * rowHeight * zoom) / 2} />`,
  );
  ind(3, `))}`);
  ind(3, `</Group>`);
  const kb = step(`0.2 + (${nr} + 1) * 0.06`, 0.42, MECH);
  ind(
    3,
    `<Rect id="bottom" fill={ink} opacity={0.75} h={1} y={(t) => ${gridTop} + ${headH} + ${nr} * rowHeight * zoom + 0.5} w={(t) => ${kb} * boxW} x={(t) => (${kb} * boxW) / 2} />`,
  );
  // the cells, each clipped to its box, its words from the top left (18 in, 22 past the first column)
  const cell = (id: string, list: string, row: string, col: string, top: string, h: string, look: string, size: string, n: string) => {
    ind(3, `{${list}.map((v, i) => (`);
    ind(4, `<Group id="${id}" clip x={(t) => ${colX(col)}} y={(t) => ${top}} w={(t) => ${colW(col)}} h={(t) => ${h}}>`);
    ind(
      5,
      `<Text id="${id}-text" text={v} ${look} size={(t) => ${size}} lineHeight={1.15} x={(t) => (${col} === 0 ? 0 : 22 * zoom) + size('${id}-text').w / 2} y={(t) => (${row} === 0 ? 0 : 18 * zoom) + ${size} * 0.575} ${dec(row, n)} />`,
    );
    ind(4, `</Group>`);
    ind(3, `))}`);
  };
  const cjk = `font="'Noto Sans SC', 'IU Saira'"`;
  cell('head', 'heads', '0', 'i', `${gridTop}`, headH, `${cjk} weight={700} color={ink2}`, label, 'i');
  cell('word', 'words', r, j, rowTop, 'rowHeight * zoom', `${cjk} weight={800} color={ink}`, '32 * zoom', `(i + ${nc})`);
  cell('figure', 'figs', r, j, rowTop, 'rowHeight * zoom', `font="IU Saira" weight={700} stretch={112} tabular color={ink}`, '44 * zoom', `(i + ${nc})`);
});
ind(0, `);`);
write('ledger-table.tsx', L, 3);
