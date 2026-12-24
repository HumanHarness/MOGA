// generates engine/library/industrial-ui/section-head.tsx
import { EYEBROW, MECH, RATE, SAIRA_LH, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const numSize = `(layout === 'side' ? 340 : 190)`;
ind(
  0,
  `// <section-head> (examples/industrial-ui/components/section-head): the name of a section or a rule, as a development
// manual prints it. A huge wide number (its digits rolling up into place one after another, or drawn hollow and filled
// from the bottom like a gauge: \`entrance\` fill), a \`//\` eyebrow, a wide upper-case English title over a bold Chinese
// one, and a line of body text; any part can be left empty. \`mark\` lays the accent behind a few words of the Chinese
// title or the body (\`markOn\`, which the converter works out), wiping in once the words have landed. Three layouts:
// stack (number above the words), side (number to the left, words beside it) and text (no number). Anchored at the top
// left of its box (\`boxW\` × \`boxH\`, which the converter passes), drawn at \`zoom\` (the stage's \`scale\`); a label never goes under 20 px.
//
// The number is measured once out of the layout and drawn over its slot, so it can roll, wipe and fill without moving
// the words. Generated: both layouts write the words out once each.
export const params = {
  number: { type: 'string', default: '01', group: 'Text' },
  eyebrow: { type: 'string', default: '// RULE 01', group: 'Text', translate: true },
  title: { type: 'string', default: 'ONE ACCENT', group: 'Text', translate: true },
  cn: { type: 'string', default: '使用唯一强调色', group: 'Text', translate: true },
  body: { type: 'string', default: '', group: 'Text', translate: true },
  mark: { type: 'string', default: '', group: 'Text', translate: true },
  markOn: { type: 'string', default: 'body', group: 'Text' },
  layout: { type: 'string', default: 'stack', group: 'Look' },
  bodyStyle: { type: 'string', default: 'plain', group: 'Look' },
  outline: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  entrance: { type: 'string', default: 'roll', group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.1, group: 'Look' },
  exit: { type: 'string', default: 'wipe', group: 'Look' },
  ${RATE}
  boxW: { type: 'number', default: 1000, group: 'Box' },
  boxH: { type: 'number', default: 300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  bodyColor: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (`,
);
const words = (d: number, sfx: string, side: boolean) => {
  ind(d, `<Column id="words${sfx}" align="start">`);
  const D = d + 1;
  ind(
    D,
    `<Text id="eyebrow${sfx}" when={!empty(eyebrow)} text={eyebrow} font="IU Saira" size={(t) => max(24, 20 / zoom)} weight={600} letterSpacing={0.14} lineHeight={${SAIRA_LH}} color={ink} ${EYEBROW} ${decode(`clamp((t - 0.1) / 0.36, 0, 1)`, 11)} />`,
  );
  ind(D, `<Rect id="eyebrow-gap${sfx}" when={!empty(eyebrow)} w={0} h={${side ? 12 : `layout === 'text' ? 10 : 12`}} />`);
  ind(
    D,
    `<Text id="title${sfx}" when={!empty(title)} text={title} font="IU Saira" size={${side ? '44' : `(t) => (layout === 'stack' ? max(28, 20 / zoom) : 44)`}} weight={700} letterSpacing={0.02} lineHeight={1.1} color={ink} stretch={125} ${decode(`clamp((t - 0.16) / 0.36, 0, 1)`, 13)} />`,
  );
  ind(D, `<Rect id="title-gap${sfx}" when={!empty(title)} w={0} h={${side ? 8 : 6}} />`);
  // the Chinese title wipes in from the left, mechanically
  const kc = `const kc = ${step(0.22, 0.34, MECH)};`;
  ind(D, `<Column id="cn-clip${sfx}" when={!empty(cn)} align="start" clip w={(t) => {\n        ${kc}\n        return kc * size('cn${sfx}').w;\n      }}>`);
  ind(D + 1, `<Text`);
  ind(D + 2, `id="cn${sfx}"`);
  ind(D + 2, `text={cn}`);
  ind(D + 2, `font="Noto Sans SC"`);
  ind(D + 2, `size={${side ? 76 : `layout === 'text' ? 120 : 76`}}`);
  ind(D + 2, `weight={900}`);
  ind(D + 2, `lineHeight={1.18}`);
  ind(D + 2, `color={ink}`);
  ind(D + 2, `mark={mark}`);
  ind(D + 2, `markColor={signal}`);
  ind(D + 2, `markStyle="fill"`);
  ind(D + 2, `markText={onSignal}`);
  ind(D + 2, `markProgress={(t) => (markOn === 'cn' ? ${step(0.55, 0.45, MECH)} : 0)}`);
  ind(D + 2, `x={(t) => {\n          ${kc}\n          return (1 - kc) * -18;\n        }}`);
  ind(D + 1, `/>`);
  ind(D, `</Column>`);
  for (const bold of [false, true]) {
    const b = bold ? '-bold' : '';
    const kb = `const kb = ${step(0.34, 0.4, SNAP)};`;
    ind(D, `<Rect id="body-gap${b}${sfx}" when={!empty(body) && bodyStyle ${bold ? '===' : '!=='} 'bold'} w={0} h={${bold ? 4 : side ? 22 : 30}} />`);
    ind(D, `<Text`);
    ind(D + 1, `id="body${b}${sfx}"`);
    ind(D + 1, `when={!empty(body) && bodyStyle ${bold ? '===' : '!=='} 'bold'}`);
    ind(D + 1, `text={body}`);
    ind(D + 1, `font="Noto Sans SC"`);
    ind(D + 1, `size={${bold ? 44 : 32}}`);
    ind(D + 1, `weight={${bold ? 800 : 400}}`);
    ind(D + 1, `lineHeight={1.6}`);
    ind(D + 1, `color={bodyColor}`);
    ind(D + 1, `mark={mark}`);
    ind(D + 1, `markColor={signal}`);
    ind(D + 1, `markStyle="fill"`);
    ind(D + 1, `markText={onSignal}`);
    ind(D + 1, `markProgress={(t) => (markOn === 'body' ? ${step(0.55, 0.45, MECH)} : 0)}`);
    ind(D + 1, `opacity={(t) => {\n          ${kb}\n          return kb;\n        }}`);
    ind(D + 1, `y={(t) => {\n          ${kb}\n          return (1 - kb) * 8;\n        }}`);
    ind(D, `/>`);
  }
  ind(d, `</Column>`);
};
const hasNum = `layout !== 'text' && !empty(number)`;
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  ind(3, `<Group id="scaled" scale={zoom}>`);
  const D = 4;
  // the number, measured where nobody sees it
  ind(
    D,
    `<Text id="num-measure" when={${hasNum}} text={number} font="IU Saira" size={${numSize}} weight={800} lineHeight={0.8} stretch={125} tabular opacity={0} />`,
  );
  for (const side of [false, true]) {
    const sfx = side ? '-side' : '';
    const C = side ? 'Row' : 'Column';
    ind(D, `<${C}`);
    ind(D + 1, `id="root${sfx}"`);
    ind(D + 1, `when={layout ${side ? '===' : '!=='} 'side'}`);
    ind(D + 1, `align=${side ? '"center"' : '"start"'}`);
    ind(D + 1, `gap={${side ? 64 : 40}}`);
    ind(D + 1, `x={(t) => size('root${sfx}').w / 2}`);
    ind(D + 1, `y={(t) => size('root${sfx}').h / 2}`);
    ind(D, `>`);
    ind(D + 1, `<Rect id="num-slot${sfx}" when={${hasNum}} w={(t) => size('num-measure').w} h={(t) => size('num-measure').h + ${numSize} * 0.08} />`);
    words(D + 1, sfx, side);
    ind(D, `</${C}>`);
  }
  // the number over its slot: rolling up digit by digit, or hollow, then filled from the bottom
  const slotY = `(layout === 'side' ? (size('root-side').h - size('num-measure').h - ${numSize} * 0.08) / 2 : 0) + ${numSize} * 0.04`;
  ind(D, `<Group id="num" when={${hasNum}} x={(t) => size('num-measure').w / 2} y={(t) => ${slotY} + size('num-measure').h / 2}>`);
  ind(D + 1, `<Text`);
  ind(D + 2, `id="num-roll"`);
  ind(D + 2, `when={entrance !== 'fill'}`);
  ind(D + 2, `text={number}`);
  ind(D + 2, `font="IU Saira"`);
  ind(D + 2, `size={${numSize}}`);
  ind(D + 2, `weight={800}`);
  ind(D + 2, `lineHeight={0.8}`);
  ind(D + 2, `stretch={125}`);
  ind(D + 2, `tabular`);
  ind(D + 2, `color={ink}`);
  ind(D + 2, `split="chars"`);
  ind(D + 2, `unitMask`);
  ind(D + 2, `unitY={(t, u, units) => (1 - ${step('u * 0.045', 0.42, MECH)}) * 0.84 * ${numSize}}`);
  ind(D + 1, `/>`);
  // fill: the hollow number wipes on from the left, then the solid one rises inside it
  ind(
    D + 1,
    `<Group id="num-hollow" when={entrance === 'fill'} clip x={(t) => -size('num-measure').w / 2} y={(t) => -size('num-measure').h} h={(t) => 2 * size('num-measure').h} w={(t) => ${step(0, 0.3, MECH)} * size('num-measure').w}>`,
  );
  ind(
    D + 2,
    `<Text id="num-hollow-text" text={number} font="IU Saira" size={${numSize}} weight={800} lineHeight={0.8} stretch={125} tabular color={ink} opacity={0.35} x={(t) => size('num-measure').w / 2} y={(t) => size('num-measure').h} />`,
  );
  ind(D + 1, `</Group>`);
  const top = `(1 - ${step(0.35, 0.5, MECH)}) * (size('num-measure').h + ${numSize} * 0.08)`;
  ind(
    D + 1,
    `<Group id="num-fill" when={entrance === 'fill'} clip x={(t) => -size('num-measure').w} y={(t) => -size('num-measure').h / 2 - ${numSize} * 0.04 + ${top}} w={(t) => 2 * size('num-measure').w} h={(t) => 2 * size('num-measure').h}>`,
  );
  ind(
    D + 2,
    `<Text id="num-fill-text" text={number} font="IU Saira" size={${numSize}} weight={800} lineHeight={0.8} stretch={125} tabular color={ink} x={(t) => size('num-measure').w} y={(t) => size('num-measure').h / 2 + ${numSize} * 0.04 - ${top}} />`,
  );
  ind(D + 1, `</Group>`);
  ind(D, `</Group>`);
  ind(3, `</Group>`);
});
ind(0, `);`);
write('section-head.tsx', L, 2.5);
