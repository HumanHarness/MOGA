// generates engine/library/industrial-ui/screen-card.tsx
import { EYEBROW, MECH, NUM, RATE, SNAP, decode, exitGroup, step, write } from './common.ts';
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
// 45° hatching a line every 6.5 px across, 1.5 px thick, over 2400 × 2400 (scaled by the card's unit, then clipped)
let hatch = '';
for (let x = 0; x < 4800; x += 6.5 * Math.SQRT2) hatch += `M${x.toFixed(1)} 0L${(x - 2400).toFixed(1)} 2400`;
const u = `(look === 'phone' ? boxW / 390 : boxW / 1280)`;
const barH = `(look === 'phone' ? 0 : ${u} * 54.4)`;
const stripH = `(look === 'phone' ? 0 : max(2, ${u} * 4.8))`;
const pad = `(look === 'phone' ? ${u} * 10 : 0)`;
const ko = `const ko = ${step(0, 0.36, MECH)};`;
ind(
  0,
  `// <screen-card> (examples/industrial-ui/components/screen-card): a screenshot shown as a figure in a manual. window:
// a dark title bar with the figure's label and a recording light whose clock counts the seconds it has been on, the
// three-colour strip under it, the picture below; phone: the same picture in a slim ink body with its top right corner
// cut. It opens like a shutter, top to bottom, and can carry a hatched shadow. Key \`scroll\` (px of the picture at its
// own width) to move down a long page. Fills its box (\`boxW\` × \`boxH\`); the converter passes the box and the
// picture's own size (\`imageW\` × \`imageH\`), and the palette's colours.
export const params = {
  src: { type: 'string', default: '', group: 'Picture' },
  look: { type: 'string', default: 'window', group: 'Look' },
  label: { type: 'string', default: 'FIG. 01  /  SCREEN', group: 'Text', translate: true },
  rec: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Picture' },
  shadow: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  fit: { type: 'string', default: 'width', group: 'Picture' },
  exit: { type: 'string', default: 'wipe', group: 'Look' },
  ${RATE}
  boxW: { type: 'number', default: 960, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  imageW: { type: 'number', default: 1280, group: 'Picture' },
  imageH: { type: 'number', default: 800, group: 'Picture' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  bar: { type: 'color', default: '#161616', group: 'Colour' },
  barText: { type: 'color', default: '#EDEDED', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (`,
);
exitGroup(ind, 1, '-boxW / 2', '-boxH / 2', 'boxW', 'boxH', () => {
  const D = 3;
  // the hatched shadow, offset down and right
  const uu = `${u} * (look === 'phone' ? 1 : 1.6)`;
  ind(
    D,
    `<Group id="shadow" when={shadow} clip x={(t) => 18 * ${uu}} y={(t) => 18 * ${uu}} w={(t) => boxW} h={(t) => boxH} opacity={(t) => ${step(0.3, 0.3, SNAP)}}>`,
  );
  ind(D + 1, `<Path id="hatch" d="${hatch}" stroke={ink} strokeWidth={1.5} opacity={0.22} scale={(t) => ${uu}} />`);
  ind(D, `</Group>`);
  // the body, opening top to bottom
  ind(D, `<Group id="shutter" clip w={(t) => boxW + 8} x={-4} y={-4} h={(t) => {\n        ${ko}\n        return ko * boxH + 4;\n      }}>`);
  ind(D + 1, `<Group id="body" x={4} y={4} mask="inverse">`);
  // the phone's cut corner, once it is open
  ind(
    D + 2,
    `<Path id="corner" d="M-1,0H0V1Z" fill="#fff" x={(t) => boxW} scale={(t) => {\n          ${ko}\n          return look === 'phone' && ko >= 1 ? 26 * ${u} : 0.0001;\n        }} />`,
  );
  ind(
    D + 2,
    `<Rect id="ground" x={(t) => boxW / 2} y={(t) => boxH / 2} w={(t) => boxW + (look === 'phone' ? 0 : max(1, ${u}))} h={(t) => boxH + (look === 'phone' ? 0 : max(1, ${u}))} fill={panel} stroke={ink} strokeWidth={(t) => (look === 'phone' ? 0 : max(1, ${u}))} />`,
  );
  ind(D + 2, `<Rect id="phone-body" when={look === 'phone'} x={(t) => boxW / 2} y={(t) => boxH / 2} w={(t) => boxW} h={(t) => boxH} fill={bar} />`);
  // the picture: at the screen's width, scrolled, inside the screen; or covering it
  const sx = pad,
    sy = `(${barH} + ${stripH} + ${pad})`,
    sw = `(boxW - 2 * ${pad})`,
    sh = `(boxH - ${barH} - ${stripH} - 2 * ${pad})`;
  ind(D + 2, `<Group id="screen" x={(t) => ${sx}} y={(t) => ${sy}} w={(t) => ${sw}} h={(t) => ${sh}} clip>`);
  ind(D + 3, `<Rect id="screen-ground" x={(t) => ${sw} / 2} y={(t) => ${sh} / 2} w={(t) => ${sw}} h={(t) => ${sh}} fill={panel} />`);
  const k = `(fit === 'cover' ? max(${sw} / imageW, ${sh} / imageH) : ${sw} / imageW)`;
  const top = `(fit === 'cover' ? 0 : -clamp(scroll, 0, max(0, imageH - ${sh} / (${sw} / imageW))) * (${sw} / imageW))`;
  ind(
    D + 3,
    `<Image id="picture" when={!empty(src)} src={src} fit="fill" w={(t) => imageW * ${k}} h={(t) => imageH * ${k}} x={(t) => ${sw} / 2} y={(t) => ${top} + (imageH * ${k}) / 2} />`,
  );
  ind(D + 2, `</Group>`);
  // the bar: the label at the left, the recording clock at the right; the strip under it
  ind(D + 2, `<Rect id="bar" when={look !== 'phone'} x={(t) => boxW / 2} y={(t) => ${barH} / 2} w={(t) => boxW} h={(t) => ${barH}} fill={bar} />`);
  const fs_ = `(t) => 20 * max(1, max(${u}, 0.6))`;
  ind(
    D + 2,
    `<Text id="label" when={look !== 'phone' && !empty(label)} text={label} font="IU Saira" size={${fs_}} weight={600} letterSpacing={0.14} color={barText} ${EYEBROW} x={(t) => ${u} * 28.8 + size('label').w / 2} y={(t) => ${barH} / 2} ${decode(`clamp((t - 0.2) / 0.36, 0, 1)`, 3)} />`,
  );
  ind(D + 2, `<Row id="rec-row" when={look !== 'phone' && rec} align="center" x={(t) => boxW - ${u} * 28.8 - size('rec-row').w / 2} y={(t) => ${barH} / 2}>`);
  ind(D + 3, `<Text id="rec-word" text="■ REC " font="IU Saira" size={${fs_}} weight={600} letterSpacing={0.14} color={barText} ${EYEBROW} ${NUM} />`);
  const dig = (id: string, v: string) =>
    ind(
      D + 3,
      `<Text id="${id}" text="{}" value={(t) => ${v}} font="IU Saira" size={${fs_}} weight={600} letterSpacing={0.14} color={barText} ${EYEBROW} ${NUM} />`,
    );
  dig('rec-m1', 'floor(floor(max(0, t) / 60) / 10) % 10');
  dig('rec-m2', 'floor(max(0, t) / 60) % 10');
  ind(D + 3, `<Text id="rec-colon" text=":" font="IU Saira" size={${fs_}} weight={600} letterSpacing={0.14} color={barText} ${EYEBROW} ${NUM} />`);
  dig('rec-s1', 'floor((floor(max(0, t)) % 60) / 10)');
  dig('rec-s2', 'floor(max(0, t)) % 10');
  ind(D + 2, `</Row>`);
  (
    [
      ['#FF00F0', 0],
      ['signal', 1],
      ['#00FFA2', 2],
    ] as const
  ).forEach(([col, i]) =>
    ind(
      D + 2,
      `<Rect id="strip-${i}" when={look !== 'phone'} x={(t) => (boxW * ${2 * i + 1}) / 6} y={(t) => ${barH} + ${stripH} / 2} w={(t) => boxW / 3 + 0.5} h={(t) => ${stripH}} fill=${col.startsWith('#') ? `"${col}"` : `{${col}}`} />`,
    ),
  );
  ind(D + 1, `</Group>`);
  ind(D, `</Group>`);
});
ind(0, `);`);
write('screen-card.tsx', L, 2.5);
