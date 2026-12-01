// A demo project for the Studio's pictures and usability runs: the Tobs example plus judged examples, a template,
// review notes, a reference video with a mark, and a conversation with messages (written, not generated, so no model
// is needed). Prints the project's folder.
//   node scripts/studio-seed.ts [--reference <video>]   then   node cli/moga.ts serve --project <dir> --port 8790
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clipsSettled, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const flag = process.argv.indexOf('--reference');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-studio-'));
// the demo is the plain Studio: the example's plugin panel (a sample of the plugin API) stays out of it
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}plugins`) });
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

// the library's dimensions, and feedback said before (reused by typing a few letters)
for (const id of ['可读性', '节奏', '品牌感']) await run('set_dimension', { id });
const good = await run('mark_example', {
  composition: 'teaser',
  scope: 'scene',
  scene: 'team',
  verdict: 'good',
  note: '三张卡片依次弹出，节奏刚好',
  phrases: ['节奏刚好'],
  scores: { 节奏: 5 },
  tags: ['cards'],
});
await run('mark_example', {
  composition: 'teaser',
  scope: 'frame',
  t: 2.2,
  verdict: 'bad',
  note: '标题停太久，最后半秒画面是死的',
  phrases: ['画面太简陋', '停太久'],
  scores: { 节奏: 2, 可读性: 4 },
  tags: ['title'],
});
// a complaint that speaks to a dimension: picking it scores that dimension low
const [late] = await run('list_phrases', { q: '停太久' });
await run('set_phrase', { id: late.id, dimension: '节奏' });
await run('mark_example', { composition: 'teaser', scope: 'layer', scene: 'endcard', layer: 'logo', verdict: 'good', note: '收尾 logo 放大落定很干净' });
const bad = await run('mark_example', {
  composition: 'teaser',
  scope: 'frame',
  t: 6.2,
  region: { x: 760, y: 560, w: 400, h: 160 },
  layers: ['cta'],
  verdict: 'bad',
  note: '按钮按下的时候形状来回变形，看着很晃。',
});
await run('promote_example', { id: good.id, name: 'cardTrio' });
await run('add_note', { composition: 'teaser', t: 0, to: 2.67, text: '标题出现太慢' });
await run('add_note', { composition: 'teaser', t: 2.2, text: '标题停太久，最后半秒画面是死的，提前接下一个动作', author: 'judge' });
// model findings to agree or disagree with: the model says what it sees, good as well as bad
await run('add_note', { composition: 'teaser', t: 3.4, scene: 'team', layer: 'card2', text: '三张卡片依次出场，节奏清楚', verdict: 'good', author: 'judge' });
await run('add_note', { composition: 'teaser', t: 9, scene: 'endcard', layer: 'logo', text: '结尾 logo 太小，看不清', verdict: 'bad', author: 'judge' });

// a reference: the one given, or a generated clip
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
const ref = path.join(dir, 'media', 'reference.mp4');
if (flag > 0) fs.copyFileSync(process.argv[flag + 1], ref.replace(/\.mp4$/, path.extname(process.argv[flag + 1])));
else execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8', '-pix_fmt', 'yuv420p', ref]);
const [r] = await run('list_references', {});
await run('mark_example', {
  scope: 'reference',
  reference: r.path,
  from: 1.5,
  to: 3,
  region: { x: Math.round(r.width * 0.1), y: Math.round(r.height * 0.2), w: Math.round(r.width * 0.4), h: Math.round(r.height * 0.4) },
  verdict: 'good',
  note: '@agent 这里卡片进场的节奏可以照着做',
});

// a named version, then the agent's changes in answer to the conversation below, kept in the history
await run('snapshot', { name: '给客户的第一版' });
const checkpoint = history.checkpoint(ctx.project);
const agent = { ...ctx, surface: 'mcp' as const, by: { chat: 'cdemo0001', message: 'mdemo02' } };
// two comments the agent worked on: one fix the person accepted (kept from then on), one waiting for their look
const press = await run('add_note', { composition: 'teaser', t: 6.2, scene: 'action', layer: 'cta', text: '按钮按下的时候形状来回变形' });
const small = await run('add_note', { composition: 'teaser', t: 9.2, scene: 'endcard', layer: 'logo', text: 'logo 再大一点，手机上看不清' });
await registry.run(
  'patch_composition',
  {
    name: 'teaser',
    patch: [{ op: 'replace', path: '/scenes/2/layers/1/motion/1', value: { use: 'press', at: 1.4, scale: 0.96 } }],
    message: '按下只缩放 0.96，圆角不变',
  },
  agent,
);
await registry.run('resolve_note', { composition: 'teaser', id: press.id, resolution: '按下只缩放 0.96，圆角不变' }, agent);
await run('review_note', { composition: 'teaser', id: press.id, verdict: 'accepted' });
await registry.run(
  'set_props',
  { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 200 }, message: '结尾 logo 放大到 200，看得清' },
  agent,
);
await registry.run('resolve_note', { composition: 'teaser', id: small.id, resolution: '放大到 200' }, agent);

// a conversation about the bad press, with the agent's answer
const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
fs.mkdirSync(path.join(dir, 'chats'), { recursive: true });
fs.writeFileSync(
  path.join(dir, 'chats', 'cdemo0001.json'),
  JSON.stringify(
    {
      id: 'cdemo0001',
      title: '这里按钮按下的时候形状来回变形，看着很晃',
      engine: 'deepseek',
      createdAt: at(30),
      messages: [
        {
          id: 'mdemo01',
          role: 'user',
          text: '这里按钮按下的时候形状来回变形，看着很晃',
          at: at(30),
          quotes: [{ kind: 'moment', composition: 'teaser', t: 6.2, region: { x: 760, y: 560, w: 400, h: 160 }, layers: ['cta'] }],
        },
        {
          id: 'mdemo02',
          role: 'agent',
          text: `记成反例了（${bad.id}）。按下时圆角从 full 弹到 medium 再弹回去，0.3 秒里变了三次形。我把按下改成只缩放 0.96，圆角不变，lint 也过了。`,
          at: at(29),
          status: 'done',
          checkpoint,
          tools: [
            { name: 'mark_example', input: { scope: 'frame', t: 6.2 }, ok: true },
            { name: 'patch_composition', input: { name: 'teaser' }, ok: true },
            { name: 'set_props', input: { layer: 'logo' }, ok: true },
          ],
        },
      ],
    },
    null,
    2,
  ),
);
// an agent outside MOGA (Claude Code over MCP, no conversation here) changed two things on its own: they wait for a
// look in the stack over the preview
const outsider = { ...ctx, surface: 'mcp' as const, client: 'claude-code', session: 'sdemo01' };
await registry.run(
  'set_props',
  { composition: 'teaser', scene: 'intro', layer: 'headline', props: { y: 470 }, message: '标题往上挪一点，给副标题留气口' },
  outsider,
);
await registry.run('set_props', { composition: 'teaser', scene: 'intro', layer: 'sub', props: { y: 640 }, message: '副标题往下挪' }, outsider);
await clipsSettled();
await ctx.renderer.close();
console.log(dir);
