import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsonReply, operationResult, retryReadReply, UnreadableOpReply } from '../studio/op-reply.ts';

const describe = (status: number) => `No complete job status (HTTP ${status})`;
const response = (body: string | null, status = 200) => new Response(body, { status });

test('the export continues with the same job after empty and truncated status replies', async () => {
  const answers = [response(null), response('{"ok":'), response('{"ok":true,"result":{"id":"render-1","status":"done"}}')];
  const delays: number[] = [];
  const result = await retryReadReply(
    () => operationResult(answers.shift()!, describe),
    async (ms) => void delays.push(ms),
  );
  assert.deepEqual(result, { id: 'render-1', status: 'done' });
  assert.deepEqual(delays, [400, 800]);
});

test('read-only retry is bounded and preserves the operation and HTTP status of the failure', async () => {
  let reads = 0;
  await assert.rejects(
    retryReadReply(
      () => {
        reads++;
        return operationResult(response('<html>Unavailable</html>', 503), describe);
      },
      async () => {},
    ),
    { message: 'No complete job status (HTTP 503)' },
  );
  assert.equal(reads, 3);
});

test('authoritative operation failures and unreadable client errors are not retried', async () => {
  const noWait = async () => assert.fail('not a transient reply');
  await assert.rejects(
    retryReadReply(() => operationResult(response('{"ok":false,"error":"job not found","ref":"E-ABCD"}', 400), describe), noWait),
    { message: 'job not found', ref: 'E-ABCD' },
  );
  await assert.rejects(
    retryReadReply(() => operationResult(response(null, 401), describe), noWait),
    (error: unknown) => error instanceof UnreadableOpReply && error.message === 'No complete job status (HTTP 401)',
  );
});

test('successful no-result operations still work and an unrelated JSON response cannot look successful', async () => {
  assert.equal(await operationResult(response('{"ok":true}'), describe), undefined);
  await assert.rejects(operationResult(response('{"id":"not-an-envelope"}'), describe), { message: 'No complete job status (HTTP 200)' });
});

test('a fresh preview can recover its document, while an obsolete load never re-requests it', async () => {
  const answers = [response(null), response('{"doc":{"greeting":"hello"}}')];
  const read = () => jsonReply(answers.shift()!, describe);
  assert.deepEqual(await retryReadReply(read, async () => {}), { doc: { greeting: 'hello' } });
  let current = true;
  let reads = 0;
  const obsolete = () => {
    reads++;
    return jsonReply(response(null), describe);
  };
  await assert.rejects(
    retryReadReply(
      obsolete,
      async () => void (current = false),
      () => current,
    ),
    UnreadableOpReply,
  );
  assert.equal(reads, 1);
});
