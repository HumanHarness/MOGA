// SEED=2401 STEPS=400 node scripts/tests.ts fast test/frame-supply-monkey.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, DESIGN, OPS, seeded, shrink, steps, told, walk, type Guards, type Op } from './monkey/frame-supply.ts';

// The frame supply's design under a monkey (docs/decisions/frame-supply.md#monkey): the machine in
// test/monkey/frame-supply.ts stands for the design, not for today's code, whose gaps the audit lists
// (docs/decisions/frame-supply-audit.md). With every guard on no walk breaks a rule; with one guard off the monkey
// finds the rule that guard is for, and the walk is shrunk to the steps that matter.

const seed = Number(process.env.SEED ?? 2401);
const count = Number(process.env.STEPS ?? 400);
/** Walks tried from the seed before a guard's absence counts as unseen. */
const WALKS = 2000;

test(`the design holds under a monkey, seed ${seed}`, () => {
  const walkOf = steps(seeded(seed), count);
  const broke = walk(DESIGN, walkOf);
  if (broke) {
    const short = shrink(DESIGN, walkOf.slice(0, broke.at + 1), broke.rule);
    assert.fail(`SEED=${seed} STEPS=${count} breaks ${broke.rule} at step ${broke.at}: ${told(short)}`);
  }
  const covered = new Set<Op>(walkOf.map(([op]) => op));
  if (!process.env.SEED && !process.env.STEPS) assert.deepEqual([...covered].sort(), [...OPS].sort());
  // every step names the action it stands for in formal/frame-supply
  for (const op of OPS) assert.ok(ACTIONS[op], op);
});

test(`the design holds over many walks, seed ${seed}`, () => {
  for (let i = 1; i <= 60; i++) {
    const walkOf = steps(seeded(seed + i), 150);
    const broke = walk(DESIGN, walkOf);
    if (broke) {
      const short = shrink(DESIGN, walkOf.slice(0, broke.at + 1), broke.rule);
      assert.fail(`SEED=${seed + i} STEPS=150 breaks ${broke.rule} at step ${broke.at}: ${told(short)}`);
    }
  }
});

/** Each guard and the rules its absence may break. */
const WITHOUT: Record<keyof Guards, string[]> = {
  tagged: ['ShownHonest', 'CacheSound'],
  reask: ['Settles'],
  whole: ['CacheSound'],
  keyAtStart: ['CacheSound'],
  receipt: ['AckIsReal'],
  verify: ['CacheSound'],
  atomic: [],
  exportOwn: ['ExportExact'],
  giveBack: ['LaterGivesWay'],
  sweep: ['DeadHolding'],
  said: ['Told'],
  quality: ['ShownSharp', 'ExportExact'],
};

for (const guard of Object.keys(WITHOUT) as (keyof Guards)[]) {
  const rules = WITHOUT[guard];
  // a part-written file harms nobody while reads are checked: both go, as formal/frame-supply/InPlace.cfg has it, and
  // no file is damaged on these walks, so what is found is the half-written one a crash left
  const g: Guards = guard === 'atomic' ? { ...DESIGN, atomic: false, verify: false } : { ...DESIGN, [guard]: false };
  const expected = guard === 'atomic' ? ['CacheSound'] : rules;
  test(`without ${guard} the monkey finds ${expected.join(' or ')}, seed ${seed}`, () => {
    for (let i = 0; i < WALKS; i++) {
      const all = steps(seeded(seed + 1000 + i), 150);
      const walkOf = guard === 'atomic' ? all.filter(([op]) => op !== 'rot') : all;
      const broke = walk(g, walkOf);
      if (!broke) continue;
      assert.ok(expected.includes(broke.rule), `SEED=${seed + 1000 + i}: without ${guard} broke ${broke.rule}`);
      const short = shrink(g, walkOf.slice(0, broke.at + 1), broke.rule);
      assert.equal(walk(g, short)?.rule, broke.rule);
      assert.ok(short.length <= 20, `the shrunk walk is still ${short.length} steps: ${told(short)}`);
      assert.equal(walk(DESIGN, short), null, `the design breaks on the same walk: ${told(short)}`);
      return;
    }
    assert.fail(`${WALKS} walks from seed ${seed + 1000} never missed ${guard}`);
  });
}
