// The converter over the space of the JSON format (engine/space.ts, engine/space-check.ts, #1345): every feature an
// element can have, alone and with every other one at least once, converted beside its copy without it. A feature the
// stage draws that leaves the converted element unchanged, unreported, is a silent drop. The ones known today are in
// engine/space-known.json (written with the stage's word on each, `node engine/space-check.ts --mode all --stage
// --write-known`): a new one fails, and so does a known one that no longer happens, so the list only shrinks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COMMON_PROPS, TYPE_PROPS } from '../core/props.ts';
import { VALUES } from '../engine/space.ts';
import { KNOWN, batchesFor, check, knownKey } from '../engine/space-check.ts';

test('every prop core/props.ts lists has a value that shows, or says why it has none', () => {
  const props = new Set([...COMMON_PROPS, ...Object.values(TYPE_PROPS).flat()]);
  assert.deepEqual(
    [...props].filter((p) => !(p in VALUES)),
    [],
    'a prop the format gained: give it a value in engine/space.ts VALUES, so the converter is checked on it',
  );
});

test('no feature is dropped silently beyond the known ones, and every known one still is', async () => {
  const known = JSON.parse(fs.readFileSync(KNOWN, 'utf8')) as {
    seed: number;
    dropped: string[];
    inert: string[];
  };
  const r = await check(batchesFor('all', known.seed));
  assert.deepEqual(r.failed, []);
  const seen = new Set(r.drops.map(knownKey));
  const allowed = new Set([...known.dropped, ...known.inert]);
  assert.deepEqual(
    [...seen].filter((k) => !allowed.has(k)).sort(),
    [],
    'new silent drops: convert them, or report them in convert.json missing (then rerun --write-known if the stage draws none of them)',
  );
  assert.deepEqual(
    known.dropped.filter((k) => !seen.has(k)),
    [],
    'fixed: take these out of engine/space-known.json (node engine/space-check.ts --mode all --stage --write-known)',
  );
});
