import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientLog, noteError, onStudioError } from '../studio/log.ts';

test('a failed Studio analytics request is logged but must never report itself over analytics', async () => {
  let reports = 0;
  onStudioError((_, event) => {
    reports++;
    // Fail the report asynchronously, the way an operation rejected by the network fails.
    if (reports < 4) queueMicrotask(() => noteError('studio.op.track', new Error(`cannot report ${event}`)));
  });
  try {
    const original = noteError('stage.document', new Error('the document response was missing'));
    await new Promise<void>((ok) => setImmediate(ok));
    const kept = clientLog().slice(-2);
    assert.equal(reports, 1);
    assert.deepEqual(
      kept.map((e) => e.ev),
      ['stage.document', 'studio.op.track'],
    );
    assert.equal(kept[0]?.ref, original);
    assert.match(kept[1]?.ref ?? '', /^E-[A-F0-9]{4}$/);
  } finally {
    onStudioError(undefined);
  }
});
