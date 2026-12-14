// Chromium (CEF) for <Html> pages, downloaded on first use by the desktop app (ops/cef.ts, issue #1338): the pinned
// version is the one the engine builds against; a download is used only when its SHA-1 is the pinned one; one on disk
// is found again; a moga-gpu built with CEF is started with its folder on the library path; and getting it goes
// through its states to one that ends it (ready, failed, cancelled), leaving no half-made folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { CEF_BUILDS, CEF_VERSION, cancelCef, cefArchive, cefDir, cefEnv, cefEvents, cefFound, cefState, ensureCef, type CefState } from '../ops/cef.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

test("the CEF downloaded is the version of the engine's cef-dll-sys", () => {
  const lock = fs.readFileSync(path.join(ROOT, 'engine', 'Cargo.lock'), 'utf8');
  const m = /name = "cef-dll-sys"\nversion = "[^"+]+\+([^"]+)"/.exec(lock);
  assert.ok(m, 'cef-dll-sys in engine/Cargo.lock');
  assert.ok(CEF_VERSION.startsWith(`${m[1]}+`), `${CEF_VERSION} is CEF ${m[1]}`);
  for (const p of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64', 'win32-arm64']) {
    assert.match(CEF_BUILDS[p]!.sha1, /^[0-9a-f]{40}$/, p);
  }
  const a = cefArchive('linux', 'x64')!;
  assert.equal(a.url, `https://cef-builds.spotifycdn.com/cef_binary_158.0.7%2Bg8900448%2Bchromium-158.0.8127.108_linux64_minimal.tar.bz2`);
  assert.equal(cefArchive('freebsd', 'x64'), undefined);
});

test('a moga-gpu built with CEF finds it through MOGA_CEF_PATH and the library path', () => {
  const linux = cefEnv('/c', 'linux');
  assert.equal(linux.MOGA_CEF_PATH, '/c');
  assert.equal(linux.LD_LIBRARY_PATH!.split(':')[0], '/c');
  const win = cefEnv('C:\\c', 'win32');
  assert.equal(win.PATH!.split(';')[0], 'C:\\c');
  const mac = cefEnv('/c', 'darwin');
  assert.deepEqual(Object.keys(mac), ['MOGA_CEF_PATH']);
});

test('a download whose SHA-1 is not the pinned one is never used, and one on disk is found again', async (t) => {
  const keep = { home: process.env.MOGA_HOME, mirror: process.env.MOGA_CEF_MIRROR, a: process.env.MOGA_CEF_PATH, b: process.env.CEF_PATH };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cef-'));
  const server = http.createServer((_, res) => res.end('not CEF')).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => {
    server.close();
    for (const [k, v] of [
      ['MOGA_HOME', keep.home],
      ['MOGA_CEF_MIRROR', keep.mirror],
      ['MOGA_CEF_PATH', keep.a],
      ['CEF_PATH', keep.b],
    ] as const)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    fs.rmSync(home, { recursive: true, force: true });
  });
  process.env.MOGA_HOME = home;
  process.env.MOGA_CEF_MIRROR = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  delete process.env.MOGA_CEF_PATH;
  delete process.env.CEF_PATH;

  assert.equal(cefFound(), undefined);
  if (!cefArchive()) return; // no CEF build for this machine
  // the test server's file is not the pinned build: refused, and the try ends failed
  await assert.rejects(ensureCef(), /CEF download: the server has 7 bytes/);
  assert.equal(cefState().state, 'failed');
  assert.equal(cefFound(), undefined);
  assert.ok(!fs.existsSync(`${cefDir()}.part`), 'nothing half downloaded is left');

  // a folder unpacked before (its .complete written last) is used as it is
  fs.mkdirSync(cefDir(), { recursive: true });
  fs.writeFileSync(path.join(cefDir(), '.complete'), CEF_VERSION);
  assert.equal(await ensureCef(), cefDir());
  process.env.MOGA_CEF_PATH = '/elsewhere';
  assert.equal(cefFound(), '/elsewhere');
});

