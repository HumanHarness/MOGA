// generates engine/library/industrial-ui/terminal-card.tsx
import { EYEBROW, MECH, RATE, SNAP, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const MONO = 'font="mono"';
// JetBrains Mono's line (normal: 1.32) and its baseline in it
const MONO_LH = 1.32,
  MONO_BASE = 1.02;
const label = 'max(24 * zoom, 20)';
const micro = 'max(20 * zoom, 20)';
const caption = 'max(28 * zoom, 20)';
const lineOf = (s: string) => `(cjk(${s}) ? 1.599 : 1.574)`;
const midOf = (s: string) => `(cjk(${s}) ? 0.812 : 0.787)`;
const bh = '(170 * zoom)';
const rate = 'clamp(cps, 4, 40)';
const doneAt = `(typeAt + len(command) / ${rate})`;
const qAt = `(${doneAt} + 1.1)`;
const labelTop = '22 * zoom';
const lineTop = `(22 * zoom + ${micro} * ${lineOf('label')} + 22 * zoom)`;
const outTop = `(${lineTop} + 32 * zoom * ${MONO_LH} + 12 * zoom)`;
const qlabTop = `(${bh} + 46 * zoom)`;
const quoteTop = `(${qlabTop} + ${label} * ${lineOf('quoteLabel')} + 10 * zoom)`;
ind(
  0,
  `// <terminal-card> (examples/industrial-ui/components/terminal-card): a dark block that opens like a shutter, a command
// typed into it a character a frame at \`cps\`, its answer lines (\`outs\`) after it in the accent; then, if there is
// one, a quote typed large under it. Anchored at the top left of its box (\`boxW\` wide). The converter writes the
// prompt and command as one \`line\` (\`lead\` characters of it the prompt and its space).
export const params = {
  label: { type: 'string', default: 'TERMINAL · 在终端里运行', group: 'Text', translate: true },
  command: { type: 'string', default: 'moga hub_import @moga/industrial-ui', group: 'Text' },
  line: { type: 'string', default: '$ moga hub_import @moga/industrial-ui', group: 'Text' },
  lead: { type: 'number', default: 2, group: 'Text' },
  outs: { type: 'list', default: ['✓ industrial-ui  已导入 16 个部件'], group: 'Text', translate: true },
  quoteLabel: { type: 'string', default: '// THEN TELL YOUR AGENT 然后对 AI 说', group: 'Text', translate: true },
  quote: { type: 'string', default: '', group: 'Text', translate: true },
  typeAt: { type: 'number', default: 0.5, min: 0, group: 'Timing' },
  cps: { type: 'number', default: 16, min: 4, max: 40, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1300, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  bar: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  barText: { type: 'color', default: 'light-dark(#FFFFFF, #161616)', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the block, opening from the left, then cut at its top right
  const ko = step(0, 0.36, MECH);
  ind(3, `<Group id="block" clip mask="inverse" w={(t) => ${ko} * boxW} h={(t) => ${bh}}>`);
  ind(4, `<Path id="block-corner" d="M-1,0H0V1Z" fill="#fff" opacity={(t) => (${ko} < 1 ? 0 : 1)} x={(t) => boxW} scale={(t) => 26 * zoom} />`);
  ind(4, `<Rect id="block-ground" fill={bar} x={(t) => boxW / 2} y={(t) => ${bh} / 2} w={(t) => boxW} h={(t) => ${bh}} />`);
  ind(
    4,
    `<Text id="label" text={label} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${micro}} lineHeight={1.574} color={barText} opacity={0.6} x={(t) => 30 * zoom + size('label').w / 2} y={(t) => ${labelTop} + ${micro} * ${midOf('label')}} />`,
  );
  const typed = `lead + clamp(floor((t - typeAt) * ${rate}), 0, len(command))`;
  ind(
    4,
    `<Text id="line" text={line} ${MONO} size={(t) => 32 * zoom} lineHeight={${MONO_LH}} color={barText} typed={(t) => ${typed}} x={(t) => 30 * zoom + size('line').w / 2} y={(t) => ${lineTop} + 32 * zoom * ${MONO_LH / 2}} />`,
  );
  ind(
    4,
    `<Rect id="caret" fill={barText} w={(t) => 14 * zoom} h={(t) => 28 * zoom} x={(t) => 30 * zoom + size('line').w + 7 * zoom} y={(t) => ${lineTop} + 32 * zoom * ${MONO_BASE} + 32 * zoom * 0.12 - 14 * zoom} opacity={(t) => (t < ${doneAt} + 0.3 ? 1 : 0)} />`,
  );
  ind(4, `{outs.map((out, i) => (`);
  ind(
    5,
    `<Text id="out" text={out} ${MONO} size={(t) => ${caption}} lineHeight={${MONO_LH}} color={signal} x={(t) => 30 * zoom + size('out').w / 2} y={(t) => ${outTop} + (i + 0.5) * ${caption} * ${MONO_LH}} opacity={(t) => (t >= ${doneAt} + 0.35 + i * 0.1 ? 1 : 0)} />`,
  );
  ind(4, `))}`);
  ind(3, `</Group>`);
  // the quote, typed after it
  ind(
    3,
    `<Text id="quote-label" when={!empty(quote)} text={quoteLabel} font="'IU Saira', 'Noto Sans SC'" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={1.574} color={ink2} opacity={(t) => ${step(`${qAt} - 0.3`, 0.3, SNAP)}} x={(t) => size('quote-label').w / 2} y={(t) => ${qlabTop} + ${label} * ${midOf('quoteLabel')}} />`,
  );
  ind(
    3,
    `<Rect id="quote-caret" when={!empty(quote)} fill={signal} w={(t) => 12 * zoom} h={(t) => 62 * zoom} x={(t) => 6 * zoom} y={(t) => ${quoteTop} + 76 * zoom * 1.16 - 31 * zoom} opacity={(t) => (t >= ${qAt} - 0.3 ? 1 : 0)} />`,
  );
  ind(
    3,
    `<Text id="quote" when={!empty(quote)} text={quote} font="'Noto Sans SC', 'IU Saira'" weight={900} size={(t) => 76 * zoom} lineHeight={1.448} color={ink} typed={(t) => clamp(floor((t - ${qAt}) * min(${rate}, 12)), 0, len(quote))} x={(t) => 22 * zoom + size('quote').w / 2} y={(t) => ${quoteTop} + 76 * zoom * 0.724} />`,
  );
});
ind(0, `);`);
write('terminal-card.tsx', L, 4);
