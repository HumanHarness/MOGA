// generates engine/library/industrial-ui/hud-chrome.tsx
import { decode, write } from './common.ts';
import { contours } from './contours.ts';
const MECH = 'cubic-bezier(0.7, 0, 0.2, 1)';
const SNAP = 'cubic-bezier(0.16, 1, 0.3, 1)';
const W = 1920,
  H = 1080,
  m = 48;
const contour = contours(W, H, 7);
let grid = '';
for (let x = m; x < W - m; x += 80) grid += `M${x} ${m}V${H - m}`;
for (let y = m; y < H - m; y += 80) grid += `M${m} ${y}H${W - m}`;
// 45° hatching, a line every 6.5 px across, 1.5 px thick, over the whole box
let hatch = '';
const per = 6.5 * Math.SQRT2;
for (let x = 0; x < W + H; x += per) hatch += `M${x.toFixed(1)} 0L${(x - H).toFixed(1)} ${H}`;
const kIn = `const kIn = enter ? ease('${MECH}', clamp(t / 0.62, 0, 1)) : 1;`;
const kTxt = `const kTxt = enter ? clamp((t - 0.2) / 0.36, 0, 1) : 1;`;
const yTop = m / 2 + 2 - H / 2,
  yBot = H - m / 2 - 2 - H / 2;
const now = `const now = max(0, clock + t);`;
const fr = `${now}\n        const fr = floor(now * rate + 0.000001);`;
const beats = `${now}\n        const beat = floor((now * bpm) / 60 + 0.000001);\n        const meters = max(1, floor(meter + 0.5));`;
const L: string[] = [];
const ind = (d: number, s: string) => L.push('  '.repeat(d) + s);
const txtOpacity = `{(t) => {\n        ${kTxt}\n        return clamp(kTxt * 3, 0, 1);\n      }}`;
const eyebrow = (id: string, extra: string) =>
  `<Text id="${id}" ${extra} font="IU Saira" size={20} weight={600} letterSpacing={0.14} color={ink} upper stretch={112} tabular />`;
// a two-digit (or three) counter: one Text a digit, so it keeps its leading zeros
const digits = (id: string, value: string, n: number, d: number) => {
  for (let k = n - 1; k >= 0; k--)
    ind(
      d,
      eyebrow(
        `${id}-${n - 1 - k}`,
        `text="{}" value={(t) => {\n          ${value.replace(/\n/g, '\n  ')}\n          return floor(v / ${10 ** k}) % 10;\n        }}`,
      ),
    );
};
const sep = (id: string, s: string, d: number) => ind(d, eyebrow(id, `text=${JSON.stringify(s)}`));

