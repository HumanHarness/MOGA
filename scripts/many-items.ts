// A project with thousands of pictures and a Hub with thousands of packages, for the Studio's long lists
// (studio/test/long-lists.test.tsx): a copy of the Tobs example with N small pictures in media/ (p0001.png …), served
// by `moga serve`, whose Hub is a stand-in here that lists N component packages a page at a time, each with a cover and
// a 640-wide thumbnail (`thumbs`), and N items. Ctrl-C stops both and deletes the copy.
//   node scripts/many-items.ts [--n 2000] [--port 8836] [--hub-port 8837]
//   then: cd studio && MOGA_SERVER=http://127.0.0.1:8836 nsh test --target web test/long-lists.test.tsx
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (name: string, d: number) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? Number(process.argv[at + 1]) : d;
};
const N = arg('--n', 2000);
const PORT = arg('--port', 8836);
const HUB_PORT = arg('--hub-port', 8837);

/** Whether nothing listens on the port yet: a server someone else started is never taken over. */
const free = (port: number) =>
  new Promise<boolean>((ok) => {
    const s = net.createServer();
    s.once('error', () => ok(false));
    s.listen(port, '127.0.0.1', () => s.close(() => ok(true)));
  });
for (const p of [PORT, HUB_PORT])
  if (!(await free(p))) {
    console.error(`port ${p} is taken: pick another with --port / --hub-port`);
    process.exit(1);
  }

const crc = (buf: Buffer) => {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
/** A 16:9 picture in one colour, a band across it in another: each of the N its own. */
function png(i: number, w = 160, h = 90): Buffer {
  const hue = (i * 137.508) % 360;
  const rgb = (l: number) => {
    const a = (0.5 * Math.min(l, 1 - l)) as number;
    const f = (n: number) => {
      const k = (n + hue / 30) % 12;
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
  };
  const [bg, band] = [rgb(0.55), rgb(0.85)];
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    const c = y > h * 0.4 && y < h * 0.6 ? band : bg;
    for (let x = 0; x < w; x++) row.set(c, 1 + x * 3);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const pad = (i: number) => String(i).padStart(4, '0');

// the project: the Tobs example and N pictures
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-many-'));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-many-home-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}golden`) });
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
for (let i = 1; i <= N; i++) fs.writeFileSync(path.join(dir, 'media', `p${pad(i)}.png`), png(i));

// the stand-in Hub: N component packages and N items, a page at a time
const hub = `http://127.0.0.1:${HUB_PORT}`;
const card = (i: number) => ({
  name: `@many/card-${pad(i)}`,
  tag: `card-${pad(i)}`,
  title: `Card ${pad(i)}`,
  description: `Package number ${i} of ${N}`,
  version: '1.0.0',
  kind: 'component',
  contents: { component: 1 },
  imports: N - i,
  favorites: 0,
  publisher: { name: 'Many' },
  previews: { light: `${hub}/v1/previews/${i}/light.png`, dark: `${hub}/v1/previews/${i}/dark.png` },
  thumbs: { light: `${hub}/v1/thumbs/${i}/light.png`, dark: `${hub}/v1/thumbs/${i}/dark.png` },
});
const item = (i: number) => {
  const c = card(i);
  return { kind: 'component', name: c.tag, title: c.title, description: c.description, whole: true, previews: c.previews, thumbs: c.thumbs, package: c };
};
const page = <T>(u: URL, make: (i: number) => T) => {
  const limit = Number(u.searchParams.get('limit') ?? 30);
  const offset = Number(u.searchParams.get('offset') ?? 0);
  const out: T[] = [];
  for (let i = offset + 1; i <= Math.min(N, offset + limit); i++) out.push(make(i));
  return out;
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url ?? '/', hub);
  const json = (v: unknown) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)));
  const picture = u.pathname.match(/^\/v1\/(previews|thumbs)\/(\d+)\//);
  if (picture) {
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600' });
    return res.end(png(Number(picture[2]), picture[1] === 'thumbs' ? 160 : 640, picture[1] === 'thumbs' ? 90 : 360));
  }
  if (u.pathname === '/v1/packages') return json({ packages: page(u, card) });
  if (u.pathname === '/v1/items') return json({ items: page(u, item) });
  if (u.pathname === '/v1/tags/hot') return json({ tags: [] });
  json({});
});
server.listen(HUB_PORT, '127.0.0.1');

const moga = spawn(process.execPath, [path.join(REPO, 'scripts/studio-bench.ts'), '--project', dir, '--port', String(PORT)], {
  env: { ...process.env, MOGA_HUB_URL: hub, MOGA_HOME: home, MOGA_FILE_MANAGER: 'off' },
  stdio: 'inherit',
});
console.log(`${N} pictures in ${dir}\nmoga serve on http://127.0.0.1:${PORT}, its Hub (${N} packages) on ${hub}`);

let done = false;
const stop = () => {
  if (done) return;
  done = true;
  moga.kill();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
moga.on('exit', stop);
