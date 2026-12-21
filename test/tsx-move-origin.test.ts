import { tsxOrigin } from '../ops/registry/tsx-origin.ts';
import { operationBody } from '../studio/operation-client.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createContext } from '../ops/context.ts';
import { checkpoint, commits, head, undoState } from '../ops/history.ts';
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
  test(`move_elements follows identity through two renames and refuses path reuse even at a fresh base over ${http ? 'HTTP' : 'the registry'}`, async (t) => {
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
      const body = 'tsxEdit' in input ? input : { composition, elements: ['v1/b'], overwrite: true, by: 15, ...input };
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
    const snapshot = () => [
      read(),
      fs.readdirSync(path.join(dir, 'history', 'objects')).sort(),
      fs.statSync(file, { bigint: true }).mtimeNs,
      head(ctx.project)?.id,
      commits(ctx.project).length,
      undoState(ctx.project),
    ];
    const reject = async (input: Record<string, unknown>) => {
      const before = snapshot();
      await assert.rejects(call(input), { code: 'timeline/changed' });
      assert.deepEqual(snapshot(), before);
    };
    const undo = () => registry.run('undo', {}, ctx);
    version();
    const original = read();

    const ifOrigin = tsxOrigin(ctx.project, composition);
    const middle = path.join(dir, 'compositions/middle.tsx');
    const final = 'compositions/final.tsx';
    fs.renameSync(file, middle);
    version();
    fs.renameSync(middle, path.join(dir, final));
    version();
    assert.equal(tsxOrigin(ctx.project, final), ifOrigin);
    await call({ composition: final, base: version(), ifOrigin });
    await undo();
    fs.renameSync(path.join(dir, final), file);
    version();
    assert.equal(read(), original);
    fs.unlinkSync(file);
    version();
    save(source);
    const fresh = version();
    const current = tsxOrigin(ctx.project, composition);
    assert.notEqual(current, ifOrigin);
    for (let i = 0; i < 2; i++) await reject({ base: fresh, ifOrigin });
    if (http) await reject(operationBody('move_elements', { composition, base: fresh, ifOrigin, elements: ['v1/b'], by: 15 }));
    await call({ ifOrigin: current, base: fresh });
    assert.notEqual(read(), original);
    await undo();
    await call({ base: version() });
    assert.notEqual(read(), original);

    await undo();
    // Hold a move across changes of name, deletion and reuse. The body can have a fresh
    // version by the time it arrives. Its identity must still be the one the gesture read.
    let seed = http ? 2301 : 2300;
    const stale = [ifOrigin];
    for (let step = 0; step < 24; step++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const id = tsxOrigin(ctx.project, composition);
      if (seed % 3 === 0) {
        stale.push(id);
        fs.unlinkSync(file);
        version();
        save(source);
        version();
        assert.notEqual(tsxOrigin(ctx.project, composition), id);
      } else if (seed % 3 === 1) {
        fs.renameSync(file, middle);
        version();
        fs.renameSync(middle, file);
        version();
        assert.equal(tsxOrigin(ctx.project, composition), id);
      } else {
        await call({ base: version(), ifOrigin: id, by: 1 + (seed % 15) });
        assert.notEqual(read(), original);
        await undo();
      }
      const move = { composition, base: version(), ifOrigin: stale[seed % stale.length]!, elements: ['v1/b'], by: 1 + (seed % 15) };
      await reject(http ? operationBody('move_elements', move) : move);
    }
  });
