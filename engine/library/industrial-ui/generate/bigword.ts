// generates engine/library/industrial-ui/big-word.tsx
import { MECH, NUM, RATE, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const u = '(size / 260)';
ind(
  0,
  `// <big-word> (examples/industrial-ui/components/big-word): one word as large as the frame allows, in the widest,
// heaviest cut: its letters slam in from the right one after another and stop hard, the last \`hollow\` of them drawn
// hollow. A short Chinese line under it, an index at its top right and a row of segments filling one by one under
// everything (key \`progress\`, or leave it at -1 to fill over the element's time). Fills its box (\`boxW\` × \`boxH\`,
// which the converter passes, with the word as its \`letters\`, one item a character).
export const params = {
  letters: { type: 'list', default: ['M', 'O', 'T', 'I', 'O', 'N'], group: 'Text' },
  hollow: { type: 'number', default: 1, min: 0, group: 'Look' },
  cn: { type: 'string', default: '', group: 'Text', translate: true },
  index: { type: 'string', default: '', group: 'Text' },
  segments: { type: 'number', default: 8, min: 1, max: 24, group: 'Look' },
  progress: { type: 'number', default: -1, min: -1, max: 1, group: 'Timing' },
  size: { type: 'number', default: 260, min: 40, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  ${RATE}
  boxW: { type: 'number', default: 1600, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the word: each letter slams in from the right, 45 ms after the one before
  ind(3, `<Row id="word" align="start" x={(t) => size('word').w / 2} y={(t) => boxH * 0.18 + size('word').h / 2}>`);
  ind(4, `{letters.map((letter, i) => (`);
  ind(
    5,
    `<Group id="letter" w={(t) => (i >= letters.length - max(0, floor(hollow + 0.5)) ? size('letter-hollow').w : size('letter-solid').w)} h={(t) => size * 0.8} x={(t) => (1 - ${step('i * 0.045', 0.36, MECH)}) * 0.9 * boxW}>`,
  );
  for (const hollow of [false, true]) {
    ind(6, `<Text`);
    ind(7, `id="letter-${hollow ? 'hollow' : 'solid'}"`);
    ind(7, `when={i ${hollow ? '>=' : '<'} letters.length - max(0, floor(hollow + 0.5))}`);
    ind(7, `text={letter}`);
    ind(7, `font="IU Saira"`);
    ind(7, `size={(t) => size}`);
    ind(7, `weight={900}`);
    ind(7, `stretch={125}`);
    ind(7, `lineHeight={0.8}`);
    ind(7, hollow ? `color="transparent" stroke={ink} strokeWidth={(t) => 3 * ${u}}` : `color={ink}`);
    ind(7, `x={(t) => size('letter-${hollow ? 'hollow' : 'solid'}').w / 2}`);
    ind(7, `y={(t) => (size * 0.8) / 2}`);
    ind(6, `/>`);
  }
  ind(5, `</Group>`);
  ind(4, `))}`);
  ind(3, `</Row>`);
  // the Chinese line wipes in under it
  const kc = step(0.35, 0.34, MECH);
  ind(
    3,
    `<Group id="cn-clip" when={!empty(cn)} clip x={0} y={(t) => boxH * 0.18 + size * 0.98 - 20} w={(t) => ${kc} * size('cn').w} h={(t) => size('cn').h + 40}>`,
  );
  ind(
    4,
    `<Text id="cn" text={cn} font="Noto Sans SC" size={(t) => 44 * ${u}} weight={900} lineHeight={1.448} color={ink} x={(t) => size('cn').w / 2} y={(t) => 20 + size('cn').h / 2} />`,
  );
  ind(3, `</Group>`);
  ind(
    3,
    `<Text id="index" when={!empty(index)} text={index} font="IU Saira" size={(t) => max(28 * ${u}, 20)} weight={800} lineHeight={1.574} color={ink} ${NUM} x={(t) => boxW - size('index').w / 2} y={(t) => size('index').h / 2} ${decode('clamp((t - 0.2) / 0.36, 0, 1)', 3)} />`,
  );
  // the segments, filling one after another
  const n = 'max(1, floor(segments + 0.5))';
  const sw = `(boxW - (${n} - 1) * 10 * ${u}) / ${n}`;
  const pr = `(progress < 0 ? clamp((t - 0.4) / max(0.5, (duration > 0 ? duration : 3) - 0.9), 0, 1) : clamp(progress, 0, 1))`;
  ind(3, `<Repeat id="segments" count={(t) => ${n}} columns={24} gap={0}>`);
  ind(
    4,
    `<Rect id="segment" fill="transparent" stroke={ink} strokeWidth={(t) => max(1, ${u})} x={(t, i) => i * (${sw} + 10 * ${u}) + (${sw}) / 2} y={(t) => boxH - 4 * ${u}} w={(t) => ${sw} - max(1, ${u})} h={(t) => 8 * ${u} - max(1, ${u})} />`,
  );
  ind(3, `</Repeat>`);
  ind(3, `<Repeat id="fills" count={(t) => ${n}} columns={24} gap={0}>`);
  ind(
    4,
    `<Rect id="fill" fill={ink} y={(t) => boxH - 4 * ${u}} h={(t) => 8 * ${u}} w={(t, i) => ease('${MECH}', clamp(${pr} * ${n} - i, 0, 1)) * ${sw}} x={(t, i) => i * (${sw} + 10 * ${u}) + (ease('${MECH}', clamp(${pr} * ${n} - i, 0, 1)) * ${sw}) / 2} />`,
  );
  ind(3, `</Repeat>`);
});
ind(0, `);`);
write('big-word.tsx', L, 3);
