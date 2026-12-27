// A model that takes its time, for the Studio's tests of a reply streaming in: an OpenAI chat API stub whose every
// answer comes after a pause, each step a paragraph and one search of the project, until the last step answers alone.
//   node scripts/slow-model.ts [--port 8797, 0 for a free one] [--steps 12] [--ms 700]
// then serve the project with MOGA_AGENT_URL=http://127.0.0.1:8797/v1 OPENCODE_GO_API_KEY=stub
import http from 'node:http';
import { listenFree } from '../ops/ports.ts';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : Number(process.argv[i + 1]);
};
const PORT = arg('port', 8797);
const STEPS = arg('steps', 12);
const MS = arg('ms', 700);
const PARAGRAPH = '这一步先看看工程里有哪些合成，再决定下一步怎么改。'.repeat(6);

const server = http.createServer(async (req, res) => {
  // the models it has, as the Studio lists them
  if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'deepseek-v4.1-flash' }] }));
  let body = '';
  for await (const c of req) body += c;
  const { messages = [] } = JSON.parse(body || '{}') as { messages?: { role: string }[] };
  // the steps taken so far in this turn: the tool answers since the person's last message
  const last = messages.findLastIndex((m) => m.role === 'user');
  const step = messages.slice(last + 1).filter((m) => m.role === 'tool').length;
  await new Promise((r) => setTimeout(r, MS));
  const message =
    step < STEPS
      ? {
          role: 'assistant',
          content: `第 ${step + 1} 步。${PARAGRAPH}`,
          tool_calls: [{ id: `call${step}`, type: 'function', function: { name: 'search', arguments: JSON.stringify({ q: 'title' }) } }],
        }
      : { role: 'assistant', content: '看完了。' };
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }));
});
const says = (port: number) => console.log(`slow model on http://127.0.0.1:${port}/v1`);
if (PORT) server.listen(PORT, '127.0.0.1', () => says(PORT));
else says(await listenFree(server));
