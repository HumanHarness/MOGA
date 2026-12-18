// A home device's MOGA process for test/live-agent-handoff.test.ts, run as a child process so the test can kill it
// (SIGKILL) at a chosen point of a cross-device chat ask and start a new process from what the device kept. Its room
// is the parent's in-memory room, reached over IPC as a socket. What it keeps across processes is what the app keeps
// in the MOGA home and the project folder: the project files, what it agreed with the room and who it is to the room
// (LiveSyncOptions.agreed, copy). Nothing else of the old process survives.
//
// argv[2]: JSON { dir, state, device, gates }. gates lists the stages at which a run waits for the parent's `go`:
//   'took'      the ask started (chat_send called), before any tool ran
//   'executed'  the tool ran and its edit is written (an external effect), before the turn's chat file is written
//   'written'   the turn's chat file is written, before the run returns (and so before `done`)
// Messages to the parent: { t: 'stage', stage, chat, text, pid } at each stage, { t: 'send', id, text },
// { t: 'connect', id }, { t: 'state', state }. From the parent: { t: 'open' | 'msg' | 'close', id, data? }, { t: 'go' }.
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import type { Agreed, CopyRecord } from '../ops/live-options.ts';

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

function writeFile(rel: string, v: unknown) {
  const p = path.join(args.dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  sync.noteWrite(p);
}

const sync: LiveSync = new LiveSync(args.dir, 'agents', {
  device: args.device,
  gather: 0,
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
  onState: (s) => send({ t: 'state', state: s.state }),
  // the app's chat_send for an ask: the turn's tool edits the project (an effect the room hears at once), then the
  // conversation is written as one change at its end
  run: async (chat, input) => {
    const text = String(input.text ?? '');
    await stage('took', chat, text);
    const ledger = path.join(args.dir, 'compositions', `${chat}.json`);
    const before = fs.existsSync(ledger) ? (JSON.parse(fs.readFileSync(ledger, 'utf8')) as { runs: number }).runs : 0;
    writeFile(`compositions/${chat}.json`, { runs: before + 1 });
    await stage('executed', chat, text);
    writeFile(`chats/${chat}.json`, {
      id: chat,
      messages: [{ id: `reply-${process.pid}`, role: 'agent', text }],
    });
    await stage('written', chat, text);
  },
});
sync.start();
