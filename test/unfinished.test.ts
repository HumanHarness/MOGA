// A reply that announces its next step and calls nothing does not end the turn: DeepSeek ended Studio turns on
// "现在按 1920×1080 / 60fps 渲染成片到 out/final.mp4。" and "Fixing and adding tunable params so later tweaks stay small:",
// and the film was never exported. The turn is sent on (at most GO_ON times); a reply that reports what was done ends it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiTurn, STEPS } from '../agent/api-chat.ts';
import { announced, GO_ON } from '../agent/unfinished.ts';

test('a reply that ends on the step it is about to take is announced; one that reports or asks is not', () => {
  for (const said of [
    '30 秒 Flowly 介绍片已搭好：开场「钱都去哪了？」逐字打出。配了平缓的电子底乐。现在按 1920×1080 / 60fps 渲染成片到 out/final.mp4。',
    'Found it — a duplicate `const deck` broke the module.\n\nThe error overlay paid off — `Color.copy(string)` produced NaN. Fixing and adding tunable params so later tweaks stay small:',
    "Code layers don't render in this renderer — I'll rebuild the ring natively with shapes and a stepped counter.",
    '接下来渲染整片并检查。',
    '下面导出成片…',
    'Now rendering the final cut to out/final.mp4.',
    'Rendering the final cut now.',
    'Let me check the render.',
  ])
    assert.equal(announced(said), true, said);
  for (const said of [
    '做完了，成片已导出到 **out/final.mp4**（1920×1080、60fps、50 秒、H.264，ffprobe 通过）。',
    '现在片子已经导出好了。',
    '接下来你可以换一首配乐。',
    '要不要再加一段结尾？',
    'Now the title fades in at 2 s and holds to the end.',
    'Next you could add a voice-over.',
    '- 34.6s：最后一颗光点收到中心，「12 月 12 日发售」静置到 45s。',
    '',
    null,
  ])
    assert.equal(announced(said), false, String(said));
});

const api = { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' as const };
const turn = { system: 's', conversation: 'go-on', projectDir: '', repo: '' };
const call = (name: string, args: unknown) => ({
  role: 'assistant',
  content: null,
  tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});
function serve(t: any, replies: { message: unknown; finish_reason?: string }[]) {
  const asked: any[] = [];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    const r = replies[asked.length - 1] ?? { message: { role: 'assistant', content: '(no more)' } };
    return Response.json({ choices: [{ message: r.message, finish_reason: r.finish_reason ?? 'stop' }] });
  });
  return asked;
}
const tools = () => {
  const ran: string[] = [];
  return {
    ran,
    list: async () => [{ name: 'render', inputSchema: { type: 'object' } }],
    call: async (name: string) => (ran.push(name), { ok: true, text: '{"file":"out/final.mp4"}' }),
    close() {},
  };
};

test('a turn that stops on an announced step goes on and takes it', async (t) => {
  const asked = serve(t, [
    { message: { role: 'assistant', content: '片子搭好了。现在按 1920×1080 / 60fps 渲染成片到 out/final.mp4。' } },
    { message: call('render', { composition: 'main', output: 'out/final.mp4' }) },
    { message: { role: 'assistant', content: '导出好了：out/final.mp4。' } },
  ]);
  const ts = tools();
  const r = await apiTurn(api, ts, { ...turn, prompt: '做完后导出到 out/final.mp4' }, () => {});
  assert.deepEqual(ts.ran, ['render']);
  assert.equal(asked.length, 3);
  assert.match(asked[1].messages.at(-1).content, /announced a next step but called no tool/);
  assert.match(r.text, /导出好了/);
});

test('a reply that reports what was done ends the turn at once', async (t) => {
  const asked = serve(t, [{ message: { role: 'assistant', content: '做完了，成片已导出到 out/final.mp4。' } }]);
  await apiTurn(api, tools(), { ...turn, prompt: 'p' }, () => {});
  assert.equal(asked.length, 1);
});

test(`a turn is sent on at most ${GO_ON} times`, async (t) => {
  const asked = serve(
    t,
    Array.from({ length: 6 }, () => ({ message: { role: 'assistant', content: '接下来渲染整片。' } })),
  );
  await apiTurn(api, tools(), { ...turn, prompt: 'p' }, () => {});
  assert.equal(asked.length, GO_ON + 1);
});

test('a reply cut off at the length limit goes on', async (t) => {
  const asked = serve(t, [
    { message: { role: 'assistant', content: '片子分三段，第一段' }, finish_reason: 'length' },
    { message: { role: 'assistant', content: '做完了。' } },
  ]);
  const r = await apiTurn(api, tools(), { ...turn, prompt: 'p' }, () => {});
  assert.equal(asked.length, 2);
  assert.match(asked[1].messages.at(-1).content, /cut off/);
  assert.match(r.text, /第一段[\s\S]*做完了/);
});

test('a turn that runs out of steps says so at the end of its reply', async (t) => {
  const asked = serve(
    t,
    Array.from({ length: STEPS + 5 }, (_, k) => ({ message: { ...call('render', { k }), content: k ? null : "Now I'll build the film." } })),
  );
  const r = await apiTurn(api, tools(), { ...turn, prompt: 'p' }, () => {});
  assert.equal(asked.length, STEPS);
  assert.match(r.text, /^Now I'll build the film\.\n\n\(stopped after \d+ steps before finishing/);
});
