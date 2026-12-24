// generates engine/library/industrial-ui/swatch-row.tsx
import { EYEBROW, MECH, RATE, SAIRA_LH, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const x = '(i * (side + gap))';
const k = step('i * 0.1', 0.45, MECH);
const size = 'max(20, side * 0.11)';
ind(
  0,
  `// <swatch-row> (examples/industrial-ui/components/swatch-row): the accent colours as cut-corner chips rising one after
// another, a trace bar under the current one (\`active\`), each name under its chip. Fills its box (\`boxW\` × \`boxH\`)
// from the top left. The converter passes the colours in \`colours\` and their names in \`labels\`, and each chip's
// \`side\` and the \`gap\` between them as the stage works them out.
export const params = {
  labels: { type: 'list', default: ['yellow', 'ice', 'amber', 'lime'], group: 'Swatches' },
  colours: { type: 'list', default: ['#FFFA00', '#7DE6FF', '#FFB31F', '#B8FF3D'], group: 'Swatches' },
  active: { type: 'number', default: -1, group: 'Look' },
  showNames: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  side: { type: 'number', default: 140, group: 'Box' },
  gap: { type: 'number', default: 28, group: 'Box' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 200, group: 'Box' },
  ${RATE}
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the chips, rising from their bottom edge, cut at the bottom right
  ind(3, `{colours.map((colour, i) => (`);
  ind(4, `<Group id="chip" clip mask="inverse" x={(t) => ${x}} y={(t) => side * (1 - ${k})} w={(t) => side} h={(t) => side * ${k}}>`);
  ind(5, `<Path id="chip-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => side} y={(t) => side * ${k}} scale={(t) => side * 0.14 * ${k}} />`);
  ind(5, `<Rect id="chip-fill" fill={colour} x={(t) => side / 2} y={(t) => (side * ${k}) / 2} w={(t) => side} h={(t) => side * ${k}} />`);
  ind(4, `</Group>`);
  ind(3, `))}`);
  const kb = step(0.5, 0.3, MECH);
  ind(3, `{labels.map((name, i) => (`);
  ind(3, `<Group id="under">`);
  ind(4, `<Rect id="bar" when={abs(active - i) < 0.5} fill={trace} h={4} y={(t) => side + 10} w={(t) => side * ${kb}} x={(t) => ${x} + (side * ${kb}) / 2} />`);
  ind(
    4,
    `<Text id="name" when={showNames > 0.5} text={name} font="IU Saira" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${size}} lineHeight={${SAIRA_LH}} color={ink2} x={(t) => ${x} + size('name').w / 2} y={(t) => side + 18 + ${size} * 0.787} ${decode(
      'clamp((t - i * 0.1 - 0.2) / 0.36, 0, 1)',
      '5 + i',
    )} />`,
  );
  ind(3, `</Group>`);
  ind(3, `))}`);
});
ind(0, `);`);
write('swatch-row.tsx', L, 2);
