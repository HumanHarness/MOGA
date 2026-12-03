// A long film made over many messages, as a person makes one: twelve requests in a row, each sent once the last one is
// answered. Arm "single": one conversation answers them all (the full toolset, as a person's chat does). Arm "orch": an
// orchestrator hands each to assignments (agent/orchestrate.ts). Measured live with the newest DeepSeek on OpenCode Go
// (OPENCODE_GO_API_KEY): tokens read (fresh and from cache), written, per arm and per chat, the time each request took,
// and checks on the compiled film at the end.
//   node scripts/agent-long.ts [runs=1] [arms=single,orch]   (behind a proxy: NODE_USE_ENV_PROXY=1)
// Needs the media fixture of agent-edit-ab.ts (node scripts/agent-edit-ab.ts 0 makes it). Writes out/bench/agent-long.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { layersOf } from '../core/core.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const runs = Number(process.argv[2] || 1) || 0;
const ARMS = (process.argv[3] || 'single,orch').split(',');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key && process.argv[2] !== 'recheck') throw new Error('set OPENCODE_GO_API_KEY');
const fixture = path.join(os.tmpdir(), 'moga-edit-ab-fixture');
if (process.argv[2] !== 'recheck' && !fs.existsSync(path.join(fixture, 'done'))) throw new Error('no media fixture: run node scripts/agent-edit-ab.ts 0 first');

