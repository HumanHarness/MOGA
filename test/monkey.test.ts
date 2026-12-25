// The monkey test (docs/decisions/render-graph.md, "Operations as states and actions"): random sequences of the
// operations in test/monkey/catalogue.ts, run through the real registry on the project in test/monkey/project.ts.
// After every operation the frame keys must be what a cold project computes for the same files, and the same files
// must always give the same keys (so undo and redo return the keys of the revision they restore). Cold means no value
// this process kept (ops/memo.ts), so a value kept past a change of what it was made from shows too. Keys equal to a
// cold project's can still both miss an input; test/monkey-pixels.test.ts checks them against rendered pixels.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys } from '../core/frame-keyer.ts';
import { propsOf } from '../core/props.ts';
import { scattered } from '../core/group-layers.ts';
import type { Compiled, Doc } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { clearMemos } from '../ops/memo.ts';
import { registry } from '../ops/registry.ts';
import { DOMAIN, KINDS, OPERATIONS } from './monkey/catalogue.ts';
import { hasFfmpeg } from './monkey/outside-world.ts';
import { monkeyProject, random } from './monkey/project.ts';

test('every prop of every kind the monkey acts on has values or says why not yet', () => {
  const missing = KINDS.flatMap((kind) =>
    propsOf(kind)
      .filter((p) => !(p in DOMAIN))
      .map((p) => `${kind}.${p}`),
  );
  assert.deepEqual(missing, []);
  for (const [prop, d] of Object.entries(DOMAIN))
    if ('by' in d)
      assert.ok(
        OPERATIONS.some((o) => o.name === d.by && o.on?.length),
        `${prop}: no operation ${d.by}`,
      );
    else if (!Array.isArray(d)) assert.ok((d as { later: string }).later.length > 8, prop);
});

// How often each operation ran, over every seed.
const tally: Record<string, number> = {};
// Seed 2 covers writing a composition back to its original after the component edits moved outside the registry.
// More seeds by hand: MONKEY_SEEDS=4,5,6 node scripts/tests.ts fast test/monkey.test.ts
const SEEDS = process.env.MONKEY_SEEDS ? process.env.MONKEY_SEEDS.split(',').map(Number) : [1, 2, 3, 7];
for (const seed of SEEDS) {
  test(`monkey ${seed}: after each of 400 random operations, frame keys equal a cold project's, and the same files give the same keys`, async () => {
    // Keys read a file's stamp, not its pixels: any bytes will do, two of a kind of the same size (a file replaced by
    // as many bytes still renders again, by its age).
    const p = await monkeyProject({
      'clip.mp4': Buffer.from('video one'),
      'clip2.mp4': Buffer.from('video two'),
      'pic.png': Buffer.from('picture one'),
      'pic2.png': Buffer.from('picture two'),
    });
    try {
      const r = random(seed);
      const keysOf = (c: Compiled) => {
        const ns = Array.from({ length: c.frames }, (_, n) => n);
        return { bake: ns.map(bakeFrameKeyer(c, 'light')), render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir }) };
      };
      const seen = new Map<string, string>();
      // The tracked files (compositions, assets, moga.json and its tokens) at each version, by commit (row 11).
      const at = new Map<string, string>();
      const head = async () => ((await registry.run('history', { limit: 1 }, p.ctx)) as { id: string; parent: string | null }[])[0]!;
      at.set((await head()).id, p.tracked());
      const french = () => fs.existsSync(path.join(p.dir, 'locales', 'fr.json'));
      let last = JSON.stringify(keysOf(p.ctx.project.compiled({ composition: 'film' })));
      for (let i = 0; i < 400; i++) {
        const { operation, label, step } = await p.step(r, i);
        // each step as it runs, by hand: MONKEY_TRACE=1
        if (process.env.MONKEY_TRACE) console.log('TRACE', label);
        // a restore makes the files what they were at that version (or just before it)
        const asked = step.input as { commit?: string; before?: boolean; element?: string };
        if (step.op === 'restore' && !asked.element) {
          const c = (await registry.run('history', {}, p.ctx)) as { id: string; parent: string | null }[];
          const version = asked.before ? c.find((x) => x.id === asked.commit)!.parent! : asked.commit!;
          if (at.has(version)) assert.equal(p.tracked(), at.get(version), `${label}: the files are not what they were at ${version}`);
        }
        // the files a version made, as it made them (a file saved by hand afterwards is not that version's)
        const now = (await head()).id;
        if (!at.has(now)) at.set(now, p.tracked());
        tally[`${operation.category}.${operation.name}`] = (tally[`${operation.category}.${operation.name}`] ?? 0) + 1;
        // I9: every group layer's members side by side, whatever moved, pasted or restacked them
        for (const n of p.ctx.project.list('compositions'))
          assert.equal(scattered(p.ctx.project.get('compositions', n) as Doc), null, `${label}: ${n}'s group layer is split`);
        // the film, and the film in French once there are translations (row 13)
        const films = (ctx: typeof p.ctx) =>
          JSON.stringify([
            keysOf(ctx.project.compiled({ composition: 'film' })),
            ...(french() ? [keysOf(ctx.project.compiled({ composition: 'film', lang: 'fr' }))] : []),
          ]);
        const warm = films(p.ctx);
        // Cold: no frame key, compiled composition or other kept value of this process (ops/memo.ts) is reused.
        forgetReusedFrameKeys();
        clearMemos();
        const cold = films(createContext(p.dir));
        assert.equal(warm, cold, `${label}: kept keys differ from a cold project's`);
        // an edit that must not change a frame left the film's keys as they were
        const film = JSON.stringify(JSON.parse(cold)[0]);
        if (operation.silent) assert.equal(film, last, `${label}: changed the film's keys, and must not`);
        last = film;
        // Warm the kept keys with this revision again, so the next operation reuses them.
        films(p.ctx);
        const files = p.files();
        const before = seen.get(files);
        if (before !== undefined) assert.equal(cold, before, `${label}: the same files gave other keys`);
        seen.set(files, cold);
      }
    } finally {
      p.remove();
    }
  });
}

test('every operation of the catalogue ran in some seed', () => {
  if (process.env.MONKEY_TRACE) console.log('TALLY', JSON.stringify(tally));
  // a linked video needs ffprobe to be read: without ffmpeg on this computer those steps never run, and say so
  const ffmpeg = hasFfmpeg();
  for (const o of OPERATIONS) {
    if (o.needs === 'ffmpeg' && !ffmpeg) {
      console.log(`${o.category}.${o.name}: not run, no ffmpeg here`);
      continue;
    }
    assert.ok(tally[`${o.category}.${o.name}`], `${o.category}.${o.name} never ran`);
  }
});
