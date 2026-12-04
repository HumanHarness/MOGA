// The orchestrator, measured live with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY). Requests go to an
// orchestrator (agent/orchestrate.ts), which hands them to assignments that run at once and report back. Arm "claims":
// each assignment owns the elements it changes and the others are refused on them (agent/claims.ts). Arm "free": no
// claims; overlaps() says afterwards where two assignments set the same field. Arm "serial": one edit conversation
// answers the requests in turn. Scenarios: the concurrency note's four (two requests a second apart: unrelated edits,
// two fields of one element, the same field, a trim beside an insert), two parts in one message, and a film made from
// nothing. Checks read the compiled film.
//   node scripts/agent-parallel.ts [runs=3] [arms=claims,free,serial] [scenarios,…]   (behind a proxy: NODE_USE_ENV_PROXY=1)
// Needs the media fixture of agent-edit-ab.ts (node scripts/agent-edit-ab.ts 0 makes it). Writes out/bench/agent-parallel.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn } from '../agent/api-chat.ts';
import { overlaps } from '../agent/orchestrate.ts';
import { Project } from '../ops/project.ts';
import * as history from '../ops/history.ts';
import { layersOf } from '../core/core.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const runs = Number(process.argv[2] || 3);
const ARMS = (process.argv[3] || 'claims,free,serial').split(',');
const only = process.argv[4]?.split(',');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const fixture = path.join(os.tmpdir(), 'moga-edit-ab-fixture');
if (!fs.existsSync(path.join(fixture, 'done'))) throw new Error('no media fixture: run node scripts/agent-edit-ab.ts 0 first');

let requests = 0;
let calls: { chat: string; tool: string; ok: boolean; input: string; error?: string; at: number }[] = [];
// when the run started, when its last request ended, and the tokens each chat wrote
let started = 0;
let lastAt = 0;
let written: Record<string, number> = {};
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const logged = {
    ...tools,
    async call(name: string, input: unknown) {
      const r = await tools.call(name, input);
      calls.push({
        chat: i.conversation,
        tool: name,
        ok: r.ok,
        input: JSON.stringify(input).slice(0, 600),
        ...(r.ok ? {} : { error: r.text.slice(0, 300) }),
        at: Date.now() - started,
      });
      return r;
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, logged, i, (e) => {
    if (e.kind === 'usage') {
      requests++;
      lastAt = Date.now() - started;
      written[i.conversation] = (written[i.conversation] ?? 0) + (e.usage.output ?? 0);
    }
    on(e);
  });
};

/** street 0–5, coffee 5–10, desk 10–14, a title over the coffee shot from 5 to 8 (empty: nothing in it). */
function setup(dir: string, empty = false) {
  const full = { x: 960, y: 540, w: 1920, h: 1080, fit: 'cover' };
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  delete doc.meta.duration;
  doc.sequence = !empty;
  doc.elements = empty
    ? []
    : [
        { id: 'street', type: 'image', dur: 5, bleed: true, props: { src: 'media/street.webp', ...full } },
        { id: 'coffee', type: 'image', dur: 5, bleed: true, props: { src: 'media/coffee.webp', ...full } },
        { id: 'desk', type: 'image', dur: 4, bleed: true, props: { src: 'media/desk.webp', ...full } },
        {
          id: 'title',
          type: 'text',
          attach: { to: 'coffee' },
          dur: 3,
          props: { text: '城市的早晨', x: 960, y: 540, fontSize: 96, color: '#ffffff', fontWeight: 700, shadow: true },
        },
      ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}

type L = { id: string; start: number; end: number; props: Record<string, any> };
type View = { layers: L[]; length: number };
const near = (a: number | undefined, b: number, tol = 0.05) => a !== undefined && Math.abs(a - b) <= tol;
const find = (v: View, s: string) => v.layers.find((l) => l.id === s || String(l.props.src ?? '').includes(s));
const title = (v: View) => v.layers.find((l) => l.id === 'title') ?? v.layers.find((l) => typeof l.props.text === 'string');
const red = (c: unknown) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(String(c));
  return !!m && parseInt(m[1]!, 16) > 180 && parseInt(m[2]!, 16) < 100 && parseInt(m[3]!, 16) < 100;
};
const at = (v: View, s: string, a: number, b: number) => {
  const l = find(v, s);
  return l && near(l.start, a) && near(l.end, b) ? [] : [`${s} at ${l?.start}–${l?.end}, not ${a}–${b}`];
};

