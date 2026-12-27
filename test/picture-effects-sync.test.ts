// Two copies of a project edit the effects of one video or image at once (issue 2660, docs/decisions/nodes.md "A
// picture's effects"): effects added, moved and deleted, a preset applied, a sound effect added, the layer renamed. Both
// end with the same file, no effect added and kept is lost, and the layer always draws: its effects run in the order
// written, so no merge leaves one without a picture. formal/picture-effects checks the same for every order.
// Replay with SEED=3 STEPS=40 (or SEEDS=60) node scripts/tests.ts fast test/picture-effects-sync.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync } from '../ops/live-sync.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { applyPreset } from '../core/presets.ts';
import { addNode, broken, chainAfter, deleteNodes, graphOf, type Written } from '../core/node-edits.ts';
import { applyAll, diffFiles, type Files } from '../core/sync-patch.ts';
import { freeId, printTree, SOUND_EFFECTS, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { memoryRoom, project, rng, settle, tick, virtualClock } from './live-room.ts';

virtualClock();

const REL = 'compositions/film.tsx';
const film = (clip: string) => `export default (<Composition id="film" width={640} height={360} fps={30} duration={6}>
  ${clip}
</Composition>);`;
const CLIPS = [`<Video id="clip" src="/media/a.mp4" w={640} h={360} duration={4} />`, `<Image id="clip" src="/media/a.png" w={640} h={360} />`];
const soft = parseTsx(`export default (<Layer id="soft" takes={{ in: "Pixel" }}>
  <Blur id="soften" in={ref("in")} radius={4} />
  <Glow id="shine" in={ref("soften")} radius={12} />
  <Output id="out" in={ref("shine")} />
</Layer>);`).root[0]!;

const done = (w: Written): TsxEl => {
  assert.ok(w.ok, w.ok ? '' : w.why);
  return w.layer;
};
const glow = (id: string, radius: number) => ({ id, tag: 'Glow', attrs: { radius: `{${radius}}` } });
const put = (t: TsxTree, layer: TsxEl): TsxTree => ({ ...t, root: [{ ...t.root[0]!, children: [layer] }] });

for (const clip of CLIPS) {
  const tag = clip.slice(1, 6);
  test(`${tag}: first effects added on two copies at once both run, and one added as the last other goes is drawn`, () => {
    const base = parseTsx(film(clip));
    const bare = base.root[0]!.children[0]!;
    const merged = (from: TsxTree, a: TsxEl, b: TsxEl) => {
      const files: Files = { [REL]: structuredClone(from) };
      for (const to of [a, b]) applyAll(files, diffFiles({ [REL]: from }, { [REL]: put(from, to) }));
      return (files[REL] as TsxTree).root[0]!.children[0]!;
    };
    const both = merged(base, done(addNode(bare, glow('glow1', 2))), done(addNode(bare, glow('glow1', 9))));
    assert.deepEqual(broken(both), []);
    assert.deepEqual(
      graphOf(both).effects.map((e) => e.attrs.radius),
      ['{2}', '{9}'],
    );
    const one = done(addNode(bare, glow('glow1', 2)));
    const left = merged(put(base, one), done(deleteNodes(one, ['glow1'])), done(addNode(one, glow('glow2', 9))));
    assert.deepEqual(broken(left), []);
    assert.deepEqual(
      left.children.map((c) => c.id),
      ['glow2'],
    );
  });
}

const STEPS = Number(process.env.STEPS ?? 40);
const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS ?? 4) }, (_, i) => i + 1);
for (const seed of seeds)
  test(`seed ${seed}: two copies editing one layer's effects at once end the same, and it draws`, async (t) => {
    const r = rng(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const room = memoryRoom();
    const copies: LiveSync[] = [];
    for (let i = 0; i < 2; i++) {
      const start = i ? { 'moga.json': { name: 'empty' } } : { 'moga.json': { name: 'P' }, [REL]: film(CLIPS[seed % 2]!) };
      const c = new LiveSync(project(start), 'room-fx', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
      c.start();
      await settle();
      copies.push(c);
    }
    const file = (c: LiveSync) => path.join(c.dir, REL);
    const trace: string[] = [];
    /** the effects added and not deleted since, by the radius each was given (a preset's are 4 and 12) */
    const kept = new Set<string>();
    /** the copies with an add the other may not have yet */
    const waiting = new Set<number>();
    /** the effects' ids when both copies last held the same */
    let agreed: string[] = [];
    let n = 100;
    // a layer renamed on one copy is another layer to the other, whose edits of it at that moment have no place
    const renames = seed % 4 > 1;
    const edit = (k: number) => {
      const c = copies[k]!;
      const tree = parseTsx(fs.readFileSync(file(c), 'utf8'));
      const layers = tree.root[0]!.children;
      const layer = pick(layers);
      const { effects } = graphOf(layer);
      const kinds = [
        'add',
        'add',
        'preset',
        ...(renames ? ['rename'] : []),
        ...(effects.length ? ['delete', 'delete'] : []),
        ...(effects.length > 1 ? ['move', 'move'] : []),
      ];
      const kind = pick([...kinds, ...(layer.tag === 'Video' ? ['sound'] : [])]);
      let next = layer;
      if (kind === 'add') {
        const radius = ++n;
        // as every person and agent names it: the first free one, which the other copy takes at the same moment. A second
        // one before the first is known to both has a name of its own: live sync may drop it otherwise (issue 3046)
        // (nor an id removed since both agreed: that says the effect changed, and its removal on the other copy wins)
        const id = waiting.has(k) ? `fx${radius}` : freeId('glow1', new Set([...agreed, ...layer.children.map((x) => x.id)]));
        waiting.add(k);
        next = done(addNode(layer, glow(id, radius)));
        kept.add(`{${radius}}`);
      } else if (kind === 'preset') next = done(applyPreset(layer, soft));
      else if (kind === 'delete') {
        const e = pick(effects);
        kept.delete(e.attrs.radius!);
        next = done(deleteNodes(layer, [e.id]));
      } else if (kind === 'move') {
        const e = pick(effects);
        const after = pick([layer.id, ...effects.map((x) => x.id)].filter((id) => id !== e.id));
        const w = chainAfter(layer, e.id, after);
        if (!w.ok) return;
        next = w.layer;
      } else if (kind === 'sound')
        next = {
          ...layer,
          children: [...layer.children, { id: freeId('low', new Set(layer.children.map((x) => x.id))), tag: 'HighPass', attrs: {}, children: [] }],
        };
      else next = { ...layer, id: `clip${++n}` };
      trace.push(`${k}:${kind}`);
      const root = [{ ...tree.root[0]!, children: layers.map((l) => (l === layer ? next : l)) }];
      fs.writeFileSync(file(c), printTree({ ...tree, root }));
      c.noteWrite(file(c));
    };
    try {
      for (let step = 0; step < STEPS; step++) {
        // one or both write before either has heard the other
        for (const k of r() < 0.6 ? [0, 1] : [Math.floor(r() * 2)]) edit(k);
        for (let i = Math.floor(r() * 3); i > 0; i--) await tick();
        if (r() > 0.4) continue;
        for (let i = 0; i < 60; i++) await tick();
        for (const c of copies) await c.idle?.();
        await settle();
        const text = fs.readFileSync(file(copies[0]!), 'utf8');
        assert.equal(fs.readFileSync(file(copies[1]!), 'utf8'), text);
        waiting.clear();
        const layers = parseTsx(text).root[0]!.children;
        agreed = layers.flatMap((l) => l.children.map((x) => x.id));
        const radii = layers.flatMap((l) => graphOf(l).effects.map((e) => e.attrs.radius!));
        assert.equal(new Set(layers.map((l) => l.id)).size, layers.length);
        if (!renames) assert.deepEqual(radii.filter((x) => Number(x.slice(1, -1)) > 100).sort(), [...kept].sort(), 'none lost, none back');
        assert.ok(layers.length, 'the layer is there');
        for (const l of layers) {
          assert.deepEqual(broken(l), []);
          assert.ok(l.children.every((x) => SOUND_EFFECTS.has(x.tag) || x.attrs.in === undefined));
        }
        assert.deepEqual((await compileTsx(copies[0]!.dir, REL)).diagnostics, [], text);
      }
    } catch (error) {
      t.diagnostic(`SEED=${seed} STEPS=${STEPS} ${trace.join(' ')}`);
      throw error;
    } finally {
      for (const c of copies) c.stop();
    }
  });