/** A home and a server for one test: MOGA_HOME, MOGA_CEF_MIRROR and the CEF variables set, all put back after. */
async function scene(t: { after: (f: () => void) => void }, serve: http.RequestListener) {
  const keep = Object.fromEntries(['MOGA_HOME', 'MOGA_CEF_MIRROR', 'MOGA_CEF_PATH', 'CEF_PATH'].map((k) => [k, process.env[k]]));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cef-'));
  const server = http.createServer(serve).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    for (const [k, v] of Object.entries(keep))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    fs.rmSync(home, { recursive: true, force: true });
  });
  process.env.MOGA_HOME = home;
  process.env.MOGA_CEF_MIRROR = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  delete process.env.MOGA_CEF_PATH;
  delete process.env.CEF_PATH;
  return home;
}

test('getting CEF goes downloading, unpacking, ready, and the folder holds the library and its resources', async (t) => {
  const platform = `${process.platform}-${process.arch}`;
  if (!CEF_BUILDS[platform] || process.platform === 'win32') return; // the fake build below is a Linux or macOS one
  // a CEF build in small: cef_binary_*/Release/<lib> and Resources/icudtl.dat, as tar.bz2
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cef-src-'));
  const top = path.join(src, 'cef_binary_test');
  const lib = process.platform === 'darwin' ? path.join('Chromium Embedded Framework.framework', 'Chromium Embedded Framework') : 'libcef.so';
  fs.mkdirSync(path.dirname(path.join(top, 'Release', lib)), { recursive: true });
  fs.writeFileSync(path.join(top, 'Release', lib), 'lib');
  fs.mkdirSync(path.join(top, 'Resources'));
  fs.writeFileSync(path.join(top, 'Resources', 'icudtl.dat'), 'icu');
  const tarball = path.join(src, 'cef.tar.bz2');
  execFileSync('tar', ['-cjf', tarball, '-C', src, 'cef_binary_test']);
  const bytes = fs.readFileSync(tarball);
  const real = CEF_BUILDS[platform]!;
  CEF_BUILDS[platform] = { ...real, size: bytes.length, sha1: createHash('sha1').update(bytes).digest('hex') };
  t.after(() => {
    CEF_BUILDS[platform] = real;
    fs.rmSync(src, { recursive: true, force: true });
  });
  await scene(t, (_, res) => res.end(bytes));
  const seen: CefState['state'][] = [];
  const hear = (s: CefState) => seen.at(-1) !== s.state && seen.push(s.state);
  cefEvents.on('cef', hear);
  t.after(() => cefEvents.off('cef', hear));

  const dir = await ensureCef();
  assert.equal(dir, cefDir());
  assert.deepEqual(seen, ['downloading', 'unpacking', 'ready']);
  assert.equal(fs.readFileSync(path.join(dir, lib), 'utf8'), 'lib');
  assert.equal(fs.readFileSync(path.join(dir, 'icudtl.dat'), 'utf8'), 'icu');
  assert.ok(!fs.existsSync(`${dir}.part`), 'the work folder is gone');
  assert.deepEqual(cefState(), { state: 'ready', dir });
});

test('getting CEF can be cancelled, and leaves no half-made folder', async (t) => {
  if (!cefArchive()) return;
  // a server that starts the file and then sends nothing more
  await scene(t, (_, res) => {
    res.writeHead(200, { 'content-length': String(cefArchive()!.size) });
    res.write('x');
  });
  const getting = ensureCef();
  assert.equal(ensureCef(), getting, 'asked twice, one try');
  while (cefState().state !== 'downloading') await new Promise((r) => setTimeout(r, 10));
  cancelCef();
  await assert.rejects(getting);
  assert.equal(cefState().state, 'cancelled');
  assert.ok(!fs.existsSync(`${cefDir()}.part`), 'the work folder is gone');
  assert.equal(cefFound(), undefined);
});
