// What the generators share: the pack's curves (kit.ts SNAP, MECH, EASE), its decoding text, its wide caps and figures,
// how a component leaves (kit.ts exitStyle), and where a generated file goes.
import path from 'node:path';
import { writeComponents } from '../../write.ts';

/** Writes a generated component beside this folder. seconds: how long its preview runs. */
export function write(name: string, lines: string[], seconds: number) {
  const src = (lines.join('\n') + '\n').replace(/^export const params/m, `// prettier-ignore\nexport const meta = {"preview":{"duration":${seconds}}};\n$&`);
  writeComponents([{ file: path.join(import.meta.dirname, '..', name), src }]);
}
export const MECH = 'cubic-bezier(0.7, 0, 0.2, 1)';
export const SNAP = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const EASE = 'cubic-bezier(0.2, 0.7, 0.1, 1)';
/** step(t, at, dur, curve) as kit.ts writes it */
export const step = (at: number | string, dur: number, curve = SNAP) => `ease('${curve}', clamp((t - ${at}) / ${dur}, 0, 1))`;
/** a decoding text, as kit.ts decode() draws it: as k goes 0 → 1 its characters settle from the left, the next ones
 * shown as glyphs drawn from the frame (they change every two frames), the rest not yet there */
export const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+';
export const decode = (k: string, seed: number | string, pre = '') =>
  `split="chars" glyphs="${GLYPHS}" unitGlyph={(t, u, units) => {
        ${pre}
        const k = ${k};
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(${seed} * 7919 + f, u - settled) * ${GLYPHS.length});
      }}`;
/** the pack's wide caps (its .eyebrow) and figures (.num) */
export const EYEBROW = 'stretch={125} upper';
export const NUM = 'stretch={112} tabular';
export const RATE = `rate: { type: 'number', default: 60, min: 1, group: 'Clock' },`;
export const SAIRA_LH = 1.574;
/** exit: wipe (a clip from the left while it slides a little after it), fade, or none; wraps a box w × h anchored at
 * its top left, (x0, y0) from the instance's centre */
export function exitGroup(ind: (d: number, s: string) => void, d: number, x0: string, y0: string, w: string, h: string, inner: () => void) {
  const leave = `const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('${MECH}', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? (${w}) * (k * 1.1 - 0.1) : -(${w});`;
  ind(d, `<Group`);
  ind(d + 1, `id="exit"`);
  ind(d + 1, `opacity={(t) => {\n        ${leave}\n        return exit === 'fade' ? 1 - k : 1;\n      }}`);
  ind(d + 1, `x={(t) => {\n        ${leave}\n        return ${x0} + left - (exit === 'wipe' ? k * 24 : 0);\n      }}`);
  ind(d + 1, `y={(t) => ${y0} - (${h})}`);
  ind(d + 1, `w={(t) => {\n        ${leave}\n        return 2 * (${w}) - left;\n      }}`);
  ind(d + 1, `h={(t) => 3 * (${h})}`);
  ind(d + 1, `clip`);
  ind(d, `>`);
  ind(d + 1, `<Group`);
  ind(d + 2, `id="box"`);
  ind(d + 2, `x={(t) => {\n          ${leave}\n          return -left;\n        }}`);
  ind(d + 2, `y={(t) => ${h}}`);
  ind(d + 1, `>`);
  inner();
  ind(d + 1, `</Group>`);
  ind(d, `</Group>`);
}
