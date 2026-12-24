// generates engine/library/industrial-ui/cut-button.tsx
import { EYEBROW, MECH, RATE, SAIRA_LH, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const NOTO_LH = 1.448;
const u = '(boxW / 640)';
const cw = `(270 * ${u})`,
  ch = `(200 * ${u})`;
const press = 'pressAt';
ind(
  0,
  `// <cut-button> (examples/industrial-ui/components/cut-button): why a cut corner means "press me", shown side by side.
// On the left a square card that only shows a state; on the right a card with its top right corner cut off, an action.
// A pointer glides in and presses it at \`pressAt\`: the accent wipes across it from the left, the card dips, and its
// result line decodes in. A caption under both. Fills its box (\`boxW\` × \`boxH\`, about 640 × 300 reads well; the
// converter passes it and the palette's colours). Colours that change at the press are two copies crossing over.
export const params = {
  stateLabel: { type: 'string', default: 'STATUS', group: 'Text', translate: true },
  stateTitle: { type: 'string', default: '状态', group: 'Text', translate: true },
  stateNote: { type: 'string', default: '不可点击，方角', group: 'Text', translate: true },
  actLabel: { type: 'string', default: 'ACTION', group: 'Text', translate: true },
  actTitle: { type: 'string', default: '操作', group: 'Text', translate: true },
  actDone: { type: 'string', default: '✓ 已执行', group: 'Text', translate: true },
  caption: { type: 'string', default: '切掉一个角的块可以按；正文和展示栏都是直角。', group: 'Text', translate: true },
  pressAt: { type: 'number', default: 1.4, min: 0, group: 'Timing' },
  pointer: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  ${RATE}
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (`,
);
/** a text whose box's top left is at (x, y) inside its card */
const text = (d: number, id: string, attrs: string, x: string, y: string, extra = '') =>
  ind(d, `<Text id="${id}" ${attrs} x={(t) => ${x} + size('${id}').w / 2} y={(t) => ${y} + size('${id}').h / 2}${extra} />`);
const card = (d: number, act: boolean) => {
  const id = act ? 'act' : 'state';
  const k = act ? step(0.1, 0.32, SNAP) : step(0, 0.32, SNAP);
  const dip = act ? ` + (t >= ${press} && t < ${press} + 0.1 ? 3 * ${u} : 0)` : '';
  ind(d, `<Group id="${id}" x={${act ? `(t) => boxW - ${cw}` : '0'}} y={(t) => (1 - ${k}) * 10 * ${u}${dip}} opacity={(t) => clamp(${k} * 1.6, 0, 1)}>`);
  ind(d + 1, `<Group id="${id}-card" clip w={(t) => ${cw}} h={(t) => ${ch}}${act ? ' mask="inverse"' : ''}>`);
  const D = d + 2;
  if (act) ind(D, `<Path id="act-corner" d="M-1,0H0V1Z" fill="#fff" x={(t) => ${cw}} scale={(t) => 30 * ${u}} />`);
  const s = `max(1, ${u})`;
  ind(
    D,
    `<Rect id="${id}-ground" x={(t) => ${cw} / 2} y={(t) => ${ch} / 2} w={(t) => ${cw}${act ? '' : ` - ${s}`}} h={(t) => ${ch}${act ? '' : ` - ${s}`}} fill={${act ? 'chip' : 'panel'}}${act ? '' : ` stroke={ink} strokeWidth={(t) => ${s}}`} />`,
  );
  const kp = step(press, 0.28, MECH);
  if (act) ind(D, `<Rect id="act-fill" fill={signal} y={(t) => ${ch} / 2} h={(t) => ${ch}} w={(t) => ${kp} * ${cw}} x={(t) => (${kp} * ${cw}) / 2} />`);
  const x = `0.07 * ${cw}`;
  const lab = act ? 'actLabel' : 'stateLabel';
  const labAttrs = (col: string) =>
    `text={${lab}} font="IU Saira" size={(t) => 20 * max(1, ${u})} weight={600} letterSpacing={0.14} lineHeight={${SAIRA_LH}} color={${col}} ${EYEBROW} ${decode(`clamp((t - ${act ? 0.15 : 0.05}) / 0.36, 0, 1)`, act ? 5 : 3)}`;
  const titleAttrs = (col: string) =>
    `text={${act ? 'actTitle' : 'stateTitle'}} font="Noto Sans SC" size={(t) => 44 * ${u}} weight={900} lineHeight={${NOTO_LH}} color={${col}}`;
  if (!act) {
    text(D, 'state-label', labAttrs('ink2'), x, `22 * ${u}`);
    text(D, 'state-title', titleAttrs('ink'), x, `56 * ${u}`);
    text(
      D,
      'state-note',
      `text={stateNote} font="Noto Sans SC" size={(t) => max(24 * ${u}, 20)} weight={400} lineHeight={${NOTO_LH}} color={ink2}`,
      x,
      `146 * ${u}`,
    );
  } else {
    // before and after the accent has crossed them
    for (const [on, at] of [
      [false, 0.3],
      [true, 0.3],
    ] as const) {
      text(
        D,
        `act-label${on ? '-on' : ''}`,
        labAttrs(on ? 'onSignal' : 'ink2'),
        x,
        `22 * ${u}`,
        ` opacity={(t) => (${kp} > ${at} ? ${on ? 1 : 0} : ${on ? 0 : 1})}`,
      );
    }
    for (const on of [false, true])
      text(
        D,
        `act-title${on ? '-on' : ''}`,
        titleAttrs(on ? 'onSignal' : 'ink'),
        x,
        `56 * ${u}`,
        ` opacity={(t) => (${kp} > 0.4 ? ${on ? 1 : 0} : ${on ? 0 : 1})}`,
      );
    text(
      D,
      'act-done',
      `when={(t) => t >= ${press} + 0.18} text={actDone} font="Noto Sans SC" size={(t) => max(24 * ${u}, 20)} weight={700} lineHeight={${NOTO_LH}} color={onSignal} ${decode(`clamp((t - ${press} - 0.18) / 0.36, 0, 1)`, 7)}`,
      x,
      `146 * ${u}`,
    );
  }
  ind(d + 1, `</Group>`);
  ind(d, `</Group>`);
};
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  card(3, false);
  card(3, true);
  text(
    3,
    'caption',
    `text={caption} font="Noto Sans SC" size={(t) => max(24 * ${u}, 20)} weight={700} lineHeight={${NOTO_LH}} color={ink} opacity={(t) => ${step(0.3, 0.4, SNAP)}}`,
    '0',
    `${ch} + 34 * ${u}`,
  );
  // the pointer glides from below right to the card's middle, presses, rests
  const kg = step(`${press} - 0.7`, 0.62, MECH);
  const sz = `34 * ${u} * (t >= ${press} && t < ${press} + 0.1 ? 0.88 : 1)`;
  ind(3, `<Path`);
  ind(4, `id="pointer"`);
  ind(4, `when={pointer}`);
  ind(4, `d="M3 2 L3 20 L8 15.5 L11.5 22 L14.5 20.6 L11 14.2 L18 14.2 Z"`);
  ind(4, `fill={ink}`);
  ind(4, `stroke={panel}`);
  ind(4, `strokeWidth={1.4}`);
  ind(4, `x={(t) => mix(boxW + 30 * ${u}, boxW - ${cw} + ${cw} * 0.55, ${kg})}`);
  ind(4, `y={(t) => mix(boxH + 20 * ${u}, ${ch} * 0.62, ${kg})}`);
  ind(4, `scale={(t) => (${sz}) / 24}`);
  ind(4, `opacity={(t) => clamp(${kg} * 3, 0, 1)}`);
  ind(3, `/>`);
});
ind(0, `);`);
write('cut-button.tsx', L, 3);
