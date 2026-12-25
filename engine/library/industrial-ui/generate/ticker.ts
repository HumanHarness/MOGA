// generates engine/library/industrial-ui/ticker-band.tsx
import { EYEBROW, MECH, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
ind(
  0,
  `// <ticker-band> (examples/industrial-ui/components/ticker-band): a dark band (dark in both themes) running a line of
// \`//\`-separated items right to left at a steady pace, as a machine's status ticker. It wipes in from the left. Fills
// its box (\`boxW\` × \`boxH\`). The converter writes the line out as the stage does, \`//  item  \` for each item, repeated
// \`copies\` times to cover the band twice over, as \`run\`; \`pace\` is the stage's \`speed\` (px a second).
export const params = {
  run: { type: 'string', default: '//  STATUS  //  STATUS  //  STATUS  ', group: 'Text' },
  copies: { type: 'number', default: 3, min: 1, group: 'Text' },
  pace: { type: 'number', default: 90, min: 0, group: 'Timing' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1920, group: 'Box' },
  boxH: { type: 'number', default: 40, group: 'Box' },
  bar: { type: 'color', default: '#161616', group: 'Colour' },
  barText: { type: 'color', default: '#EDEDED', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  ind(3, `<Group id="band" clip w={(t) => ${step(0, 0.42, MECH)} * boxW} h={(t) => boxH}>`);
  ind(4, `<Rect id="ground" x={(t) => boxW / 2} y={(t) => boxH / 2} w={(t) => boxW} h={(t) => boxH} fill={bar} />`);
  ind(
    4,
    `<Text id="run" text={run} font="IU Saira" size={(t) => max(20, boxH * 0.4)} weight={600} letterSpacing={0.14} color={barText} ${EYEBROW} x={(t) => size('run').w / 2 - ((pace * t) % max(1, size('run').w / copies))} y={(t) => boxH / 2} />`,
  );
  ind(3, `</Group>`);
});
ind(0, `);`);
write('ticker-band.tsx', L, 3);
