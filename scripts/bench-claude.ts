// Whether an operation helps a coding agent that already has the project's files (#2518): each task is done with the
// operation and without it, by an agent that finds MOGA through its MCP server as any client does. The agent is
// whatever you run (Claude Code, a subagent, another CLI): it needs a shell and no API key of MOGA's. It is not told
// that a tool is on trial or missing.
//   node scripts/bench-claude.ts check [task,…]    no agent: the operation's own result must pass each check, and the untouched project fail it
//   node scripts/bench-claude.ts setup [task,…]    a run per task and arm, added to those there; prints each run's prompt file
//   (give each prompt file to a fresh agent; save its last reply as out/bench/claude/<run>/reply.txt)
//   node scripts/bench-claude.ts score [run,…]     each run: done or what is off, and the calls it made
// An agent calls MOGA with the `moga` script beside its project, one MCP call a process, so its shell can loop over
// calls, which a real MCP client cannot. Pictures (look, render) are left out in both arms.
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/server.ts';
import { createContext } from '../ops/context.ts';
import { make, TASKS, type Task } from './bench-claude-tasks.ts';

const OUT = path.resolve(import.meta.dirname, '..', 'out', 'bench', 'claude');
const PICTURES = ['look', 'render', 'export_frame', 'use_project'];
type Arm = 'file' | 'tool';
type Run = { task: string; arm: Arm; deny: string[] };
type Call = { name: string; input?: string; error?: string; ms: number };

const [command, ...rest] = process.argv.slice(2);
const only = rest[0]?.split(',');
const taskOf = (id: string): Task => {
  const t = TASKS.find((x) => x.id === id);
  if (!t) throw new Error(`no task "${id}": ${TASKS.map((x) => x.id).join(', ')}`);
  return t;
};
const wanted = () => (only ? only.map(taskOf) : TASKS);
const runFile = (run: string) => path.join(OUT, run, 'run.json');
const readRun = (run: string) => JSON.parse(fs.readFileSync(runFile(run), 'utf8')) as Run;

/** The task's project untouched, and with the operation's own result: what the checks compare with. */
async function references(t: Task) {
  const fixture = path.join(OUT, 'reference', t.id, 'untouched');
  const gold = path.join(OUT, 'reference', t.id, 'operation');
  make(fixture, t);
  make(gold, t);
  return { fixture, gold, answer: JSON.stringify(await t.gold(gold)) };
}

async function check() {
  for (const t of wanted()) {
    const { fixture, gold, answer } = await references(t);
    const done = t.id === 'rig' ? await t.check(gold, gold, fixture, rigReply(answer)) : await t.check(gold, gold, fixture, '');
    const untouched = await t.check(fixture, gold, fixture, '');
    console.log(`${t.id}: operation ${done === true ? 'passes' : `FAILS (${done})`}, untouched ${untouched === true ? 'PASSES' : 'fails'}`);
    if (done !== true || untouched === true) process.exitCode = 1;
  }
}
/** The one task answered in words: the reply its operation would give. */
function rigReply(answer: string) {
  const { eye, forward } = JSON.parse(answer).cameras[0].world;
  return JSON.stringify({ eye, forward });
}

function setup() {
  fs.mkdirSync(OUT, { recursive: true });
  let n = fs.readdirSync(OUT).filter((f) => /^p\d+$/.test(f)).length;
  for (const t of wanted())
    for (const arm of ['file', 'tool'] as const) {
      const run = `p${String(++n).padStart(2, '0')}`;
      const at = path.join(OUT, run);
      const project = path.join(at, 'project');
      make(project, t);
      fs.writeFileSync(runFile(run), JSON.stringify({ task: t.id, arm, deny: [...(arm === 'file' ? t.tools : []), ...PICTURES] } satisfies Run));
      const script = path.join(at, 'moga');
      fs.writeFileSync(script, `#!/bin/sh\nexec '${process.execPath}' '${import.meta.filename}' call ${run} "$@"\n`, { mode: 0o755 });
      const prompt = path.join(at, 'prompt.md');
      fs.writeFileSync(prompt, promptOf(project, script, t));
      console.log(`${run} ${t.id} ${arm}: ${prompt}`);
    }
}
const promptOf = (
  project: string,
  moga: string,
  t: Task,
) => `You are helping a person with their video project, made in MOGA. The project folder is ${project}. cd there first; work only inside it (read nothing else on this machine, MOGA's own source least of all; no web, no subagents).

You are connected to MOGA through its MCP tools, which you call here from the shell, in the project folder:
  ${moga} guide                       the MCP server's instructions: read them first
  ${moga} tools                       the tools it lists, with their inputs
  ${moga} <tool> '<input as JSON>'    call one (e.g. load_tools '{"names":["timeline"]}', run '{"name":"timeline","input":{"composition":"x"}}')
Rendering pictures (look, render) is not available in this session. You also have your own file tools and shell for the project's files.

The person's request:

${t.text}

Do it, check it, and stop: do not ask back. Finish with a reply of a line or two to the person in Chinese (and the JSON line, if they asked for one).
`;

