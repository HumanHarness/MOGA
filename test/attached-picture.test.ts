// A picture added to a message or a note is kept as a smaller WebP (#1787): at random sizes, alphas, colours and kinds, a
// drawing keeps every pixel, a photo keeps its look, its colour profile goes along, and what WebP cannot hold (or is
// small already) comes in exactly as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import UTIF from 'utif2';
import { compactPicture } from '../ops/attached-picture.ts';
import { setMemoryCap } from '../ops/memory.ts';
import { holdMemory, poolState } from '../ops/memory-lease.ts';
import { decodeWebp } from '../ops/webp.ts';
import { rng, type Rng } from '../scripts/ui-perf/model.ts';
import { tmpProject } from './helpers.ts';

type Pic = { width: number; height: number; data: Uint8Array };
/** Boxes of flat colour, as a screen is; `noisy`: light over it with a sensor's noise, as a photo is. */
function picture(r: Rng, noisy: boolean, clear: boolean, w = r.int(1, 700), h = r.int(1, 700)): Pic {
  const data = new Uint8Array(w * h * 4).fill(255);
  for (let n = 0; n < 8; n++) {
    const [x, y, bw, bh] = [r.int(0, w), r.int(0, h), r.int(1, w), r.int(1, h)];
    const c = [r.int(0, 255), r.int(0, 255), r.int(0, 255), clear ? r.int(0, 255) : 255];
    for (let j = y; j < Math.min(h, y + bh); j++) for (let i = x; i < Math.min(w, x + bw); i++) data.set(c, (j * w + i) * 4);
  }
  if (noisy)
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] = 110 + 60 * Math.sin((i % w) / 90 + c) * Math.cos(i / w / 70) + r.int(-9, 9);
  return { width: w, height: h, data };
}
const asPng = (p: Pic) => PNG.sync.write(Object.assign(new PNG({ width: p.width, height: p.height }), { data: Buffer.from(p.data) }));
/** A chunk put right after the PNG's header. */
function withChunk(png: Buffer, kind: string, body: Uint8Array) {
  const c = Buffer.alloc(12 + body.length);
  c.writeUInt32BE(body.length);
  c.write(kind, 4, 'latin1');
  c.set(body, 8);
  c.writeUInt32BE(crc32(c.subarray(4, 8 + body.length)), 8 + body.length);
  return Buffer.concat([png.subarray(0, 33), c, png.subarray(33)]);
}
function asBmp(p: Pic, bits: 24 | 32, topDown: boolean) {
  const row = Math.ceil((p.width * bits) / 32) * 4;
  const b = Buffer.alloc(54 + row * p.height);
  b.write('BM');
  b.writeUInt32LE(b.length, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(p.width, 18);
  b.writeInt32LE(topDown ? -p.height : p.height, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(bits, 28);
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const [r, g, bl] = p.data.subarray((y * p.width + x) * 4);
      b.set([bl!, g!, r!], 54 + (topDown ? y : p.height - 1 - y) * row + (x * bits) / 8);
    }
  return b;
}
/** The profile a WebP file carries. */
function iccOf(b: Uint8Array) {
  const v = Buffer.from(b);
  for (let at = 12; at + 8 <= v.length; at += 8 + v.readUInt32LE(at + 4) + (v.readUInt32LE(at + 4) & 1))
    if (v.toString('latin1', at, at + 4) === 'ICCP') return v.subarray(at + 8, at + 8 + v.readUInt32LE(at + 4));
  return null;
}

test('seeded: a drawing keeps every pixel, a photo its look, and the profile goes along', async () => {
  let lossy = 0;
  for (let seed = 1; seed <= 48; seed++) {
    const r = rng(seed);
    const noisy = seed % 4 === 0;
    const kind = r.pick(['png', 'png', 'bmp', 'tiff'] as const);
    const p = picture(r, noisy, kind === 'png' && !noisy, noisy ? r.int(300, 900) : undefined, noisy ? r.int(300, 900) : undefined);
    const icc = kind === 'png' && r.next() < 0.5 ? Uint8Array.from({ length: r.int(1, 999) }, () => r.int(0, 255)) : null;
    const file =
      kind === 'bmp'
        ? asBmp(p, r.pick([24, 32]), r.next() < 0.5)
        : kind === 'tiff'
          ? Buffer.from(UTIF.encodeImage(p.data, p.width, p.height))
          : icc
            ? withChunk(asPng(p), 'iCCP', Buffer.concat([Buffer.from('p\0\0'), deflateSync(icc)]))
            : asPng(p);
    const why = `seed ${seed} ${kind} ${p.width}x${p.height}${noisy ? ' photo' : ''}`;
    const got = await compactPicture(`a b.${kind}`, file);
    // a picture of a few pixels can be no smaller: it stays as it came
    if (!got) {
      assert.ok(file.length < 2000, why);
      continue;
    }
    assert.equal(got.name, 'a b.webp', why);
    assert.ok(got.bytes.length < file.length, why);
    assert.deepEqual(icc && iccOf(got.bytes), icc && Buffer.from(icc), why);
    const back = await decodeWebp(got.bytes);
    assert.deepEqual([back.width, back.height], [p.width, p.height], why);
    let off = 0;
    for (let i = 0; i < p.data.length; i++) off += Math.abs(p.data[i]! - back.data[i]!);
    if (noisy) {
      if (off) lossy++;
      assert.ok(off / p.data.length < 6, `${why}: ${off / p.data.length} a channel`);
    } else assert.equal(off, 0, why);
  }
  assert.ok(lossy > 6, `${lossy} photos were encoded as photos`);
});

test('what WebP cannot hold, is small already or is damaged stays as it came', async () => {
  const png = asPng(picture(rng(7), false, true, 200, 200));
  const deep = Buffer.from(png);
  deep[24] = 16;
  for (const [name, b] of [
    ['a.jpg', png],
    ['a.webp', png],
    ['a.gif', png],
    ['a.svg', png],
    ['a.avif', png],
    ['deep.png', deep],
    ['moving.png', withChunk(png, 'acTL', new Uint8Array(8))],
    ['hdr.png', withChunk(png, 'cICP', new Uint8Array(4))],
    ['cut.png', png.subarray(0, png.length / 2)],
    ['cut.bmp', asBmp(picture(rng(8), false, false, 90, 90), 24, false).subarray(0, 900)],
    ['words.png', Buffer.from('not a picture')],
    ['empty.tiff', Buffer.alloc(0)],
  ] as const)
    assert.equal(await compactPicture(name, b), null, name);
});

test('a picture takes its memory from the pool and gives it back, and stays as it came when there is none', async () => {
  setMemoryCap(4);
  try {
    const png = asPng(picture(rng(9), false, false, 2400, 1600));
    const making = compactPicture('a.png', png);
    let most = 0;
    const look = setInterval(() => (most = Math.max(most, poolState().held)), 1);
    assert.ok(await making);
    clearInterval(look);
    assert.ok(most > 0, 'held while it is made');
    assert.equal(poolState().held, 0);
    const all = holdMemory(poolState().pool);
    assert.ok(all);
    assert.equal(await compactPicture('a.png', png), null);
    all();
    assert.ok(await compactPicture('a.png', png));
    // more pixels than one may have: told by its header, before anything is decoded
    const vast = Buffer.from(png);
    vast.writeUInt32BE(12000, 16);
    vast.writeUInt32BE(12000, 20);
    assert.equal(await compactPicture('vast.png', vast), null);
  } finally {
    setMemoryCap(0);
  }
});

test('import_file makes only an attached picture small, once, and keeps two of one name apart', async () => {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const dir = tmpProject();
  const ctx = createContext(dir);
  const bring = async (name: string, b: Buffer, attached: boolean, how: 'data' | 'path') => {
    const from = path.join(fs.mkdtempSync(path.join(dir, '..', 'moga-from-')), name);
    if (how === 'path') fs.writeFileSync(from, b);
    return (await registry.run('import_file', { ...(how === 'path' ? { path: from } : { name, data: b.toString('base64') }), attached }, ctx)) as {
      kind: string;
      path: string;
      id: string;
    };
  };
  const png = asPng(picture(rng(3), false, false, 640, 400));
  const kept = await bring('shot.png', png, false, 'data');
  assert.equal(kept.path, 'media/shot.png');
  assert.equal(
    createHash('sha1')
      .update(fs.readFileSync(path.join(dir, kept.path)))
      .digest('hex'),
    createHash('sha1').update(png).digest('hex'),
  );
  const small = await bring('shot.png', png, true, 'data');
  assert.equal(small.kind, 'image');
  assert.equal(path.extname(small.path), '.webp');
  assert.ok(fs.statSync(path.join(dir, small.path)).size < png.length);
  assert.equal((await bring('shot.png', png, true, 'path')).id, small.id, 'the same picture again is the one already there');
  const other = await bring('shot.bmp', asBmp(picture(rng(4), false, false, 300, 200), 24, false), true, 'path');
  assert.equal(other.kind, 'image');
  assert.notEqual(other.path, small.path);
});
