// Usability hill-climbing for the desktop Studio: a model plays a video creator with a goal, drives the real app
// through NSH's test steps (the web target, against a running `moga serve`), and we record how it went: steps,
// failed steps, where it got stuck (in its own words), time, whether the goal was reached (checked through MOGA's
// operations, not taken on its word) and a score. Run it per UI variant and compare the reports.
//   node scripts/studio-tester.ts [--task <id>] [--runs 1] [--max 16] [--server http://127.0.0.1:8790]
// Needs OPENCODE_GO_API_KEY (DeepSeek through OpenCode Go) and NSH on PATH (or /opt/nsh/bin).
// Reports land in out/usability/<time>/: report.json, report.md, and a picture per step.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const SERVER = arg('server', 'http://127.0.0.1:8790');
const MAX = +arg('max', '16');
const RUNS = +arg('runs', '1');
const ONLY = arg('task', '');
const MODEL = process.env.MOGA_TESTER_MODEL || 'deepseek-v4.1-flash';
const URL_ = (process.env.MOGA_AGENT_URL || 'https://opencode.ai/inference/go/v1').replace(/\/$/, '');

type Ex = { id: string; verdict: string; scope: string; layer?: string; layers?: string[]; asset?: string; track?: string; note: string };
type State = { examples: Ex[]; notes: { id: string; t: number; to?: number; text: string }[]; chats: { id: string; count: number }[] };
type Task = { id: string; goal: string; optimal: number; done: (before: State, after: State) => boolean };

async function op<T>(name: string, input: object = {}): Promise<T> {
  // an idle keep-alive socket can be closed under us: one more try on a fresh one
  try {
    return await opOnce<T>(name, input);
  } catch {
    await new Promise((r) => setTimeout(r, 500));
    return opOnce<T>(name, input);
  }
}
async function opOnce<T>(name: string, input: object = {}): Promise<T> {
  const r = await fetch(`${SERVER}/api/ops/${name}`, { method: 'POST', body: JSON.stringify(input) });
  const b = (await r.json()) as { ok: boolean; result: T; error?: string };
  if (!b.ok) throw new Error(b.error);
  return b.result;
}
async function state(): Promise<State> {
  const [examples, tl, chats] = await Promise.all([
    op<Ex[]>('list_examples'),
    op<{ notes: State['notes'] }>('timeline', { composition: 'teaser' }),
    op<State['chats']>('list_chats'),
  ]);
  return { examples, notes: tl.notes, chats };
}
const added = <T extends { id: string }>(a: T[], b: T[]) => b.filter((x) => !a.some((y) => y.id === x.id));

// What a creator does all day with the Studio: point at something and say what is wrong or right with it.
const TASKS: Task[] = [
  {
    id: 'bad-component',
    goal: '6.2 秒左右，画面下方的按钮按下时形状来回变形。把这个按钮标为「不好」，写上原因：按下时形状来回变形。',
    optimal: 5,
    done: (a, b) =>
      added(a.examples, b.examples).some((e) => e.verdict === 'bad' && (e.layer === 'cta' || e.layers?.includes('cta') || e.track === 'ctaButton')),
  },
  {
    id: 'comment-stretch',
    goal: '给 0 到 2 秒这一段（intro 场景）留一条批注：标题出现太慢。',
    optimal: 4,
    done: (a, b) => added(a.notes, b.notes).some((n) => n.to !== undefined && n.to > n.t && n.text.includes('太慢')),
  },
  {
    id: 'good-asset',
    goal: '单独打开素材 botCard 看一看，然后把这个素材整体标为「好」，写上：圆角和阴影刚好。',
    optimal: 6,
    done: (a, b) => added(a.examples, b.examples).some((e) => e.verdict === 'good' && (e.asset === 'botCard' || e.track === 'botCard')),
  },
  {
    id: 'ask-about-asset',
    goal: '在对话里 @ 素材 ctaButton，问 agent：这个素材被评价过几次好、几次不好？发出去。',
    optimal: 4,
    done: (a, b) => b.chats.some((c) => c.count > (a.chats.find((x) => x.id === c.id)?.count ?? 0)),
  },
];

