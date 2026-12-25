// Descriptions (DP1.10): an agent says once what a picture, clip, component, preset or composition shows; search and
// lookup find it by those words, look returns it, and a change to what it describes makes it stale.
// It reads pictures and clips (ffmpeg, ffprobe), so it runs with the render tests, before a push.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recent } from '../core/log.ts';
import { head } from '../ops/history.ts';
import { createHandler, listen } from '../server/http.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tsxElements, tsxWhere } from '../ops/tsx-where.ts';
import { jsonProject, tmpProject } from './helpers.ts';

const dir = tmpProject('sample');
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('a described picture is found by its words and read back by lookup and look', async () => {
  const before = await run('search', { q: 'latte', kind: 'media' });
  assert.equal(before.length, 0);
  await run('describe', { ref: 'media:media/coffee.webp', text: 'A latte on a wooden table, warm light', tags: ['still life'] });
  const hits = await run('search', { q: 'latte wooden', kind: 'media' });
  assert.deepEqual(
    hits.map((h: any) => h.ref),
    ['media:media/coffee.webp'],
  );
  assert.match(hits[0].detail, /latte on a wooden table/);
  assert.equal((await run('search', { q: 'still life' })).length, 1, 'tags are words too');
  const open = await run('lookup', { ref: 'media:media/coffee.webp' });
  assert.equal(open.described.text, 'A latte on a wooden table, warm light');
  const seen = await run('look', { media: 'media/coffee.webp' });
  assert.equal(seen.described.text, 'A latte on a wooden table, warm light');
  assert.ok(fs.existsSync(path.join(dir, seen.file)));
});

test('a clip is described with timed spans, and searched by what happens in a stretch', async () => {
  await run('describe', {
    ref: '/media/app.webm',
    text: 'Screen recording of the Studio',
    spans: [
      { from: 4, to: 7, text: 'a feedback card opens over the second card' },
      { from: 0, to: 4, text: 'three role cards on the timeline' },
    ],
  });
  const [hit] = await run('search', { q: 'feedback card opens' });
  assert.equal(hit.ref, 'reference:media/app.webm');
  assert.match(hit.detail, /0–4s three role cards.*4–7s a feedback card/);
  const open = await run('lookup', { ref: 'media:media/app.webm' });
  assert.deepEqual(
    open.described.spans.map((m: any) => m.from),
    [0, 4],
  );
  await assert.rejects(run('describe', { ref: 'media:media/app.webm', text: 'x', spans: [{ from: 3, to: 1, text: 'backwards' }] }), /ends/);
});

test('look on something not described yet asks for a description; describe with empty text removes one', async () => {
  const seen = await run('look', { media: 'media/desk.webp' });
  // a file is kept by its id (media-ids.ts), so its description follows it when it moves
  assert.match(seen.describe, /nothing describes media:desk yet/);
  await run('describe', { ref: 'media:media/desk.webp', text: 'A tidy desk' });
  assert.equal((await run('search', { q: 'tidy desk' })).length, 1);
  assert.deepEqual(await run('describe', { ref: 'media:media/desk.webp', text: '' }), { ref: 'media:desk', removed: true });
  // gone: "tidy", a word only the description had, finds nothing ("tidy desk" still finds the file named desk, in part)
  assert.equal((await run('search', { q: 'tidy' })).length, 0);
});

test('a description goes stale when what it describes changes', async () => {
  await run('describe', { ref: 'media:media/street.webp', text: 'A rainy street at night' });
  assert.equal((await run('lookup', { ref: 'media:media/street.webp' })).described.stale, undefined);
  fs.copyFileSync(path.join(dir, 'media/postcard.webp'), path.join(dir, 'media/street.webp'));
  const open = await run('lookup', { ref: 'media:media/street.webp' });
  assert.equal(open.described.stale, true);
  const [hit] = await run('search', { q: 'rainy street' });
  assert.match(hit.detail, /changed since described/);
});

test('components, presets and compositions take descriptions; a composition is also found by its own words', async () => {
  const comp = 'promo';
  await run('describe', { ref: `composition:${comp}`, text: 'Product launch film', spans: [{ from: 0, to: 2, text: 'logo reveal' }] });
  const [c] = await run('search', { q: 'logo reveal', kind: 'composition' });
  assert.equal(c.ref, `composition:${comp}`);
  // an element id inside it finds it without anyone describing it
  const [id] = tsxElements(tsxWhere(ctx.project, comp)!).map((e) => e.name);
  assert.ok((await run('search', { q: id, kind: 'composition' })).some((h: any) => h.id === comp));
  const preset = Object.keys(ctx.project.taste().motion)[0]!;
  await run('describe', { ref: `preset:${preset}`, text: 'bouncy springy wobble' });
  const [p] = await run('search', { q: 'wobble', kind: 'preset' });
  assert.equal(p.name, preset);
  assert.match(p.described, /bouncy springy wobble/);
  await assert.rejects(run('describe', { ref: 'component:nope', text: 'x' }), /no project component/);
  await assert.rejects(run('describe', { ref: 'thing:x', text: 'x' }), /describe takes/);
});

