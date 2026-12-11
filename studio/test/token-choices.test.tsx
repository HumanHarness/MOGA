import { expect, open, test } from 'nsh/test';

test('token choices follow the project in each window, including when a window changes project', async () => {
  const url = (project: string, op: string) => `http://127.0.0.1:8790/p/${project}/api/ops/${op}`;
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
