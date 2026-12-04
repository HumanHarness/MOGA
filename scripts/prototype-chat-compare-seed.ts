// PROTOTYPE (chat before/after, throwaway): adds a second, small turn to the seeded demo conversation, so the chat
// shows both a reply that changed a lot (the remake, 40+ elements, like an orchestrator's run) and one that changed
// two things.   node scripts/prototype-chat-compare-seed.ts <seeded dir>   (with the server stopped)
import fs from 'node:fs';
import path from 'node:path';
import { clipsSettled, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';

const dir = process.argv[2]!;
const ctx = createContext(dir);
const file = path.join(dir, 'chats', 'cdemo0001.json');
const chat = JSON.parse(fs.readFileSync(file, 'utf8'));
const checkpoint = history.checkpoint(ctx.project);
const agent = { ...ctx, surface: 'mcp' as const, by: { chat: 'cdemo0001', message: 'mdemo04' } };
await registry.run('set_props', { composition: 'teaser', element: 'kicker', props: { y: 380 }, message: '副标题上移，和标题拉开' }, agent);
await registry.run('set_props', { composition: 'teaser', element: 'url', props: { opacity: 0.6 }, message: '结尾网址调淡' }, agent);
const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
chat.messages.push(
  { id: 'mdemo03', role: 'user', text: '开头的小标题再往上一点，结尾网址淡一点', at: at(5) },
  {
    id: 'mdemo04',
    role: 'agent',
    text: '小标题往上挪到 380，和主标题之间留出呼吸；结尾网址透明度调到 0.6，不和 logo 抢。',
    at: at(4),
    status: 'done',
    checkpoint,
    tools: [
      { name: 'set_props', input: { composition: 'teaser', element: 'kicker' }, ok: true, at: 0 },
      { name: 'set_props', input: { composition: 'teaser', element: 'url' }, ok: true, at: 0 },
    ],
    usage: { input: 9120, output: 210, ms: 8200 },
  },
);
fs.writeFileSync(file, JSON.stringify(chat, null, 2));
await clipsSettled();
await ctx.renderer.close();
console.log('ok');
