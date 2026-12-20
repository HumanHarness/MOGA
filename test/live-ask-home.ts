// A home device's MOGA process for test/live-agent-handoff.test.ts, run as a child process so the test can kill it
// (SIGKILL) at a chosen point of a cross-device chat ask and start a new process from what the device kept. Its room
// is the parent's in-memory room, reached over IPC as a socket. What it keeps across processes is what the app keeps
// in the MOGA home and the project folder: the project files (the conversations among them), what it agreed with the
// room and who it is to the room (LiveSyncOptions.agreed, copy). Nothing else of the old process survives.
//
// An ask runs as the app runs it (cli/moga.ts asks.run): the real chat_send, queued behind a running turn, with the
// message keeping the ask's id, so Chats saves the message and a running reply before the turn starts and answers a
// message it already answered without a turn. Only the engine is a stand-in: its turn passes its tool through the
// turn's gate (as engines.ts PreToolUse does), and the tool writes compositions/<chat>.json { runs } with its own
// file tool (an effect the room hears at once). Chats writes the conversation at the turn's end.
//
// argv[2]: JSON { dir, state, device, gates }. gates lists the stages at which a run waits for the parent's `go`:
//   'took'      the turn started (chat_send saved the message), before any tool ran
//   'executed'  the tool ran and its edit is written (an external effect), before the turn ends
//   'late'      (only when listed) after 'executed', the run's tool writes again, merging { run: <chat> } into
//               compositions/shared.json, then waits
//   'written'   the turn ended and its conversation is written, before the run returns (and so before `done`)
// Messages to the parent: { t: 'stage', stage, chat, text, pid } at each stage ('refused' with why when the gate said
// no), { t: 'send', id, text }, { t: 'connect', id }, { t: 'state', state }. From the parent: { t: 'open' | 'msg' |
// 'close', id, data? }, { t: 'go' }, { t: 'edit', file, value, merge?, by? } (the person edits a file here with a MOGA
// operation; merge: into the JSON there; by: a conversation's turn { chat, message } wrote it with its own file tools),
// { t: 'say', chat, text } (the person sends a message of their own to a chat here). The run's tool records its writes
// as its turn's (by its chat and reply), as a conversation's file tools do.

import { mock } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import type { Agreed, CopyRecord } from '../ops/live-options.ts';
import { adopt, holdChats } from '../ops/live-sync.ts';
import { personsEdits, theirEdits } from '../ops/live-fence.ts';
import { registry } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';
import { ENGINES } from '../agent/engines.ts';
import { runAsk } from '../agent/ask-turn.ts';
import * as history from '../ops/history.ts';

type Args = {
  dir: string;
  state: string;
  device: { id: string; name: string };
  gates: string[];
};
const args = JSON.parse(process.argv[2]!) as Args;
const send = (m: unknown) => process.send!(m);

type Kept = { agreed: Agreed | null; copy: CopyRecord | null };
const kept: Kept = fs.existsSync(args.state) ? JSON.parse(fs.readFileSync(args.state, 'utf8')) : { agreed: null, copy: null };
// written whole or not at all, as the app keeps it (writeFileAtomic): a SIGKILL never leaves half a record
const keep = () => {
  fs.writeFileSync(args.state + '.tmp', JSON.stringify(kept));
  fs.renameSync(args.state + '.tmp', args.state);
};

const sockets = new Map<string, Socket>();
let n = 0;
let waiting: (() => void) | null = null;
process.on('message', (m: { t: string; id?: string; data?: string }) => {
  if (m.t === 'go') {
    const w = waiting;
    waiting = null;
    w?.();
    return;
  }
  if (m.t === 'say') {
    // the person on the home sends a message of their own to the chat (a turn here, not another device's ask)
    const e = m as unknown as { chat: string; text: string };
    open(e.chat);
    void registry.run('chat_send', { chat: e.chat, text: e.text }, context()).catch((err: Error) => console.error('say failed', err));
    return;
  }
  if (m.t === 'edit') {
    const e = m as unknown as { file: string; value: unknown; merge?: boolean; by?: { chat: string; message: string } };
    const c = e.by
      ? { author: { kind: 'agent' as const, surface: 'mcp', by: e.by }, op: 'files', message: 'a conversation writes' }
      : { author: { kind: 'person' as const, surface: 'studio' }, op: 'edit', message: 'the person edits' };
    void history
      .around(context().project, c, () => writeFile(e.file, e.merge ? { ...readJson(e.file), ...(e.value as object) } : e.value))
      .then(() => stage('edited', e.file, ''))
      .catch((err: Error) => console.error('edit failed', err));
    return;
  }
  const s = sockets.get(m.id!);
  if (!s) return;
  if (m.t === 'open') s.onopen?.();
  if (m.t === 'msg') s.onmessage?.({ data: m.data });
  if (m.t === 'close') {
    sockets.delete(m.id!);
    s.onclose?.();
  }
});