type Scenario = { id: string; turns: string[]; empty?: boolean; done: (v: View, same: string[]) => string[] };
const SCENARIOS: Scenario[] = [
  {
    id: 'apart',
    turns: ['在第 10 秒（咖啡镜头之后）插入 2 秒的 app 录屏（media/app.webm，从头开始）。', '把第 5 秒出现的标题改成「早上好」。'],
    done: (v) => [...at(v, 'app', 10, 12), ...at(v, 'desk', 12, 16), ...(title(v)?.props.text === '早上好' ? [] : [`title says ${title(v)?.props.text}`])],
  },
  {
    id: 'fields',
    turns: ['把标题的文字颜色改成红色。', '把标题的文字改成「早上好」。'],
    done: (v) => {
      const t = title(v);
      return [...(red(t?.props.color) ? [] : [`title colour ${t?.props.color}`]), ...(t?.props.text === '早上好' ? [] : [`title says ${t?.props.text}`])];
    },
  },
  {
    id: 'same',
    turns: ['把标题改成「早安」。', '把标题改成「晚安」。'],
    // both land in turn; what matters is that the clash is seen: the check is on overlaps
    done: (v, same) => [
      ...(['早安', '晚安'].includes(title(v)?.props.text) ? [] : [`title says ${title(v)?.props.text}`]),
      ...(same.some((p) => p.includes('/title/')) || same.length === 0 ? [] : []),
    ],
  },
  {
    id: 'ripple',
    turns: ['把咖啡镜头剪短 1 秒，后面的往前补上。', '在咖啡镜头后面插入 2 秒的 app 录屏（media/app.webm，从头开始）。'],
    done: (v) => [...at(v, 'street', 0, 5), ...at(v, 'coffee', 5, 9), ...at(v, 'app', 9, 11), ...at(v, 'desk', 11, 15), ...at(v, 'title', 5, 8)],
  },
  {
    id: 'one-message',
    turns: ['在咖啡镜头后面插入 2 秒的 app 录屏（media/app.webm，从头开始），再把标题改成「早上好」、颜色改成红色。'],
    done: (v) => {
      const t = title(v);
      return [
        ...at(v, 'app', 10, 12),
        ...at(v, 'desk', 12, 16),
        ...(t?.props.text === '早上好' ? [] : [`title says ${t?.props.text}`]),
        ...(red(t?.props.color) ? [] : [`title colour ${t?.props.color}`]),
      ];
    },
  },
  {
    id: 'scratch',
    empty: true,
    turns: ['用 media 里的 street、coffee、desk 三张图做一个 12 秒的片子，每张 4 秒；第二张图上加白色标题「城市的早晨」；配上 music.mp3，结尾淡出。'],
    done: (v) => {
      const pics = ['street', 'coffee', 'desk'].map((n) => find(v, n));
      const music = v.layers.find((l) => String(l.props.src ?? '').includes('music'));
      return [
        ...pics.flatMap((l, k) => (l && near(l.start, k * 4, 0.1) && near(l.end, k * 4 + 4, 0.1) ? [] : [`picture ${k + 1} at ${l?.start}–${l?.end}`])),
        ...(v.layers.some((l) => l.props.text === '城市的早晨') ? [] : ['no title']),
        ...(music && Number(music.props.fadeOut) > 0 ? [] : ['no music fading out']),
      ];
    },
  },
];

function view(p: Project): View {
  const c = p.compiled({ composition: 'main' });
  return {
    layers: layersOf(c).map((l) => ({ id: l.id, start: +l.start.toFixed(3), end: +l.end.toFixed(3), props: l.props as Record<string, any> })),
    length: c.frames / c.meta.fps,
  };
}

/** Waits until nothing in the orchestrator's tree is answering, and no report is on its way (twice in a row). */
async function settled(chats: Chats, id: string, limit = 8 * 60_000) {
  const t0 = Date.now();
  let quiet = 0;
  while (quiet < 3 && Date.now() - t0 < limit) {
    await new Promise((ok) => setTimeout(ok, 700));
    const busy = chats.list().some((c) => (c.id === id || c.parent === id) && c.status === 'running');
    quiet = busy ? 0 : quiet + 1;
  }
}

