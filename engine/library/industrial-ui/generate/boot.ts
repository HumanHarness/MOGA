// generates engine/library/industrial-ui/boot-readout.tsx
import { EYEBROW, GLYPHS, MECH, RATE, SAIRA_LH, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const label = 'max(24 * zoom, 20)';
const micro = 'max(20 * zoom, 20)';
const big = '(76 * 0.8 * zoom)';
// a row: 14 above, the label's line, 4, the value's (1.15), 14 below
// a line of Saira holding Chinese too: Noto Sans SC's ascent (1.16) over Saira's descent (0.439)
const labLine = `(${label} * 1.599)`;
const sairaMid = `(${label} * 0.812)`;
const rowH = `(28 * zoom + ${labLine} + 4 * zoom + ${big} * 1.15)`;
const at = '(0.3 + i * pace)';
const kr = step(at, 0.32, SNAP);
const top = `(${labLine} + 26 * zoom + i * ${rowH})`;
const show = `opacity={(t) => clamp(${kr} * 2, 0, 1)}`;
const valY = `${top} + 18 * zoom + ${labLine} + ${big} * 0.575`;
ind(
  0,
  `// <boot-readout> (examples/industrial-ui/components/boot-readout): a heading over rows that come up one after another
// as a machine boots: an index tag, a wide label with its Chinese name, and under them a big value decoding (a
// Chinese one wiped on instead). Anchored at the top left of its box (\`boxW\` × \`boxH\`). The converter splits the
// stage's \`rows\` (\`LABEL|中文|value\`) into \`labels\` (\`LABEL 中文\`, an en and a thin space apart) and the values in \`vals\` or, when Chinese, \`cjkVals\`
// ("" in the other), with a tag for each row in \`tags\`.
export const params = {
  heading: { type: 'string', default: '// BOOT SEQUENCE 进程 · 冷启动', group: 'Text', translate: true },
  tags: { type: 'list', default: ['01', '02', '03', '04'], group: 'Text' },
  labels: { type: 'list', default: ['NAME\u2002\u2009名称', 'VERSION\u2002\u2009版本', 'DATE\u2002\u2009日期', 'PARTS\u2002\u2009部件'], group: 'Text', translate: true },
  vals: { type: 'list', default: ['industrial-ui', '1.0.0', '2026.12.04', ''], group: 'Text', translate: true },
  cjkVals: { type: 'list', default: ['', '', '', '16 个'], group: 'Text', translate: true },
  pace: { type: 'number', default: 0.9, min: 0.038, max: 4, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 760, group: 'Box' },
  boxH: { type: 'number', default: 560, group: 'Box' },
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  ind(
    3,
    `<Text id="heading" text={heading} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink} x={(t) => size('heading').w / 2} y={(t) => ${sairaMid}} ${decode(
      'clamp(t / 0.36, 0, 1)',
      3,
    )} />`,
  );
  ind(3, `<Group id="lines">`);
  ind(3, `{tags.map((tag, i) => (`);
  const kl = step(`${at} + 0.05`, 0.42, MECH);
  ind(4, `<Rect id="line" fill={rule} h={1} y={(t) => ${top} + ${rowH} - 0.5} w={(t) => ${kl} * boxW} x={(t) => (${kl} * boxW) / 2} ${show} />`);
  ind(3, `))}`);
  ind(3, `</Group>`);
  ind(3, `<Group id="tags">`);
  ind(3, `{tags.map((tag, i) => (`);
  ind(4, `<Group id="tag" clip mask="inverse" y={(t) => ${top} + 18 * zoom} w={(t) => 32 * zoom} h={(t) => 20 * zoom} ${show}>`);
  ind(5, `<Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => 32 * zoom} y={(t) => 20 * zoom} scale={(t) => 6 * zoom} />`);
  ind(5, `<Rect id="tag-ground" fill={tagBg} x={(t) => 16 * zoom} y={(t) => 10 * zoom} w={(t) => 32 * zoom} h={(t) => 20 * zoom} />`);
  ind(
    5,
    `<Text id="tag-text" text={tag} font="IU Saira" weight={700} stretch={112} size={(t) => ${micro}} lineHeight={${SAIRA_LH}} color={tagFg} x={(t) => 16 * zoom} y={(t) => 10 * zoom} />`,
  );
  ind(4, `</Group>`);
  ind(3, `))}`);
  ind(3, `</Group>`);
  // the label with its Chinese name after it (\u2002\u2009 for the stage's 0.9 em), the label decoding, the name as it is
  const english = 'max(1, len(lab) - (unitsOf(lab) - words(lab)) - 1)';
  ind(3, `{labels.map((lab, i) => (`);
  ind(
    4,
    `<Text id="lab" text={lab} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink2} x={(t) => 62 * zoom + size('lab').w / 2} y={(t) => ${top} + 14 * zoom + ${sairaMid}} ${show} split="chars" glyphs="${GLYPHS}" unitGlyph={(t, u, units) => {
        const n = ${english};
        const k = clamp((t - ${at}) / 0.3, 0, 1);
        const settled = floor(n * k + 0.000001);
        const shown = -floor(-(n * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled || u >= n ? -1 : u >= shown ? -2 : floor(seeded((11 + i) * 7919 + f, u - settled) * ${GLYPHS.length});
      }} />`,
  );
  ind(3, `))}`);
  // the value: decoding, or a Chinese one wiped on
  ind(3, `{vals.map((val, i) => (`);
  ind(
    4,
    `<Text id="val" text={val} font="IU Saira" weight={700} stretch={112} size={(t) => ${big}} lineHeight={1.15} color={ink} x={(t) => 62 * zoom + size('val').w / 2} y={(t) => ${valY}} ${show} ${decode(
      `clamp((t - ${at} - 0.1) / 0.6, 0, 1)`,
      '21 + i',
    )} />`,
  );
  ind(3, `))}`);
  const kw = step(`${at} + 0.1`, 0.4, MECH);
  ind(3, `{cjkVals.map((val, i) => (`);
  ind(4, `<Group id="cjk-val" clip x={(t) => 62 * zoom} y={(t) => ${valY} - ${big}} w={(t) => ${kw} * size('cjk-val-text').w} h={(t) => 2 * ${big}} ${show}>`);
  ind(
    5,
    `<Text id="cjk-val-text" text={val} font="'Noto Sans SC', 'IU Saira'" weight={900} size={(t) => ${big}} lineHeight={1.15} color={ink} x={(t) => size('cjk-val-text').w / 2} y={(t) => ${big}} />`,
  );
  ind(4, `</Group>`);
  ind(3, `))}`);
});
ind(0, `);`);
write('boot-readout.tsx', L, 4.5);
