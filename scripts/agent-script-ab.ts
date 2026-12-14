// run_script A/B, measured live: batch edits (grid, stagger, distribute, retime, restyle, a wave from the centre) on a
// composition of 12 tiles and 8 rows, each in a fresh conversation on a fresh copy of examples/tobs, with the newest
// DeepSeek on OpenCode Go. Arm "tools" is main's toolset (run_script hidden); arm "script" sends run_script in CORE.
//   node scripts/agent-script-ab.ts [reps] [arms]     (OPENCODE_GO_API_KEY; behind a proxy NODE_USE_ENV_PROXY=1)
// Writes out/bench/agent-script-ab.json: per turn whether it did what was asked, seconds, requests, tool calls, tokens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { OPS, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { compile, findElement, layerOf, migrate } from '../core/core.ts';
import { priceOf } from '../ops/pricing.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const REPS = Number(process.argv[2]) || 3;
const ARMS = (process.argv[3] || 'edit,script-only,both').split(',');
const edit = OPS.edit_elements!;
const full = { input: edit.input, description: edit.description };
const withoutScript = {
  input: { ...full.input, properties: Object.fromEntries(Object.entries((full.input as { properties: object }).properties).filter(([k]) => k !== 'script')) },
  description: full.description.replace(
    / Many elements by one rule.*It runs first, and align and distribute measure where it put things; elements apply last\./,
    '',
  ),
};
if (withoutScript.description === full.description) throw new Error('edit_elements describes no script to take out');
// arm script-only: edit_elements takes nothing but a script, so every change is code
const SCRIPT_PART = full.description.match(
  / Many elements by one rule.*It runs first, and align and distribute measure where it put things; elements apply last\./,
)![0];
const scriptOnly = {
  input: {
    type: 'object',
    required: ['composition', 'script'],
    properties: { composition: (full.input as any).properties.composition, script: (full.input as any).properties.script },
  },
  description:
    'Change elements of a composition in one change with script, a JavaScript body that reads and assigns them (one element or many).' +
    SCRIPT_PART.replace(
      ' Many elements by one rule (a grid, a stagger, a wave, the same change to a set): script, a JavaScript body that computes and assigns them, instead of listing each one:',
      '',
    ).replace(' It runs first, and align and distribute measure where it put things; elements apply last.', '') +
    ' Props of any kind: e.set({ text, fill, fontSize… }), tokens like "{md.sys.color.primary}". For anything else (adding, removing, transitions) write it whole with put_composition.',
};
const ONE_EDIT = /2\. Change it\. One edit_elements call[^\n]*?Anything else/;
{
  const system = Chats.prototype.system;
  Chats.prototype.system = function (this: Chats, c) {
    const s = system.call(this, c);
    if (!ONE_EDIT.test(s)) throw new Error('the system prompt no longer says how to change elements');
    return ARM === 'script-only'
      ? s.replace(
          ONE_EDIT,
          '2. Change it. One edit_elements call with a script that changes every element you change (it sets props an element takes from its asset too), start and end, motion presets. Anything else',
        )
      : s;
  };
}
let ARM = '';
// arm cand: the next step of a hill climb, a change to edit_elements' description measured against both
const candidate = { input: full.input, description: full.description };

