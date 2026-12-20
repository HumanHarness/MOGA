import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelDownload, downloadGroup, listDownloads, type Download } from '../ops/download.ts';
import { moveJob } from '../studio/features/import-job.ts';

test('queued groups can finish directly and keep one final revision despite late child progress', () => {
  for (const cancel of [false, true]) {
    const events: Download[] = [];
    const group = downloadGroup('later:clip', 'clip', 4, { onProgress: (d) => events.push(d) });
    group.childStatus('queued');
    if (cancel) cancelDownload(group.id);
    group.end(cancel ? group.signal.reason : undefined);
    const final = events.at(-1)!;
    const status = cancel ? 'cancelled' : 'done';
    assert.equal(final.status, moveJob('clip', 'queued', status));
    assert.deepEqual(
      listDownloads().find((d) => d.id === group.id),
      final,
    );
    group.childStatus('downloading');
    group.add(4);
    group.total(8);
    group.end();
    assert.deepEqual(
      events.map((d) => d.revision),
      [1, 2, 3],
    );
    assert.deepEqual(
      listDownloads().filter((d) => d.id === group.id),
      [final],
    );
  }
});
