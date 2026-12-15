// bake_status and bake over HTTP and the Studio's Hono client, the calls the preview's baking makes: each reads the
// project of the request URL and answers the seconds it has and those baked. A composition in JSON bakes nothing (it
// plays live until it is migrated); with moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or
// MOGA_GPU), a TSX composition's frames are drawn by the engine and kept in out/baked/engine/ under their keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { REPO, tmpProject } from './helpers.ts';

test('the preview asks what is baked through HTTP and Hono; a composition in JSON bakes nothing', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  other.project.put('compositions', 'only-here', {
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2.5 },
    elements: [],
  });
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) =>
    fetch(`${at}/api/ops/${op}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  try {
    // a composition only the second project has is read through its URL: three seconds, none baked
    const status = await (
      await requestOperation(scoped, 'bake_status', {
        composition: 'only-here',
        keys: true,
      })
    ).json();
    assert.deepEqual(status.ok ? [status.result.seconds, status.result.baked] : status.error, [3, []]);
    const elsewhere = await (await plain(base, 'bake_status', { composition: 'only-here' })).json();
    assert.equal(elsewhere.ok, false);
    assert.match(elsewhere.error, /only-here/);

    // in JSON every second asked for is skipped: it plays live
    const baked = await (
      await requestOperation(scoped, 'bake', {
        composition: 'only-here',
        seconds: [0, 2],
      })
    ).json();
    assert.deepEqual(baked.ok ? [baked.result.baked, baked.result.skipped] : baked.error, [0, 2]);
    const motion = await (
      await plain(scoped, 'bake_status', {
        composition: 'only-here',
        motion: 'blurry',
      })
    ).json();
    assert.deepEqual([motion.ok, motion.error], [false, 'invalid input for bake_status: motion must be one of "full", "fast", "off"']);
    const keep = await (await plain(scoped, 'bake', { composition: 'only-here', keep: 0.1 })).json();
    assert.deepEqual([keep.ok, keep.error], [false, 'invalid input for bake: keep must be >= 0.25']);
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});

const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={2.5}>
    <Rect id="ground" w={320} h={180} x={160} y={90} fill="#202020" />
    <Rect id="plate" w={100} h={60} x={[{ at: 0, value: 60 }, { at: 1, value: 260 }]} y={90} fill="#ff0000" />
  </Composition>
);
`;

const real = process.env.MOGA_GPU ?? path.join(REPO, 'engine/target/release/moga-gpu');
test('the engine bakes a TSX composition’s frames once, by their keys', { skip: !fs.existsSync(real) && 'moga-gpu is not built' }, async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  const old = process.env.MOGA_GPU;
  process.env.MOGA_GPU = real;
  try {
    type Status = {
      seconds: number;
      baked: number[];
      frames?: Record<number, string[]>;
    };
    type Baked = {
      baked: number;
      kept: number;
      skipped: number;
      drawn: number;
      frames?: Record<number, string[]>;
    };
    assert.deepEqual(await registry.run('bake_status', { composition: 'film' }, ctx), { seconds: 3, baked: [] });

    const first = (await registry.run('bake', { composition: 'film', seconds: [0, 2], keys: true }, ctx)) as Baked;
    // second 2 holds the last 15 frames of 75
    assert.deepEqual([first.baked, first.kept, first.skipped], [2, 0, 0]);
    const files = fs.readdirSync(path.join(dir, 'out/baked/engine'));
    assert.deepEqual(files.sort(), [...new Set([...first.frames![0]!, ...first.frames![2]!])].map((k) => `${k}.rgba.z`).sort());
    // the plate stands still after 1 s: second 2's frames all draw the same, so one is drawn and one file serves them
    assert.equal(new Set(first.frames![2]).size, 1);
    assert.equal(first.drawn, 31);

    const status = (await registry.run('bake_status', { composition: 'film', keys: true }, ctx)) as Status;
    // second 1 draws what second 2 does (the plate rests from 1 s on): baked by the same file, never drawn
    assert.deepEqual(status.baked, [0, 1, 2]);
    assert.deepEqual(status.frames![0], first.frames![0]);

    // asked again, nothing is drawn; an edit bakes only the frames it changed
    const again = (await registry.run('bake', { composition: 'film', seconds: [0] }, ctx)) as Baked;
    assert.deepEqual([again.baked, again.kept, again.drawn], [0, 1, 0]);
    fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film.replace('#ff0000', '#00ff00'));
    const edited = (await registry.run('bake_status', { composition: 'film' }, ctx)) as Status;
    assert.deepEqual(edited.baked, []);
  } finally {
    if (old === undefined) delete process.env.MOGA_GPU;
    else process.env.MOGA_GPU = old;
    await ctx.renderer.close();
  }
});