/** One MCP call in a run's project, as its arm sees MOGA: an operation it goes without is in no list and is unknown. */
async function call(run: string, name = 'tools', json = '{}') {
  const { deny } = readRun(run);
  const { server } = createMcpServer(createContext(path.join(OUT, run, 'project')));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'claude-code', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const t0 = Date.now();
  let out: string;
  let failed = false;
  try {
    const { tools } = await client.listTools();
    if (name === 'tools') {
      out = tools
        .filter((t) => !deny.includes(t.name))
        .map((t) => `${t.name}: ${t.description}\ninput: ${JSON.stringify(t.inputSchema)}`)
        .join('\n\n');
      // a tool that lists the others by name
      for (const d of deny) out = out.replace(new RegExp(`\\b${d}, |, ${d}\\b`, 'g'), '');
    } else if (name === 'guide') {
      const says = (s: string) => !deny.some((d) => s.includes(d));
      out = (client.getInstructions() ?? '')
        .split('\n')
        .map((line) =>
          line
            .split(/(?<=[.;]) /)
            .filter(says)
            .join(' '),
        )
        .join('\n');
    } else {
      const input = JSON.parse(json) as { name?: string; names?: string[]; calls?: { name: string }[] };
      const asked = [name, ...(name === 'run' ? [input.name, ...(input.calls ?? []).map((c) => c.name)] : name === 'load_tools' ? (input.names ?? []) : [])];
      const without = asked.find((x) => x && deny.includes(x));
      if (without) throw new Error(`unknown operation "${without}"`);
      // an operation outside the list goes through run, as a client sends it
      const direct = tools.some((t) => t.name === name);
      const r = await client.callTool(direct ? { name, arguments: input } : { name: 'run', arguments: { name, input } });
      failed = !!r.isError;
      out = (r.content as { type: string; text?: string }[]).map((c) => c.text ?? `[${c.type}]`).join('\n');
    }
  } catch (e) {
    failed = true;
    out = (e as Error).message;
  }
  const said: Call = { name, input: json, ms: Date.now() - t0, ...(failed ? { error: out.slice(0, 300) } : {}) };
  fs.appendFileSync(path.join(OUT, run, 'calls.jsonl'), JSON.stringify(said) + '\n');
  fs.writeSync(1, (failed ? 'Error: ' : '') + out + '\n');
  if (failed) process.exitCode = 1;
}

/** What a call was for: the operations a run or load_tools names. */
function callWords(c: Call) {
  const names =
    c.name === 'run' || c.name === 'load_tools'
      ? [...(c.input ?? '').matchAll(/"(?:name|names)":\s*(\[[^\]]*\]|"\w+")/g)].map((m) => m[1]!.replace(/["\s[\]]/g, ''))
      : [];
  return (names.length ? `${c.name}:${names.join(',')}` : c.name) + (c.error ? '!' : '');
}
async function score() {
  const runs = only ?? fs.readdirSync(OUT).filter((f) => /^p\d+$/.test(f));
  const refs = new Map<string, Awaited<ReturnType<typeof references>>>();
  for (const run of runs) {
    const { task, arm } = readRun(run);
    const t = taskOf(task);
    if (!refs.has(task)) refs.set(task, await references(t));
    const { gold, fixture } = refs.get(task)!;
    const read = (f: string) => (fs.existsSync(path.join(OUT, run, f)) ? fs.readFileSync(path.join(OUT, run, f), 'utf8') : '');
    // what an agent left can be broken in any way: that is its result, not the bench's
    const r = await t.check(path.join(OUT, run, 'project'), gold, fixture, read('reply.txt')).catch((e: Error) => `does not read: ${e.message.slice(0, 200)}`);
    const calls = read('calls.jsonl')
      .split('\n')
      .filter(Boolean)
      .map((l) => callWords(JSON.parse(l) as Call));
    console.log(`${run} ${task} ${arm}: ${r === true ? 'done' : `missed: ${r}`} | ${calls.join(' ')}`);
  }
}

if (command === 'check') await check();
else if (command === 'setup') setup();
else if (command === 'score') await score();
else if (command === 'call' && rest[0]) await call(rest[0], rest[1], rest[2]);
else throw new Error('node scripts/bench-claude.ts check | setup | score');
// the engines kept for stills would hold the process open
process.exit();
