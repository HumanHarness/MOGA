// generates engine/library/industrial-ui/spec-table.tsx
import { MECH, RATE, SAIRA_LH, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const hasHead = '(head.length > 0)';
const hh = `(${hasHead} ? 44 * zoom : 0)`;
const rh = '(rowHeight * zoom)';
const label = 'max(24 * zoom, 20)';
// a column's left edge and width
const colX = (j: string) => `(${j} === 0 ? x0 : ${j} === 1 ? x1 : ${j} === 2 ? x2 : ${j} === 3 ? x3 : ${j} === 4 ? x4 : x5)`;
const colW = (j: string) => `(${j} === 0 ? w0 : ${j} === 1 ? w1 : ${j} === 2 ? w2 : ${j} === 3 ? w3 : ${j} === 4 ? w4 : w5)`;
// a row (r from 0, the header -1): when it steps in, and how far it has
const at = (r: string) => (r === '-1' ? '0' : `(0.1 + ${r} * pace)`);
const kr = (r: string) => step(at(r), 0.32, SNAP);
const rowTop = (r: string) => (r === '-1' ? '0' : `(${hh} + ${r} * ${rh})`);
const rowH = (r: string) => (r === '-1' ? '(44 * zoom)' : rh);
const shift = (r: string) => `(1 - ${kr(r)}) * -12 * zoom`;
ind(
  0,
  `// <spec-table> (examples/industrial-ui/components/spec-table): numbered rows divided by hairlines, the way a manual
// lists specifications: an ink index tag, then the row's cells (a wide English label, a bold Chinese name, values or a
// note) stepping in one after another; the current row's tag in the accent (\`active\`, keyable). Anchored at the top
// left of its box (\`boxW\` × \`boxH\`). The converter splits the stage's \`rows\` into \`head\` (a first row starting with
// #) and the cells a row at a time, each in the list its kind draws (\`cn\`, \`en\` or \`v\`; "" in the others), with
// a tag for each row in \`tags\`, and lays the columns out across the box (\`x0\`… their left edges, \`w0\`… widths).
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
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (`,
);
/** a cell: clipped to its column, centred in its row, decoding unless it is a Chinese name */
const cell = (d: number, id: string, list: string, r: string, j: string, look: string, size: string, lh: number, dec: boolean) => {
  ind(d, `{${list}.map((cell, i) => (`);
  ind(
    d + 1,
    `<Group id="${id}" clip x={(t) => ${colX(j)} + ${shift(r)}} y={${r === '-1' ? '0' : `(t) => ${rowTop(r)}`}} w={(t) => ${colW(j)}} h={(t) => ${rowH(r)}} opacity={(t) => (${j} < ncols ? clamp(${kr(r)} * 1.6, 0, 1) : 0)}>`,
  );
  ind(
    d + 2,
    `<Text id="${id}-text" text={cell} ${look} size={(t) => ${size}} lineHeight={${lh}} x={(t) => size('${id}-text').w / 2} y={(t) => ${rowH(r)} / 2} ${
      dec
        ? decode(`clamp((t - (${at(r)} + 0.05 + ${j} * 0.038)) / 0.36, 0, 1)`, r === '-1' ? `31 + ${j}` : `31 + (${r} + (${hasHead} ? 1 : 0)) * 7 + ${j}`, '')
        : ''
    } />`,
  );
  ind(d + 1, `</Group>`);
  ind(d, `))}`);
};
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the hairlines: the header's in ink, 2 thick; each row's in the rule colour
  ind(
    3,
    `<Rect id="head-line" when={head.length > 0} fill={ink} h={(t) => 2 * zoom} y={(t) => 43 * zoom} w={(t) => ${step(0, 0.42, MECH)} * boxW} x={(t) => (${step(0, 0.42, MECH)} * boxW) / 2} opacity={(t) => clamp(${kr('-1')} * 1.6, 0, 1)} />`,
  );
  ind(3, `{tags.map((tag, i) => (`);
  ind(
    4,
    `<Rect id="line" fill={rule} h={1} y={(t) => ${rowTop('i')} + ${rh} - 0.5} w={(t) => ${step(at('i'), 0.42, MECH)} * boxW} x={(t) => ${shift('i')} + (${step(at('i'), 0.42, MECH)} * boxW) / 2} opacity={(t) => clamp(${kr('i')} * 1.6, 0, 1)} />`,
  );
  ind(3, `))}`);
  // the index tags, cut at their bottom right; the active row's in the accent
  const on = `abs(active - i) < 0.5`;
  ind(3, `<Group id="tags">`);
  ind(3, `{tags.map((tag, i) => (`);
  ind(
    4,
    `<Group id="tag" when={numbered > 0.5} clip mask="inverse" x={(t) => 12 * zoom + ${shift('i')}} y={(t) => ${rowTop('i')} + (${rh} - 24 * zoom) / 2} w={(t) => 40 * zoom} h={(t) => 24 * zoom} opacity={(t) => clamp(${kr('i')} * 1.6, 0, 1)}>`,
  );
  ind(5, `<Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => 40 * zoom} y={(t) => 24 * zoom} scale={(t) => 7 * zoom} />`);
  ind(5, `<Rect id="tag-ground" fill={tagBg} x={(t) => 20 * zoom} y={(t) => 12 * zoom} w={(t) => 40 * zoom} h={(t) => 24 * zoom} />`);
  ind(
    5,
    `<Rect id="tag-on" fill={signal} opacity={(t) => (${on} ? 1 : 0)} x={(t) => 20 * zoom} y={(t) => 12 * zoom} w={(t) => 40 * zoom} h={(t) => 24 * zoom} />`,
  );
  for (const lit of [false, true])
    ind(
      5,
      `<Text id="tag-text${lit ? '-on' : ''}" text={tag} font="IU Saira" weight={700} stretch={112} tabular size={(t) => max(20 * zoom, 20)} lineHeight={${SAIRA_LH}} color={${lit ? 'onSignal' : 'tagFg'}} opacity={(t) => (${on} ? ${lit ? 1 : 0} : ${lit ? 0 : 1})} x={(t) => 20 * zoom} y={(t) => 12 * zoom} />`,
    );
  ind(4, `</Group>`);
  ind(3, `))}`);
  ind(3, `</Group>`);
  // the cells
  cell(3, 'head', 'head', '-1', 'i', `font="IU Saira" weight={600} stretch={125} letterSpacing={0.14} color={ink2}`, label, SAIRA_LH, true);
  const r = 'floor(i / ncols)',
    j = '(i % ncols)';
  cell(3, 'en', 'en', r, j, `font="IU Saira" weight={700} stretch={125} letterSpacing={0.1} upper color={ink}`, label, SAIRA_LH, true);
  cell(3, 'v', 'v', r, j, `font="IU Saira" weight={500} color={ink2}`, label, SAIRA_LH, true);
  cell(3, 'cn', 'cn', r, j, `font="Noto Sans SC" weight={800} color={ink}`, '32 * zoom', 1.448, false);
});
ind(0, `);`);
write('spec-table.tsx', L, 2.5);
