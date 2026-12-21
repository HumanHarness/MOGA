import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createContext } from '../ops/context.ts';
import { checkpoint, commits, head, objectFile, undoState } from '../ops/history.ts';
import { forgetMemos } from '../ops/memo.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

const composition = 'compositions/cut.tsx';
const source = `export default (<Composition id="cut" timeline="tracks" width={640} height={360} fps={30} duration={15}>
  <Track id="v1">
    <Rect id="a" start={0} duration={3} w={80} h={60} fill="#ffffff" />
    <Rect id="b" start={3} duration={3} w={80} h={60} fill="#ffffff" />
    <Rect id="far" start={10} duration={1} w={80} h={60} fill="#ffffff" />
  </Track>
  <Track id="music"><Audio id="beat" start={7} duration={2} src="media/a.mp3" /></Track>
  <Track id="titles" sync={false}><Text id="label" text="Hi" size={18} start={5} duration={3} /></Track>
</Composition>);`;

for (const http of [false, true])
  test(`TSX move reads only the clips the gesture uses over ${http ? 'HTTP' : 'the registry'}`, async (t) => {
    const dir = tmpProject();
    const file = path.join(dir, composition);

    const save = (s: string) => fs.writeFileSync(file, printTsx(parseTsx(s)));
    save(source);
    const ctx = createContext(dir);
    t.after(async () => {
      await ctx.renderer.close();
      forgetMemos(dir);
    });
    const version = () => checkpoint(ctx.project);
    const read = () => fs.readFileSync(file, 'utf8');
    const server = http ? await listen(createHandler(ctx.project, { registry, ctx })) : null;
    if (server)
      t.after(() => {
        server.closeAllConnections();
        server.close();
      });
    const call = async (input: Record<string, unknown>) => {
      const body = { composition, elements: ['v1/b'], overwrite: true, by: 15, ...input };
      if (!server) return registry.run('move_elements', body, ctx);
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/ops/move_elements`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const reply = (await response.json()) as { ok: boolean; error: string; code: string };
      if (!reply.ok) {
        assert.equal(response.status, 400);
        throw Object.assign(new Error(reply.error), { code: reply.code });
      }
      return reply;
    };
    const snapshot = () => [read(), fs.statSync(file, { bigint: true }).mtimeNs, head(ctx.project)?.id, commits(ctx.project).length, undoState(ctx.project)];
    const reject = async (input: Record<string, unknown>) => {
      const before = snapshot();
      await assert.rejects(call(input), { code: 'timeline/changed' });
      assert.deepEqual(snapshot(), before);
    };
    const undo = () => registry.run('undo', {}, ctx);
    const base = version(),
      original = read();
    await call({ base });
    assert.notEqual(read(), original);
    await reject({ base });
    await reject({ base: 'stale-base' });
    await reject({ base: base.slice(0, -1) });
    await undo();
    assert.equal(read(), original);
    // A previously empty target now contains a clip. Reject even though the source did not move.
    save(source.replace('start={10}', 'start={7}'));
    version();
    await reject({ base, by: 90 });
    const overwrite = { base, by: -30 };
    save(source.replace('duration={3}', 'duration={2.5}'));
    version();
    await reject(overwrite);
    save(source.replace('start={10}', 'start={11}'));
    version();
    await call(overwrite);
    assert.match(read(), /start=\{11\}/);
    await undo();
    const insert = { base, by: 240, overwrite: false, insert: true, ripple: true };
    await reject(insert);
    save(source.replace('start={7}', 'start={8}'));
    version();
    await reject(insert);
    save(source.replace('text="Hi"', 'text="Elsewhere"'));
    version();
    await call(insert);
    assert.match(read(), /Elsewhere/);
    await reject(insert);
    await undo();
    // A version with a missing source object cannot prove that a move is still safe.
    save(source.replace('text="Hi"', 'text="Missing"'));
    const missing = version();
    const blob = objectFile(ctx.project, head(ctx.project)!.tree[composition]!);
    save(source);
    version();
    // Computing undoState itself reads this object. Hide it only for the operation under test.
    const beforeLoss = snapshot();
    fs.renameSync(blob, blob + '.offline');
    try {
      await assert.rejects(call({ base: missing }), { code: 'timeline/changed' });
    } finally {
      fs.renameSync(blob + '.offline', blob);
    }
    assert.deepEqual(snapshot(), beforeLoss);
    const renamed = 'compositions/renamed.tsx';
    const middle = path.join(dir, 'compositions/middle.tsx');
    fs.renameSync(file, middle);
    version();
    fs.renameSync(middle, path.join(dir, renamed));
    version();
    await call({ composition: renamed, base });
    await undo();
    fs.renameSync(path.join(dir, renamed), file);
    version();
    fs.unlinkSync(file);
    version();
    save(source);
    version();
    await reject({ base });
    // Layer compositions have one clock per layer, including its parents.
    save(
      'export default (<Composition id="cut" width={640} height={360} fps={30} duration={15}><Rect id="a" start={2} duration={3} w={80} h={60} fill="#ffffff" /></Composition>);',
    );
    const layer = { base: version(), elements: ['a'], overwrite: false };
    await call(layer);
    await reject(layer);
    // Simulate a log with a detached head. Identical source bytes cannot authenticate a disconnected base.
    const prior = head(ctx.project)!;
    const detached = { ...prior, id: 'detached', parent: null, changes: [] };
    fs.appendFileSync(path.join(dir, 'history/commits.jsonl'), JSON.stringify(detached) + '\n');
    assert.equal(head(ctx.project)?.id, detached.id);
    await reject({ ...layer, base: prior.id });
  });
