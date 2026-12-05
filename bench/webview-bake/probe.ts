// Probe (throwaway, macOS): how fast a hidden WKWebView gives back the stage's frames without a screenshot, and how two
// ways of keeping them compare (decision 8 in docs/decisions/studio.md, #490).
//
//   node bench/webview-bake/probe.ts [--project examples/sample] [--composition moga-promo] [--scale 0.5] [--step 24]
//
// The pictures come from snap.swift (takeSnapshot, each proved by a marker row). Then:
//   A  WeftCut's L2, the baseline: RGBA cut into 8 row bands, each a zstd-1 frame with its checksum, one file per frame
//   B  the same bands, one file per second of film, each frame read at its offset (one open per second)
// Prints medians and p95s as JSON, and writes them to out/webview-bake-<time>.json in the project.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { createContext } from '../../ops/context.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const dir = path.resolve(arg('project', 'examples/sample'));
const composition = arg('composition', 'moga-promo');
const scale = Number(arg('scale', '0.5'));
const step = Number(arg('step', '24'));
const ctx = createContext(dir);
const c = ctx.project.compiled({ composition });
const { width: W, height: H, fps } = c.meta;
const last = Number(arg('last', String(c.frames - 1)));

const server = await listen(createStageHandler(ctx.project));
const port = (server.address() as { port: number }).port;
const url = `http://127.0.0.1:${port}/runtime/stage.html?composition=${encodeURIComponent(composition)}`;

const BANDS = 8;
const zopts = { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1, [zlib.constants.ZSTD_c_checksumFlag]: 1 } };
const encode = (px: Buffer, w: number, h: number): Buffer => {
  const rows = Math.ceil(h / BANDS);
  const parts: Buffer[] = [];
  for (let b = 0; b < BANDS; b++) {
    const z = zlib.zstdCompressSync(px.subarray(b * rows * w * 4, Math.min(h, (b + 1) * rows) * w * 4), zopts);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(z.length);
    parts.push(len, z);
  }
  return Buffer.concat(parts);
};
const decode = (buf: Buffer): Buffer => {
  const parts: Buffer[] = [];
  for (let o = 0; o < buf.length;) {
    const n = buf.readUInt32LE(o);
    parts.push(zlib.zstdDecompressSync(buf.subarray(o + 4, o + 4 + n)));
    o += 4 + n;
  }
  return Buffer.concat(parts);
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-'));
fs.mkdirSync(path.join(tmp, 'A'));
fs.mkdirSync(path.join(tmp, 'B'));
const segments = new Map<number, { fd: number; size: number }>();
const index = new Map<number, { seg: number; at: number; len: number }>();
const rows: Record<string, number | boolean>[] = [];
let summary: unknown;
const ms = (t: bigint) => Number(process.hrtime.bigint() - t) / 1e6;

const child = spawn(
  'swift',
  [path.join(import.meta.dirname, 'snap.swift'), url, String(W), String(H), String(Math.round(W * scale)), '0', String(last), String(step)],
  {
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
let pending = Buffer.alloc(0);
let head: any = null;
child.stdout.on('data', (d: Buffer) => {
  pending = Buffer.concat([pending, d]);
  for (;;) {
    if (!head) {
      if (pending.length < 4) return;
      const n = pending.readUInt32LE(0);
      if (pending.length < 4 + n) return;
      head = JSON.parse(pending.subarray(4, 4 + n).toString());
      pending = pending.subarray(4 + n);
    }
    if (pending.length < 4) return;
    const m = pending.readUInt32LE(0);
    if (pending.length < 4 + m) return;
    const px = Buffer.from(pending.subarray(4, 4 + m));
    pending = pending.subarray(4 + m);
    const h = head;
    head = null;
    if (h.done) {
      summary = h;
      continue;
    }
    let t = process.hrtime.bigint();
    const z = encode(px, h.w, h.h);
    const encMs = ms(t);
    t = process.hrtime.bigint();
    fs.writeFileSync(path.join(tmp, 'A', `${h.n}.wcf`), z);
    const writeAMs = ms(t);
    t = process.hrtime.bigint();
    const s = Math.floor(h.n / fps);
    let seg = segments.get(s);
    if (!seg) segments.set(s, (seg = { fd: fs.openSync(path.join(tmp, 'B', `${s}.seg`), 'w'), size: 0 }));
    fs.writeSync(seg.fd, z, 0, z.length, seg.size);
    index.set(h.n, { seg: s, at: seg.size, len: z.length });
    seg.size += z.length;
    const writeBMs = ms(t);
    rows.push({ ...h, bytes: z.length, ratio: z.length / px.length, encMs, writeAMs, writeBMs });
  }
});
await new Promise((ok) => child.on('exit', ok));
server.close();
for (const s of segments.values()) fs.closeSync(s.fd);

// read back every frame both ways, cold for the files of this run aside from the OS cache
for (const r of rows) {
  const n = r.n as number;
  let t = process.hrtime.bigint();
  const a = fs.readFileSync(path.join(tmp, 'A', `${n}.wcf`));
  r.readAMs = ms(t);
  t = process.hrtime.bigint();
  decode(a);
  r.decMs = ms(t);
}
const open = new Map<number, number>();
for (const r of rows) {
  const n = r.n as number;
  const e = index.get(n)!;
  const t = process.hrtime.bigint();
  let fd = open.get(e.seg);
  if (fd === undefined) open.set(e.seg, (fd = fs.openSync(path.join(tmp, 'B', `${e.seg}.seg`), 'r')));
  const b = Buffer.alloc(e.len);
  fs.readSync(fd, b, 0, e.len, e.at);
  r.readBMs = ms(t);
}
for (const fd of open.values()) fs.closeSync(fd);

const stat = (k: string) => {
  const v = rows.map((r) => r[k] as number).sort((x, y) => x - y);
  const q = (p: number) => +(v[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0).toFixed(2);
  return { p50: q(0.5), p95: q(0.95), max: q(1) };
};
const result = {
  machine: `${os.cpus()[0]?.model} · ${os.release()}`,
  composition,
  size: `${W}×${H} → ${Math.round(W * scale)} wide`,
  frames: rows.length,
  markerOk: rows.filter((r) => r.ok).length,
  capture: { paintMs: stat('paintMs'), snapshotMs: stat('snapshotMs'), readbackMs: stat('readbackMs') },
  codec: { bytes: stat('bytes'), ratio: stat('ratio'), encMs: stat('encMs'), decMs: stat('decMs') },
  storeA_filePerFrame: { writeMs: stat('writeAMs'), readMs: stat('readAMs'), files: rows.length },
  storeB_filePerSecond: { writeMs: stat('writeBMs'), readMs: stat('readBMs'), files: segments.size },
  swift: summary,
};
console.log(JSON.stringify(result, null, 2));
fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
fs.writeFileSync(path.join(dir, 'out', `webview-bake-${Date.now()}.json`), JSON.stringify({ result, rows }, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