ind(
  0,
  `// <hud-chrome> (examples/industrial-ui/components/hud-chrome): the frame a whole film sits in, as a machine's
// operating screen. A hairline border 48 px in from the edges, drawn out from the corners; the film's name, chapter and
// section at the top left; its date, tempo and metre at the top right; along the bottom a running timecode, the phase,
// a ruler of beats with a playhead, the bar number and four beat lights; under it all faint contour lines (or a grid
// or hatching). Every number is real: the timecode and bars count from the film's clock (\`clock\` + the element's
// time) at \`bpm\`. Sizes are at 1080p, in a 1920 × 1080 box centred where it is placed.
//
// The contours are the stage's for its default seed (7) at 1920 × 1080, written out as one path: another seed draws
// none until a path can come from a parameter. The colours are the pack's palette, which engine/convert.ts works out
// per instance (kit.ts palette(theme, accent, paper)): \`groundLine\`, \`frameLine\` and \`tickLine\` are the ink at the
// stage's opacities. \`rate\` is the film's frame rate (the converter passes it). Generated: the counters are one Text a digit, so they keep their leading zeros.
export const params = {
  title: { type: 'string', default: '// INDUSTRIAL-UI', group: 'Text', translate: true },
  code: { type: 'string', default: 'PV-001', group: 'Text' },
  chapter: { type: 'string', default: '00', group: 'Text' },
  section: { type: 'string', default: '', group: 'Text', translate: true },
  date: { type: 'string', default: '2026.12.04', group: 'Text' },
  bpm: { type: 'number', default: 115, min: 1, group: 'Clock' },
  meter: { type: 'number', default: 4, min: 1, max: 4, group: 'Clock' },
  phase: { type: 'number', default: 1, min: 0, group: 'Clock' },
  clock: { type: 'number', default: 0, min: 0, group: 'Clock' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ground: { type: 'string', default: 'contours', group: 'Look' },
  seed: { type: 'number', default: 7, group: 'Look' },
  enter: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  groundLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.13), rgba(237,237,237,0.13))', group: 'Colour' },
  frameLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.28), rgba(237,237,237,0.28))', group: 'Colour' },
  tickLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.55), rgba(237,237,237,0.55))', group: 'Colour' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.22), rgba(237,237,237,0.22))', group: 'Colour' },
};

export default () => (`,
);
// exit: wipe clips from the left while it slides a little after it; fade fades
const leave = `const k = duration > 0 ? ease('${MECH}', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0;`;
ind(1, `<Group`);
ind(2, `id="exit"`);
ind(2, `x={(t) => {\n        ${leave}\n        return ${-W / 2} + (exit === 'wipe' ? ${W} * max(0, k * 1.1 - 0.1) - k * 24 : -${W * 0.1});\n      }}`);
ind(2, `y={${-H / 2 - H * 0.1}}`);
ind(2, `w={(t) => {\n        ${leave}\n        return ${W * 1.2} - (exit === 'wipe' ? ${W} * max(0, k * 1.1 - 0.1) : 0);\n      }}`);
ind(2, `h={${H * 1.2}}`);
ind(2, `clip`);
ind(2, `opacity={(t) => {\n        ${leave}\n        return exit === 'fade' ? 1 - k : 1;\n      }}`);
ind(1, `>`);
ind(2, `<Group`);
ind(3, `id="box"`);
ind(3, `x={(t) => {\n        ${leave}\n        return exit === 'wipe' ? ${W / 2} - ${W} * max(0, k * 1.1 - 0.1) : ${W * 0.1 + W / 2};\n      }}`);
ind(3, `y={${H * 0.1 + H / 2}}`);
ind(2, `>`);
const D = 3;
// ground
ind(D, `<Path`);
ind(D + 1, `id="contours"`);
ind(D + 1, `when={ground === 'contours' && seed === 7}`);
ind(D + 1, `x={${-W / 2}}`);
ind(D + 1, `y={${-H / 2}}`);
ind(D + 1, `d="${contour}"`);
ind(D + 1, `stroke={groundLine}`);
ind(D + 1, `strokeWidth={1}`);
ind(D + 1, `opacity={(t) => (enter ? ease('${SNAP}', clamp((t - 0.1) / 0.6, 0, 1)) : 1)}`);
ind(D, `/>`);
ind(
  D,
  `<Path id="grid" when={ground === 'grid'} x={${-W / 2}} y={${-H / 2}} d="${grid}" stroke={groundLine} strokeWidth={1} opacity={(t) => (enter ? ease('${SNAP}', clamp((t - 0.1) / 0.6, 0, 1)) : 1) * 0.54} />`,
);
ind(D, `<Group id="hatch" when={ground === 'hatch'} x={${-W / 2}} y={${-H / 2}} w={${W}} h={${H}} clip opacity={0.35}>`);
ind(D + 1, `<Path id="hatch-lines" d="${hatch}" stroke={hatchLine} strokeWidth={1.5} />`);
ind(D, `</Group>`);
// border: four hairlines a corner, drawn out from it
for (const [sx, sy] of [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]) {
  const cx = sx * (W / 2 - m),
    cy = sy * (H / 2 - m);
  const id = `${sy < 0 ? 'top' : 'bottom'}-${sx < 0 ? 'left' : 'right'}`;
  ind(
    D,
    `<Rect id="${id}-h" y={${cy}} h={1} fill={frameLine} w={(t) => {\n        ${kIn}\n        return ${(W - 2 * m) / 2} * kIn;\n      }} x={(t) => {\n        ${kIn}\n        return ${cx} + ${-sx} * ${(W - 2 * m) / 4} * kIn;\n      }} />`,
  );
  ind(
    D,
    `<Rect id="${id}-v" x={${cx}} w={1} fill={frameLine} h={(t) => {\n        ${kIn}\n        return ${(H - 2 * m) / 2} * kIn;\n      }} y={(t) => {\n        ${kIn}\n        return ${cy} + ${-sy} * ${(H - 2 * m) / 4} * kIn;\n      }} />`,
  );
}
// top left: name and code, then chapter and section dimmer
ind(D, `<Row id="top-left" align="center" x={(t) => ${-W / 2 + m} + size('top-left').w / 2} y={${yTop}} opacity=${txtOpacity}>`);
ind(
  D + 1,
  `<Text id="title" text={title} font="IU Saira" size={20} weight={700} letterSpacing={0.14} color={ink} upper stretch={125} ${decode('enter ? clamp((t - 0.2) / 0.36, 0, 1) : 1', 3)} />`,
);
ind(D + 1, `<Rect id="title-gap" w={14} h={0} />`);
ind(
  D + 1,
  `<Text id="code" text={code} font="IU Saira" size={20} weight={700} letterSpacing={0.14} color={ink} upper stretch={125} ${decode('enter ? clamp((t - 0.2) / 0.36, 0, 1) : 1', 3)} />`,
);
ind(D + 1, `<Rect id="code-gap" w={32} h={0} />`);
ind(
  D + 1,
  `<Text id="chapter" text={chapter} font="IU Saira" size={20} weight={600} letterSpacing={0.14} color={ink} opacity={0.62} upper stretch={125} ${decode('enter ? clamp((t - 0.2) / 0.36, 0, 1) : 1', 5)} />`,
);
ind(D + 1, `<Rect id="chapter-gap" w={14} h={0} />`);
ind(
  D + 1,
  `<Text id="section" when={!empty(section)} text={section} font="IU Saira" size={20} weight={600} letterSpacing={0.14} color={ink} opacity={0.62} upper stretch={125} ${decode('enter ? clamp((t - 0.2) / 0.36, 0, 1) : 1', 5)} />`,
);
ind(D, `</Row>`);
// top right: date · tempo · metre
ind(D, `<Row id="top-right" align="center" x={(t) => ${W / 2 - m} - size('top-right').w / 2} y={${yTop}} opacity=${txtOpacity}>`);
ind(
  D + 1,
  `<Text id="date" text={date} font="IU Saira" size={20} weight={600} letterSpacing={0.14} color={ink} upper stretch={112} tabular ${decode('enter ? clamp((t - 0.2) / 0.36, 0, 1) : 1', 7)} />`,
);
ind(D + 1, `<Rect id="date-gap" w={14} h={0} />`);
sep('dot-1', '·', D + 1);
ind(D + 1, `<Rect id="dot-1-gap" w={14} h={0} />`);
ind(D + 1, `<Text id="bpm" text="{} BPM" value={bpm} font="IU Saira" size={20} weight={600} letterSpacing={0.14} color={ink} upper stretch={112} tabular />`);
ind(D + 1, `<Rect id="bpm-gap" w={14} h={0} />`);
sep('dot-2', '·', D + 1);
ind(D + 1, `<Rect id="dot-2-gap" w={14} h={0} />`);
ind(
  D + 1,
  `<Text id="meter" text="{}/4" value={(t) => max(1, floor(meter + 0.5))} font="IU Saira" size={20} weight={600} letterSpacing={0.14} color={ink} upper stretch={112} tabular />`,
);
ind(D, `</Row>`);
// bottom left: the timecode
ind(D, `<Row id="timecode" align="center" x={(t) => ${-W / 2 + m} + size('timecode').w / 2} y={${yBot}} opacity=${txtOpacity}>`);
sep('tc', 'TC', D + 1);
ind(D + 1, `<Rect id="tc-gap" w={7} h={0} />`);
const fields: [string, string][] = [
  ['hours', 'floor(fr / rate / 3600)'],
  ['minutes', 'floor(fr / rate / 60) % 60'],
  ['seconds', 'floor(fr / rate) % 60'],
  ['frames', 'fr % rate'],
];
fields.forEach(([id, v], i) => {
  if (i) sep(`${id}-colon`, ':', D + 1);
  digits(id, `${fr}\n        const v = ${v};`, 2, D + 1);
});
ind(D, `</Row>`);
ind(D, `<Row id="phase-row" align="center" x={(t) => ${392 - W / 2} + size('phase-row').w / 2} y={${yBot}} opacity=${txtOpacity}>`);
sep('phase-word', 'PHASE', D + 1);
ind(D + 1, `<Rect id="phase-gap" w={7} h={0} />`);
digits('phase', `const v = max(0, floor(phase + 0.5));`, 2, D + 1);
ind(D, `</Row>`);
ind(D, `<Row id="bar-row" align="center" x={(t) => ${W / 2 - m - 84} - size('bar-row').w / 2} y={${yBot}} opacity=${txtOpacity}>`);
sep('bar-word', 'BAR', D + 1);
ind(D + 1, `<Rect id="bar-gap" w={7} h={0} />`);
digits('bar', `${beats}\n        const v = floor(beat / meters) + 1;`, 3, D + 1);
ind(D, `</Row>`);
// the ruler: a tick a beat (taller on the bar), drawn out with the border, and the playhead on the beat
const rx0 = 522,
  rx1 = W - 300,
  gap = (rx1 - rx0) / 31;
