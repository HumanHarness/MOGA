import assert from 'node:assert/strict';
import { change, judge, preserve, read } from './judgement.mts';
import { history, input, open, resolved, reopened, person, agent, choices } from './example.mjs';

for (const [feedback, status, again] of [
  [open, 'open', false],
  [resolved, 'resolved', false],
  [reopened, 'open', true],
]) {
  for (const adopted of [null, 'v1', 'v2', 'v3']) {
    const result = read(history, feedback, 'v3', adopted);
    assert.equal(result.judgedVersion, 'v2');
    assert.deepEqual([result.status, result.reopened, result.adopted, result.verdict], [status, again, adopted, 'good']);
    assert.deepEqual([result.by, result.at, result.target, result.reason], [input.by, input.at, input.target, input.reason]);
    assert.deepEqual([result.before.value, result.after.value, result.current.value], [12, 32, 20]);
  }
}
assert.throws(() => change(open, reopened.thread.at(-1)), /Already open/);
for (const verdict of ['good', 'bad', 'undecided']) {
  const feedback = judge(history, { ...input, verdict });
  assert.equal(read(history, feedback, 'v3', 'v1').verdict, verdict);
  if (verdict === 'undecided') {
    for (const choice of choices.slice(0, 2)) assert.throws(() => preserve(history, feedback, person, choice), /Explicit verdict/);
  }
}

const prior = structuredClone({ history, reopened });
for (const choice of choices) {
  assert.throws(() => preserve(history, reopened, { ...person, by: agent }, choice), /Person required/);
}
const [example, rule, note] = choices.map((choice) => preserve(history, reopened, person, choice));
assert.equal(example.Example.version, 'v2');
assert.equal(example.Example['layout.gap'], 32);
assert.deepEqual(rule.proposal, { id: 'title-gap', feature: 'layout.gap', min: 28 });
assert.throws(() => preserve(history, reopened, person, { ...choices[1], min: 40 }), /conflicts/);
assert.deepEqual(note.Note, { id: 'spacing', about: 'title', text: choices[2].text });
assert.deepEqual({ history, reopened }, prior);

const changed = structuredClone(history);
changed.get('v3').elements.clear();
assert.equal(read(changed, reopened, 'v3', null).lapsed, true);
assert.equal(read(changed, resolved, 'v3', null).lapsed, false);
assert.throws(() => preserve(changed, reopened, person, choices[2]), /destination/);
changed.delete('v2');
const missing = read(changed, reopened, 'v2', null);
assert.equal(missing.availability.after, 'unavailable');
assert.equal(missing.after.value, 32);
assert.equal(missing.lapsed, false);
assert.throws(() => preserve(changed, reopened, person, choices[0]), /unavailable/);
assert.throws(() => judge(changed, input), /capture/);
assert.equal(read(history, reopened, 'v3', null).lapsed, false);
console.log('PASS #1272 · history, verdicts, adoption, reopening, preservation, deleted target, unavailable version');
