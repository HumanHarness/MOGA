import { expect, open, test } from 'nsh/test';

const url = (project: string, op: string) => `http://127.0.0.1:8790/p/${project}/api/ops/${op}`;

test('token choices follow the project in each window, including when a window changes project', async () => {
  const tokens = (project: string, color: string) => ({
    body: {
      ok: true,
      result: [
        { ref: '{brand.color}', type: 'color', value: color, own: true, uses: 0 },
        { ref: `{font.${project}}`, type: 'fontFamily', value: 'Inter', own: true, uses: 0 },
      ],
    },
  });
  let mainReads = 0;
  const app = await open('./token-choices-entry.tsx', {
    platform: 'web',
    network: {
      [`POST ${url('first', 'list_tokens')}`]: (r) => tokens('first', r.body?.includes('main') && ++mainReads > 1 ? 'orange' : 'red'),
      [`POST ${url('second', 'list_tokens')}`]: tokens('second', 'green'),
      [`POST ${url('third', 'list_tokens')}`]: tokens('third', 'blue'),
      [`POST ${url('first', 'list_fonts')}`]: { body: { ok: true, result: { bundled: ['sans', 'serif', 'mono', 'flex'], system: ['Inter'] } } },
    },
  });
  await app.waitFor('text:red');
  await app.waitFor('text:green');
  await app.waitFor('text:{font.first},sans,serif,mono,flex,Inter');
  const calls = (project: string, op: string) => app.requests().filter((r) => r.url === url(project, op));
  await app.keyboard.press('f6');
  await app.waitFor('text:orange');
  expect(calls('first', 'list_tokens').length).toBe(4);
  expect(calls('first', 'list_tokens').filter((r) => r.body === '{"composition":"main"}').length).toBe(2);
  expect(calls('second', 'list_tokens').length).toBe(1);
  await app.keyboard.press('f7');
  await app.waitFor('text:blue');
  await app.waitFor('text:{font.third},sans,serif,mono,flex,Inter');
  expect(app.texts()).toContain('green');
  expect(calls('third', 'list_fonts').length).toBe(0);
});

test('holding a token previews it and releasing it writes and reloads its originating window', async () => {
  let color = 'red';
  const tokens = (value: string) => ({ body: { ok: true, result: [{ ref: '{brand.color}', type: 'color', value, own: true, uses: 0 }] } });
  const app = await open('./token-choices-entry.tsx', {
    platform: 'web',
    network: {
      [`POST ${url('first', 'list_tokens')}`]: () => tokens(color),
      [`POST ${url('second', 'list_tokens')}`]: tokens('green'),
      [`POST ${url('first', 'list_fonts')}`]: { body: { ok: true, result: { bundled: [], system: [] } } },
      [`POST ${url('first', 'put_token')}`]: (r) => {
        color = JSON.parse(r.body!).value;
        return { body: { ok: true, result: { token: '{brand.color}', uses: 0 } } };
      },
    },
  });
  await app.waitFor('text:red');
  await app.waitFor('text:green');
  const writes = () => app.requests().filter((r) => r.url.endsWith('/api/ops/put_token'));
  await app.keyboard.press('f8');
  await app.waitFor('text:orange');
  expect(writes().length).toBe(0);
  await app.keyboard.press('f9');
  await app.waitFor('text:released');
  await app.waitFor('text:blue');
  expect(writes().map((r) => r.url)).toEqual([url('first', 'put_token')]);
  expect(app.requests().filter((r) => r.url === url('second', 'list_tokens')).length).toBe(1);
});
