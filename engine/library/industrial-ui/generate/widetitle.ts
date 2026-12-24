// generates engine/library/industrial-ui/wide-title.tsx
import { EYEBROW, MECH, NUM, RATE, SAIRA_LH, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const SAIRA = `font="'IU Saira', 'Noto Sans SC'"`;
const CJK = `font="'Noto Sans SC', 'IU Saira'"`;
const fs1 = '(152 * zoom)';
const fs2 = '(117.8 * zoom)';
const fsSub = '(50.16 * zoom)';
const label = 'max(24 * zoom, 20)';
const caption = 'max(28 * zoom, 20)';
const on = '(frame > 0.5)';
const pad = `(${on} ? 44 * zoom : 0)`;
// the stack, top to bottom: line one, line two, the Chinese title and the note, the address, the small print
const h1 = `(empty(line1) ? 0.02 : 0.94) * ${fs1}`;
const y2 = `(${h1} + 4 * zoom)`;
const y3 = `(${h1} + (empty(line2) ? 0 : 4 * zoom + 0.94 * ${fs2}))`;
const hasRow = '(!empty(sub) || !empty(note))';
const subH = `(empty(sub) ? 0 : ${fsSub} * 1.448)`;
const noteH = `(empty(note) ? 0 : ${label} * 1.5 + size('note-text').h)`;
const rowH = `max(${subH}, ${noteH})`;
const rowTop = `(${y3} + 34 * zoom)`;
const y4 = `(${y3} + (${hasRow} ? 34 * zoom + ${rowH} : 0))`;
const urlTop = `(${y4} + 30 * zoom)`;
const y5 = `(${y4} + (empty(url) ? 0 : 30 * zoom + 32 * zoom * ${SAIRA_LH}))`;
const credTop = `(${y5} + 18 * zoom)`;
const stackH = `(${y5} + (empty(credits) ? 0 : 18 * zoom + size('credits').h))`;
const subW = `(size('sub-a').w + size('sub-m').w + size('sub-b').w)`;
const noteW = `max(size('note-eyebrow').w, size('note-text').w)`;
const rowW = `((empty(sub) ? 0 : ${subW}) + (empty(sub) || empty(note) ? 0 : 28 * zoom) + (empty(note) ? 0 : ${noteW}))`;
const stackW = `max(max(size('line1').w, empty(line2) ? 0 : size('line2').w), max(${hasRow} ? ${rowW} : 0, max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w)))`;
const W = `(${stackW} + 2 * 44 * zoom + 260 * zoom)`;
const H = `(${stackH} + 2 * 44 * zoom)`;
const cc = '(52 * zoom)';
ind(
  0,
  `// <wide-title> (examples/industrial-ui/components/wide-title): a wordmark: a wide solid line whose letters rise out of a
// slot, a hollow second line wiping in behind it, a Chinese title with part of it on the accent (\`subM\`; \`subA\` and
// \`subB\` the words round it), a note beside it, an address and small print under them; and, with \`frame\`, a
// cut-corner hairline frame closing round it, a hatched shadow, and label|value lines (\`metaLabels\`, \`metaValues\`) at
// its top right. Anchored at the top left of its box.
export const params = {
  line1: { type: 'string', default: 'INDUSTRIAL', group: 'Text', translate: true },
  line2: { type: 'string', default: '-UI-KIT', group: 'Text', translate: true },
  sub: { type: 'string', default: '工业风格界面', group: 'Text', translate: true },
  subA: { type: 'string', default: '', group: 'Text' },
  subM: { type: 'string', default: '工业风格界面', group: 'Text' },
  subB: { type: 'string', default: '', group: 'Text' },
  noteEyebrow: { type: 'string', default: '// A MOTION KIT FOR MOGA', group: 'Text', translate: true },
  note: { type: 'string', default: '纸与墨、一种强调色、切角和细线\\n给 MOGA 视频用的一套部件', group: 'Text', translate: true },
  url: { type: 'string', default: '', group: 'Text' },
  credits: { type: 'string', default: '', group: 'Text', translate: true },
  frame: { type: 'number', default: 0, min: 0, max: 1, group: 'Frame' },
  frameAt: { type: 'number', default: 1.2, min: 0, group: 'Frame' },
  metaLabels: { type: 'list', default: ['No', 'DATE', 'BUILD'], group: 'Frame', translate: true },
  metaValues: { type: 'list', default: ['001', '2026.12.04', '1.0.0'], group: 'Frame', translate: true },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1300, group: 'Box' },
  boxH: { type: 'number', default: 560, group: 'Box' },
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22, 22, 22, 0.22), rgba(237, 237, 237, 0.22))', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the hatched shadow: a strip 16 wide down its right and along its bottom, 16 down and right of the frame
  const kh = step('frameAt + 0.4', 0.3, SNAP);
  // the stripes ("/", 6.5 apart across them, 1.5 thick), counted from the bottom right corner as the stage's
  // repeating gradient is
  const c = `(${W} + ${H} - 1.4142 * (5.75 + 6.5 * i) * zoom)`;
  const stripe = (id: string, cx: string, cy: string) =>
    `<Rect id="${id}" fill={hatchLine} w={(t) => 30 * zoom} h={(t) => 1.5 * zoom} rotate={-45} x={(t) => ${cx}} y={(t) => ${cy}} />`;
  ind(3, `<Group id="shadow" when={${on}} x={(t) => 16 * zoom} y={(t) => 16 * zoom} opacity={(t) => ${kh}}>`);
  ind(4, `<Group id="shadow-right" clip x={(t) => ${W} - 16 * zoom} w={(t) => 16 * zoom} h={(t) => ${H}}>`);
  ind(5, `<Repeat id="stripes-r" count={300}>`);
  ind(6, stripe('stripe-r', '8 * zoom', `${c} - (${W} - 8 * zoom) - 0`));
  ind(5, `</Repeat>`);
  ind(4, `</Group>`);
  ind(4, `<Group id="shadow-bottom" clip y={(t) => ${H} - 16 * zoom} w={(t) => ${W} - 16 * zoom} h={(t) => 16 * zoom}>`);
  ind(5, `<Repeat id="stripes-b" count={300}>`);
  ind(6, stripe('stripe-b', `${c} - (${H} - 8 * zoom)`, '8 * zoom'));
  ind(5, `</Repeat>`);
  ind(4, `</Group>`);
  ind(3, `</Group>`);
  // the frame, drawn round from its top left corner as a dash along the stage's outline grows
  const D = `(${step('frameAt', 0.6, MECH)} * 2 * (${W} + ${H}))`;
  const seg = (start: string, len: string) => `clamp((${D} - (${start})) / (${len}), 0, 1)`;
  const sw = '(1.5 * zoom)';
  const r2 = 1.4142;
  const p = [
    seg('0', `${W} - ${cc}`),
    seg(`${W} - ${cc}`, `${H} - ${cc}`),
    seg(`${W} + ${H} - 2 * ${cc}`, `${r2} * ${cc}`),
    seg(`${W} + ${H} - 2 * ${cc} + ${r2} * ${cc}`, `${W} - ${cc}`),
    seg(`2 * ${W} + ${H} - 3 * ${cc} + ${r2} * ${cc}`, `${H} - ${cc}`),
    seg(`2 * ${W} + 2 * ${H} - 4 * ${cc} + ${r2} * ${cc}`, `${r2} * ${cc}`),
  ];
  ind(3, `<Group id="frame" when={${on}}>`);
  ind(4, `<Rect id="frame-top" fill={ink} h={(t) => ${sw}} y={0} w={(t) => ${p[0]} * (${W} - ${cc})} x={(t) => ${cc} + (${p[0]} * (${W} - ${cc})) / 2} />`);
  ind(4, `<Rect id="frame-right" fill={ink} w={(t) => ${sw}} x={(t) => ${W}} h={(t) => ${p[1]} * (${H} - ${cc})} y={(t) => (${p[1]} * (${H} - ${cc})) / 2} />`);
  ind(
    4,
    `<Rect id="frame-cut" fill={ink} h={(t) => ${sw}} rotate={135} w={(t) => ${p[2]} * ${r2} * ${cc}} x={(t) => ${W} - (${p[2]} * ${cc}) / 2} y={(t) => ${H} - ${cc} + (${p[2]} * ${cc}) / 2} />`,
  );
  ind(
    4,
    `<Rect id="frame-bottom" fill={ink} h={(t) => ${sw}} y={(t) => ${H}} w={(t) => ${p[3]} * (${W} - ${cc})} x={(t) => ${W} - ${cc} - (${p[3]} * (${W} - ${cc})) / 2} />`,
  );
  ind(4, `<Rect id="frame-left" fill={ink} w={(t) => ${sw}} x={0} h={(t) => ${p[4]} * (${H} - ${cc})} y={(t) => ${H} - (${p[4]} * (${H} - ${cc})) / 2} />`);
  ind(
    4,
    `<Rect id="frame-cut2" fill={ink} h={(t) => ${sw}} rotate={-45} w={(t) => ${p[5]} * ${r2} * ${cc}} x={(t) => (${p[5]} * ${cc}) / 2} y={(t) => ${cc} - (${p[5]} * ${cc}) / 2} />`,
  );
  ind(3, `</Group>`);
  // the meta lines at its top right, in two columns that share what is left of 240 between them
  const kk = `clamp((t - (frameAt + 0.3 + i * 0.1)) / 0.36, 0, 1)`;
  const metaLook = `${SAIRA} weight={600} ${NUM} letterSpacing={0.1} size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink2}`;
  const c1 = `size('meta-labels').w`,
    c2 = `size('meta-values').w`;
  const extra = `max(0, 240 * zoom - ${c1} - ${c2} - 2.6 * ${label})`;
  const metaLeft = `(${W} - 276 * zoom)`;
  ind(3, `<Group id="meta" when={${on}}>`);
  ind(
    4,
    `<Column id="meta-labels" align="end" gap={(t) => 0.4 * ${label}} x={(t) => ${metaLeft} + ${c1} + ${extra} / 2 - ${c1} / 2} y={(t) => 36 * zoom + size('meta-labels').h / 2}>`,
  );
  ind(5, `{metaLabels.map((m, i) => (`);
  ind(6, `<Text id="meta-label" text={m} upper ${metaLook} ${decode(kk, '23 + i')} />`);
  ind(5, `))}`);
  ind(4, `</Column>`);
  ind(
    4,
    `<Column id="meta-values" align="end" gap={(t) => 0.4 * ${label}} x={(t) => ${metaLeft} + ${c1} + ${extra} + 2.6 * ${label} + ${c2} / 2} y={(t) => 36 * zoom + size('meta-values').h / 2}>`,
  );
  ind(5, `{metaValues.map((m, i) => (`);
  ind(6, `<Text id="meta-value" text={m} ${metaLook.replace('weight={600}', 'weight={700}')} ${decode(kk, '29 + i')} />`);
  ind(5, `))}`);
  ind(4, `</Column>`);
  ind(3, `</Group>`);
  // the stack
  ind(3, `<Group id="stack" x={(t) => ${pad}} y={(t) => ${pad}}>`);
  ind(4, `<Group id="slot1" clip w={(t) => size('line1').w + 0.2 * ${fs1}} h={(t) => 0.94 * ${fs1}}>`);
  ind(
    5,
    `<Text id="line1" text={line1} font="IU Saira" weight={800} stretch={125} letterSpacing={0.01} size={(t) => ${fs1}} lineHeight={0.92} color={ink} split="chars" unitY={(t, u, units) => (1 - ${step('u * 0.038', 0.36, MECH)}) * 1.04 * 0.92 * ${fs1}} x={(t) => size('line1').w / 2} y={(t) => 0.46 * ${fs1}} />`,
  );
  ind(4, `</Group>`);
  const k2 = step(0.22, 0.46, MECH);
  ind(4, `<Group id="slot2" clip y={(t) => ${y2}} w={(t) => ${k2} * (size('line2').w + 0.1 * ${fs2})} h={(t) => 0.94 * ${fs2}}>`);
  ind(
    5,
    `<Text id="line2" text={line2} font="IU Saira" weight={700} stretch={125} letterSpacing={0.01} size={(t) => ${fs2}} lineHeight={0.92} color="transparent" stroke={ink} strokeWidth={(t) => 2.4 * zoom} x={(t) => size('line2').w / 2} y={(t) => 0.46 * ${fs2}} />`,
  );
  ind(4, `</Group>`);
  // the Chinese title, its marked words on the accent as it wipes across them
  const ks = step(0.5, 0.45, MECH);
  const subTop = `(${rowTop} + (${rowH} - ${subH}) / 2)`;
  const subY = `${subTop} + 0.724 * ${fsSub}`;
  const ko = step(0.42, 0.2, SNAP);
  ind(3 + 1, `<Group id="sub" opacity={(t) => ${ko}}>`);
  ind(
    5,
    `<Rect id="sub-mark" fill={signal} x={(t) => size('sub-a').w - 0.08 * ${fsSub} + (${ks} * (size('sub-m').w + 0.16 * ${fsSub})) / 2} y={(t) => ${subY}} w={(t) => ${ks} * (size('sub-m').w + 0.16 * ${fsSub})} h={(t) => (empty(subM) ? 0 : 1.448 * ${fsSub})} />`,
  );
  const subText = (id: string, v: string, x: string, color: string) =>
    ind(
      5,
      `<Text id="${id}" text={${v}} ${CJK} weight={900} size={(t) => ${fsSub}} lineHeight={1.448} color={${color}} x={(t) => ${x} + size('${id}').w / 2} y={(t) => ${subY}} />`,
    );
  subText('sub-a', 'subA', '0', 'ink');
  subText('sub-m', 'subM', `size('sub-a').w`, `(t) => (${ks} > 0.45 ? onSignal : ink)`);
  subText('sub-b', 'subB', `size('sub-a').w + size('sub-m').w`, 'ink');
  ind(4, `</Group>`);
  // the note beside it
  const noteX = `(empty(sub) ? 0 : ${subW} + 28 * zoom)`;
  const noteTop = `(${rowTop} + (${rowH} - ${noteH}) / 2)`;
  ind(4, `<Group id="note" opacity={(t) => ${step(0.72, 0.4, SNAP)}}>`);
  ind(
    5,
    `<Text id="note-eyebrow" text={noteEyebrow} ${SAIRA} weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={1.5} color={ink2} x={(t) => ${noteX} + size('note-eyebrow').w / 2} y={(t) => (empty(note) ? -9999 : ${noteTop} + 0.75 * ${label})} ${decode(
      'clamp((t - 0.7) / 0.36, 0, 1)',
      17,
    )} />`,
  );
  ind(
    5,
    `<Text id="note-text" align="left" text={note} ${CJK} weight={400} size={(t) => ${caption}} lineHeight={1.5} color={ink2} x={(t) => ${noteX} + size('note-text').w / 2} y={(t) => ${noteTop} + 1.5 * ${label} + size('note-text').h / 2} />`,
  );
  ind(4, `</Group>`);
  ind(
    4,
    `<Text id="url" text={url} ${SAIRA} weight={700} size={(t) => 32 * zoom} lineHeight={${SAIRA_LH}} color={ink} x={(t) => size('url').w / 2} y={(t) => ${urlTop} + 32 * zoom * ${SAIRA_LH / 2}} ${decode(
      'clamp((t - 0.8) / 0.4, 0, 1)',
      19,
    )} />`,
  );
  ind(
    4,
    `<Text id="credits" align="left" text={credits} ${CJK} weight={400} size={(t) => ${label}} lineHeight={1.6} color={ink2} opacity={(t) => ${step(1, 0.4, SNAP)}} x={(t) => size('credits').w / 2} y={(t) => ${credTop} + size('credits').h / 2} />`,
  );
  ind(3, `</Group>`);
});
ind(0, `);`);
write('wide-title.tsx', L, 3);
