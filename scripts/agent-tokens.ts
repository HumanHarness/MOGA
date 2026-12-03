// What an agent turn reads (DP8), measured live: a few conversation turns on a fresh copy of examples/tobs with the
// newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), each model request's input tokens and each tool answer's size.
//   pnpm bench:agent [turns.json]     prints a table, writes out/bench/agent-tokens.json or BENCH_OUT (behind a proxy: NODE_USE_ENV_PROXY=1)
// turns.json is a list of messages ({ text, quotes?, note?, fresh? }); without it, three everyday requests on the teaser.
// A turn with note leaves that add_note input on the teaser first and quotes it, as a comment sent from the Studio's
// feedback card does; fresh starts it in a new conversation (the card's "fix" does). A turn's input is what the chat
// shows under the reply: every request of the turn summed, cached tokens included.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { migrate } from '../core/core.ts';

const REPO = path.resolve(import.meta.dirname, '..');
type El = { id: string; props?: Record<string, unknown>; motion?: unknown[]; elements?: El[] };
type Doc = { elements: El[] };
/** The element with this id, in the composition or one nested in it. */
const find = (ls: El[], id: string): El | undefined => {
  for (const l of ls) {
    const hit = l.id === id ? l : find(l.elements || [], id);
    if (hit) return hit;
  }
};
const layer = (d: Doc, id: string) => find(d.elements, id);
/** Each element (not a nested composition) by id, as its JSON: what a turn changed is what differs. */
const elements = (d: Doc): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (ls: El[]) => ls.forEach((l) => (l.elements ? walk(l.elements) : (out[l.id] = JSON.stringify(l))));
  walk(d.elements);
  return out;
};
/** Each turn, and (for the default ones) whether the composition afterwards does what was asked. */
const TURNS: { text: string; quotes?: any[]; note?: Record<string, unknown>; fresh?: boolean; done?: (d: Doc) => boolean }[] = process.argv[2]
  ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  : [
      // the headline's size comes from its asset (112): it now has a bigger one of its own
      { text: '开头的标题 Team of Bots 太小了，放大一点', done: (d) => Number(String(layer(d, 'headline')?.props?.fontSize).replace(/\D/g, '')) > 112 },
      {
        text: '第二幕三张卡片的颜色再亮一点',
        done: (d) =>
          ['card1', 'card2', 'card3'].every(
            (c, k) => layer(d, c)?.props?.fill !== ['{md.sys.color.primary}', '{md.sys.color.tertiary}', '{md.sys.color.secondary}'][k],
          ),
      },
      {
        text: '这个按钮出现得太突然了，柔和一点',
        quotes: [{ kind: 'moment', composition: 'teaser', t: 5.9, layers: ['cta'] }],
        done: (d) => JSON.stringify(layer(d, 'cta')?.motion?.[0]) !== JSON.stringify({ use: 'pop', at: 0.5 }),
      },
      // the project itself, through browse and remove rather than its files
      { text: '项目里有哪些合成和模板？列一下' },
      { text: '把 teaser-slash 这个合成删掉', done: () => !project.list('compositions').includes('teaser-slash') },
    ];
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-tokens-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });

// a rate-limited request waits and goes again, so a busy plan does not end a measurement half-way
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  for (let k = 0; ; k++) {
    // a request that hangs is cut after two minutes and sent again
    const r = await realFetch(url, { ...init, signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(120_000)]) }).catch(
      (e: Error) => {
        if (k >= 2 || init?.signal?.aborted) throw e;
        return undefined;
      },
    );
    if (!r) continue;
    if (r.status !== 429 || k >= 5) return r;
    await new Promise((ok) => setTimeout(ok, 15_000));
  }
}) as typeof fetch;

let requests: { input: number; cached: number; output: number }[] = [];
let answers: { tool: string; chars: number; ok: boolean; ms: number }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const t0 = performance.now();
      const r = await tools.call(name, input);
      answers.push({ tool: name, chars: r.text.length, ok: r.ok, ms: Math.round(performance.now() - t0) });
      return r;
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, measured, i, (e) => {
    if (e.kind === 'usage')
      requests.push({ input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite, cached: e.usage.cacheRead, output: e.usage.output ?? 0 });
    on(e);
  });
};

const project = new Project(dir);
const ctx = createContext(dir);
const chats = new Chats(project, REPO);
let chat = chats.create('deepseek', 'teaser');
const report = [];
for (const m of TURNS.slice(0, Number(process.env.BENCH_TURNS) || undefined)) {
  requests = [];
  answers = [];
  if (m.fresh) chat = chats.create('deepseek', 'teaser');
  const quotes = [...(m.quotes ?? [])];
  if (m.note) {
    const n = (await registry.run('add_note', { composition: 'teaser', text: m.text, ...m.note }, ctx)) as { id: string };
    quotes.push({ kind: 'note', composition: 'teaser', id: n.id });
  }
  const before = elements(migrate(project.get('compositions', 'teaser')) as unknown as Doc);
  const t0 = Date.now();
  const { reply } = await chats.send({ chat: chat.id, text: m.text, quotes });
  const after = elements(migrate(project.get('compositions', 'teaser')) as unknown as Doc);
  const changed = Object.keys(after).filter((id) => after[id] !== before[id]);
  const input = requests.reduce((a, r) => a + r.input, 0);
  const done = m.done ? m.done(project.get('compositions', 'teaser') as unknown as Doc) : undefined;
  report.push({
    text: m.text,
    status: reply.status,
    error: reply.error,
    done,
    s: Math.round((Date.now() - t0) / 1000),
    changed,
    input,
    requests,
    answers,
    reply: reply.text,
  });
  console.log(
    `${m.text.slice(0, 24).padEnd(26)} ${String(requests.length).padStart(2)} requests  ${String(input).padStart(7)} input  ` +
      `${String(requests.reduce((a, r) => a + r.cached, 0)).padStart(7)} cached  ${answers.length} tools (${answers.map((a) => `${a.tool} ${a.ms}ms`).join(' ')})  ${report.at(-1)!.s}s  changed ${changed.join(',') || '-'}  ${reply.status}${done === undefined ? '' : done ? '  done' : '  NOT DONE'}`,
  );
}
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-tokens.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, turns: report }, null, 2));
if (!process.env.BENCH_KEEP) fs.rmSync(dir, { recursive: true, force: true });
else console.log('kept', dir);
process.exit(0);