// ---------------------------------------------------------------- the composition the tasks edit
const messy = (k: number, a: number, b: number) => Math.round(a + ((((Math.sin(k * 12.9898) * 43758.5453) % 1) + 1) % 1) * b);
// the tiles sit apart in a loose 4 × 3 (nothing overlaps, so lint has nothing to say), shuffled so their numbers do not follow it
const SPOT = [7, 2, 10, 0, 5, 11, 3, 8, 1, 9, 6, 4];
const BOARD = {
  version: 2,
  meta: {
    title: 'Board',
    width: 1920,
    height: 1080,
    fps: 30,
    background: '{md.sys.color.surface}',
    duration: 6,
  },
  elements: [
    {
      id: 'grid',
      type: 'composition',
      start: 0,
      end: 3,
      elements: Array.from({ length: 12 }, (_, k) => ({
        id: `tile${k + 1}`,
        type: 'rect',
        props: {
          x: 300 + (SPOT[k] % 4) * 440 + messy(k + 1, -40, 80),
          y: 220 + Math.floor(SPOT[k] / 4) * 320 + messy(k + 40, -30, 60),
          w: 260,
          h: 180,
          fill: '{md.sys.color.primary-container}',
          radius: 12,
        },
        motion: [{ use: 'grow', at: 0.2 }],
      })),
    },
    {
      id: 'list',
      type: 'composition',
      start: 3,
      end: 6,
      transition: { type: 'fade', dur: 0.3 },
      elements: Array.from({ length: 8 }, (_, k) => ({
        id: `row${k + 1}`,
        type: 'rect',
        props: {
          x: messy(k + 80, 500, 300),
          y: 150 + k * 100 + messy(k + 90, 0, 40),
          w: 600,
          h: 60,
          fill: '{md.sys.color.secondary-container}',
          radius: 8,
        },
        motion: [{ use: 'rise-soft', at: 0.1 + k * 0.05 }],
      })),
    },
    {
      id: 'chips',
      type: 'composition',
      start: 6,
      end: 9,
      transition: { type: 'fade', dur: 0.3 },
      // 48 small chips in a loose 8 × 6, shuffled (29 is prime to 48), for a set where listing each one gets long
      elements: Array.from({ length: 48 }, (_, k) => ({
        id: `chip${k + 1}`,
        type: 'rect',
        props: {
          x: 300 + (((k * 29) % 48) % 8) * 190 + messy(k + 200, -20, 40),
          y: 200 + Math.floor(((k * 29) % 48) / 8) * 130 + messy(k + 300, -15, 30),
          w: 120,
          h: 60,
          fill: '{md.sys.color.tertiary-container}',
          radius: 30,
        },
        motion: [{ use: 'grow', at: 0.1 }],
      })),
    },
  ],
};

// ---------------------------------------------------------------- reading the result
type C = ReturnType<typeof compile>;
const near = (a: number, b: number, tol = 1.01) => Math.abs(a - b) <= tol;
const num = (v: unknown) => Number(v);
const L = (c: C, id: string) => layerOf(c, id)!;
/** When an element's entrance (its first preset) starts, on the top clock. */
const entrance = (c: C, id: string) => {
  const l = L(c, id);
  const raw = findElement(c.doc, id)!.el;
  const m = (raw.motion ?? [])[0] as { at?: unknown } | undefined;
  const at = m?.at;
  const s = typeof at === 'string' && at.endsWith('f') ? parseInt(at) / 30 : Number(at ?? 0);
  return l.start + s;
};
const chips = Array.from({ length: 48 }, (_, k) => `chip${k + 1}`);
const tiles = Array.from({ length: 12 }, (_, k) => `tile${k + 1}`);
const rows = Array.from({ length: 8 }, (_, k) => `row${k + 1}`);
const spearman = (a: number[], b: number[]) => {
  const rank = (v: number[]) => {
    const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]);
    const r: number[] = Array.from({ length: v.length }, () => 0);
    o.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const ra = rank(a),
    rb = rank(b),
    n = a.length;
  return 1 - (6 * ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0)) / (n * (n * n - 1));
};

