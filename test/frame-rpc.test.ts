// still, reference_frame, preview_component, cut_still and lookup over HTTP and the Studio's Hono client, the calls the
// Studio's covers, chat cards, feedback toolbar and basis list make: each reads the project of the request URL, answers
// what it drew or opened, and keeps its refusals' words. Drawing itself is the render tests' (test/render*.test.ts):
// these cut a still written here and refuse before any page is opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

test('covers, cards and refs through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const there = tmpProject();
  fs.copyFileSync(path.join(there, 'compositions', 'teaser.json'), path.join(there, 'compositions', 'only-there.json'));
  const other = createContext(there);
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  try {
    // a still the other project drew is cut into cards beside it; the same file is no still in this one
    const still = path.join(other.outDir, 'stills', 'f.png');
    fs.mkdirSync(path.dirname(still), { recursive: true });
    const png = new PNG({ width: 64, height: 36 });
    png.data.fill(255);
    fs.writeFileSync(still, PNG.sync.write(png));
    const cut = await (
      await requestOperation(scoped, 'cut_still', { file: 'out/stills/f.png', cuts: [{ x: 8, y: 4, w: 16, h: 9, width: 32, height: 18 }] })
    ).json();
    assert.ok(cut.ok);
    const [card] = cut.result;
    assert.match(card!.file, /^out\/stills\/.+\.png$/);
    const drawn = PNG.sync.read(fs.readFileSync(path.join(other.project.dir, card!.file)));
    assert.deepEqual([drawn.width, drawn.height], [32, 18]);
    assert.ok(!fs.existsSync(path.join(ctx.project.dir, card!.file)));
    const missing = await (
      await requestOperation(base, 'cut_still', { file: 'out/stills/f.png', cuts: [{ x: 0, y: 0, w: 1, h: 1, width: 1, height: 1 }] })
    ).json();
    assert.deepEqual(missing.ok ? null : missing.error, 'out/stills/f.png: no such still');
    const outside = await (
      await requestOperation(scoped, 'cut_still', { file: 'compositions/teaser.json', cuts: [{ x: 0, y: 0, w: 1, h: 1, width: 1, height: 1 }] })
    ).json();
    assert.deepEqual(outside.ok ? null : outside.error, 'compositions/teaser.json: not a still under out/ (a .png still wrote)');
    const huge = await (await plain(scoped, 'cut_still', { file: 'out/stills/f.png', cuts: [{ x: 0, y: 0, w: 1, h: 1, width: 2048, height: 1 }] })).json();
    assert.deepEqual([huge.ok, huge.error], [false, 'invalid input for cut_still: cuts.0.width must be <= 1024']);

    // a ref opens in the project the URL names, one or several; a ref that names nothing is refused by name
    const opened = await (await requestOperation(scoped, 'lookup', { ref: 'composition:only-there' })).json();
    assert.ok(opened.ok && !Array.isArray(opened.result));
    assert.deepEqual([opened.result.ref, opened.result.kind, opened.result.id], ['composition:only-there', 'composition', 'only-there']);
    const both = await (await requestOperation(scoped, 'lookup', { ref: ['composition:only-there', 'composition:teaser'] })).json();
    assert.ok(both.ok && Array.isArray(both.result));
    assert.deepEqual(
      both.result.map((r) => r.id),
      ['only-there', 'teaser'],
    );
    const here = await (await requestOperation(base, 'lookup', { ref: 'composition:only-there' })).json();
    assert.deepEqual(here.ok ? null : here.error, 'composition "only-there" not found. The compositions: teaser, teaser-slash');
    const nope = await (await requestOperation(base, 'lookup', { ref: 'nope:x' })).json();
    assert.match(nope.ok ? '' : nope.error, /^"nope:x" is not a ref: <kind>:<id>, kind one of rule, taste, /);
    const none = await (await plain(base, 'lookup', { ref: [] })).json();
    assert.deepEqual([none.ok, none.error], [false, 'invalid input for lookup: ref must be string, or must NOT have fewer than 1 items']);

    // still, reference_frame and preview_component refuse what they cannot draw before opening a page
    const fr = await (await requestOperation(scoped, 'still', { composition: 'only-there', t: [1], lang: 'fr' })).json();
    assert.deepEqual(fr.ok ? null : fr.error, 'no translations for "fr" (add locales/fr.json; languages: zh, en)');
    const nothing = await (await requestOperation(base, 'still', { composition: 'only-there', t: [1] })).json();
    assert.deepEqual(nothing.ok ? null : nothing.error, 'composition "only-there" not found. The compositions: teaser, teaser-slash');
    const noTimes = await (await plain(base, 'still', { composition: 'teaser', t: [] })).json();
    assert.deepEqual([noTimes.ok, noTimes.error], [false, 'invalid input for still: t must NOT have fewer than 1 items']);
    const noRef = await (await requestOperation(scoped, 'reference_frame', {})).json();
    assert.deepEqual(noRef.ok ? null : noRef.error, 'give reference (and t) or example');
    const crop = await (await plain(scoped, 'reference_frame', { reference: 'references/a.mp4', crop: 'yes' })).json();
    assert.deepEqual([crop.ok, crop.error], [false, 'invalid input for reference_frame: crop must be boolean (crop came as the text "yes": send a boolean)']);
    const noTag = await (await requestOperation(scoped, 'preview_component', { tag: 'no-such-thing' })).json();
    assert.deepEqual(noTag.ok ? null : noTag.error, 'unknown component "no-such-thing" (search kind component)');
    const many = await (await plain(scoped, 'preview_component', { tag: 'x', frames: 13 })).json();
    assert.deepEqual([many.ok, many.error], [false, 'invalid input for preview_component: frames must be <= 12']);
  } finally {
    srv.close();
  }
});
