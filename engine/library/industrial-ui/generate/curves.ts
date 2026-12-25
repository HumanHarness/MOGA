// generates engine/library/industrial-ui/curve-plot.tsx
import { EYEBROW, MECH, RATE, SAIRA_LH, SNAP, EASE, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const u = '(sz / 180)';
const gap = '(40 * (boxW / 640))';
const px = `(i * (sz + ${gap}))`;
const at = '(i * pace)';
const ka = step(at, 0.42, MECH);
const kd = `clamp((t - ${at} - 0.2) / 0.6, 0, 1)`;
const label = `max(24 * ${u}, 20)`;
const fn = `(kind === 'mech' ? ease('${MECH}', ${kd}) : kind === 'ease' ? ease('${EASE}', ${kd}) : ease('${SNAP}', ${kd}))`;
ind(
  0,
  `// <curve-plot> (examples/industrial-ui/components/curve-plot): the pack's motion curves plotted side by side, each
// drawn out from its corner with a dot riding its end, a wide label and a Chinese name under it; then three heavy bars
// stopping hard at the bottom right, the middle one in the accent. Fills its box (\`boxW\` × \`boxH\`). The converter
// passes each curve's plot as SVG path data in \`paths\`, \`sz\` square, its curve's name in \`kinds\` (snap, mech or ease,
// which the dot follows), and its words in \`labels\` and \`cns\`.
export const params = {
  labels: { type: 'list', default: ['APPEAR', 'IN / OUT', 'COLOUR'], group: 'Text', translate: true },
  cns: { type: 'list', default: ['出现时用', '进入和退出', '颜色变化'], group: 'Text', translate: true },
  kinds: { type: 'list', default: ['snap', 'mech', 'ease'], group: 'Curves' },
  paths: { type: 'list', default: ['M0 0', 'M0 0', 'M0 0'], group: 'Curves' },
  sz: { type: 'number', default: 210.67, group: 'Curves' },
  bars: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  pace: { type: 'number', default: 0.3, min: 0.038, max: 2, group: 'Timing' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 800, group: 'Box' },
  boxH: { type: 'number', default: 460, group: 'Box' },
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the axes: up the left from the top, along the bottom from the corner
  const aw = `max(1, ${u})`;
  ind(3, `<Group id="axes">`);
  ind(3, `{labels.map((lab, i) => (`);
  ind(4, `<Group id="axis" x={(t) => ${px}}>`);
  ind(5, `<Rect id="axis-y" fill={ink} w={(t) => ${aw}} x={0} h={(t) => sz * ${ka}} y={(t) => (sz * ${ka}) / 2} />`);
  ind(5, `<Rect id="axis-x" fill={ink} h={(t) => ${aw}} y={(t) => sz} w={(t) => sz * ${ka}} x={(t) => (sz * ${ka}) / 2} />`);
  ind(5, `<Ellipse id="end" fill={ink} w={(t) => 6 * ${u}} h={(t) => 6 * ${u}} y={(t) => sz} />`);
  ind(4, `</Group>`);
  ind(3, `))}`);
  ind(3, `</Group>`);
  // the curve, drawn out as far across as it has got
  ind(3, `{paths.map((d, i) => (`);
  ind(4, `<Group id="curve" clip x={(t) => ${px} - 4 * ${u}} y={(t) => -sz} w={(t) => ${kd} * sz + 4 * ${u}} h={(t) => 3 * sz}>`);
  ind(5, `<Path id="curve-line" d={d} stroke={ink} strokeWidth={(t) => 2.4 * ${u}} x={(t) => 4 * ${u}} y={(t) => sz} />`);
  ind(4, `</Group>`);
  ind(3, `))}`);
  ind(3, `{kinds.map((kind, i) => (`);
  ind(
    4,
    `<Ellipse id="dot" fill={signal} stroke={ink} strokeWidth={(t) => 1.2 * ${u}} w={(t) => 10 * ${u}} h={(t) => 10 * ${u}} x={(t) => ${px} + ${kd} * sz} y={(t) => sz - ${fn} * sz} opacity={(t) => (${kd} > 0 ? 1 : 0)} />`,
  );
  ind(3, `))}`);
  // the words under it
  const labTop = `sz + 18 * ${u}`;
  ind(3, `{labels.map((lab, i) => (`);
  ind(
    4,
    `<Text id="lab" text={lab} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink} x={(t) => ${px} + size('lab').w / 2} y={(t) => ${labTop} + ${label} * 0.787} ${decode(
      `clamp((t - ${at} - 0.3) / 0.36, 0, 1)`,
      '9 + i',
    )} />`,
  );
  ind(3, `))}`);
  ind(3, `{cns.map((cn, i) => (`);
  ind(
    4,
    `<Text id="cn" text={cn} font="Noto Sans SC" weight={400} size={(t) => ${label}} lineHeight={1.448} color={ink2} x={(t) => ${px} + size('cn').w / 2} y={(t) => ${labTop} + ${label} * ${SAIRA_LH} + ${label} * 0.724} opacity={(t) => ${step(`${at} + 0.4`, 0.3, SNAP)}} />`,
  );
  ind(3, `))}`);
  // the bars, right-aligned at the bottom right, stopping hard
  for (let b = 0; b < 3; b++) {
    const kb = step(`labels.length * pace + 0.4 + ${b * 0.1}`, 0.36, MECH);
    ind(
      3,
      `<Rect id="bar-${b}" when={bars > 0.5} fill={${b === 1 ? 'signal' : 'ink'}} h={(t) => 16 * ${u}} y={(t) => boxH - (${2 - b} * 30 + 8) * ${u}} w={(t) => 64 * ${u} * ${kb}} x={(t) => boxW - (64 * ${u} * ${kb}) / 2} />`,
    );
  }
});
ind(0, `);`);
write('curve-plot.tsx', L, 3);
