// PR evidence: the uploader's keys and checks, and the CI check that a Studio change shows light and dark Before/After
// pictures. Fast: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { evidenceObject, npxCall, publishEvidence, sha256 } from '../scripts/pr-evidence.ts';
import { decodeWebp } from '../ops/webp.ts';
import { field, problems, uiPaths } from '../scripts/check-pr-visual-evidence.ts';

const SHA = 'a'.repeat(40);
const png = (b: string) => `https://media.botharness.ai/pr/${SHA.slice(0, 12)}/${b.repeat(64)}.png`;

test('evidence is keyed by source commit and content, and refused without a review', () => {
  const bytes = new TextEncoder().encode('picture');
  const r = evidenceObject({ filename: 'after-light.png', bytes, sourceSha: SHA, reviewed: true });
  assert.equal(r.key, `pr/aaaaaaaaaaaa/${sha256(bytes)}.png`);
  assert.equal(r.contentType, 'image/png');
  assert.ok(r.url.length <= 150);
  assert.throws(() => evidenceObject({ filename: 'a.png', bytes, sourceSha: SHA }), /--reviewed/);
  assert.throws(() => evidenceObject({ filename: 'a.png', bytes, sourceSha: 'abc', reviewed: true }), /source-sha/);
  assert.throws(() => evidenceObject({ filename: 'a.svg', bytes, sourceSha: SHA, reviewed: true }), /Unsupported/);
});

/** A screenshot-like PNG: flat panels, a line of "text", a 1 px stroke. */
function screenshot(): Buffer {
  const p = new PNG({ width: 64, height: 40 });
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      const ink = (y === 20 && x > 4 && x < 60) || (y > 8 && y < 14 && x % 3 === 0 && x < 40);
      p.data.set(ink ? [20, 30, 70, 255] : x < 16 ? [230, 233, 245, 255] : [255, 255, 255, 255], i);
    }
  return PNG.sync.write(p);
}

test('a PNG goes up as lossless WebP: smaller, and the same pixels', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ev-')), 'after-light.png');
  const png = screenshot();
  fs.writeFileSync(file, png);
  let sent: Uint8Array | undefined;
  const r = await publishEvidence(
    { filename: file, sourceSha: SHA, reviewed: true, removeLocal: true },
    { upload: async (_, bytes) => void (sent = bytes), verify: async () => {} },
  );
  assert.equal(r.contentType, 'image/webp');
  assert.match(r.key, /^pr\/aaaaaaaaaaaa\/[a-f0-9]{64}\.webp$/);
  assert.equal(r.sha256, sha256(sent!));
  assert.ok(sent!.length < png.length, `${sent!.length} < ${png.length}`);
  const back = await decodeWebp(sent!);
  assert.deepEqual(Buffer.from(back.data), PNG.sync.read(png).data);
  // the receipt sits beside the PNG it was made from, which --remove-local removes
  assert.equal(JSON.parse(fs.readFileSync(`${file}.r2.json`, 'utf8')).key, r.key);
  assert.equal(fs.existsSync(file), false);
});

test('other pictures and recordings go up as they are', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ev-')), 'shot.jpg');
  fs.writeFileSync(file, 'picture');
  const r = await publishEvidence({ filename: file, sourceSha: SHA, reviewed: true }, { upload: async () => {}, verify: async () => {} });
  assert.equal(r.contentType, 'image/jpeg');
  assert.equal(r.sha256, sha256(new TextEncoder().encode('picture')));
});

test('publishing writes a receipt only after the readback, and removes the local copy when asked', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ev-')), 'shot.png');
  fs.writeFileSync(file, screenshot());
  let verified = false;
  const r = await publishEvidence(
    { filename: file, sourceSha: SHA, reviewed: true, removeLocal: true },
    { upload: async () => {}, verify: async () => void (verified = true) },
  );
  assert.ok(verified);
  assert.equal(r.localRemoved, true);
  assert.equal(fs.existsSync(file), false);
  assert.equal(JSON.parse(fs.readFileSync(`${file}.r2.json`, 'utf8')).sha256, r.sha256);
});

test('only Studio source outside tests needs pictures', () => {
  assert.deepEqual(uiPaths(['studio/features/update.tsx', 'studio/test/update.test.tsx', 'ops/render.ts', 'studio/theme.json']), [
    'studio/features/update.tsx',
    'studio/theme.json',
  ]);
});

test('a Studio PR needs light and dark Before/After pictures and a design review', () => {
  const paths = ['studio/features/settings.tsx'];
  assert.equal(problems({ paths, body: '' }).length, 2);
  assert.deepEqual(problems({ paths, labels: ['no-visual-change'] }), []);
  assert.deepEqual(problems({ paths: ['ops/render.ts'] }), []);
  const body = [
    '## Special things to note',
    '- Design review: 设置里多了一行版本；浅色和深色、中文都看过。',
    '## Change outline',
    '| | Light | Dark |',
    '| --- | --- | --- |',
    `| Before | <img alt="before" src="${png('1')}"> | <img alt="before" src="${png('2')}"> |`,
    `| After | <img alt="after" src="${png('3')}"> | <img alt="after" src="${png('4')}"> |`,
  ].join('\n');
  assert.deepEqual(problems({ paths, body }), []);
  assert.match(problems({ paths, body: body.replace('| | Light | Dark |', '| | Light | Light |') }).join(), /dark-theme/);
  assert.equal(field(body, 'Design review'), '设置里多了一行版本；浅色和深色、中文都看过。');
});

test('wrangler runs without a shell, so cmd.exe cannot split the cache-control value', () => {
  const args = ['--yes', 'wrangler@4.95.0', '--cache-control', 'public, max-age=31536000, immutable'];
  const win = npxCall(args, { platform: 'win32', execPath: 'C:\\Program Files\\nodejs\\node.exe', exists: (f) => f.endsWith('npx-cli.js') });
  assert.equal(win.shell, false);
  assert.equal(win.command, 'C:\\Program Files\\nodejs\\node.exe');
  assert.deepEqual(win.args, ['C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js', ...args]);
  const mac = npxCall(args, { platform: 'darwin', execPath: '/opt/node/bin/node', exists: (f) => f === '/opt/node/lib/node_modules/npm/bin/npx-cli.js' });
  assert.deepEqual(mac, { command: '/opt/node/bin/node', args: ['/opt/node/lib/node_modules/npm/bin/npx-cli.js', ...args], shell: false });
  // no npm beside node: through cmd.exe, the value quoted as one argument
  const bare = npxCall(args, { platform: 'win32', execPath: 'D:\\node\\node.exe', exists: () => false });
  assert.equal(bare.shell, true);
  assert.equal(bare.command, 'npx --yes wrangler@4.95.0 --cache-control "public, max-age=31536000, immutable"');
});
