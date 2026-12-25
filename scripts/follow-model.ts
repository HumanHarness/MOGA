// A stand-in model for the follow-mode test (studio/test/follow.test.tsx): it looks at teaser at 1.5 s, then changes
// headline, then logo, then answers, each step a few seconds after the last, so the Studio can be watched following.
// Run it, then serve the seeded project with it as the DeepSeek engine's model:
//   node scripts/follow-model.ts &
//   MOGA_AGENT_URL=http://127.0.0.1:8799/v1 OPENCODE_GO_API_KEY=test node scripts/studio-bench.ts --project <seeded> --port 8790
import http from 'node:http';

const PORT = Number(process.env.PORT || 8799);
const STEP_MS = Number(process.env.STEP_MS || 2500);
/** The words that start a turn it answers; a turn counts its steps from the person's message that has them. */
const ASKED = '跟随测试';

type Msg = { role: string; content?: unknown };
const call = (id: string, name: string, input: unknown) => ({ id, type: 'function', function: { name: 'run', arguments: JSON.stringify({ name, input }) } });
const STEPS = [
  call('c1', 'look', { composition: 'teaser', t: 1.5 }),
  call('c2', 'edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { opacity: 0.98 } }] }),
  call('c3', 'edit_elements', { composition: 'teaser', elements: [{ element: 'logo', props: { opacity: 0.97 } }] }),
];

http
  .createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const json = (v: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    if (req.method === 'GET') return json({ data: [{ id: 'follow-model' }] });
    const messages = ((JSON.parse(body || '{}') as { messages?: Msg[] }).messages ?? []) as Msg[];
    const start = messages.map((m) => m.role === 'user' && JSON.stringify(m.content ?? '').includes(ASKED)).lastIndexOf(true);
    const step = messages.slice(start).filter((m) => m.role === 'tool').length;
    await new Promise((r) => setTimeout(r, STEP_MS));
    const next = STEPS[step];
    json({ choices: [{ message: next ? { role: 'assistant', content: null, tool_calls: [next] } : { role: 'assistant', content: '改好了：标题和 logo。' } }] });
  })
  .listen(PORT, '127.0.0.1');
