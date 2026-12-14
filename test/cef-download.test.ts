// Chromium (CEF) for <Html> pages, downloaded on first use by the desktop app (ops/cef.ts, issue #1338): the pinned
// version is the one the engine builds against; a download is used only when its SHA-1 is the pinned one; one on disk
// is found again; and a moga-gpu built with CEF is started with its folder on the library path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { CEF_BUILDS, CEF_VERSION, cefArchive, cefDir, cefEnv, cefEvents, cefFound, ensureCef, type CefEvent } from '../ops/cef.ts';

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
  // the Studio hears how far it got, then why it failed (server/http.ts's event stream)
  const heard: CefEvent[] = [];
  const hear = (e: CefEvent) => heard.push(e);
  cefEvents.on('cef', hear);
  await assert.rejects(ensureCef(), /SHA-1 [0-9a-f]{40}, not/);
  cefEvents.off('cef', hear);
  assert.ok('error' in heard.at(-1)!, JSON.stringify(heard));
  assert.equal(cefFound(), undefined);
  assert.ok(!fs.existsSync(`${cefDir()}.part`), 'nothing half downloaded is left');

  // a folder unpacked before (its .complete written last) is used as it is
  fs.mkdirSync(cefDir(), { recursive: true });
  fs.writeFileSync(path.join(cefDir(), '.complete'), CEF_VERSION);
  assert.equal(await ensureCef(), cefDir());
  process.env.MOGA_CEF_PATH = '/elsewhere';
  assert.equal(cefFound(), '/elsewhere');
});
