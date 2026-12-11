import { expect, open, test } from 'nsh/test';

test('Hono sends the operation to the current project with a JSON body', async () => {
  const url = 'http://127.0.0.1:8790/p/p0123456789/api/ops/indexed_folders';
  const app = await open('./operation-rpc-entry.tsx', {
    network: { [`POST ${url}`]: { body: { ok: true, result: ['films'] } } },
  });
  await app.waitFor('text:films');
  const request = app.requests().find((r) => r.url === url);
  expect(request?.method).toBe('POST');
  expect(request?.body).toBe('{}');
  expect(Object.entries(request?.headers ?? {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1]).toBe('application/json');
});
