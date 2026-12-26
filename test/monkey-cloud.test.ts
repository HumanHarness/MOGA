// Random edits through cloud saves (docs/decisions/render-graph.md, row 12): edits run on one folder, which saves to the
// cloud (the Hub's Worker in this process, hub/local.ts) now and then; a second folder, opened from the cloud, pulls
// each save in. The second folder keeps its project open the whole time, as the Studio does; after each pull what it
// compiles and its timeline's rows must be what a cold project reads from its files, and the first folder's.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import type { Env } from '../hub/worker.ts';
import { cloudOpen, cloudPull, cloudSave } from '../ops/cloud.ts';
import { createContext, type Context } from '../ops/context.ts';
import { clearMemos } from '../ops/memo.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { tmpProject } from './helpers.ts';
import { pick, random, type Rand } from './monkey/random.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());
const TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';
await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', TOKEN);
process.env.MOGA_HUB_TOKEN = TOKEN;

const STEPS = Number(process.env.MONKEY_STEPS ?? 60);
const SEEDS = process.env.MONKEY_SEEDS ? process.env.MONKEY_SEEDS.split(',').map(Number) : [1];

const FILM = 'reel';
const SOURCE = `import Card from "./card.tsx";
export default (<Composition id="reel" timeline="tracks" width={640} height={360} fps={30} duration={8}>
  <Track id="v1"><Rect id="box" x={100} y={90} w={80} h={40} fill="{brand.a}" start={0} duration={2} /><Card id="card" start={3} duration={2} /></Track>
  <Track id="v2"><Text id="title" text="Hi" x={320} y={180} size={48} color="#112233" start={1} duration={3} /></Track>
</Composition>);`;
const CARD = `export default (<Composition id="card" width={640} height={360} fps={30} duration={2}><Rect id="chip" x={320} y={60} w={40} h={40} fill="{brand.a}" /></Composition>);`;

const run = (ctx: Context, op: string, input: Record<string, unknown>) => registry.run(op, input, ctx) as Promise<any>;

/** What a project answers of the film as it is open: the film compiled, and its rows. */
async function read(ctx: Context) {
  const { composition, diagnostics } = await compileTsx(ctx.project.dir, `compositions/${FILM}.tsx`);
  const { rows } = await run(ctx, 'timeline_rows', { composition: FILM });
  return JSON.stringify({ composition, errors: diagnostics.map((d) => d.message), rows }).replaceAll(ctx.project.dir, '');
}

/** One edit, by whichever operation comes up; one the film cannot take now is refused, which changes nothing. */
async function step(r: Rand, ctx: Context): Promise<string> {
  const by = `${pick(r, [-15, -6, 6, 15])}f`;
  const [op, input] = pick<[string, Record<string, unknown>]>(r, [
    ['set_param', { composition: FILM, element: 'title', param: 'x', value: pick(r, [100, 320, 500]) }],
    ['set_param', { composition: 'card', element: 'chip', param: 'fill', value: pick(r, ['{brand.a}', '#00838f']) }],
    ['move_elements', { composition: FILM, elements: [pick(r, ['box', 'card', 'title'])], by }],
    ['trim_elements', { composition: FILM, elements: [pick(r, ['box', 'title'])], edge: 'tail', by }],
    ['add_elements', { composition: FILM, start: pick(r, [0, 5]), items: [{ kind: 'text' }] }],
    ['put_token', { ref: '{brand.a}', value: pick(r, ['#c62828', '#1565c0', '#f9a825']), type: 'color' }],
    ['set_format', { composition: 'card', background: pick(r, ['transparent', '#ffffff']) }],
    ['undo', {}],
    ['redo', {}],
  ]);
  const label = `${op} ${JSON.stringify(input)}`;
  try {
    await run(ctx, op, input);
    return label;
  } catch (e) {
    return `${label} (refused: ${(e as Error).message})`;
  }
}

for (const seed of SEEDS) {
  test(`monkey ${seed} through cloud saves: after each pull of ${STEPS} edits' saves, the open project reads what a cold one does, and what the saving folder does`, async () => {
    const a = createContext(tmpProject('tobs'));
    await run(a, 'put_token', { ref: '{brand.a}', value: '#c62828', type: 'color' });
    await run(a, 'put_composition', { name: 'card', tsx: CARD });
    await run(a, 'put_composition', { name: FILM, tsx: SOURCE });
    const saved = await cloudSave(a.project.dir, 'monkey');
    const opened = await cloudOpen(saved.project, { name: `monkey ${seed}` });
    const ctx = createContext(opened.dir);
    await read(ctx);
    const r = random(seed);
    const trail: string[] = [];
    let pulls = 0;
    let taken = 0;
    try {
      for (let i = 0; i < STEPS; i++) {
        trail.push(await step(r, a));
        if (!trail.at(-1)!.includes('refused')) taken++;
        // a save every few steps, so one pull brings several changes in at once
        if (r() > 0.3 && i < STEPS - 1) continue;
        await cloudSave(a.project.dir, 'monkey');
        const pulled = await cloudPull(opened.dir, { open: false });
        const at = trail.join('\n  ');
        assert.ok(!('conflict' in pulled), `the open folder changed by itself, and the pull stopped at a conflict, after\n  ${at}`);
        pulls++;
        const warm = await read(ctx);
        assert.equal(warm, await read(a), `the folders' films differ after\n  ${at}`);
        clearMemos();
        assert.equal(warm, await read(createContext(opened.dir)), `the open project reads otherwise than a cold one after\n  ${at}`);
      }
      assert.ok(pulls > STEPS / 6, `only ${pulls} pulls`);
      assert.ok(taken > STEPS / 2, `only ${taken} edits were taken:\n  ${trail.join('\n  ')}`);
    } finally {
      fs.rmSync(a.project.dir, { recursive: true, force: true });
      fs.rmSync(opened.dir, { recursive: true, force: true });
    }
  });
}
