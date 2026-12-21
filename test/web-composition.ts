import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { operationBody } from '../studio/operation-client.ts';

export const op = (page: Page, name: string, input: object) =>
  page.evaluate(
    async ([n, i]) => (await fetch(`/api/ops/${n}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(i) })).json(),
    [name, input] as const,
  ) as Promise<{ ok: boolean; applied?: boolean; result: any; error?: string; code?: string }>;

export async function openText(page: Page, path: string) {
  const read = await op(page, 'read_tsx', { path });
  assert.ok(read.ok, read.error);
  const { text, origin }: { text: string; origin: string } = read.result;
  assert.match(origin, /\S/);
  return {
    text,
    say: (element: string, text: string) =>
      op(page, 'set_tsx_attr', operationBody('set_tsx_attr', { path, element, attr: 'text', value: JSON.stringify(text), ifOrigin: origin })),
  };
}
