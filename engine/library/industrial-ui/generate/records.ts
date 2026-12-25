// generates engine/library/industrial-ui/record-list.tsx
import { EYEBROW, MECH, RATE, SAIRA_LH, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const SAIRA = `font="'IU Saira', 'Noto Sans SC'"`;
const label = 'max(24 * zoom, 20)';
const micro = 'max(20 * zoom, 20)';
// the head: the label and the counter on one baseline, as tall as the taller; the rule 14 under it
const headH = `max(44 * zoom, ${label} * ${SAIRA_LH})`;
const listTop = `(${headH} + 16 * zoom)`;
const at = (i: string) => `(0.35 + ${i} * pace)`;
const kr = (i: string) => step(at(i), 0.32, SNAP);
const rowTop = (i: string) => `(${listTop} + ${i} * 62 * zoom)`;
const shift = (i: string) => `(1 - ${kr(i)}) * -14 * zoom`;
const rowOpacity = (i: string) => `opacity={(t) => clamp(${kr(i)} * 1.5, 0, 1)}`;
const totalsTop = `(${listTop} + tags.length * 62 * zoom + (tags.length > 0 ? 34 : 18) * zoom)`;
const totalW = `((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length))`;
const kk = (i: string) => step(`(0.45 + tags.length * pace + ${i} * 0.1)`, 0.6, SNAP);
ind(
  0,
  `// <record-list> (examples/industrial-ui/components/record-list): a counter over a list of records (a number tag, a
// date, a name, a count), stepping in one after another; the current one's tag in the accent and a trace bar at its
// left; totals under them counting up. Anchored at the top left of its box (\`boxW\` × \`boxH\`). The converter splits
// the stage's \`rows\` into \`tags\`, \`dates\`, \`names\` and \`counts\`, and \`totals\` into \`tlabels\`, \`tunits\` and
// \`tfinal\` (the value as written), with the first four values as numbers (\`tv0\`…, \`td0\`… their decimals); the
// counter is written \`counterText\` ("{}" after the zeros that pad it to \`digits\`).
export const params = {
  label: { type: 'string', default: '// RECORDS 记录', group: 'Text', translate: true },
  from: { type: 'number', default: 2600, group: 'Counter' },
  to: { type: 'number', default: 2780, group: 'Counter' },
  counterText: { type: 'string', default: '00{}', group: 'Counter' },
  tags: { type: 'list', default: ['No.024', 'No.023', 'No.022', 'No.021'], group: 'Text' },
  dates: { type: 'list', default: ['2026.10.17', '2026.10.10', '2026.10.08', '2026.09.29'], group: 'Text' },
  names: { type: 'list', default: ['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整', '写给新成员的工具说明'], group: 'Text', translate: true },
  counts: { type: 'list', default: ['6,380 字', '9,102 字', '4,577 字', '3,214 字'], group: 'Text' },
  current: { type: 'number', default: 0, group: 'Look' },
  tlabels: { type: 'list', default: ['RECORDS', 'WORDS', 'DAYS', 'DONE'], group: 'Totals', translate: true },
  tunits: { type: 'list', default: ['篇', '字', '天', '%'], group: 'Totals', translate: true },
  tfinal: { type: 'list', default: ['24', '48,210', '214', '63'], group: 'Totals' },
  tv0: { type: 'number', default: 24, group: 'Totals' },
  tv1: { type: 'number', default: 48210, group: 'Totals' },
  tv2: { type: 'number', default: 214, group: 'Totals' },
  tv3: { type: 'number', default: 63, group: 'Totals' },
  td0: { type: 'number', default: 0, group: 'Totals' },
  td1: { type: 'number', default: 0, group: 'Totals' },
  td2: { type: 'number', default: 0, group: 'Totals' },
  td3: { type: 'number', default: 0, group: 'Totals' },
  pace: { type: 'number', default: 0.38, min: 0.038, max: 2, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 820, group: 'Box' },
  boxH: { type: 'number', default: 520, group: 'Box' },
  ${RATE}
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  // the head
  ind(
    3,
    `<Text id="label" text={label} ${SAIRA} weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink2} x={(t) => size('label').w / 2} y={(t) => ${headH} - size('label').h / 2} ${decode(
      'clamp(t / 0.36, 0, 1)',
      3,
    )} />`,
  );
  ind(
    3,
    `<Text id="counter" text={counterText} value={(t) => floor(from + (to - from) * ${step(0.1, 1.4, SNAP)} + 0.5)} font="IU Saira" weight={800} stretch={112} tabular letterSpacing={0.04} size={(t) => 44 * zoom} lineHeight={1} color={ink} x={(t) => boxW - size('counter').w / 2} y={(t) => ${headH} - size('counter').h / 2} />`,
  );
  ind(
    3,
    `<Rect id="rule" fill={ink} h={(t) => 2 * zoom} y={(t) => ${headH} + 15 * zoom} w={(t) => ${step(0, 0.42, MECH)} * boxW} x={(t) => (${step(0, 0.42, MECH)} * boxW) / 2} />`,
  );
  // the records: their hairlines, trace bars and tags
  ind(3, `<Group id="lines">`);
  ind(3, `{tags.map((tag, i) => (`);
  ind(
    4,
    `<Rect id="line" fill={rule} h={1} y={(t) => ${rowTop('i')} + 62 * zoom - 0.5} w={(t) => ${step(at('i'), 0.42, MECH)} * boxW} x={(t) => ${shift('i')} + (${step(at('i'), 0.42, MECH)} * boxW) / 2} ${rowOpacity('i')} />`,
  );
  ind(3, `))}`);
  ind(3, `</Group>`);
  ind(3, `<Group id="bars">`);
  ind(3, `{tags.map((tag, i) => (`);
  ind(
    4,
    `<Rect id="bar" fill={trace} when={abs(current - i) < 0.5} w={(t) => 4 * zoom} x={(t) => 2 * zoom + ${shift('i')}} y={(t) => ${rowTop('i')} + 31 * zoom} h={(t) => 62 * 0.76 * zoom * ${step(`${at('i')} + 0.2`, 0.3, MECH)}} ${rowOpacity('i')} />`,
  );
  ind(3, `))}`);
  ind(3, `</Group>`);
  const on = 'abs(current - i) < 0.5';
  ind(3, `<Group id="tags">`);
  ind(3, `{tags.map((tag, i) => (`);
  ind(
    4,
    `<Group id="tag" clip mask="inverse" x={(t) => 14 * zoom + ${shift('i')}} y={(t) => ${rowTop('i')} + 18 * zoom} w={(t) => 96 * zoom} h={(t) => 26 * zoom} ${rowOpacity('i')}>`,
  );
  ind(5, `<Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => 96 * zoom} y={(t) => 26 * zoom} scale={(t) => 7 * zoom} />`);
  for (const lit of [false, true]) {
    const id = `tag-text${lit ? '-on' : ''}`;
    const show = `opacity={(t) => (${on} ? ${lit ? 1 : 0} : ${lit ? 0 : 1})}`;
    ind(
      5,
      `<Rect id="tag-ground${lit ? '-on' : ''}" fill={${lit ? 'signal' : 'tagBg'}} ${show} x={(t) => 48 * zoom} y={(t) => 13 * zoom} w={(t) => 96 * zoom} h={(t) => 26 * zoom} />`,
    );
    ind(
      5,
      `<Text id="${id}" text={tag} font="IU Saira" weight={700} stretch={112} size={(t) => ${micro}} lineHeight={${SAIRA_LH}} color={${lit ? 'onSignal' : 'tagFg'}} ${show} x={(t) => 8 * zoom + size('${id}').w / 2} y={(t) => 4 * zoom + size('${id}').h / 2} />`,
    );
  }
  ind(4, `</Group>`);
  ind(3, `))}`);
  ind(3, `</Group>`);
  // their dates, names and counts
  ind(3, `{dates.map((date, i) => (`);
  ind(
    4,
    `<Text id="date" text={date} font="IU Saira" weight={500} stretch={112} tabular size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink2} x={(t) => 144 * zoom + ${shift('i')} + size('date').w / 2} y={(t) => ${rowTop('i')} + 31 * zoom} ${rowOpacity('i')} ${decode(
      `clamp((t - ${at('i')}) / 0.36, 0, 1)`,
      '40 + i',
    )} />`,
  );
  ind(3, `))}`);
  ind(3, `{counts.map((count, i) => (`);
  ind(
    4,
    `<Text id="count" text={count} ${SAIRA} weight={600} tabular size={(t) => ${label}} lineHeight={${SAIRA_LH}} color={ink2} x={(t) => boxW + ${shift('i')} - size('count').w / 2} y={(t) => ${rowTop('i')} + 31 * zoom} ${rowOpacity('i')} />`,
  );
  ind(3, `))}`);
  // a name fills what the count leaves, cut where it runs over
  ind(3, `{names.map((name, i) => (`);
  ind(
    4,
    `<Group id="name" clip x={(t) => 294 * zoom + ${shift('i')}} y={(t) => ${rowTop('i')}} w={(t) => max(0, boxW - 294 * zoom - size('count').w)} h={(t) => 62 * zoom} ${rowOpacity('i')}>`,
  );
  ind(
    5,
    `<Text id="name-text" text={name} font="Noto Sans SC" weight={700} size={(t) => max(28 * zoom, 20)} lineHeight={1.448} color={ink} x={(t) => size('name-text').w / 2} y={(t) => 31 * zoom} />`,
  );
  ind(4, `</Group>`);
  ind(3, `))}`);
  // the totals, counting up
  const top = (i: string, id: string) => `opacity={(t) => clamp(${kk(i)} * 2, 0, 1)} x={(t) => i * (${totalW} + 24 * zoom) + size('${id}').w / 2}`;
  const lab = `(${micro} * ${SAIRA_LH})`;
  ind(3, `{tlabels.map((tlabel, i) => (`);
  ind(
    4,
    `<Text id="tlabel" text={tlabel} font="IU Saira" weight={600} ${EYEBROW} letterSpacing={0.14} size={(t) => ${micro}} lineHeight={${SAIRA_LH}} color={ink2} ${top('i', 'tlabel')} y={(t) => ${totalsTop} + ${lab} / 2} />`,
  );
  ind(3, `))}`);
  const tv = `(i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3)`;
  const td = `(i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3)`;
  const numY = `${totalsTop} + ${lab} + 6 * zoom + 44 * zoom * 0.55`;
  // as it counts, to its value's decimals (0, 1 or 2); when it lands, the value as written
  for (const final of [-1, 0, 1, 2]) {
    const id = `tvalue${final < 0 ? '-final' : final}`;
    const show = final < 0 ? `${kk('i')} >= 1 ? 1 : 0` : `${kk('i')} >= 1 || abs(${td} - ${final}) > 0.5 ? 0 : clamp(${kk('i')} * 2, 0, 1)`;
    ind(3, `<Group id="${id}s">`);
    ind(3, `{tfinal.map((tf, i) => (`);
    ind(
      4,
      `<Text id="${id}" ${final < 0 ? 'text={tf}' : `text="{}" value={(t) => ${tv} * ${kk('i')}} digits={${final}}`} font="IU Saira" weight={800} stretch={112} tabular size={(t) => 44 * zoom} lineHeight={1.1} color={ink} opacity={(t) => (${show})} x={(t) => i * (${totalW} + 24 * zoom) + size('${id}').w / 2} y={(t) => ${numY}} />`,
    );
    ind(3, `))}`);
    ind(3, `</Group>`);
  }
  ind(3, `{tunits.map((tunit, i) => (`);
  ind(
    4,
    `<Text id="tunit" text={tunit} ${SAIRA} weight={400} size={(t) => ${label}} lineHeight={1.448} color={ink2} ${top('i', 'tunit')} y={(t) => ${totalsTop} + ${lab} + 6 * zoom + 44 * zoom * 1.1 + ${label} * 0.724} />`,
  );
  ind(3, `))}`);
});
ind(0, `);`);
write('record-list.tsx', L, 3.5);
