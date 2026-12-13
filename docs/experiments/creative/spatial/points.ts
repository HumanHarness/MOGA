type Vec = readonly [number, number, number];
type Part = readonly [Vec, Vec] | readonly [Vec, Vec, Vec];
export type Point = { index: number; part: number; x: number; y: number; z: number };
export type Matrix = readonly [number, number, number, number, number, number, number, number, number, number, number, number];

const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
function number(s: string) {
  if (!decimal.test(s) || !Number.isFinite(Number(s))) throw Error('Invalid coordinate: ' + s);
  return Number(s);
}

export function path(d: string): Part[] {
  const tokens = d
    .trim()
    .replaceAll(/([MLZ])/g, ' $1 ')
    .trim()
    .split(/\s+/);
  let cursor = 0;
  function xy(): Vec {
    return [number(tokens[cursor++]), number(tokens[cursor++]), 0];
  }
  if (tokens[cursor++] !== 'M') throw Error('Expected M to start the path');
  const first = xy();
  let last = first;
  const parts: Part[] = [];
  while (cursor < tokens.length) {
    const op = tokens[cursor++];
    if (op !== 'L' && !(op === 'Z' && cursor === tokens.length)) throw Error('Expected L or final Z');
    const next = op === 'Z' ? first : xy();
    parts.push([last, next]);
    last = next;
  }
  return parts;
}

export function obj(text: string): Part[] {
  const vertices: Vec[] = [];
  const parts: Part[] = [];
  for (const [line, raw] of text.split(/\r?\n/).entries()) {
    const [op, ...args] = raw.split('#', 1)[0].trim().split(/\s+/);
    if (['', 'o', 'g', 's'].includes(op)) continue;
    const at = 'OBJ line ' + (line + 1);
    if (op === 'v' && args.length === 3) {
      vertices.push([number(args[0]), number(args[1]), number(args[2])]);
    } else if (op === 'f' && args.length === 3) {
      const [a, b, c] = args.map((id) => {
        const v = vertices[Number(id) - 1];
        if (!/^[1-9]\d*$/.test(id) || !v) throw Error(at + ' expects an existing positive vertex index');
        return v;
      });
      parts.push([a, b, c]);
    } else throw Error(at + ' expects v x y z or a triangular f i j k');
  }
  return parts;
}

// Match engine/src/format.rs mix64 and the emitter's separate lanes per index.
function random(key: bigint) {
  const wrap = (v: bigint) => BigInt.asUintN(64, v);
  let z = wrap(key + 0x9e3779b97f4a7c15n);
  z = wrap((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
  z = wrap((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
  return Number((z ^ (z >> 31n)) >> 11n) / 2 ** 53;
}

function measure([a, b, c]: Part) {
  const [x, y, z] = b.map((v, i) => v - a[i]);
  if (!c) return Math.hypot(x, y, z);
  const [u, v, w] = c.map((v, i) => v - a[i]);
  return Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2;
}

export function scatter(parts: readonly Part[], count: number, seed: number): Point[] {
  if (!Number.isInteger(count) || count < 0 || count > 10000) throw Error('Expected 0 to 10000 points');
  if (!Number.isSafeInteger(seed)) throw Error('Expected an integer seed');
  let total = 0;
  const ends = parts.map((part) => {
    if (part.length !== parts[0].length) throw Error('Cannot mix length and area');
    const size = measure(part);
    if (!Number.isFinite(total + size) || total + size <= total) throw Error('Degenerate or unrepresentable geometry');
    return (total += size);
  });
  if (!total) throw Error('Empty geometry');
  const key = BigInt(seed) * 0x10000001n;
  return Array.from({ length: count }, (_, index) => {
    const rand = (lane: number) => random(key ^ BigInt(index * 8 + lane));
    const distance = rand(0) * total;
    let lo = 0,
      hi = parts.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (distance < ends[mid]) hi = mid;
      else lo = mid + 1;
    }
    const [a, b, c] = parts[lo];
    const t = c ? Math.sqrt(rand(1)) : rand(1);
    const v = c ? t * rand(2) : 0;
    const axis = (i: number) => a[i] * (1 - t) + b[i] * (t - v) + (c?.[i] ?? 0) * v;
    return { index, part: lo, x: axis(0), y: axis(1), z: axis(2) };
  });
}

export function transform(points: readonly Point[], matrix: Matrix): Point[] {
  if (matrix.length !== 12 || !matrix.every(Number.isFinite)) throw Error('Expected a finite 3 by 4 matrix');
  return points.map((p) => {
    const row = (i: number) => matrix[i] * p.x + matrix[i + 1] * p.y + matrix[i + 2] * p.z + matrix[i + 3];
    const x = row(0),
      y = row(4),
      z = row(8);
    if (![x, y, z].every(Number.isFinite)) throw Error('Coordinate overflow');
    return { ...p, x, y, z };
  });
}
