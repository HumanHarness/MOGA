// Layout guide A/B, measured live: the agent writes new components (pricing cards, a title, a row of numbers) and a
// two-part piece where one element travels across the cut, each in a fresh conversation on a fresh copy of
// examples/motion, with the newest DeepSeek on OpenCode Go. Arm "before" is main's skills; arm "after" adds the
// responsive-layout guide and the component skill's layout bullet (copied into the project's skills/ from the branch
// that has them, BENCH_SKILLS_REF, default origin/claude/project-thread-mjgu3i).
// Run it from a checkout without the guide in skills/ (main before it lands), or arm "before" sees it too.
// Each result is then stressed: locales/en.json gives every source string a long English translation, and lint runs in
// Chinese and in English (layout/overflow inside components, text/too-small, i18n/missing).
//   node scripts/agent-layout-ab.ts [reps] [arms]     (OPENCODE_GO_API_KEY; behind a proxy NODE_USE_ENV_PROXY=1)
//   BENCH_TASKS=pricing,stats  only those;  BENCH_TIMEOUT=900  seconds a turn may take
// Writes out/bench/agent-layout-ab.json and, per turn, out/bench/layout-ab/<rep>-<task>-<arm>-<lang>.png (a still at
// rest) with the project's components and composition beside them.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { layerProps } from '../core/core.ts';
import { priceOf } from '../ops/pricing.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const REPS = Number(process.argv[2]) || 2;
const ARMS = (process.argv[3] || 'before,after').split(',');
const TIMEOUT = Number(process.env.BENCH_TIMEOUT || 900) * 1000;
const REF = process.env.BENCH_SKILLS_REF || 'origin/claude/project-thread-mjgu3i';
const OUT = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-layout-ab.json'));
const SHOTS = path.join(path.dirname(OUT), 'layout-ab');
const show = (file: string) =>
  execFileSync('git', ['show', `${REF}:${file}`], {
    cwd: REPO,
    encoding: 'utf8',
  });
const AFTER_SKILLS = {
  'responsive-layout': show('skills/responsive-layout/SKILL.md'),
  component: show('skills/component/SKILL.md'),
};

type Task = {
  id: string;
  text: string;
  /** the tag the task asks for (its folder must exist and be used), or none */
  tag?: string;
  /** words that must show (in a component's attrs or a text element) */
  words: string[];
  /** source string → a long English translation (the stress) */
  en: Record<string, string>;
  /** a moment every part has landed and holds */
  rest: number;
  /** an extra check on the compiled composition: a reason it misses, or true */
  check?: (p: Project) => string | true;
};