ind(D, `<Repeat id="ruler" count={32} columns={32} gap={0} x={${-W / 2}} y={0}>`);
ind(D + 1, `<Rect id="tick" w={1} fill={tickLine}`);
ind(D + 2, `x={(t, i) => ${rx0} + i * ${gap}}`);
ind(D + 2, `h={(t, i) => (i % max(1, floor(meter + 0.5)) === 0 ? 7 : 4)}`);
ind(D + 2, `y={(t, i) => ${yBot + 3} - (i % max(1, floor(meter + 0.5)) === 0 ? 7 : 4) / 2}`);
ind(D + 2, `opacity={(t, i) => {\n          ${kIn}\n          return i * ${gap} <= ${rx1 - rx0} * kIn ? 1 : 0;\n        }}`);
ind(D + 1, `/>`);
ind(D, `</Repeat>`);
ind(
  D,
  `<Rect id="playhead" w={2.5} h={14} fill={ink} y={${yBot - 9 + 7}} x={(t) => {\n        ${now}\n        const beats = (now * bpm) / 60;\n        return ${rx0 - W / 2} + ((beats % 32) / 32) * ${rx1 - rx0 + gap};\n      }} opacity={(t) => {\n        ${kIn}\n        return kIn;\n      }} />`,
);
// four beat lights, the beat now lit in the accent
ind(D, `<Repeat id="lights" count={4} columns={4} gap={0} x={0} y={${yBot}} opacity={(t) => {\n        ${kTxt}\n        return kTxt;\n      }}>`);
for (const lit of [false, true]) {
  ind(D + 1, `<Rect id="light${lit ? '-lit' : ''}" w={10.8} h={10.8} ${lit ? 'fill={signal} ' : ''}stroke={ink} strokeWidth={1.2}`);
  ind(D + 2, `x={(t, i) => {\n          const meters = max(1, floor(meter + 0.5));\n          return ${W / 2 - m} - (meters - i) * 15 + 3 + 6;\n        }}`);
  ind(
    D + 2,
    `opacity={(t, i) => {\n          ${beats.replace(/\n/g, '\n  ')}\n          return i < meters && ${lit ? '' : '!'}(i === beat % meters) ? 1 : 0;\n        }}`,
  );
  ind(D + 1, `/>`);
}
ind(D, `</Repeat>`);
ind(2, `</Group>`);
ind(1, `</Group>`);
ind(0, `);`);
write('hud-chrome.tsx', L, 3);
