// Named easing curves (DP1), ported from Anime.js v5 (src/easings: eases/parser.js, steps, irregular, linear).
// Pure functions of progress u (0–1) -> 0–1, so they run unchanged in Node and on the stage.
//
// Anime.js: The MIT License, Copyright (c) 2025 Julian Garnier.
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice
// and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS
// PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

export type EaseFn = (u: number) => number;

const HALF_PI = Math.PI / 2;
const TWO_PI = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const expoIn: EaseFn = (u) => (2 ** (10 * u) - 1) / 1023;

// The "in" half of each family; out, inOut and outIn are made from it.
const POWERS: Record<string, number> = { Quad: 2, Cubic: 3, Quart: 4, Quint: 5 };
const IN: Record<string, (a?: number, b?: number) => EaseFn> = {
  Sine: () => (u) => 1 - Math.cos(u * HALF_PI),
  Circ: () => (u) => 1 - Math.sqrt(1 - u * u),
  Expo: () => expoIn,
  Bounce: () => (u) => {
    let pow2,
      b = 4;
    while (u < ((pow2 = 2 ** --b) - 1) / 11 && b);
    return 1 / 4 ** (3 - b) - 7.5625 * ((pow2 * 3 - 2) / 22 - u) ** 2;
  },
  Back:
    (overshoot = 1.7) =>
    (u) =>
      (overshoot + 1) * u * u * u - overshoot * u * u,
  Elastic: (amplitude = 1, period = 0.3) => {
    const a = clamp(amplitude, 1, 10);
    const p = clamp(period, 1e-6, 2);
    const s = (p / TWO_PI) * Math.asin(1 / a);
    const e = TWO_PI / p;
    return (u) => -a * expoIn(u) * Math.sin((1 - u - s) * e);
  },
};
const TYPES: Record<string, (f: EaseFn) => EaseFn> = {
  in: (f) => f,
  out: (f) => (u) => 1 - f(1 - u),
  inOut: (f) => (u) => (u < 0.5 ? f(u * 2) / 2 : 1 - f(u * -2 + 2) / 2),
  outIn: (f) => (u) => (u < 0.5 ? (1 - f(1 - u * 2)) / 2 : (f(u * 2 - 1) + 1) / 2),
};

/** CSS linear(): stops "y" or "y x%", spread evenly when x is left out. */
export function linearStops(stops: (number | string)[]): EaseFn | null {
  if (stops.length < 2) return null;
  const xs: number[] = [];
  const ys: number[] = [];
  stops.forEach((s, i) => {
    const [y, x] = String(s).trim().split(/\s+/);
    ys.push(parseFloat(y));
    xs.push(i === 0 ? 0 : i === stops.length - 1 ? 1 : x !== undefined ? parseFloat(x) / 100 : i / (stops.length - 1));
  });
  if (![...xs, ...ys].every(Number.isFinite)) return null;
  return (u) => {
    for (let i = 1; i < xs.length; i++)
      if (u <= xs[i]) return xs[i] === xs[i - 1] ? ys[i] : ys[i - 1] + ((ys[i] - ys[i - 1]) * (u - xs[i - 1])) / (xs[i] - xs[i - 1]);
    return ys[ys.length - 1];
  };
}

/** n equal steps; fromStart jumps at the start of each step (CSS jump-start). */
export const steps =
  (n = 10, fromStart = false): EaseFn =>
  (u) =>
    (fromStart ? Math.ceil : Math.floor)(clamp(u, 0, 1) * n) / n;

/** Random steps that stall and surge around a constant pace, from a seed so every render is the same. */
export function irregular(length = 10, randomness = 1, seed = 1): EaseFn {
  let s = Math.abs(Math.floor(seed)) % 2147483646 || 1;
  const draw = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const total = Math.max(length - 1, 1);
  const v = [0];
  for (let i = 0; i < total; i++) v.push(v[i] + draw() ** randomness);
  return linearStops(v.map((x) => x / v[total]))!;
}

const cache = new Map<string, EaseFn | null>();
/**
 * An ease by name, as Anime.js writes it: "out(3)" (power), "inOutQuad", "outBack(1.4)", "outElastic(1, .4)",
 * "inOutSine", "outBounce", "steps(8)", "irregular(12, 1, 7)", "linear(0, 0.6 30%, 1)". Null when it does not parse.
 */
export function namedEase(name: string): EaseFn | null {
  if (cache.has(name)) return cache.get(name)!;
  const m = /^\s*([A-Za-z]+)\s*(?:\((.*)\))?\s*$/.exec(name);
  let f: EaseFn | null = null;
  if (m) {
    const [, id, rawArgs] = m;
    const args = rawArgs === undefined ? [] : rawArgs.split(',').map((a) => a.trim());
    const nums = args.map(Number);
    const type = /^(inOut|outIn|in|out)/.exec(id)?.[1];
    const family = type ? id.slice(type.length) : '';
    if (id === 'steps') f = steps(nums[0] || 10, args[1] === 'true' || args[1] === 'start');
    else if (id === 'irregular') f = irregular(nums[0] || 10, Number.isFinite(nums[1]) ? nums[1] : 1, nums[2] || 1);
    else if (id === 'linear' && args.length) f = linearStops(args);
    else if (type && !family) {
      const p = Number.isFinite(nums[0]) && args.length ? nums[0] : 1.68;
      f = TYPES[type]((u) => u ** p);
    } else if (type && POWERS[family] && !args.length) f = TYPES[type]((u) => u ** POWERS[family]);
    else if (type && IN[family] && (!args.length || family === 'Back' || family === 'Elastic')) f = TYPES[type](IN[family](...(args.length ? nums : [])));
  }
  if (f && !Number.isFinite(f(0.5))) f = null;
  cache.set(name, f);
  return f;
}