test('a description follows its file when it moves', async () => {
  await run('describe', { ref: 'media:media/street.webp', text: 'A rainy street at night' });
  await run('move_media', { media: 'media/street.webp', to: 'media/city/' });
  const open = await run('lookup', { ref: 'media:media/city/street.webp' });
  assert.equal(open.described.text, 'A rainy street at night');
  assert.equal(open.described.stale, undefined);
  await run('move_media', { media: 'media:street', to: 'media/street.webp' });
});

test('a picked moment or stretch says what its pictures show and which spans of a clip play there', async () => {
  const { shownIn } = await import('../ops/descriptions.ts');
  // of a film in JSON: what an agent is told of one in TSX is agent/tsx-pointed.ts
  const ctx = createContext(jsonProject('sample'));
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('describe', {
    ref: 'media:media/app.webm',
    text: 'Screen recording of the Studio',
    spans: [
      { from: 0, to: 3, text: 'three role cards' },
      { from: 3, to: 7, text: 'a feedback card opens' },
    ],
  });
  await run('describe', { ref: 'media:media/coffee.webp', text: 'A latte on a wooden table' });
  // app plays from 5 s in promo, from its own 0 s: 9–10 s in promo is 4–5 s of the clip
  const lines = shownIn(ctx.project, 'promo', ['app', 'coffee', 'desk'], 9, 10);
  assert.equal(lines.length, 3);
  assert.match(
    lines.find((l) => l.includes('"app"'))!,
    /clip="4–5s".*here: 3–7s a feedback card opens/,
  );
  assert.doesNotMatch(
    lines.find((l) => l.includes('"app"'))!,
    /three role cards/,
  );
  assert.match(
    lines.find((l) => l.includes('"coffee"'))!,
    /A latte on a wooden table/,
  );
  assert.match(
    lines.find((l) => l.includes('"desk"'))!,
    /not described yet/,
  );
  // the picture is named by its id there, as the element's src names it
  assert.match(
    lines.find((l) => l.includes('"coffee"'))!,
    /src="media:coffee"/,
  );
});

test('HTTP saves and clears a description with its media ref and no history entry', async (t) => {
  const local = createContext(tmpProject('sample'));
  await registry.run('snapshot', { name: 'Before describing' }, local);
  const before = head(local.project)!.id;
  const server = await listen(createHandler(local.project, { registry, ctx: local }));
  t.after(() => {
    server.close();
  });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const ref = 'media:coffee';
  const span = { from: 0, to: 1, text: 'Steam rises' };
  const input = { ref: '/media/coffee.webp', text: '  Hot coffee  ', spans: [span], tags: ['Still Life'] };
  const saved = await (await requestOperation(base, 'describe', input)).json();
  assert.ok(saved.ok && 'description' in saved.result);
  assert.equal(saved.result.ref, ref);
  const { at, of, ...words } = saved.result.description;
  assert.equal(new Date(at).toISOString(), at);
  assert.match(of, /^[a-f0-9]{16}$/);
  assert.deepEqual(words, { text: 'Hot coffee', spans: [span], tags: ['still-life'] });
  const read = async () => {
    const listing = await (await requestOperation(base, 'browse', { kind: ['media'] })).json();
    assert.ok(listing.ok);
    const row = listing.result.items.find((r) => r.name === 'media/coffee.webp');
    assert.ok(row);
    return row.described;
  };
  assert.equal(await read(), 'Hot coffee');
  const bad = await (await requestOperation(base, 'describe', { ...input, spans: [{ ...span, from: 2 }] })).json();
  assert.ok(!bad.ok && bad.ref && bad.error.includes('before it starts'));
  assert.ok(recent().some((e) => e.ev === 'op.describe' && e.surface === 'http' && e.ref === bad.ref));
  assert.equal(await read(), 'Hot coffee');
  assert.deepEqual(await (await requestOperation(base, 'describe', { ref, text: '' })).json(), { ok: true, result: { ref, removed: true } });
  assert.equal(await read(), undefined);
  assert.equal(head(local.project)?.id, before);
});
