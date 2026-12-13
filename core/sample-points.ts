// Seeded positions for element keyframes. A point's identity is its index, independent of the frame,
// transform or how many other points the caller requested.
type Vec = readonly [number, number, number];
type Part = readonly [Vec, Vec] | readonly [Vec, Vec, Vec];
export type SamplePoint = { index: number; part: number; x: number; y: number; z: number };

const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
function coordinate(s: string): number {
  if (!decimal.test(s) || !Number.isFinite(Number(s))) throw new Error('Expected a finite coordinate');
  return Number(s);
}

// The explicit straight segments of a shape's d, including a polygon or star from core/shapes.ts.
function outline(d: string): Part[] {
  const tokens = d
    .trim()
    .replaceAll(/([MLZ])/g, ' $1 ')
    .trim()
    .split(/\s+/);
  let cursor = 0;
  function xy(): Vec {
    return [coordinate(tokens[cursor++]), coordinate(tokens[cursor++]), 0];
  }
  if (tokens[cursor++] !== 'M') throw new Error('Expected M to start the outline');
  const first = xy();
  let last = first;
  const parts: Part[] = [];
  while (cursor < tokens.length) {
    const op = tokens[cursor++];
    if (op !== 'L' && !(op === 'Z' && cursor === tokens.length)) throw new Error('Expected an explicit L or final Z');
    if (op === 'Z' && first[0] === last[0] && first[1] === last[1]) break;
    const next = op === 'Z' ? first : xy();
    parts.push([last, next]);
    last = next;
  }
  return parts;
}

// OBJ uses one-based vertex numbers, or negative offsets from the vertices read so far.
// Materials, normals and texture coordinates do not affect positions. Never follow a file reference.
function mesh(text: string): Part[] {
  const vertices: Vec[] = [];
  const parts: Part[] = [];
  for (const [line, raw] of text.split(/\r?\n/).entries()) {
    const [op, ...args] = raw.split('#', 1)[0].trim().split(/\s+/);
    if (['', 'o', 'g', 's', 'vt', 'vn', 'mtllib', 'usemtl'].includes(op)) continue;
    const at = 'OBJ line ' + (line + 1);
    if (op === 'v' && args.length === 3) {
      vertices.push([coordinate(args[0]), coordinate(args[1]), coordinate(args[2])]);
    } else if (op === 'f' && args.length === 3) {
      const [a, b, c] = args.map((ref) => {
        if (!/^-?[1-9]\d*(?:\/(?:-?[1-9]\d*)?(?:\/-?[1-9]\d*)?)?$/.test(ref) || ref.endsWith('/')) throw new Error(at + ' has an invalid face reference');
        const id = Number(ref.split('/', 1)[0]);
        const v = vertices[id < 0 ? vertices.length + id : id - 1];
        if (!v) throw new Error(at + ' expects an existing vertex');
        return v;
      });
      parts.push([a, b, c]);
    } else throw new Error(at + ' expects v x y z or a triangular f i j k');
  }
  return parts;
}

// Match the emitter's mix64 and independent lanes in engine/src/format.rs.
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

export function samplePoints(kind: 'path' | 'obj', source: string, count: number, seed: number, offset: number, matrix?: readonly number[]): SamplePoint[] {
  const parts = kind === 'path' ? outline(source) : mesh(source);
  let total = 0;
  const ends = parts.map((part, index) => {
    const size = measure(part);
    if (!Number.isFinite(total + size) || total + size <= total) throw new Error('Degenerate or unrepresentable geometry at part ' + index);
    return (total += size);
  });
  if (!total) throw new Error('Empty geometry');
  const key = BigInt(seed) * 0x10000001n;
  return Array.from({ length: count }, (_, n) => {
    const index = offset + n;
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
    // The area swept out from a vertex is quadratic in the distance from that vertex.
    const t = c ? Math.sqrt(rand(1)) : rand(1);
    const v = c ? t * rand(2) : 0;
    const axis = (i: number) => a[i] * (1 - t) + b[i] * (t - v) + (c?.[i] ?? 0) * v;
    const x = axis(0),
      y = axis(1),
      z = axis(2);
    const row = (m: readonly number[], i: number) => m[i] * x + m[i + 1] * y + m[i + 2] * z + m[i + 3];
    const p = matrix ? { x: row(matrix, 0), y: row(matrix, 4), z: row(matrix, 8) } : { x, y, z };
    if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('Coordinate overflow');
    return { index, part: lo, ...p };
  });
}
