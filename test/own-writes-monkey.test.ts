// One window's edits, undos and redos in line, under a monkey (formal/own-writes, #2490): the Studio's own modules
// (own-writes.ts, undo-step.ts, sound-menu.ts, scope.ts) against a server that answers when the walk says so. The person
// edits, splits, removes a sound's effect, undoes and redoes, opens the other project and comes back; another device
// writes; requests fail; the window closes with some still waiting. After each step: what the window says is about the
// project it shows, the server got what goes in line in the order it was asked for, and an edit was refused only when
// another device or an undo changed the composition since the rows were read. At the end the window closes as saved only
// when none of those that had waited in line failed.
//
// Replay: SEED=7 STEPS=60 TOLD=1 node scripts/tests.ts fast test/own-writes-monkey.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coded, errorCode } from '../core/error-code.ts';
import { seeded } from './monkey/frame-supply.ts';
import { noop, run } from './studio-module.ts';

const STEPS = Number(process.env.STEPS ?? 60);
const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: 300 }, (_, i) => 2490 + i);
type Commit = { id: string; by: 'window' | 'other'; undoes?: string; redoes?: string };
type Sent = { n: number; name: string; answer(fails: boolean): void };
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((done) => setImmediate(done));
};
const hit = new Set<string>();

async function walk(seed: number) {
  const rnd = seeded(seed);
  const pick = <T>(from: readonly T[]) => from[Math.floor(rnd() * from.length)]!;
  const trail: string[] = [];
  const fail = (why: string) => assert.fail(`SEED=${seed} STEPS=${STEPS}: ${why}\n  ${trail.join('\n  ')}`);
  // found inside a call of the Studio's, which would catch it: told after the step
  let wrong = '';

  // the server: a history for each project, compared as othersSince in ops/history.ts does
  const logs: Record<string, Commit[]> = { one: [{ id: 'one0', by: 'other' }], two: [{ id: 'two0', by: 'other' }] };
  let made = 0;
  const commit = (project: string, c: Omit<Commit, 'id'>) => {
    const id = `${project}${++made}`;
    logs[project]!.push({ id, ...c });
    return id;
  };
  const undoable = (log: Commit[]) => {
    const done: string[] = [];
    for (const c of log.slice(1)) {
      if (c.undoes) done.splice(done.indexOf(c.undoes), 1);
      else done.push(c.redoes ?? c.id);
    }
    return done.at(-1);
  };
  const redoable = (log: Commit[]) => {
    const undone: string[] = [];
    for (const c of log.slice(1)) {
      if (c.undoes) undone.push(c.undoes);
      else if (c.redoes) undone.pop();
      else undone.length = 0;
    }
    return undone.at(-1);
  };
  const serve = (project: string, name: string, input: { base?: string; own?: string[] }) => {
    const log = logs[project]!;
    if (name === 'undo' || name === 'redo') {
      const of = name === 'undo' ? undoable(log) : redoable(log);
      if (!of) {
        hit.add('nothing');
        throw coded(name === 'undo' ? 'history/nothing_to_undo' : 'history/nothing_to_redo', {}, `nothing to ${name}`);
      }
      commit(project, { by: 'window', [name === 'undo' ? 'undoes' : 'redoes']: of });
      return { message: `${name === 'undo' ? '撤回' : '重做'}：transform_elements ${project}` };
    }
    if (input.base) {
      const since = log.slice(log.findIndex((c) => c.id === input.base) + 1).filter((c) => !input.own?.includes(c.id));
      if (since.length) {
        hit.add('refused');
        if (since.every((c) => c.by === 'window' && !c.undoes && !c.redoes)) wrong ||= `${name} was refused for the window's own ${since.map((c) => c.id)}`;
        throw coded('timeline/changed', {}, 'changed since');
      }
      if (input.own) hit.add('own');
    }
    return { version: commit(project, { by: 'window' }) };
  };

  // the window
  let shown = 'one';
  let rows = 'one0';
  const reads: (() => void)[] = [];
  const sent: Sent[] = [];
  const got: number[] = [];
  const failed = new Set<number>();
  // those that waited in line, until they are answered: the window is kept for them
  const kept = new Set<number>();
  const asked: number[] = [];
  let n = 0;
  const call = (project: string, name: string, input: object) => {
    // what goes in line is sent in the order it was asked for
    const mine = asked.shift() ?? fail(`${name} was sent and never asked for`);
    got.push(mine);
    return new Promise((done, no) =>
      sent.push({
        n: mine,
        name,
        answer(fails) {
          if (!w.closed) kept.delete(mine);
          try {
            if (fails) throw new Error('disk full');
            done(serve(project, name, input as object));
          } catch (e) {
            if (!errorCode(e)?.code.startsWith('history/nothing')) failed.add(mine);
            no(e as Error);
          }
        },
      }),
    );
  };
  const scope = run('../scope.ts', { context: () => () => null, focusedWindow: noop }, [], [], { Map });
  const w = scope.newScope('main');
  const said = (words: string) => {
    if (!words.startsWith('did')) return;
    hit.add('said');
    if (!words.endsWith(shown)) wrong ||= `"${words}" was said in project ${shown}`;
  };
  const read = () =>
    new Promise<void>((done) => {
      const of = shown;
      reads.push(() => {
        if (of === shown) rows = logs[of]!.at(-1)!.id;
        done();
      });
    });
  const stands = {
    ...scope,
    errorCode,
    base: { of: () => () => shown },
    stillInProject: () => {
      const at = shown;
      return () => !w.closed && at === shown;
    },
    rpc: (name: string, input: object) => call(shown, name, input),
    rpcAt: (at: string, name: string, input: object) => (hit.add('elsewhere'), call(at, name, input)),
    refresh: read,
    loadProject: read,
    paramWrites: { update: noop },
    t: (key: string, v?: { what: string }) => (key === 'shortcut.undid' || key === 'shortcut.redid' ? `did ${v!.what}` : key),
    opName: (name: string) => name,
    tell: said,
    tellError: noop,
    errorWords: String,
  };
  const own = run('own-writes.ts', stands);
  const { step } = run('undo-step.ts', { ...stands, ...own });
  const { effectEntries } = run('sound-menu.ts', { ...stands, ...own });
  const edit = (name: string) => own.writeOnRows(name, { composition: 'main', elements: ['card'], base: rows }, w).then(() => w.run(read), noop);
  const asks: Record<string, () => unknown> = {
    drag: () => edit('transform_elements'),
    split: () => edit('split_element'),
    remove: () => effectEntries('main', 'voice/cut', w)[0].onSelect(),
    undo: () => step('undo'),
    redo: () => step('redo'),
  };
  const moves: Record<string, () => void> = {
    answer: () => sent.length && sent.splice(Math.floor(rnd() * sent.length), 1)[0]!.answer(rnd() < 0.15),
    read: () => reads.shift()?.(),
    other: () => void commit(shown, { by: 'other' }),
    open: () => {
      shown = shown === 'one' ? 'two' : 'one';
      rows = logs[shown]!.at(-1)!.id;
    },
  };
  const deal = [
    ...Object.keys(asks),
    ...Object.keys(asks),
    'answer',
    'answer',
    'answer',
    'answer',
    'answer',
    'answer',
    'read',
    'read',
    'read',
    'other',
    'open',
  ];
  for (let i = 0; i < STEPS; i++) {
    const what = pick(deal);
    trail.push(`${what} (${shown})`);
    hit.add(what);
    if (asks[what]) {
      asked.push(++n);
      w.run(asks[what]);
      if (asked.includes(n)) kept.add(n);
    } else moves[what]!();
    await settle();
    if (wrong) fail(wrong);
  }
  assert.deepEqual(
    got,
    [...got].sort((a, b) => a - b),
  );

  const waiting = [...kept];
  trail.push(`close, ${waiting.length} waiting`);
  let ended = '';
  scope.finishSaves(w, (r: string) => (ended = r), 1 << 30);
  scope.closeScope(w);
  while (sent.length || reads.length) {
    moves.answer!();
    reads.shift()?.();
    await settle();
  }
  const lost = waiting.filter((x) => failed.has(x));
  if (waiting.length) hit.add(lost.length ? 'closed failed' : 'closed saved');
  if (asked.length) fail(`${asked.length} were never sent`);
  if (ended !== (lost.length ? 'failed' : 'saved')) fail(`closed as "${ended}" with ${lost.length} of ${waiting.length} waiting lost`);
}

test(`a window's edits and undos in line hold under a monkey, ${SEEDS.length} walks from seed ${SEEDS[0]}`, async () => {
  for (const seed of SEEDS) await walk(seed);
  if (process.env.TOLD) console.log([...hit].sort().join(', '));
  if (process.env.SEED) return;
  const want = [
    'answer',
    'closed failed',
    'closed saved',
    'drag',
    'elsewhere',
    'nothing',
    'open',
    'other',
    'own',
    'read',
    'redo',
    'refused',
    'remove',
    'said',
    'split',
    'undo',
  ];
  assert.deepEqual([...hit].sort(), want, 'the walks reached every case');
});
