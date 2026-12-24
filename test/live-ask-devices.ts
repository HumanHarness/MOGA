// The devices of test/live-agent-handoff.test.ts and test/live-agent-attribution.test.ts: the home device, whose MOGA
// process runs in a child (test/live-ask-home.ts) the test can kill and start again, the person's browser in this
// process that sends the asks, and what the room keeps of them.
import assert from 'node:assert/strict';
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { LiveSync, type Socket, type SyncStatus } from '../ops/live-copy.ts';
import { killDuringSave } from './live-save-fault.ts';
import { readCopy } from '../ops/live-owner.ts';
import { memoryRoom, project, tick, write } from './live-room.ts';

export type Room = ReturnType<typeof memoryRoom>;
export const mac = { id: 'mac', name: 'Mac' };
export const web = { id: 'web', name: 'Browser' };
const CHILD = path.join(import.meta.dirname, 'live-ask-home.ts');

/** What each device of the running test has seen, said when a wait gives up: a slow machine shows the work still
 * moving (a process starting, stages coming), a lost message shows every side done and waiting (#2465). */
const scene = new Set<() => string>();
/** Home processes started and not yet heard from: loading MOGA's modules takes half a second on an idle machine and
 * several on a loaded one, with nothing to show for it until the first message. */
const starting = new Set<ChildProcess>();
/** Bumped by every message of a home process and every exit: the other side is still at work. */
let heardFromHomes = 0;
/**
 * Waits until ok holds. The budget is rounds in which nothing moved: no home process said anything and none is still
 * starting. A home's work happens in another process, at the speed the machine gives it, so a wait counted in this
 * process's ticks would give up on a loaded machine while the home is still working; a message lost leaves every side
 * silent, and that still gives up after `rounds`. `starting` holds a process only until it speaks or exits, and
 * `atMost` rounds in all bound a process that neither speaks nor exits.
 */
export async function until(ok: () => boolean, why: string, rounds = 600, atMost = 20_000) {
  const t0 = performance.now();
  let idle = 0;
  let seen = heardFromHomes;
  for (let i = 0; i < atMost; i++) {
    if (ok()) return;
    if (heardFromHomes !== seen || starting.size) {
      seen = heardFromHomes;
      idle = 0;
    } else if (++idle >= rounds) break;
    await tick();
  }
  assert.fail(
    `${why} (gave up after ${idle} rounds with nothing heard, ${Math.round(performance.now() - t0)} ms in all)\n${[...scene].map((f) => f()).join('\n')}`,
  );
}
export function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}
/** How often the request's tool ran, as the room has it. */
export const runs = (room: Room, chat: string) => (room.saved.files[`compositions/${chat}.json`] as { runs: number } | undefined)?.runs ?? 0;
export const waits = (room: Room, id: string) => room.core.asks['asks'].has(id) as boolean;
export const askState = (room: Room, id: string) => (room.core.asks['asks'].get(id) as { state?: string } | undefined)?.state;

export type Stage = { stage: string; chat: string; text: string; pid: number };