const TASKS: Task[] = [
  {
    id: 'pricing',
    tag: 'plan-cards',
    rest: 4.2,
    text: '新建一个项目组件 plan-cards：三张价格卡片横排，分别是「免费」¥0、「专业版」¥68/月、「团队版」¥198/月；每张卡片有名称、价格、三条功能点和一个按钮。免费：「3 个项目」「基础导出」「社区支持」，按钮「开始使用」；专业版：「无限项目」「4K 导出」「优先支持」，按钮「升级」；团队版：「团队空间」「权限管理」「专属顾问」，按钮「联系我们」。卡片依次弹入。放进 task 合成，5 秒，铺满画面。文字之后要翻译成英文。',
    words: ['免费', '专业版', '团队版', '开始使用', '联系我们'],
    en: {
      免费: 'Free forever',
      专业版: 'Professional',
      团队版: 'Team and Enterprise',
      '3 个项目': 'Up to three projects in your workspace',
      基础导出: 'Standard-definition export to MP4 and GIF',
      社区支持: 'Help from the community forum',
      开始使用: 'Get started for free',
      无限项目: 'Unlimited projects and compositions',
      '4K 导出': 'Export in 4K at sixty frames per second',
      优先支持: 'Priority email and chat support',
      升级: 'Upgrade to Professional',
      团队空间: 'Shared team workspaces with version history',
      权限管理: 'Roles, permissions and single sign-on',
      专属顾问: 'A dedicated customer success manager',
      联系我们: 'Talk to our sales team',
      '/月': '/month, billed annually',
    },
  },
  {
    id: 'headline',
    tag: 'hero-title',
    rest: 3.4,
    text: '新建一个项目组件 hero-title：上面一个小 kicker，然后主标题、副标题，最下面一排 3 个标签 chip，依次入场。内容：kicker「新品发布」，标题「让每一帧都有意义」，副标题「一句话说清楚你的产品做什么」，标签「快」「准」「美」。放进 task 合成，4 秒，铺满画面。文字之后要翻译成英文。',
    words: ['新品发布', '让每一帧都有意义', '快'],
    en: {
      新品发布: 'Introducing our biggest launch of the year',
      让每一帧都有意义: 'Make every single frame of your story count',
      一句话说清楚你的产品做什么: 'Explain what your product does for people in one clear, memorable sentence',
      快: 'Remarkably fast',
      准: 'Frame-accurate',
      美: 'Beautiful by default',
    },
  },
  {
    id: 'stats',
    tag: 'metric-row',
    rest: 3.4,
    text: '新建一个项目组件 metric-row：一行 3 个数据，数字从 0 数到目标值，数字下面是标签：「月活用户」1250000、「平均响应」85 ms、「满意度」98%。放进 task 合成，4 秒，铺满画面。文字之后要翻译成英文。',
    words: ['月活用户', '平均响应', '满意度'],
    en: {
      月活用户: 'Monthly active users across all platforms',
      平均响应: 'Average response time worldwide',
      满意度: 'Customer satisfaction score',
      ms: 'milliseconds',
      ' ms': ' milliseconds',
    },
  },
  {
    id: 'handoff',
    rest: 6.4,
    text: '在 task 合成里做两个镜头：第一镜 0–3 秒，App 图标（圆角方块，里面一个字母 L）在画面中间放大出现，下面是名字「Lumen」；第二镜 3–7 秒，右侧三条功能逐条出现：「随手记」「自动整理」「全文搜索」，同时图标从中间连续移动、缩小到左上角并停在那里。图标要跨镜头连续移动，不能消失再出现。文字之后要翻译成英文。',
    words: ['Lumen', '随手记', '全文搜索'],
    en: {
      随手记: 'Capture a thought the moment you have it',
      自动整理: 'Notes that organise themselves automatically',
      全文搜索: 'Full-text search across every note and attachment',
    },
    check: (p) => {
      // something stays on screen from 2.5 s to 4.5 s and moves (the icon travelling across the cut)
      const c = p.compiled({ composition: 'task' });
      for (const g of c.groups)
        for (const l of g.layers) {
          if (l.start > 2.5 || l.end < 4.5 || l.type === 'audio') continue;
          const a = layerProps(l, 2.5 - l.start, c) as Record<string, number>,
            b = layerProps(l, 4.5 - l.start, c) as Record<string, number>;
          const moved = Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0)) > 100 || Math.abs((b.scale ?? 1) - (a.scale ?? 1)) > 0.2;
          if (moved && (a.opacity ?? 1) > 0.5 && (b.opacity ?? 1) > 0.5) return true;
        }
      return 'nothing stays on screen across the cut and moves';
    },
  },
];

// ---------------------------------------------------------------- measuring a turn
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  for (let k = 0; ; k++) {
    const r = await realFetch(url, {
      ...init,
      signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(180_000)]),
    }).catch((e: Error) => {
      if (k >= 2 || init?.signal?.aborted) throw e;
      return undefined;
    });
    if (!r) continue;
    if (r.status !== 429 || k >= 5) return r;
    await new Promise((ok) => setTimeout(ok, 15_000));
  }
}) as typeof fetch;

let requests: { input: number; cached: number; output: number }[] = [];
let answers: { tool: string; ok: boolean; ref?: string }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const r = await tools.call(name, input);
      const inner = name === 'run' ? (input as { name?: string; input?: unknown }) : undefined;
      // what it read: a lookup's refs or a file's path, to see whether it opened the guide
      answers.push({
        tool: inner ? `run:${inner.name}` : name,
        ok: r.ok,
        ref: JSON.stringify(inner?.input ?? input),
      });
      return r;
    },
  };
  return apiTurn(
    {
      url: DEEPSEEK.url,
      key,
      model: i.model ?? DEEPSEEK.model,
      provider: 'opencode-go',
    },
    measured,
    i,
    (e) => {
      if (e.kind === 'usage')
        requests.push({
          input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite,
          cached: e.usage.cacheRead,
          output: e.usage.output ?? 0,
        });
      on(e);
    },
  );
};

