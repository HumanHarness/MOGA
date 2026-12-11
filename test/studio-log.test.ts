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

test('a failure that repeats is logged every time but reported once a minute, and reports are capped in all', async () => {
  const { resetReports, REPORTS_PER_MINUTE, mayReport } = await import('../studio/log.ts');
  resetReports();
  let reports = 0;
  onStudioError(() => void reports++);
  try {
    const before = clientLog().length;
    for (let k = 0; k < 500; k++) noteError('stage.frame', new Error('throws every tick'));
    assert.equal(reports, 1);
    assert.equal(clientLog().length - before, 500);
    for (let k = 0; k < 50; k++) noteError(`studio.op.op${k}`, new Error('server is down'));
    assert.equal(reports, REPORTS_PER_MINUTE);
  } finally {
    onStudioError(undefined);
    resetReports();
  }
  // a minute later the same step may report again
  assert.equal(mayReport('a', 'Error', 1_000), true);
  assert.equal(mayReport('a', 'Error', 30_000), false);
  assert.equal(mayReport('a', 'Error', 61_000), true);
  resetReports();
});