/** The home device: its folder and kept state survive each process; `start` is the app starting again. */
export function homeDevice(t: TestContext, room: Room, gates: string[], token = 'good') {
  const dir = project({});
  const state = path.join(dir, '..', path.basename(dir) + '.kept.json');
  const stages: Stage[] = [];
  let child: ChildProcess | null = null;
  let offline = false;
  const parked: (() => void)[] = [];
  const live = new Map<string, Socket>();
  let fenced: NonNullable<SyncStatus['fenced']> = [];
  let born = 0;
  const heard: string[] = [];
  const device = {
    dir,
    stages,
    state: '',
    get fenced() {
      return fenced;
    },
    start() {
      fenced = [];
      born = performance.now();
      heard.length = 0;
      const me = fork(CHILD, [JSON.stringify({ dir, state, device: mac, gates })], { execArgv: process.execArgv, stdio: 'inherit' });
      child = me;
      starting.add(me);
      me.on('message', (m: { t: string; id: string; text: string; state: string; fenced?: SyncStatus['fenced'] } & Stage) => {
        starting.delete(me);
        heardFromHomes++;
        if (child !== me) return;
        heard.push(
          `${Math.round(performance.now() - born)}ms ${m.t}${m.t === 'stage' ? ':' + m.stage : m.t === 'state' ? ':' + m.state : ''}${m.t === 'send' ? ':' + (JSON.parse(m.text) as { t: string }).t : ''}`,
        );
        if (m.t === 'stage')
          stages.push({
            stage: m.stage,
            chat: m.chat,
            text: m.text,
            pid: m.pid,
          });
        if (m.t === 'state') {
          device.state = m.state;
          fenced = m.fenced ?? [];
        }
        if (m.t === 'connect') {
          const wire = () => {
            if (child !== me) return;
            const s = room.connect(token);
            live.set(m.id, s);
            // a killed process stays `connected` until its exit is heard: what reaches it in between is lost, as on a network
            const tell = (said: object) => me.connected && me.send(said, () => {});
            s.onopen = () => tell({ t: 'open', id: m.id });
            s.onmessage = (e) => tell({ t: 'msg', id: m.id, data: e.data });
            s.onclose = () => {
              live.delete(m.id);
              tell({ t: 'close', id: m.id });
            };
          };
          if (offline) parked.push(wire);
          else wire();
        }
        if (m.t === 'send') live.get(m.id)?.send(m.text);
        if (m.t === 'close') live.get(m.id)?.close();
      });
      me.on('exit', () => {
        starting.delete(me);
        heardFromHomes++;
        // the room sees the socket of a killed process close
        for (const s of live.values()) s.close();
      });
      return device;
    },
    go: () => child?.send({ t: 'go' }),
    /** The person edits a file on the home with a MOGA operation (history records it as theirs); merge: into the JSON
     * there; by: a conversation's turn on the home wrote it with its own file tools. */
    edit: (file: string, value: unknown, o: { merge?: boolean; by?: { chat: string; message: string } } = {}) => child?.send({ t: 'edit', file, value, ...o }),
    /** The person on the home sends a message of their own to a chat there. */
    say: (chat: string, text: string) => child?.send({ t: 'say', chat, text }),
    /** SIGKILL: no done, no flush, no goodbye. */
    async kill() {
      const me = child!;
      child = null;
      device.state = '';
      if (me.exitCode === null && me.signalCode === null) {
        const exited = new Promise((r) => me.once('exit', r));
        me.kill('SIGKILL');
        await exited;
      }
      await tick();
    },
    /** The network drops: the process runs on, its sockets close and it cannot reach the room until `heal`. */
    partition() {
      offline = true;
      for (const s of live.values()) s.close();
    },
    heal() {
      offline = false;
      for (const w of parked.splice(0)) w();
    },
    ran: (chat: string, stage = 'took') => stages.filter((s) => s.chat === chat && s.stage === stage).length,
  };
  const seen = () => {
    const asks = [...(room.core.asks['asks'] as Map<string, { state?: string }>)].map(([id, a]) => `${id}:${a.state ?? '?'}`);
    const last = stages.slice(-4).map((x) => `${x.chat}/${x.stage}@${x.pid}`);
    return `  home: process ${child ? `${child.pid} ${child.exitCode === null && child.signalCode === null ? 'running' : 'exited'}` : 'none'}, state ${device.state || '-'}, sockets ${live.size}${offline ? ', offline' : ''}, last stages [${last.join(' ')}], heard from this process [${heard.slice(-12).join(', ')}]\n  room asks: [${asks.join(' ')}]`;
  };
  scene.add(seen);
  t.after(async () => {
    scene.delete(seen);
    if (child) await device.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(state, { force: true });
  });
  return device;
}

/** A copy in this process: the person's browser that sends the asks. */
export function sender(t: TestContext, room: Room, token = 'good', files: Record<string, unknown> = { 'moga.json': { name: 'asks' } }, device = web) {
  const c = new LiveSync(project(files), 'agents', {
    device,
    gather: 0,
    token: () => token,
    connect: () => room.connect(token),
  });
  const seen = () => `  sender ${device.id}: ${JSON.stringify(c.status())}`;
  scene.add(seen);
  t.after(async () => {
    scene.delete(seen);
    c.stop();
    await c.idle();
    fs.rmSync(c.dir, { recursive: true, force: true });
  });
  return c.start();
}
export const shown = (c: LiveSync, chat: string) =>
  c.asks.show({
    id: chat,
    messages: [] as {
      id: string;
      role: 'user' | 'agent';
      text: string;
      at: string;
      status?: 'error' | 'running';
    }[],
  }).messages;

/** The sender carries an ask it took back into a turn of its own (chat_send with an API engine, liveAsk): its tool runs here. */
export function runHere(c: LiveSync, chat: string) {
  const f = path.join(c.dir, 'compositions', `${chat}.json`);
  const before = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as { runs: number }).runs : 0;
  write(c, `compositions/${chat}.json`, { runs: before + 1 });
}

// Run the native save fault against the actual record the child left,
// then let its next process read only what survived that save.
export function interruptSave(dir: string, marker: 'skew' | 'legacy' | 'gap') {
  const file = dir + '.kept.json';
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(state.copy.active);
  if (marker === 'legacy') delete state.copy.active.historyHead;
  else if (marker === 'gap') state.copy.active.historyHead = 'missing';
  else state.copy.active.since = '2099-01-01T00:00:00.000Z';
  const target = path.join(dir, '.moga', 'room.copy.json');
  fs.writeFileSync(target, JSON.stringify(state.copy));
  killDuringSave(target);
  state.copy = readCopy(target);
  fs.writeFileSync(file, JSON.stringify(state));
}