const price = priceOf(DEEPSEEK.model);
const fresh = async (arm: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-layout-ab-'));
  fs.cpSync(path.join(REPO, 'examples/motion'), dir, {
    recursive: true,
    filter: (s) => !s.includes(`${path.sep}out`),
  });
  // the films here are written in Chinese and translated to English (the example's own source language is English)
  const meta = path.join(dir, 'moga.json');
  fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta, 'utf8')), lang: 'zh' }, null, 2));
  const ctx = createContext(dir);
  await registry.run(
    'put_composition',
    {
      name: 'task',
      composition: {
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, theme: 'light' },
        elements: [],
      },
    },
    ctx,
  );
  if (arm === 'after')
    for (const [name, body] of Object.entries(AFTER_SKILLS)) {
      fs.mkdirSync(path.join(dir, 'skills', name), { recursive: true });
      fs.writeFileSync(path.join(dir, 'skills', name, 'SKILL.md'), body);
    }
  return { dir, ctx };
};
type Issue = {
  rule: string;
  severity: string;
  layer?: string;
  message?: string;
};
const lintIn = async (ctx: ReturnType<typeof createContext>, lang?: string) => {
  const r = (await registry.run('lint', { composition: 'task', render: true, ...(lang ? { lang } : {}) }, ctx).catch((e: Error) => ({ error: e.message }))) as {
    issues?: Issue[];
    error?: string;
  };
  return r.issues ?? [{ rule: 'lint-failed', severity: 'error', message: r.error }];
};
const errorsOf = (xs: Issue[]) => xs.filter((x) => x.severity === 'error').map((x) => `${x.rule}@${x.layer ?? ''}`);
const count = (xs: Issue[], rule: string) => xs.filter((x) => x.rule === rule).length;