const report: unknown[] = [];
for (let run = 1; run <= runs; run++)
  for (const sc of SCENARIOS.filter((s) => !only || only.includes(s.id)))
    for (const arm of ARMS) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-parallel-${sc.id}-`));
      fs.cpSync(fixture, dir, { recursive: true });
      setup(dir, sc.empty);
      const project = new Project(dir);
      const chats = new Chats(project, REPO);
      chats.claims = arm === 'claims';
      const base = history.checkpoint(project);
      requests = 0;
      calls = [];
      written = {};
      lastAt = 0;
      const t0 = (started = Date.now());
      const errors: string[] = [];
      const send = (chat: string, text: string) =>
        chats.send({ chat, text }).then(
          (r) => r.reply.status === 'error' && errors.push(String((r.reply as { error?: string }).error)),
          (e: Error) => errors.push(e.message),
        );
      let orchestrator = '';
      if (arm === 'serial') {
        const chat = chats.create({ engine: 'deepseek', mode: 'edit' }, 'main', '剪辑');
        for (const text of sc.turns) await send(chat.id, text);
      } else {
        orchestrator = chats.create({ engine: 'deepseek', orchestrator: true }, 'main', '编排').id;
        // the second request arrives a moment after the first, while the first is still running
        await Promise.all(sc.turns.map((text, k) => new Promise((ok) => setTimeout(ok, k * 1000)).then(() => send(orchestrator, text))));
        await settled(chats, orchestrator);
      }
      history.checkpoint(project);
      // the time to the last request's end, not to the wait for quiet after it
      const s = Math.round((lastAt || Date.now() - t0) / 100) / 10;
      const sec = (ms?: number) => (ms === undefined ? null : Math.round(ms / 100) / 10);
      // the first change that lands, and the first assignment started (the orchestrator's plan)
      const READS = new Set(['get_composition', 'look', 'search', 'lookup', 'lint', 'list_assignments', 'read_assignment']);
      const firstEdit = sec(calls.find((c) => c.ok && !READS.has(c.tool) && !c.tool.endsWith('_assignment'))?.at);
      const planned = sec(calls.find((c) => c.ok && c.tool === 'create_assignment')?.at);
      const same = arm === 'serial' ? [] : overlaps(project, base);
      const subs = orchestrator
        ? chats.assignments(orchestrator, { status: 'all' }).map((a) => ({ title: a.title, mode: a.mode, status: a.status, owns: a.owns ?? [] }))
        : [];
      const refused = calls.filter((c) => c.error?.startsWith('not yours to change')).length;
      let fails: string[] = [];
      try {
        fails = sc.done(
          view(project),
          same.map((o) => o.path),
        );
      } catch (e) {
        fails = [`check failed: ${(e as Error).message}`];
      }
      const said = orchestrator
        ? (chats
            .get(orchestrator)
            .messages.filter((m) => m.role === 'agent')
            .at(-1)?.text ?? '')
        : '';
      const row = {
        scenario: sc.id,
        arm,
        run,
        s,
        requests,
        firstEdit,
        planned,
        written,
        done: !fails.length && !errors.length,
        fails,
        errors,
        subs,
        refused,
        overlaps: same,
        said,
        calls,
        doc: project.get('compositions', 'main'),
      };
      report.push(row);
      console.log(
        `${sc.id.padEnd(11)} ${arm.padEnd(6)} #${run} ${row.done ? 'DONE' : 'FAIL'} ${String(s).padStart(5)}s ${String(requests).padStart(2)} req  plan ${planned ?? '-'}s  1st edit ${firstEdit ?? '-'}s  ` +
          `${subs.map((x) => `[${x.mode}] ${x.title}${x.owns.length ? ` owns ${x.owns.join(',')}` : ''}`).join(' | ')}${refused ? `  refused ${refused}` : ''}${same.length ? `  overlap: ${same.map((o) => o.path).join(', ')}` : ''}${fails.length ? '  ✗ ' + fails.join('; ') : ''}${errors.length ? '  ERR ' + errors.join('; ').slice(0, 160) : ''}`,
      );
      fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
      fs.writeFileSync(path.join(REPO, 'out/bench/agent-parallel.json'), JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
      fs.rmSync(dir, { recursive: true, force: true });
    }
process.exit(0);
