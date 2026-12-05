// A library cover is kept as a file manager keeps a thumbnail (ops/registry/cover-still.ts): opening the project again
// draws nothing, and an edit draws again only the cover of what it touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { coverStill } from '../ops/registry/cover-still.ts';
import { tmpProject } from './helpers.ts';

test('a cover is drawn once, kept across openings, and drawn again once its frame changes', async () => {
  const dir = tmpProject('sample');
  let drawn = 0;
  const cover = async (composition: string) => {
    const ctx = createContext(dir);
    const draw = async (out: string) => {
      drawn++;
      fs.mkdirSync(out, { recursive: true });
      const file = path.join(out, 'f.png');
      fs.writeFileSync(file, 'png');
      return [{ frame: 30, t: 1, file }];
    };
    return (await coverStill(ctx.project, ctx.outDir, { composition }, [30], 'light', draw))[0]!.file;
  };
  const a = await cover('promo');
  assert.equal(await cover('promo'), a);
  assert.equal(drawn, 1);
  assert.ok(fs.existsSync(a));
  // another composition, and the same one in an edited state, each draw once
  await cover('el-outro');
  assert.equal(drawn, 2);
  const f = path.join(dir, 'compositions/promo.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.background = '#123456';
  fs.writeFileSync(f, JSON.stringify(doc));
  assert.notEqual(await cover('promo'), a);
  assert.equal(drawn, 3);
});
