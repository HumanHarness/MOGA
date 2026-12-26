// Where each media file stands (media_state): in, still to come, on its way, failed or missing, and whether the
// preview shows it now. A project opened from the web lacks its large media for a while (media-later.ts).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { addLater, laterKey } from '../ops/media-later.ts';
import { downloadGroup } from '../ops/download.ts';
import { createHandler, listen, withProjects } from '../server/http.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { liveMediaFrom } from '../ops/media-away.ts';
import { liveMedia } from '../ops/live-sync.ts';
import { operation } from '../ops/operation.ts';
import { recent } from '../core/log.ts';
import { head } from '../ops/history.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject('sample'));
after(() => ctx.renderer.close());
const dir = ctx.project.dir;
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const by = (all: { path: string }[]): Record<string, any> => Object.fromEntries(all.map((s) => [s.path, s]));

// promo plays a clip, a song and pictures; the clip and the song are taken out as if they had not come yet
const clip = 'media/app.webm',
  song = 'media/music.mp3';
const sizes = Object.fromEntries([clip, song].map((p) => [p, fs.statSync(path.join(dir, p)).size]));
for (const p of [clip, song]) fs.rmSync(path.join(dir, p));
addLater(
  dir,
  [clip, song].map((p) => ({ path: p, size: sizes[p]!, from: { zip: 'http://127.0.0.1:9/x.moga', start: 0, length: 1, method: 0, compressed: 1, crc: 0 } })),
);

test('a composition’s media: in, still to come, and what its preview waits on', async () => {
  const s = by(await run('media_state', { composition: 'promo' }));
  assert.deepEqual(s['media/coffee.webp'], { path: 'media/coffee.webp', kind: 'image', phase: 'ready', size: 78340, preview: 'plays' });
  assert.equal(s[clip].phase, 'coming');
  assert.equal(s[clip].kind, 'video');
  assert.equal(s[clip].preview, 'waits');
  assert.equal(s[clip].size, sizes[clip]);
  assert.equal(s[song].phase, 'coming');
});

test('an imported shader brings its picture with the composition', async () => {
  const shader = path.join(dir, 'compositions', 'noise.tsx');
  const film = path.join(dir, 'compositions', 'grain.tsx');
  try {
    fs.writeFileSync(
      shader,
      'export default () => <Shader id="s" uNoise="media/coffee.webp" frag="uniform sampler2D uNoise; void main() { gl_FragColor = texture2D(uNoise, gl_FragCoord.xy / uRes); }" />;',
    );
    fs.writeFileSync(
      film,
      'import Noise from "./noise.tsx";\nexport default (<Composition id="grain" width={320} height={180} fps={30} duration={2}><Noise id="n" /></Composition>);',
    );
    assert.equal(by(await run('media_state', { composition: 'grain' }))['media/coffee.webp'].phase, 'ready');
  } finally {
    fs.rmSync(shader, { force: true });
    fs.rmSync(film, { force: true });
  }
});

test('a TSX composition’s media, still to come included', async () => {
  fs.writeFileSync(
    path.join(dir, 'compositions', 'cut.tsx'),
    `export default (
  <Composition id="cut" width={320} height={180} fps={30} duration={2}>
    <Video id="v" src="/${clip}" />
    <Image id="i" src="media/coffee.webp" w={40} h={40} />
  </Composition>
);`,
  );
  try {
    const s = by(await run('media_state', { composition: 'cut' }));
    assert.deepEqual(Object.keys(s).sort(), [clip, 'media/coffee.webp']);
    assert.equal(s[clip].phase, 'coming');
    assert.equal(s['media/coffee.webp'].phase, 'ready');
  } finally {
    fs.rmSync(path.join(dir, 'compositions', 'cut.tsx'));
  }
});

test('with nothing named, the files still to come', async () => {
  assert.deepEqual((await run('media_state', {})).map((s: { path: string }) => s.path).sort(), [clip, song]);
});

test('a file on its way says how far it has got, and a failed one says why', async () => {
  const g = downloadGroup(laterKey(clip), 'app.webm', sizes[clip]!, { project: path.resolve(dir) });
  g.add(1000);
  g.childStatus('queued');
  let [c] = await run('media_state', { path: clip });
  assert.equal(c.phase, 'downloading');
  assert.equal(c.received, 1000);
  assert.equal(c.preview, 'waits');
  g.end(new Error('the server went away'));
  [c] = await run('media_state', { path: '/' + clip });
  assert.equal(c.phase, 'failed');
  assert.equal(c.error, 'the server went away');
  assert.equal(c.preview, 'none');
});

