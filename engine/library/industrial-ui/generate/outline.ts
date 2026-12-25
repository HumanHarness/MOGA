// generates engine/library/industrial-ui/outline-word.tsx
import { SNAP, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
ind(
  0,
  `// <outline-word> (examples/industrial-ui/components/outline-word): a huge hollow word or number lying faintly behind a
// shot (BOOT, 01, R), as a plate stamped on a machine. It rises a little into place as it fades in. Anchored at the
// bottom left of its box (\`align\` right: the bottom right; \`boxW\` × \`boxH\`, which the converter passes). Put it under
// the shot's other layers. \`line\` is the ink at \`strength\`, which the converter works out from the palette.
export const params = {
  word: { type: 'string', default: 'BOOT', group: 'Text', translate: true },
  size: { type: 'number', default: 360, min: 40, max: 1200, group: 'Look' },
  strength: { type: 'number', default: 0.16, min: 0.02, max: 1, group: 'Look' },
  stroke: { type: 'number', default: 2.5, min: 0.5, max: 12, group: 'Look' },
  align: { type: 'string', default: 'left', group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1380, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  line: { type: 'color', default: 'light-dark(rgba(22,22,22,0.16), rgba(237,237,237,0.16))', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  const k = step(0, 0.6, SNAP);
  ind(3, `<Text`);
  ind(4, `id="word"`);
  ind(4, `text={word}`);
  ind(4, `font="IU Saira"`);
  ind(4, `size={(t) => size}`);
  ind(4, `weight={800}`);
  ind(4, `stretch={125}`);
  ind(4, `lineHeight={0.78}`);
  ind(4, `color="transparent"`);
  ind(4, `stroke={line}`);
  ind(4, `strokeWidth={(t) => stroke}`);
  ind(4, `x={(t) => (align === 'right' ? boxW - size('word').w / 2 : size('word').w / 2)}`);
  ind(4, `y={(t) => boxH - size('word').h / 2 + (1 - ${k}) * size * 0.08}`);
  ind(4, `opacity={(t) => ${k}}`);
  ind(3, `/>`);
});
ind(0, `);`);
write('outline-word.tsx', L, 2);
