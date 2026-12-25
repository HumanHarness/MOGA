// generates engine/library/industrial-ui/chip-grid.tsx
import { MECH, SNAP, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const cols = 'max(1, floor(columns + 0.5))';
const rowsN = `max(1, -floor(-labels.length / ${cols}))`;
const tw = `((boxW - gap * (${cols} - 1)) / ${cols})`;
const th = `((boxH - gap * (${rowsN} - 1)) / ${rowsN})`;
const u = `(${th} / 100)`;
const tx = `(i % ${cols}) * (${tw} + gap)`;
const ty = `floor(i / ${cols}) * (${th} + gap)`;
const kin = step('i * 0.038', 0.32, SNAP);
const k = `clamp(1 - abs(active - i), 0, 1) * ${step('activeAt', 0.45, MECH)}`;
ind(
  0,
  `// <chip-grid> (examples/industrial-ui/components/chip-grid): cut-corner tiles in a grid, each a number tag and a
// name, stepping in one after another; the current one (\`active\`, keyable: between two tiles it slides from one to
// the next) fills with the accent and gets an ink bar. Fills its box (\`boxW\` × \`boxH\`, which the converter passes,
// with \`tiles\`' rows as \`numbers\` and \`labels\`).
export const params = {
  numbers: { type: 'list', default: ['No.021', 'No.022', 'No.023', 'No.024', 'No.025', 'No.026'], group: 'Text' },
  labels: { type: 'list', default: ['仓储', '布线', '巡检', '清单', '夜班', '替换'], group: 'Text', translate: true },
  columns: { type: 'number', default: 3, min: 1, max: 8, group: 'Look' },
  active: { type: 'number', default: 5, group: 'Look' },
  activeAt: { type: 'number', default: 0.6, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 14, min: 0, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 600, group: 'Box' },
  boxH: { type: 'number', default: 360, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the tiles: ground, the accent, the bar and the name
  ind(3, `{labels.map((label, i) => (`);
  ind(4, `<Group id="tile" x={(t) => ${tx}} y={(t) => ${ty} + (1 - ${kin}) * 10 * ${u}} opacity={(t) => clamp(${kin} * 1.6, 0, 1)}>`);
  ind(5, `<Group id="tile-clip" clip w={(t) => ${tw}} h={(t) => ${th}} mask="inverse">`);
  ind(6, `<Path id="tile-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => ${tw}} y={(t) => ${th}} scale={(t) => 12 * ${u}} />`);
  ind(6, `<Rect id="tile-ground" x={(t) => ${tw} / 2} y={(t) => ${th} / 2} w={(t) => ${tw}} h={(t) => ${th}} fill={chip} />`);
  ind(
    6,
    `<Rect id="tile-fill" fill={signal} y={(t) => ${th} / 2} h={(t) => ${th}} w={(t) => ${k} * ${tw}} x={(t) => (active >= i ? (${k} * ${tw}) / 2 : ${tw} - (${k} * ${tw}) / 2)} />`,
  );
  ind(6, `<Rect id="tile-bar" fill={ink} x={(t) => 2.5 * ${u}} w={(t) => 5 * ${u}} h={(t) => ${k} * ${th}} y={(t) => (${k} * ${th}) / 2} />`);
  for (const on of [false, true])
    ind(
      6,
      `<Text id="tile-label${on ? '-on' : ''}" text={label} font="Noto Sans SC" size={(t) => (32 * ${th}) / 160} weight={800} lineHeight={1.448} color={${on ? 'onSignal' : 'ink'}} opacity={(t) => (${k} > 0.5 ? ${on ? 1 : 0} : ${on ? 0 : 1})} x={(t) => 14 * ${u} + size('tile-label${on ? '-on' : ''}').w / 2} y={(t) => ${th} - 16 * ${u} - size('tile-label${on ? '-on' : ''}').h / 2} />`,
    );
  ind(5, `</Group>`);
  ind(4, `</Group>`);
  ind(3, `))}`);
  // each tile's number, on its dark tag
  ind(3, `{numbers.map((number, i) => (`);
  ind(
    4,
    `<Row id="tag" fill={tagBg} paddingTop={(t) => 2 * ${u}} paddingBottom={(t) => 2 * ${u}} paddingLeft={(t) => 6 * ${u}} paddingRight={(t) => 8 * ${u}} x={(t) => ${tx} + 14 * ${u} + size('tag').w / 2} y={(t) => ${ty} + (1 - ${kin}) * 10 * ${u} + 14 * ${u} + size('tag').h / 2} opacity={(t) => (i < labels.length ? clamp(${kin} * 1.6, 0, 1) : 0)}>`,
  );
  ind(
    5,
    `<Text id="tag-text" text={number} font="IU Saira" size={(t) => max((24 * ${th}) / 160, 20)} weight={700} stretch={112} lineHeight={1.574} color={tagFg} />`,
  );
  ind(4, `</Row>`);
  ind(3, `))}`);
});
ind(0, `);`);
write('chip-grid.tsx', L, 2.5);