// ---- the app, driven by replaying the steps so far (NSH takes a test's steps on standard input)
type Node = { role?: string | null; label?: string | null; name: string; disabled: boolean; selected: boolean; value?: string | null; children: Node[] };
function outline(n: Node | null, depth = 0, out: string[] = []): string[] {
  if (!n) return out;
  const bits = [n.role || 'view', JSON.stringify(n.label || n.name).slice(0, 80)];
  if (n.value) bits.push(`value=${JSON.stringify(n.value).slice(0, 60)}`);
  if (n.selected) bits.push('selected');
  if (n.disabled) bits.push('disabled');
  if (depth) out.push('  '.repeat(Math.min(depth - 1, 6)) + bits.join(' '));
  for (const c of n.children) outline(c, depth + 1, out);
  return out;
}
type Step = { action: 'press' | 'type' | 'drag' | 'scroll' | 'wait'; target?: string; text?: string; x?: number; y?: number };
const code = (s: Step) =>
  s.action === 'press'
    ? `await app.press(${JSON.stringify(s.target)})`
    : s.action === 'type'
      ? `await app.type(${JSON.stringify(s.target)}, ${JSON.stringify(s.text ?? '')})`
      : s.action === 'drag'
        ? `await app.drag(${JSON.stringify(s.target)}, { x: ${s.x ?? 0}, y: ${s.y ?? 0} })`
        : s.action === 'scroll'
          ? `await app.scroll(${JSON.stringify(s.target)}, ${s.y ?? 200})`
          : `await app.wait(1000)`;

