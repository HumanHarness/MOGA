// The colour labels as dots, for the desktop's menus: the system draws those, and it paints an SVG in the menu's own
// text colour, so a coloured dot has to be a bitmap. One for each label in light and dark, plain and with a check in it
// (the label something has now), written by scripts/studio-theme.ts from the same colours as the theme's `label-*`.
import zlib from 'node:zlib';

/** 16 points, the size of a menu's icon, at three pixels a point. */
const SIDE = 48;
/** The dot's diameter: 12 points, so it weighs as much as the icons around it. */
const DOT = 36;
/** The check's corners and its stroke, in parts of the dot. */
const CHECK = [
  [0.27, 0.52],
  [0.43, 0.68],
  [0.74, 0.35],
] as const;
const STROKE = 0.12;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** How far (x, y) is from the line between a and b. */
function away(x: number, y: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** The dot's PNG rows (RGBA, each after its filter byte), `check` the colour of the check in it. */
export function dotRows(colour: string, check?: string): Buffer {
  const [ink, mark] = [rgb(colour), check ? rgb(check) : undefined];
  const rows = Buffer.alloc(SIDE * (SIDE * 4 + 1));
  const cover = (edge: number) => Math.min(1, Math.max(0, edge + 0.5));
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const [px, py] = [x + 0.5 - SIDE / 2, y + 0.5 - SIDE / 2];
      const [u, v] = [px / DOT + 0.5, py / DOT + 0.5];
      const m = mark ? cover((STROKE / 2 - Math.min(away(u, v, CHECK[0], CHECK[1]), away(u, v, CHECK[1], CHECK[2]))) * DOT) : 0;
      const at = y * (SIDE * 4 + 1) + 1 + x * 4;
      ink.forEach((c, i) => (rows[at + i] = Math.round(c * (1 - m) + (mark?.[i] ?? 0) * m)));
      rows[at + 3] = Math.round(255 * cover(DOT / 2 - Math.hypot(px, py)));
    }
  return rows;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}
const HEAD = Buffer.alloc(13);
HEAD.writeUInt32BE(SIDE, 0);
HEAD.writeUInt32BE(SIDE, 4);
HEAD.set([8, 6], 8);
const START = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', HEAD)]);

export const png = (rows: Buffer): Buffer => Buffer.concat([START, chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);

/** Whether `file` is `rows` as `png` writes them. The pixels are compared: zlib packs them differently on another machine. */
export function holds(file: Buffer, rows: Buffer): boolean {
  if (!file.subarray(0, START.length).equals(START)) return false;
  const size = file.readUInt32BE(START.length);
  return zlib.inflateSync(file.subarray(START.length + 8, START.length + 8 + size)).equals(rows);
}
