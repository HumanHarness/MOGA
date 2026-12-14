// The TypeScript core's numbers that the Rust evaluation (engine/format/src/eval) must give back: every spring and bezier
// token of M3 Expressive, springs by feel, and every named curve, sampled at fixed times. The Rust tests read the file
// this writes (engine/fixture/eval/eases.json); run it again whenever core's eases change.
//
//   node engine/eval-golden.ts
import fs from 'node:fs';
import path from 'node:path';
import { bezier, easeAt, easeSpec, feltSpring, flattenTokens, namedEase, settleTime, spring } from '../core/core.ts';

const repo = path.join(import.meta.dirname, '..');
const tokens = flattenTokens(JSON.parse(fs.readFileSync(path.join(repo, 'tokens/m3e.json'), 'utf8')));

// seconds, past every token's settle time; progress, including the ends and just past them
const SECONDS = Array.from({ length: 121 }, (_, i) => i / 60);
const UNIT = [-0.1, ...Array.from({ length: 41 }, (_, i) => i / 40), 1.1];

const springs = Object.entries(tokens)
  .filter(([, t]) => t.type === 'spring')
  .map(([name, t]) => ({
    name,
    k: t.value.stiffness,
    z: t.value.damping,
    settle: settleTime(t.value.stiffness, t.value.damping),
    values: SECONDS.map((s) => spring(s, t.value.stiffness, t.value.damping)),
  }));

const felt = [
  [0, 0.5],
  [0.25, 0.7],
  [0.5, 1],
  [0.9, 0.4],
  [-0.5, 0.6],
].map(([bounce, dur]) => {
  const s = feltSpring(bounce, dur)!;
  return { bounce, dur, k: s.stiffness, z: s.damping, values: SECONDS.map((t) => easeAt(easeSpec({ ease: { bounce, dur } }, tokens), t)) };
});

const beziers = [
  ...Object.entries(tokens)
    .filter(([, t]) => t.type === 'cubicBezier')
    .map(([name, t]) => ({ name, p: t.value as number[] })),
  { name: 'overshoot', p: [0.3, -0.4, 0.6, 1.5] },
].map(({ name, p }) => ({ name, p, values: UNIT.map((u) => bezier(u, p as [number, number, number, number])) }));

const NAMES = [
  'in',
  'out(3)',
  'inOut(2.5)',
  'outIn',
  ...['Quad', 'Cubic', 'Quart', 'Quint', 'Sine', 'Circ', 'Expo', 'Bounce', 'Back', 'Elastic'].flatMap((f) => ['in', 'out', 'inOut', 'outIn'].map((h) => h + f)),
  'outBack(1.4)',
  'inOutBack(3)',
  'outElastic(1, .4)',
  'inElastic(2.5, 0.2)',
  'steps(8)',
  'steps(4, start)',
  'steps',
  'irregular(12, 1, 7)',
  'irregular',
  'irregular(6, 2.5, 42)',
  'linear(0, 0.6 30%, 1)',
  'linear(0, 0.25, 0.5 75%, 0.5 80%, 1)',
  // what does not parse
  'outQuad(2)',
  'wobble',
  'linear',
  'linear(1)',
  'outSine(',
];
const named = NAMES.map((name) => {
  const f = namedEase(name);
  return { name, values: f ? UNIT.filter((u) => u >= 0 && u <= 1).map((u) => f(u)) : null };
});

const out = path.join(import.meta.dirname, 'fixture/eval/eases.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ seconds: SECONDS, unit: UNIT, springs, felt, beziers, named }) + '\n');
console.log(`${path.relative(repo, out)}: ${springs.length} spring tokens, ${felt.length} felt springs, ${beziers.length} beziers, ${named.length} names`);
