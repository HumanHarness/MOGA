// More replies that changed the film, for the pictures of a reply's frames in the chat (studio/test/turn-frames.test.tsx),
// added to a demo seeded by studio-seed.ts: a second, small turn in its conversation (two elements), and an
// orchestrator's conversation whose assignment made the changes (the orchestrator changes nothing itself).
//   node scripts/studio-seed-turns.ts <seeded dir>   (before serving it)
import fs from 'node:fs';
import path from 'node:path';
import { clipsSettled, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';

const dir = process.argv[2]!;
const ctx = createContext(dir);
const chats = path.join(dir, 'chats');
const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
const write = (c: { id: string; [k: string]: unknown }) => fs.writeFileSync(path.join(chats, `${c.id}.json`), JSON.stringify(c, null, 2));
const as = (chat: string, message: string) => ({ ...ctx, surface: 'mcp' as const, by: { chat, message } });

// a small turn in the demo conversation
const demo = JSON.parse(fs.readFileSync(path.join(chats, 'cdemo0001.json'), 'utf8'));
let checkpoint = history.checkpoint(ctx.project);
await registry.run(
  'set_props',
  { composition: 'teaser', element: 'kicker', props: { y: 380 }, message: '小标题上移，和主标题拉开' },
  as('cdemo0001', 'mdemo04'),
);
await registry.run('set_props', { composition: 'teaser', element: 'url', props: { opacity: 0.6 }, message: '结尾网址调淡' }, as('cdemo0001', 'mdemo04'));
demo.messages.push(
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
write(demo);

// an orchestrator hands the end card to an assignment, which changes it; the orchestrator answers from its report
checkpoint = history.checkpoint(ctx.project);
await registry.run('set_props', { composition: 'teaser', element: 'logo', props: { fontSize: 280 }, message: 'logo 放大到 280' }, as('cdemo0003', 'mdemo22'));
await registry.run('set_props', { composition: 'teaser', element: 'url', props: { y: 760 }, message: '网址下移，离 logo 远一点' }, as('cdemo0003', 'mdemo22'));
const after = history.checkpoint(ctx.project);
write({
  id: 'cdemo0002',
  title: '片尾再精神一点',
  engine: 'deepseek',
  orchestrator: true,
  createdAt: at(3),
  messages: [
    { id: 'mdemo11', role: 'user', text: '片尾再精神一点，logo 和网址一起调', at: at(3), to: [{ chat: 'cdemo0003', title: '片尾', how: 'started' }] },
    { id: 'mdemo12', role: 'agent', text: '交给「片尾」去改 logo 和网址，改完告诉你。', at: at(3), status: 'done', checkpoint },
    { id: 'mdemo13', role: 'user', text: '片尾：done', at: at(2), from: 'report', reports: [{ chat: 'cdemo0003', title: '片尾', status: 'done' }] },
    { id: 'mdemo14', role: 'agent', text: '片尾改好了：logo 放大到 280，网址下移到 760，和 logo 拉开距离。', at: at(2), status: 'done', checkpoint: after },
  ],
});
write({
  id: 'cdemo0003',
  title: '片尾',
  engine: 'deepseek',
  parent: 'cdemo0002',
  brief: '片尾 logo 和网址',
  createdAt: at(3),
  messages: [
    { id: 'mdemo21', role: 'user', text: '把片尾 logo 放大，网址离远一点', at: at(3), from: 'orchestrator' },
    { id: 'mdemo22', role: 'agent', text: 'logo 放大到 280，网址下移到 760。', at: at(2), status: 'done', checkpoint },
  ],
});
await clipsSettled();
await ctx.renderer.close();
console.log(dir);