test('a file named but neither here nor coming is missing; a format MOGA does not read does not play', async () => {
  const [m] = await run('media_state', { path: 'media/gone.mp4' });
  assert.equal(m.phase, 'missing');
  assert.equal(m.preview, 'none');
  fs.writeFileSync(path.join(dir, 'media', 'notes.xyz'), 'x');
  const [x] = await run('media_state', { path: 'media/notes.xyz' });
  assert.equal(x.phase, 'ready');
  assert.equal(x.preview, 'none');
});

test('media_state over HTTP keeps path, asset, composition and pending-file precedence in the requested project', async (t) => {
  const other = createContext(tmpProject());
  t.after(() => other.renderer.close());
  const handler = (c: typeof ctx) => createHandler(c.project, { registry, ctx: c });
  const server = await listen(withProjects(handler(other), () => handler(ctx)));
  t.after(() => {
    server.close();
  });
  const root = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const at = root + '/p/p0000000001';
  const path = 'media/coffee.webp';
  await run('put_asset', { name: 'cup', asset: { type: 'image', props: { src: '/' + path } } });
  const version = head(ctx.project)?.id;
  const spec = operation('media_state');
  assert.deepEqual(spec.positional, ['composition']);
  assert.equal(spec.fr, 'FR1');
  assert.ok(!spec.writes && !spec.mutates && !spec.prepare);
  const cup = { path, kind: 'image', phase: 'ready', size: 78340, preview: 'plays' };
  for (const input of [
    { path: '/' + path, asset: 'absent', composition: 'absent' },
    { path: '', asset: 'cup', composition: 'absent' },
  ]) {
    assert.deepEqual(await (await requestOperation(at, 'media_state', input)).json(), { ok: true, result: [cup] });
  }
  const composition = await run('media_state', { composition: 'promo' });
  assert.ok(composition.length > 1);
  assert.deepEqual(await (await requestOperation(at, 'media_state', { path: '', asset: '', composition: 'promo' })).json(), { ok: true, result: composition });
  const plain = (body?: object) => fetch(at + '/api/ops/media_state', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
  const pending = { ok: true, result: await run('media_state', {}) };
  assert.deepEqual(await plain(), pending);
  assert.deepEqual(await plain({ path: '', asset: '', composition: '', extra: true }), pending);
  assert.deepEqual(await (await requestOperation(root, 'media_state', {})).json(), { ok: true, result: [] });
  for (const input of [{ path: 3 }, { asset: 'no-such-asset', composition: 'promo' }]) {
    const error = await plain(input);
    assert.equal(error.ok, false);
    assert.match(error.ref, /^E-/);
    assert.ok(recent().some((e) => e.ev === 'op.media_state' && e.surface === 'http' && e.ref === error.ref));
  }
  const remote = 'media/remote.webm';
  t.after(() => liveMediaFrom(liveMedia));
  const file = { path: remote, kind: 'video', size: 100, preview: 'waits' };
  for (const [live, state] of [
    [{ incoming: { [remote]: { done: 25, total: 100, name: 'Studio Mac' } } }, { phase: 'coming', uploading: { done: 25, from: 'Studio Mac' } }],
    [{ away: { [remote]: 100 } }, { phase: 'coming', cloud: true }],
    [{ fetching: { [remote]: { done: 60, total: 100 } } }, { phase: 'downloading', received: 60 }],
  ] as const) {
    liveMediaFrom((project) => (project === dir ? live : {}));
    assert.deepEqual(await (await requestOperation(at, 'media_state', { path: remote })).json(), { ok: true, result: [{ ...file, ...state }] });
  }
  assert.equal(head(ctx.project)?.id, version);
});

test('source_uses keeps repeated placements separate and resolves literal TSX nodes', async () => {
  const name = 'shared-sound';
  const media = 'media/shared.wav';
  const repeated = `compositions/${name}.tsx`;
  const audio = [media, '/' + media, media + '.wav'].map((src, i) => `<Audio id="sound${i}" src="${src}" start={${i}} duration={1} />`).join('');
  fs.writeFileSync(
    path.join(dir, repeated),
    `export default (<Composition id="${name}" duration={4} fps={30} width={1280} height={720}>${audio}</Composition>);`,
  );
  const composition = 'compositions/sound.tsx';
  fs.writeFileSync(
    path.join(dir, composition),
    'export default (<Composition id="song" duration={4} fps={30} width={1280} height={720}><Layer id="music"><Audio id="intro" src="media/shared.wav" /></Layer></Composition>);',
  );
  const before = head(ctx.project)?.id;
  assert.deepEqual(await run('source_uses', { path: media }), [
    { composition: repeated, element: 'sound0' },
    { composition: repeated, element: 'sound1' },
    { composition, element: 'music', node: 'intro' },
  ]);
  assert.equal(head(ctx.project)?.id, before);
});