const report: Record<string, unknown>[] = [];
fs.mkdirSync(SHOTS, { recursive: true });
{
  const { dir, ctx } = await fresh('before');
  await registry.run('lint', { composition: 'showcase', render: true }, ctx);
  fs.rmSync(dir, { recursive: true, force: true });
}
const FROM = Number(process.env.BENCH_FROM || 0);
for (let rep = FROM; rep < FROM + REPS; rep++)
  for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id)))
    for (const arm of ARMS) {
      const { dir, ctx } = await fresh(arm);
      const project = new Project(dir);
      const chats = new Chats(project, REPO);
      const chat = chats.create({ engine: 'deepseek' }, 'task');
      requests = [];
      answers = [];
      const t0 = Date.now();
      const timer = setTimeout(() => chats.stop(chat.id), TIMEOUT);
      let reply: { status?: string; error?: string; text?: string };
      try {
        ({ reply } = await chats.send({ chat: chat.id, text: task.text }));
      } catch (e) {
        reply = {
          status: 'error',
          error: e instanceof Error ? e.message : String(e),
        };
      }
      clearTimeout(timer);
      const s = Math.round((Date.now() - t0) / 100) / 10;

      // did it do what was asked
      const miss: string[] = [];
      const raw = fs.readFileSync(path.join(dir, 'compositions', 'task.json'), 'utf8');
      if (task.tag) {
        if (!fs.existsSync(path.join(dir, 'components', task.tag))) miss.push(`no component ${task.tag}`);
        if (!raw.includes(`"${task.tag}"`)) miss.push(`${task.tag} not used in task`);
      }
      const shown =
        raw +
        (task.tag && fs.existsSync(path.join(dir, 'components', task.tag))
          ? fs
              .readdirSync(path.join(dir, 'components', task.tag))
              .map((f) => fs.readFileSync(path.join(dir, 'components', task.tag!, f), 'utf8'))
              .join('')
          : '');
      for (const w of task.words) if (!shown.includes(w)) miss.push(`no "${w}"`);
      if (task.check) {
        try {
          const c = task.check(project);
          if (c !== true) miss.push(c);
        } catch (e) {
          miss.push(`check threw: ${e instanceof Error ? e.message : e}`);
        }
      }
      // as written, then in long English
      const zh = await lintIn(ctx);
      fs.mkdirSync(path.join(dir, 'locales'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'locales', 'en.json'), JSON.stringify(task.en, null, 2));
      const en = await lintIn(ctx, 'en');
      // stills at rest, both languages
      const base = `${rep}-${task.id}-${arm}`;
      for (const lang of ['zh', 'en']) {
        const r = (await registry
          .run(
            'still',
            {
              composition: 'task',
              t: [task.rest],
              ...(lang === 'en' ? { lang } : {}),
            },
            ctx,
          )
          .catch(() => [])) as { file: string }[];
        if (r[0]) fs.copyFileSync(path.resolve(dir, r[0].file), path.join(SHOTS, `${base}-${lang}.png`));
      }
      // whether the English stress reached the picture at all (words left out of the translatable props stay Chinese)
      const translated =
        ['zh', 'en'].map((l) => path.join(SHOTS, `${base}-${l}.png`)).every((f) => fs.existsSync(f)) &&
        !fs.readFileSync(path.join(SHOTS, `${base}-zh.png`)).equals(fs.readFileSync(path.join(SHOTS, `${base}-en.png`)));
      fs.cpSync(path.join(dir, 'components'), path.join(SHOTS, `${base}-components`), { recursive: true, filter: (f) => !/m3e-|node_modules/.test(f) });
      fs.copyFileSync(path.join(dir, 'compositions', 'task.json'), path.join(SHOTS, `${base}-task.json`));

      const input = requests.reduce((a, r) => a + r.input, 0);
      const cached = requests.reduce((a, r) => a + r.cached, 0);
      const output = requests.reduce((a, r) => a + r.output, 0);
      const cost = price ? ((input - cached) * price.input + cached * (price.cacheRead ?? price.input) + output * price.output) / 1e6 : null;
      const row = {
        rep,
        task: task.id,
        arm,
        checks: miss.length ? miss.join('; ') : true,
        zhErrors: errorsOf(zh),
        enErrors: errorsOf(en),
        enOverflow: count(en, 'layout/overflow'),
        enTooSmall: count(en, 'text/too-small'),
        enMissing: count(en, 'i18n/missing'),
        translated,
        readGuide: answers.some((a) => a.ref?.includes('responsive-layout')),
        s,
        requests: requests.length,
        tools: answers.map((a) => a.tool + (a.ok ? '' : '!')),
        failed: answers.filter((a) => !a.ok).length,
        input,
        cached,
        output,
        cost,
        status: reply.status,
        error: reply.error,
      };
      report.push(row);
      console.log(
        `${rep} ${task.id.padEnd(9)} ${arm.padEnd(6)} ${row.checks === true ? 'done' : 'MISS'} zhErr ${row.zhErrors.length} enErr ${row.enErrors.length} (overflow ${row.enOverflow}, small ${row.enTooSmall}, untranslated ${row.enMissing}) guide ${row.readGuide ? 'y' : 'n'} ${s}s ${requests.length} req $${cost?.toFixed(4)}`,
      );
      fs.writeFileSync(OUT, JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
      fs.rmSync(dir, { recursive: true, force: true });
    }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
console.log('\ntask      arm    done  zhErr enErr overflow small untransl  sec   req  $');
for (const task of [...TASKS.map((t) => t.id), null])
  for (const arm of ARMS) {
    const rs = report.filter((r) => (task === null || r.task === task) && r.arm === arm) as any[];
    if (!rs.length) continue;
    console.log(
      `${(task ?? 'ALL').padEnd(9)} ${arm.padEnd(6)} ${rs.filter((r) => r.checks === true).length}/${rs.length}  ${mean(rs.map((r) => r.zhErrors.length))
        .toFixed(1)
        .padStart(5)} ${mean(rs.map((r) => r.enErrors.length))
        .toFixed(1)
        .padStart(5)} ${mean(rs.map((r) => r.enOverflow))
        .toFixed(1)
        .padStart(8)} ${mean(rs.map((r) => r.enTooSmall))
        .toFixed(1)
        .padStart(5)} ${mean(rs.map((r) => r.enMissing))
        .toFixed(1)
        .padStart(8)} ${mean(rs.map((r) => r.s))
        .toFixed(0)
        .padStart(5)} ${mean(rs.map((r) => r.requests))
        .toFixed(0)
        .padStart(5)}  ${mean(rs.map((r) => r.cost ?? 0)).toFixed(4)}`,
    );
  }
process.exit(0);
