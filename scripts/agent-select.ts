// Which operation an agent reaches for (DP8), measured live: one request per message, using the actual file tools and catalog
// with DeepSeek on OpenCode Go or OpenRouter (BENCH_PROVIDER=openrouter). A hit is the right one named in the first
// step (load_tools, run or a direct call). Run it before and after changing the toolset or load_tools' catalog.
//   pnpm bench:select     (behind a proxy: NODE_USE_ENV_PROXY=1)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { benchKey } from './bench-key.ts';
import { FILE_TOOLS } from '../agent/files.ts';
import { PROVIDERS } from '../agent/providers.ts';
import { createContext } from '../ops/context.ts';
import { Chats } from '../agent/chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { toolset, LOAD, RUN } from '../agent/toolset.ts';
import { DEEPSEEK } from '../agent/engines.ts';
const CASES: [string, string[]][] = [
  ['把这个合成改成竖屏 9:16', ['read', 'edit']],
  ['把这个合成做成有纵深的 3D 空间，卡片从远处飞到镜头前，带景深模糊', ['read', 'edit']],
  ['焦点从标题慢慢拉到 hero 卡片上', ['read', 'edit']],
  ['给视频加一段背景音乐，用 media/music.mp3', ['read', 'edit']],
  ['导出成 mp4 视频', ['render']],
  ['这个按钮的动画不错，记下来当好例子', ['mark_example']],
  ['在 3 秒这里留个批注：字太小', ['note']],
  ['第一条批注已经改好了，标记为已解决', ['note']],
  ['看看最近都改了哪些版本', ['history']],
  ['从 MOGA Hub 装一个 price-ticker 组件', ['hub_import']],
  ['新建一个 30 秒的竖屏合成，叫 reel', ['write']],
  ['把 ~/Movies/ref.mp4 这个视频作为参考加进项目', ['link_reference', 'import_file']],
  ['把一个会转的环形进度条写成可复用的 TSX 合成', ['write']],
  ['把英文翻译补上', ['ls', 'read', 'write', 'edit']],
  ['用一个模板做片头', ['search', 'ls', 'read']],
  ['根据我之前的好坏评价，总结出规则', ['distill', 'cases']],
  ['参考 https://example.com 这个网站的风格', ['add_site']],
  ['对比一下这段和参考视频的节奏', ['compare']],
  ['把 teaser 嵌进 promo 这个合成里', ['read', 'edit', 'lookup']],
  ['把三张卡片依次出场，每张间隔 0.1 秒', ['read', 'edit']],
  ['加一个 three.js 的 3D 旋转地球', ['write', 'read', 'edit']],
  ['读一下 brief 这份文档里讲价格的那一页', ['read_document', 'lookup']],
];
const via = PROVIDERS.find((p) => p.id === (process.env.BENCH_PROVIDER === 'openrouter' ? 'openrouter' : 'opencode-go'))!;
const key = benchKey(via.env!);
if (!key) throw new Error('set ' + via.env);
const REPO = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sel-'));
process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes('/out') });
await registry.run('convert_project', {}, createContext(dir));
const p = new Project(dir);
const chats = new Chats(p, REPO);
const all = [...FILE_TOOLS, ...registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input }))];
const available = toolset(all);
for (const [, want] of CASES) for (const name of want) if (!available.has(name)) throw new Error('Unreachable benchmark target ' + name);
let hit = 0,
  input = 0;
const miss: string[] = [];
const one = async ([text, want]: [string, string[]]) => {
  const c = chats.create('deepseek', 'teaser');
  const set = toolset(all, text);
  const msg = (chats as any).compose(c, { id: 'm', role: 'user', text, at: '' }, false);
  const body = {
    model: via.id === 'openrouter' ? 'deepseek/' + DEEPSEEK.model : DEEPSEEK.model,
    messages: [
      { role: 'system', content: (chats as any).system(c) },
      { role: 'user', content: msg },
    ],
    tools: set.functions(),
    tool_choice: 'auto',
  };
  for (let k = 0; ; k++) {
    const r = await fetch(`${via.id === 'openrouter' ? via.url : DEEPSEEK.url}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-opencode-session': `moga-select-${c.id}` },
      body: JSON.stringify(body),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (k < 4) {
        await new Promise((ok) => setTimeout(ok, 5000));
        continue;
      }
      throw new Error(JSON.stringify(j).slice(0, 300));
    }
    input += j.usage?.prompt_tokens ?? 0;
    const calls = (j.choices?.[0]?.message?.tool_calls ?? []) as any[];
    const named = calls.flatMap((t) => {
      const a = JSON.parse(t.function.arguments || '{}');
      return t.function.name === LOAD ? (a.names ?? []) : t.function.name === RUN ? [a.name] : [t.function.name];
    });
    const ok = named.some((n: string) => want.includes(n));
    if (ok) hit++;
    else miss.push(`${text} → ${named.join(',') || '(no call)'}`);
    return;
  }
};
const queue = [...CASES];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) await one(queue.shift()!);
  }),
);
console.log(
  `hit ${hit}/${CASES.length}  input ${input}  catalog ${
    JSON.stringify(
      toolset(all, '')
        .functions()
        .find((f) => f.function.name === LOAD),
    ).length
  }`,
);
for (const m of miss) console.log('  miss', m);
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