async function stage(stage: string, chat: string, text: string) {
  send({ t: 'stage', stage, chat, text, pid: process.pid });
  if (!args.gates.includes(stage)) return;
  await new Promise<void>((resolve) => (waiting = resolve));
}

function readJson(rel: string): Record<string, unknown> {
  const p = path.join(args.dir, rel);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
}
/** A write of the turn's own file tool, recorded as its turn's (agent/files.ts recordWrite). */
function toolWrite(chat: string, turn: string | undefined, rel: string, v: unknown) {
  const by = { chat, message: turn ?? '' };
  return history.around(context().project, { author: { kind: 'agent', surface: 'mcp', by }, op: 'files', message: 'the tool writes' }, () => writeFile(rel, v));
}

function writeFile(rel: string, v: unknown) {
  const p = path.join(args.dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
  sync.noteWrite(p);
}

const sync: LiveSync = new LiveSync(args.dir, 'agents', {
  device: args.device,
  gather: 0,
  holds: holdChats(args.dir),
  token: () => 'good',
  connect: () => {
    const id = `${process.pid}-${++n}`;
    const s: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send: (text) => send({ t: 'send', id, text }),
      close: () => send({ t: 'close', id }),
    };
    sockets.set(id, s);
    send({ t: 'connect', id });
    return s;
  },
  agreed: kept.agreed,
  onAgreed: (a) => {
    kept.agreed = a;
    keep();
  },
  copy: kept.copy,
  keep: async (c) => {
    kept.copy = c;
    keep();
  },
  onState: (s) => send({ t: 'state', state: s.state, fenced: s.fenced }),
  // as the app tells a person's own edits from the run's (live-sync.ts begin)
  theirs: (run, files) => theirEdits({ dir: args.dir }, run, files),
  persons: (run, files) => personsEdits({ dir: args.dir }, run, files),
  // the app's run of an ask (cli/moga.ts asks.run, the same runAsk)
  run: async (chat, input, id) => {
    const ctx = context();
    open(chat);
    await runAsk(
      args.dir,
      (i) => registry.run('chat_send', { ...i, chat }, ctx),
      () => ctx.chats.get(chat),
      input,
      id,
      (message) => ctx.chats.held.moving(chat, message),
    );
    sync.noteWrite(path.join(args.dir, 'chats', `${chat}.json`));
    await stage('written', chat, String(input.text ?? ''));
  },
});
adopt(path.resolve(args.dir), sync);
let ctx: Context | undefined;
/** A conversation started on this device (it names no home device: it runs here), made when first used. */
function open(chat: string) {
  if (!fs.existsSync(path.join(args.dir, 'chats', `${chat}.json`)))
    writeFile(`chats/${chat}.json`, { id: chat, title: chat, engine: 'claude', createdAt: new Date().toISOString(), messages: [] });
}
/** The project as the app opens it, once its moga.json came from the room. */
const context = () => (ctx ??= createContext(args.dir));

// the engine of the conversation: its turn's one tool, through the turn's gate
const real = ENGINES.claude;
ENGINES.claude = {
  ...real,
  available: () => ({ ok: true, detail: 'stub' }),
  async turn(i, on) {
    const chat = i.conversation!;
    await stage('took', chat, i.prompt);
    const why = await i.gate?.('write_file');
    if (why) {
      send({ t: 'stage', stage: 'refused', chat, text: why, pid: process.pid });
      throw new Error(why);
    }
    const ledger = path.join(args.dir, 'compositions', `${chat}.json`);
    const before = fs.existsSync(ledger) ? (JSON.parse(fs.readFileSync(ledger, 'utf8')) as { runs: number }).runs : 0;
    await toolWrite(chat, i.turn, `compositions/${chat}.json`, { runs: before + 1 });
    await stage('executed', chat, i.prompt);
    const shift = args.gates.includes('rollback') ? -1 : args.gates.includes('forward') ? 1 : 0;
    if (shift) mock.timers.enable({ apis: ['Date'], now: Date.now() + shift * 3_600_000 });
    if (args.gates.includes('late')) {
      await toolWrite(chat, i.turn, 'compositions/shared.json', { ...readJson('compositions/shared.json'), run: chat });
      await stage('late', chat, i.prompt);
    }
    // the reply names the process that wrote it: a stale turn's reply in the room is seen by it
    on({ kind: 'text', text: `done by ${process.pid}` });
    return { text: `done by ${process.pid}`, tools: [] };
  },
};
sync.start();