function play(steps: Step[], shot: string): { ok: boolean; tree: string; error?: string; ms: number } {
  const lines = [
    // the step runner opens the app phone-sized: give it a desktop window
    `await app.setViewport(1440, 900)`,
    `await app.waitFor("id:stage", { timeout: 15000 })`,
    ...steps.map((s) => `${code(s)}; await app.wait(300)`),
    `await app.screenshot(${JSON.stringify(shot)})`,
    `console.log("__AX__" + JSON.stringify(app.accessibility()))`,
  ];
  const t0 = Date.now();
  const r = spawnSync('nsh', ['test', '--target', 'web', 'App.tsx'], {
    cwd: path.join(REPO, 'studio'),
    input: lines.join('\n') + '\n',
    encoding: 'utf8',
    env: { ...process.env, PATH: `/opt/nsh/bin:${process.env.PATH}` },
    timeout: 180000,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const ax = out.split('\n').find((l) => l.includes('__AX__'));
  const tree = ax ? outline(JSON.parse(ax.slice(ax.indexOf('__AX__') + 6)) as Node).join('\n') : '';
  const failed = !ax;
  // the runner says why a step failed on the line after ✗ (then lists what is on screen, which the outline covers)
  const why = out
    .split('\n')
    .find((l, k, all) => k > 0 && all[k - 1].includes('✗'))
    ?.split('; on screen')[0]
    .trim();
  return { ok: !failed, tree, ms: Date.now() - t0, ...(failed ? { error: (why || out.slice(-400)).slice(0, 400) } : {}) };
}

// ---- the creator
type Turn = Step & { thought: string; friction?: string; finished?: boolean; stuck?: boolean };
const SYSTEM = `You are a motion-graphics creator trying MOGA Studio, a desktop app, for the first time. You have one goal. You see the app as an accessibility outline (role "name" [state]), indented by nesting. Act like a person: look for what you need on screen, one action at a time.
Reply with JSON only: {"thought": "...", "action": "press"|"type"|"drag"|"scroll"|"wait", "target": "<selector>", "text": "...", "x": 0, "y": 0, "friction": "...", "finished": false, "stuck": false}
- target is "label:<exact name from the outline>" or "text:<exact visible text>". type adds text at the end of a text field (target its placeholder with text:<placeholder> or its label).
- drag moves the target by x,y points; scroll moves a scrolling list by y.
- friction: only when something confused you, was hard to find or took more steps than it should, say so in one short sentence (in Chinese). Leave it out otherwise.
- finished: true once the goal is reached (no action needed then). stuck: true when you would give up.`;

async function ask(messages: { role: string; content: string }[]): Promise<Turn> {
  // the model is reached over the network: try again when the connection drops
  for (let k = 1; ; k++)
    try {
      return await askOnce(messages);
    } catch (e) {
      if (k >= 4) throw e;
      await new Promise((r) => setTimeout(r, 2000 * k));
    }
}
async function askOnce(messages: { role: string; content: string }[]): Promise<Turn> {
  const key = process.env.OPENCODE_GO_API_KEY;
  if (!key) throw new Error('set OPENCODE_GO_API_KEY');
  const r = await fetch(URL_ + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-opencode-session': 'moga-studio-tester' },
    body: JSON.stringify({ model: MODEL, messages, response_format: { type: 'json_object' } }),
  });
  const b = (await r.json()) as { choices?: { message: { content: string } }[]; error?: { message: string } };
  if (!r.ok) throw new Error(`tester model: ${r.status} ${b.error?.message ?? ''}`);
  const text = b.choices?.[0]?.message.content ?? '{}';
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as Turn;
}

type Result = {
  task: string;
  run: number;
  success: boolean;
  claimed: boolean;
  steps: number;
  failedSteps: number;
  optimal: number;
  appSeconds: number;
  score: number;
  friction: string[];
  trace: { step: number; action: string; thought: string; ok: boolean; error?: string }[];
};

async function runTask(t: Task, run: number, dir: string): Promise<Result> {
  const before = await state();
  const steps: Step[] = [];
  const trace: Result['trace'] = [];
  const friction: string[] = [];
  let failed = 0;
  let claimed = false;
  let last = play(steps, path.join(dir, `${t.id}-${run}-0.png`));
  const messages = [{ role: 'system', content: SYSTEM }];
  for (let i = 1; i <= MAX; i++) {
    messages.push({
      role: 'user',
      content: `Goal: ${t.goal}\n\nOn screen now:\n${last.tree}${last.error ? `\n\nYour last action failed: ${last.error}` : ''}`,
    });
    const turn = await ask(messages);
    messages.push({ role: 'assistant', content: JSON.stringify(turn) });
    if (turn.friction) friction.push(turn.friction);
    if (turn.finished || turn.stuck) {
      claimed = !!turn.finished;
      trace.push({ step: i, action: turn.finished ? 'finished' : 'stuck', thought: turn.thought, ok: true });
      break;
    }
    const next = [...steps, { action: turn.action, target: turn.target, text: turn.text, x: turn.x, y: turn.y }];
    const r = play(next, path.join(dir, `${t.id}-${run}-${i}.png`));
    trace.push({ step: i, action: code(next.at(-1)!), thought: turn.thought, ok: r.ok, ...(r.error ? { error: r.error } : {}) });
    if (r.ok) {
      steps.push(next.at(-1)!);
      last = r;
    } else {
      failed++;
      last = { ...last, error: r.error };
    }
  }
  const after = await state();
  const success = t.done(before, after);
  const final = play(steps, path.join(dir, `${t.id}-${run}-final.png`));
  // reaching the goal is most of it; then fewer steps and fewer misses
  const score = Math.max(0, Math.round((success ? 60 : 0) + (success ? 40 * Math.min(1, t.optimal / Math.max(1, steps.length)) : 0) - 5 * failed));
  return {
    task: t.id,
    run,
    success,
    claimed,
    steps: steps.length,
    failedSteps: failed,
    optimal: t.optimal,
    appSeconds: +(final.ms / 1000).toFixed(1),
    score,
    friction,
    trace,
  };
}

const dir = path.join(REPO, 'out/usability', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(dir, { recursive: true });
const results: Result[] = [];
for (const t of TASKS.filter((x) => !ONLY || x.id === ONLY))
  for (let r = 1; r <= RUNS; r++) {
    const res = await runTask(t, r, dir);
    results.push(res);
    console.log(`${t.id} #${r}: ${res.success ? 'done' : 'not done'} in ${res.steps} steps (${res.failedSteps} missed), score ${res.score}`);
  }
fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(results, null, 2));
const md = [
  `# Studio usability run (${MODEL})`,
  '',
  '| task | reached | steps (best) | missed | score |',
  '| --- | --- | --- | --- | --- |',
  ...results.map(
    (r) =>
      `| ${r.task} #${r.run} | ${r.success ? 'yes' : r.claimed ? 'claimed, not reached' : 'no'} | ${r.steps} (${r.optimal}) | ${r.failedSteps} | ${r.score} |`,
  ),
  '',
  `Mean score: ${(results.reduce((s, r) => s + r.score, 0) / Math.max(1, results.length)).toFixed(1)}`,
  '',
  '## Where it got stuck',
  ...results.flatMap((r) => r.friction.map((f) => `- ${r.task}: ${f}`)),
  '',
  '## Steps',
  ...results.flatMap((r) => [
    `### ${r.task} #${r.run}`,
    ...r.trace.map((s) => `${s.step}. ${s.ok ? '' : '✗ '}\`${s.action}\` — ${s.thought}${s.error ? `\n   - ${s.error}` : ''}`),
  ]),
].join('\n');
fs.writeFileSync(path.join(dir, 'report.md'), md + '\n');
console.log(`report: ${path.relative(REPO, dir)}/report.md`);