type Task = {
  id: string;
  text: string;
  done: (now: C, was: C) => string | true;
  /** a run_script body that does it (BENCH_DRY checks the check) */ ref?: string;
};
const TASKS: Task[] = [
  {
    id: 'move1',
    ref: "el('tile3').x += 100",
    text: '把 tile3 往右移 100px。',
    done: (c, was) =>
      num(L(c, 'tile3').props.x) === num(L(was, 'tile3').props.x) + 100 && L(c, 'tile3').props.y === L(was, 'tile3').props.y
        ? true
        : `tile3 at ${L(c, 'tile3').props.x}`,
  },
  {
    id: 'fade2',
    ref: "el('row2').opacity = 0.5; el('row5').opacity = 0.5",
    text: 'row2 和 row5 的透明度改成 0.5。',
    done: (c) =>
      num(L(c, 'row2').props.opacity) === 0.5 && num(L(c, 'row5').props.opacity) === 0.5 && num(L(c, 'row3').props.opacity ?? 1) !== 0.5 ? true : 'opacity',
  },
  {
    id: 'color3',
    ref: "['tile1','tile2','tile3'].forEach(id => el(id).set({ fill: '{md.sys.color.primary}' }))",
    text: 'tile1、tile2、tile3 的颜色改成主色 primary。',
    done: (c) =>
      ['tile1', 'tile2', 'tile3'].every((id) => String(L(c, id).props.fill).includes('primary') && !String(L(c, id).props.fill).includes('container')) &&
      String(L(c, 'tile4').props.fill).includes('container')
        ? true
        : 'fill',
  },
  {
    id: 'grid',
    ref: "$('tile*').sort((a,b)=>+a.id.slice(4)-+b.id.slice(4)).forEach((e,k)=>{e.x=510+(k%4)*300;e.y=320+Math.floor(k/4)*220})",
    text: '把 grid 里的 12 个方块排成 4 列 3 行的整齐网格：方块之间横竖间距都是 40px，整个网格在画面正中。按编号 tile1 到 tile12 从左到右、从上到下排。',
    done: (c) => {
      for (let k = 0; k < 12; k++) {
        const p = L(c, tiles[k]).props;
        const x = 510 + (k % 4) * 300,
          y = 320 + Math.floor(k / 4) * 220;
        if (!near(num(p.x), x) || !near(num(p.y), y)) return `${tiles[k]} at ${p.x},${p.y}, want ${x},${y}`;
      }
      return true;
    },
  },
  {
    id: 'stagger',
    ref: "for(let k=1;k<=12;k++){const e=el('tile'+k);e.motion[0].at=0.2+(k-1)*0.06-e.start}",
    text: '让 grid 里的 12 个方块按编号依次出现：tile1 在 grid 开始后 0.2 秒入场，之后每个比前一个晚 0.06 秒。',
    done: (c) => {
      for (let k = 0; k < 12; k++) {
        const t = entrance(c, tiles[k]);
        if (!near(t, 0.2 + k * 0.06, 0.034)) return `${tiles[k]} enters at ${t.toFixed(3)}, want ${(0.2 + k * 0.06).toFixed(3)}`;
      }
      return true;
    },
  },
  {
    id: 'distribute',
    ref: "for(let k=1;k<=8;k++){const e=el('row'+k);e.left=240;e.y=210+(k-1)*660/7}",
    text: 'list 里的 8 行：左边缘都对齐到 x=240，并且在竖直方向均匀分布，第一行的顶边在 y=180，最后一行的底边在 y=900，按 row1 到 row8 从上到下。',
    done: (c) => {
      for (let k = 0; k < 8; k++) {
        const p = L(c, rows[k]).props;
        const y = 210 + (k * 660) / 7;
        if (!near(num(p.x), 540) || !near(num(p.y), y)) return `${rows[k]} at ${p.x},${p.y}, want 540,${y.toFixed(1)}`;
      }
      return true;
    },
  },
  {
    id: 'retime',
    ref: "for(let k=4;k<=8;k++)el('row'+k).motion[0].at+=0.5",
    text: 'list 里 row4 到 row8 的入场整体往后推 0.5 秒，row1 到 row3 不动。',
    done: (c, was) => {
      for (const id of rows) {
        const want = entrance(was, id) + (Number(id.slice(3)) >= 4 ? 0.5 : 0);
        if (!near(entrance(c, id), want, 0.034)) return `${id} enters at ${entrance(c, id).toFixed(3)}, want ${want.toFixed(3)}`;
      }
      return true;
    },
  },
  {
    id: 'restyle',
    ref: "$('tile*').forEach(e=>e.set({radius:24,opacity:0.9,w:240}))",
    text: '所有 12 个方块：圆角改成 24，透明度 0.9，宽度改成 240，高度和位置不变。',
    done: (c, was) => {
      for (const id of tiles) {
        const p = L(c, id).props,
          q = L(was, id).props;
        if (num(p.radius) !== 24 || num(p.opacity) !== 0.9 || num(p.w) !== 240 || num(p.h) !== 180 || p.x !== q.x || p.y !== q.y)
          return `${id}: ${JSON.stringify({ r: p.radius, o: p.opacity, w: p.w, h: p.h, x: p.x, y: p.y })}`;
      }
      return true;
    },
  },
  {
    id: 'wave',
    ref: "const ts=$('tile*').sort((a,b)=>Math.hypot(a.x-960,a.y-540)-Math.hypot(b.x-960,b.y-540));ts.forEach((e,k)=>e.motion[0].at=0.2+k*0.05-e.start)",
    text: 'grid 里的方块改成从画面中心向外依次出现：离画面中心越近越早入场，最近的在 0.2 秒，往外每一个大约晚 0.05 秒。位置不变。',
    done: (c, was) => {
      const d = tiles.map((id) => Math.hypot(num(L(was, id).props.x) - 960, num(L(was, id).props.y) - 540));
      const t = tiles.map((id) => entrance(c, id));
      const r = spearman(d, t);
      const moved = tiles.some((id) => L(c, id).props.x !== L(was, id).props.x);
      if (moved) return 'tiles moved';
      if (r < 0.9) return `rank correlation ${r.toFixed(2)}`;
      if (Math.max(...t) - Math.min(...t) < 0.3) return `spread ${(Math.max(...t) - Math.min(...t)).toFixed(2)}s`;
      return true;
    },
  },
  {
    id: 'chipgrid',
    ref: "for(let k=0;k<48;k++){const e=el('chip'+(k+1));e.x=456+(k%8)*144;e.y=330+Math.floor(k/8)*84}",
    text: 'chips 里的 48 个小块按编号 chip1 到 chip48 排成 8 列 6 行的整齐网格：横竖间距都是 24px，整个网格在画面正中，从左到右、从上到下排。',
    done: (c) => {
      for (let k = 0; k < 48; k++) {
        const p = L(c, chips[k]).props;
        const x = 456 + (k % 8) * 144,
          y = 330 + Math.floor(k / 8) * 84;
        if (!near(num(p.x), x) || !near(num(p.y), y)) return `${chips[k]} at ${p.x},${p.y}, want ${x},${y}`;
      }
      return true;
    },
  },
  {
    id: 'chipwave',
    ref: "const cs=$('chip*').sort((a,b)=>Math.hypot(a.left,a.top)-Math.hypot(b.left,b.top));cs.forEach((e,k)=>e.motion[0].at=0.1+k*0.02)",
    text: 'chips 里的 48 个小块改成从画面左上角往右下角依次出现：离画面左上角越近越早入场，最近的在 chips 开始后 0.1 秒，往后每一个晚 0.02 秒。位置不变。',
    done: (c, was) => {
      const d = chips.map((id) => Math.hypot(num(L(was, id).props.x), num(L(was, id).props.y)));
      const t = chips.map((id) => entrance(c, id));
      const r = spearman(d, t);
      if (chips.some((id) => L(c, id).props.x !== L(was, id).props.x)) return 'chips moved';
      if (r < 0.95) return `rank correlation ${r.toFixed(2)}`;
      if (Math.max(...t) - Math.min(...t) < 0.6) return `spread ${(Math.max(...t) - Math.min(...t)).toFixed(2)}s`;
      return true;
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
let answers: { tool: string; chars: number; ok: boolean; ms: number; err?: string; code?: string }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const t0 = performance.now();
      const r = await tools.call(name, input);
      // run calls an operation the toolset does not send: count the operation it ran
      const op = name === 'run' ? `run:${(input as { name?: string })?.name}` : name;
      // which form an edit took: its fields, and how long its input was (what the model wrote)
      const form =
        name === 'edit_elements'
          ? `[${Object.keys(input as object)
              .filter((k) => k !== 'composition')
              .join('+')} ${JSON.stringify(input).length}]`
          : '';
      answers.push({
        tool: op + form,
        chars: r.text.length,
        ok: r.ok,
        ms: Math.round(performance.now() - t0),
        ...(r.ok ? {} : { err: r.text.slice(0, 400) }),
        ...((input as { script?: string })?.script ? { code: (input as { script: string }).script } : {}),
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
// BENCH_CENTRE: say in the system prompt that x and y are the centre (what #202 adds to the index), so the arms differ
// only in run_script and not in knowing where x points
if (process.env.BENCH_CENTRE) {
  const system = Chats.prototype.system;
  Chats.prototype.system = function (this: Chats, c) {
    return `${system.call(this, c)}\nAn element's props x and y are its centre, not its top-left corner.`;
  };
}
const report: Record<string, unknown>[] = [];
// the first render starts Chromium: do it before any turn is timed
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-script-ab-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, {
    recursive: true,
    filter: (s) => !s.includes(`${path.sep}out`),
  });
  const ctx = createContext(dir);
  await registry.run('put_composition', { name: 'board', composition: BOARD }, ctx);
  const l = (await registry.run('lint', { composition: 'board', render: true }, ctx)) as { issues: { rule: string; severity: string }[] };
  console.log(
    'fixture lint:',
    l.issues
      .filter((x) => x.severity === 'error')
      .map((x) => x.rule)
      .join(', ') || 'no errors',
  );
}
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-script-ab.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
for (let rep = 0; rep < REPS; rep++)
  for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id)))
    for (const arm of ARMS) {
      // arm edit is edit_elements without its script field; arm script has it
      ARM = arm;
      const shape = arm === 'edit' ? withoutScript : arm === 'script-only' ? scriptOnly : arm === 'cand' ? candidate : full;
      edit.input = shape.input as typeof edit.input;
      edit.description = shape.description;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-script-ab-'));
      fs.cpSync(path.join(REPO, 'examples/tobs'), dir, {
        recursive: true,
        filter: (s) => !s.includes(`${path.sep}out`),
      });
      const project = new Project(dir);
      const ctx = createContext(dir);
      await registry.run('put_composition', { name: 'board', composition: BOARD }, ctx);
      const compiled = () =>
        compile(
          project.withPrecomps(
            {
              ...migrate(project.get('compositions', 'board')),
              assets: project.assets(),
            } as never,
            project.assets(),
            undefined,
            'board',
          ),
          project.tokens(),
        );
      const was = compiled();
      const chats = new Chats(project, REPO);
      const chat = chats.create('deepseek', 'board');
      requests = [];
      answers = [];
      const t0 = Date.now();
      let reply: { status?: string; error?: string; text?: string };
      if (process.env.BENCH_DRY) {
        reply = { status: 'dry' };
        await registry.run('edit_elements', { composition: 'board', script: task.ref }, ctx);
      } else
        try {
          ({ reply } = await chats.send({ chat: chat.id, text: task.text }));
        } catch (e) {
          reply = {
            status: 'error',
            error: e instanceof Error ? e.message : String(e),
          };
        }
      const s = Math.round((Date.now() - t0) / 100) / 10;
      let done: string | true;
      try {
        done = task.done(compiled(), was);
      } catch (e) {
        done = `check threw: ${e instanceof Error ? e.message : e}`;
      }
      const input = requests.reduce((a, r) => a + r.input, 0);
      const cached = requests.reduce((a, r) => a + r.cached, 0);
      const output = requests.reduce((a, r) => a + r.output, 0);
      const cost = price ? ((input - cached) * price.input + cached * (price.cacheRead ?? price.input) + output * price.output) / 1e6 : null;
      report.push({
        rep,
        task: task.id,
        arm,
        toolMs: answers.reduce((a, x) => a + x.ms, 0),
        toolTimes: answers.map((a) => a.ms),
        done: done === true,
        why: done === true ? undefined : done,
        s,
        requests: requests.length,
        tools: answers.map((a) => a.tool),
        calls: answers,
        failed: answers.filter((a) => !a.ok).length,
        input,
        cached,
        output,
        cost,
        status: reply.status,
        error: reply.error,
        reply: reply.text,
      });
      console.log(
        `${String(rep).padEnd(2)} ${task.id.padEnd(11)} ${arm.padEnd(7)} ${done === true ? 'done    ' : 'NOT DONE'} ${String(s).padStart(6)}s ${String(requests.length).padStart(3)} req ${String(input).padStart(7)} in ${String(output).padStart(6)} out  tools ${(answers.reduce((a, x) => a + x.ms, 0) / 1000).toFixed(1)}s: ${answers.map((a) => a.tool + (a.ok ? '' : '!')).join(' ')}${done === true ? '' : '  — ' + done}`,
      );
      fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
      fs.rmSync(dir, { recursive: true, force: true });
    }

// ---------------------------------------------------------------- summary per task and arm
const rowsOf = (task: string | null, arm: string) => report.filter((r) => (task === null || r.task === task) && r.arm === arm);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
console.log('\ntask        arm     done  sec   req  tools  input   output  $');
for (const task of [...TASKS.map((t) => t.id), null])
  for (const arm of ARMS) {
    const rs = rowsOf(task, arm) as any[];
    if (!rs.length) continue;
    console.log(
      `${(task ?? 'ALL').padEnd(11)} ${arm.padEnd(7)} ${rs.filter((r) => r.done).length}/${rs.length}  ${mean(rs.map((r) => r.s))
        .toFixed(1)
        .padStart(5)} ${mean(rs.map((r) => r.requests))
        .toFixed(1)
        .padStart(4)} ${mean(rs.map((r) => r.tools.length))
        .toFixed(1)
        .padStart(5)}  ${Math.round(mean(rs.map((r) => r.input)))
        .toString()
        .padStart(6)} ${Math.round(mean(rs.map((r) => r.output)))
        .toString()
        .padStart(7)}  ${mean(rs.map((r) => r.cost ?? 0)).toFixed(4)}`,
    );
  }
process.exit(0);