type Tokens = { requests: number; input: number; cacheRead: number; cacheWrite: number; output: number };
const zero = (): Tokens => ({ requests: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
let byChat: Record<string, Tokens> = {};
ENGINES.deepseek.turn = (i, on) =>
  apiTurn({ url: DEEPSEEK.url, key: key ?? '', model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, desktopTools(i), i, (e) => {
    if (e.kind === 'usage') {
      const t = (byChat[i.conversation] ??= zero());
      t.requests++;
      t.input += e.usage.input ?? 0;
      t.cacheRead += e.usage.cacheRead ?? 0;
      t.cacheWrite += e.usage.cacheWrite ?? 0;
      t.output += e.usage.output ?? 0;
    }
    on(e);
  });

const TURNS = [
  '用 media 里的 street、coffee、desk 三张图做一个片子，每张 4 秒，首尾相接；配上 music.mp3，结尾淡出。',
  '在最前面加一个 3 秒的标题卡，白字「城市的早晨」，黑底。',
  '给三张图各加一句字幕：street「出门」，coffee「一杯咖啡」，desk「开始工作」。',
  '在 coffee 后面插入 2 秒的 app 录屏（media/app.webm，从头开始），后面的往后顺延。',
  '把标题卡的字改成「早上好，城市」。',
  '三句字幕都改成黄色。',
  '在最后加一个 3 秒的结束卡，白字「明天见」。',
  '把 desk 那张缩短 1 秒，后面的往前补上。',
  '音乐的音量调到 0.6。',
  '在 street 那张的左下角加一个名条「上海 · 7:30」。',
  '把 app 录屏延长到 3 秒，后面的往后顺延。',
  '在 desk 后面、结束卡前面插入 3 秒的 city 视频（media/city.webm，从第 2 秒开始）。',
];

function setup(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  delete doc.meta.duration;
  doc.sequence = false;
  doc.elements = [];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}

type L = { id: string; start: number; end: number; props: Record<string, any> };
let layers: unknown[] = [];
let sounds: unknown[] = [];
function checks(p: Project): string[] {
  const c = p.compiled({ composition: 'main' });
  const ls: L[] = layersOf(c).map((l) => ({ id: l.id, start: +l.start.toFixed(2), end: +l.end.toFixed(2), props: l.props as Record<string, any> }));
  layers = ls.map((l) => ({ ...l, props: Object.fromEntries(Object.entries(l.props).filter(([, v]) => typeof v !== 'object')) }));
  const src = (s: string) => ls.find((l) => String(l.props.src ?? '').includes(s));
  // a text layer's text, or any text a component or code layer takes (title, label, ...)
  // what a layer shows: a component's attrs with its attr: keys over them (the runtime's order), its other props
  const shown = (l: L) => {
    const { attrs, ...rest } = l.props;
    const keyed = Object.fromEntries(
      Object.entries(rest)
        .filter(([k]) => k.startsWith('attr:'))
        .map(([k, v]) => [k.slice(5), v]),
    );
    return { ...rest, ...(attrs ?? {}), ...keyed };
  };
  const text = (t: string) => ls.find((l) => JSON.stringify(shown(l)).includes(t));
  // yellow: a hue between orange and lime, saturated and light enough to read as yellow (#ffd54f, #ffcc00, yellow)
  const yellow = (c: unknown) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(c).trim());
    if (!m) return /yellow/i.test(String(c));
    const [r, g, b] = [0, 2, 4].map((k) => parseInt(m[1]!.slice(k, k + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min < 0.3 || max < 0.6) return false;
    const hue = max === r ? (60 * (g - b)) / (max - min) : max === g ? 120 + (60 * (b - r)) / (max - min) : 240 + (60 * (r - g)) / (max - min);
    return hue >= 40 && hue <= 70;
  };
  const len = (l?: L) => (l ? +(l.end - l.start).toFixed(2) : -1);
  const fails: string[] = [];
  const want = (ok: boolean, what: string) => ok || fails.push(what);
  want(!!text('早上好，城市'), 'title card');
  want(!text('城市的早晨'), 'old title still there');
  for (const t of ['出门', '一杯咖啡', '开始工作']) want(!!text(t) && yellow(shown(text(t)!).color), `subtitle ${t} yellow`);
  want(!!text('明天见'), 'end card');
  want(!!text('上海'), 'name strap');
  want(Math.abs(len(src('desk')) - 3) < 0.1, `desk ${len(src('desk'))}s, not 3`);
  want(Math.abs(len(src('app')) - 3) < 0.1, `app ${len(src('app'))}s, not 3`);
  want(Math.abs(len(src('city')) - 3) < 0.1, `city ${len(src('city'))}s, not 3`);
  const order = ['street', 'coffee', 'app', 'desk', 'city'].map((s) => src(s)?.start ?? -1);
  want(
    order.every((t, k) => t >= 0 && (k === 0 || t > order[k - 1]!)),
    `order ${order.join(', ')}`,
  );
  // the sound track (meta.sounds, not layers): music may be cut into pieces, each at 0.6 (or a keyframed level that
  // holds at 0.6), the last fading out (fadeOut, or a level that falls to 0 at its end)
  const music = (c.meta.sounds ?? []).filter((m) => m.src.includes('music'));
  sounds = music;
  const level = (m: (typeof music)[number]) => (m.gain ? Math.max(...m.gain.map(([, v]) => v)) : (m.volume ?? 1));
  want(music.length > 0 && music.every((m) => Math.abs(level(m) - 0.6) < 0.05), `music volume ${music.map(level).join(', ') || 'none'}`);
  const last = music.at(-1);
  want(!!last && ((last.fadeOut ?? 0) > 0 || (last.gain?.at(-1)?.[1] ?? 1) < 0.05), 'music fades out');
  return fails;
}

// node scripts/agent-long.ts recheck <dir>…: the checks again on projects a run kept (KEEP=1)
if (process.argv[2] === 'recheck') {
  for (const dir of process.argv.slice(3)) console.log(dir, checks(new Project(dir)).join('; ') || 'all pass');
  process.exit(0);
}

const report: unknown[] = [];
for (let run = 1; run <= runs; run++)
  for (const arm of ARMS) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-long-${arm}-`));
    fs.cpSync(fixture, dir, { recursive: true });
    setup(dir);
    const project = new Project(dir);
    const chats = new Chats(project, REPO);
    byChat = {};
    const chat =
      arm === 'orch' ? chats.create({ engine: 'deepseek', orchestrator: true }, 'main', '编排') : chats.create({ engine: 'deepseek' }, 'main', '单个对话');
    const times: number[] = [];
    const errors: string[] = [];
    // no one sits at the bench: what a turn asks the person (a shell command, a question) is allowed, and counted
    let asked = 0;
    const answering = setInterval(() => {
      for (const { id } of chats.list())
        for (const q of chats.get(id).messages.at(-1)?.asks ?? [])
          if (q.allow === undefined && !q.answers)
            try {
              chats.answer(id, q.id, true);
              asked++;
            } catch {}
    }, 1000);
    const t0 = Date.now();
    for (const text of TURNS) {
      const t = Date.now();
      const r = await chats.send({ chat: chat.id, text }).catch((e: Error) => ({ reply: { status: 'error', error: e.message } }));
      if (r.reply.status === 'error') errors.push(String((r.reply as { error?: string }).error));
      // an orchestrator's work goes on in its assignments: the request is answered once all of them are quiet
      for (let quiet = 0; arm === 'orch' && quiet < 3;) {
        await new Promise((ok) => setTimeout(ok, 700));
        quiet = chats.list().some((c) => (c.id === chat.id || c.parent === chat.id) && c.status === 'running') ? 0 : quiet + 1;
      }
      times.push(Math.round((Date.now() - t) / 100) / 10);
      console.log(`  ${arm} turn ${times.length}: ${times.at(-1)}s`);
    }
    clearInterval(answering);
    const sum = Object.values(byChat).reduce(
      (a, t) => ({
        requests: a.requests + t.requests,
        input: a.input + t.input,
        cacheRead: a.cacheRead + t.cacheRead,
        cacheWrite: a.cacheWrite + t.cacheWrite,
        output: a.output + t.output,
      }),
      zero(),
    );
    const read = sum.input + sum.cacheRead + sum.cacheWrite;
    const fails = (() => {
      try {
        return checks(project);
      } catch (e) {
        return [`check failed: ${(e as Error).message}`];
      }
    })();
    const kids = arm === 'orch' ? chats.list().filter((c) => c.parent === chat.id).length : 0;
    const row = {
      arm,
      run,
      s: Math.round((Date.now() - t0) / 1000),
      times,
      tokens: sum,
      read,
      cached: read ? sum.cacheRead / read : 0,
      byChat,
      chats: kids,
      asked,
      fails,
      errors,
      layers,
      sounds,
    };
    report.push(row);
    const k = (n: number) => `${Math.round(n / 1000)}k`;
    console.log(
      `${arm.padEnd(6)} #${run} ${fails.length || errors.length ? 'FAIL' : 'DONE'} ${row.s}s  ${sum.requests} req  read ${k(read)} (cached ${Math.round(row.cached * 100)}%, fresh ${k(sum.input + sum.cacheWrite)})  wrote ${k(sum.output)}` +
        `${kids ? `  ${kids} assignments` : ''}${asked ? `  ${asked} asked` : ''}${fails.length ? '  ✗ ' + fails.join('; ') : ''}${errors.length ? '  ERR ' + errors.join('; ').slice(0, 160) : ''}`,
    );
    fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
    fs.writeFileSync(path.join(REPO, 'out/bench/agent-long.json'), JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
    if (!process.env.KEEP) fs.rmSync(dir, { recursive: true, force: true });
  }
process.exit(0);
