// The monkey through cloud saves (docs/decisions/render-graph.md, row 12): the monkey's operations run on one folder,
// which saves to the cloud (the Hub's Worker in this process, hub/local.ts) now and then; a second folder, opened from
// the cloud, pulls each save in. The second folder keeps its project open the whole time, as the Studio does; after
// each pull its frame keys must be what a cold project computes from its files, and its bake keys (which name no
// file stamp) the first folder's.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import type { Env } from '../hub/worker.ts';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys } from '../core/frame-keyer.ts';
import type { Compiled } from '../core/types.ts';
import { cloudOpen, cloudPull, cloudSave } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { clearMemos } from '../ops/memo.ts';
import { monkeyProject, random } from './monkey/project.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());
const TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', TOKEN);
process.env.MOGA_HUB_TOKEN = TOKEN;

const STEPS = Number(process.env.MONKEY_STEPS ?? 150);
const SEEDS = process.env.MONKEY_SEEDS ? process.env.MONKEY_SEEDS.split(',').map(Number) : [1];

for (const seed of SEEDS) {
  test(`monkey ${seed} through cloud saves: after each pull of ${STEPS} operations' saves, the open project's kept keys equal a cold project's and its bake keys the saving folder's`, async () => {
    const a = await monkeyProject({
      'clip.mp4': Buffer.from('video one'),
      'clip2.mp4': Buffer.from('video two'),
      'pic.png': Buffer.from('picture one'),
      'pic2.png': Buffer.from('picture two'),
    });
    const saved = await cloudSave(a.dir, 'monkey');
    const opened = await cloudOpen(saved.project, { name: `monkey ${seed}` });
    const ctx = createContext(opened.dir);
    const bake = (c: Compiled) => Array.from({ length: c.frames }, (_, n) => n).map(bakeFrameKeyer(c, 'light'));
    const keysOf = (c: Compiled, dir: string) => ({
      bake: bake(c),
      render: frameKeys(
        c,
        Array.from({ length: c.frames }, (_, n) => n),
        { scale: 1, quality: 97, alpha: true, dir },
      ),
    });
    keysOf(ctx.project.compiled({ composition: 'film' }), opened.dir);
    const r = random(seed);
    let pulls = 0;
    try {
      for (let i = 0; i < STEPS; i++) {
        const { label } = await a.step(r, i);
        // a save every few steps, so one pull brings several changes in at once
        if (r() > 0.3 && i < STEPS - 1) continue;
        await cloudSave(a.dir, 'monkey');
        const pulled = await cloudPull(opened.dir, { open: false });
        assert.ok(!('conflict' in pulled), `${label}: the open folder changed by itself, and the pull stopped at a conflict`);
        pulls++;
        const c = ctx.project.compiled({ composition: 'film' });
        const warm = JSON.stringify(keysOf(c, opened.dir));
        assert.deepEqual(bake(c), bake(a.ctx.project.compiled({ composition: 'film' })), `${label}: the folders' films differ`);
        forgetReusedFrameKeys();
        clearMemos();
        const cold = JSON.stringify(keysOf(createContext(opened.dir).project.compiled({ composition: 'film' }), opened.dir));
        assert.equal(warm, cold, `${label}: the open project's kept keys differ from a cold project's after the pull`);
      }
      assert.ok(pulls > STEPS / 5, `only ${pulls} pulls`);
    } finally {
      a.remove();
      fs.rmSync(opened.dir, { recursive: true, force: true });
    }
  });
}
