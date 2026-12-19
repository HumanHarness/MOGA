// A conversation's turns for messages another device sent (agent/ask-turn.ts, sync.md#chats): which turn the ask's
// gate belongs to, and waiting for an ask queued behind a turn until its own turn ended.
//
//   node --import ./test/home.ts --test test/chat-ask.test.ts
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { tmpProject } from './helpers.ts';

let run: (name: string, input: Record<string, unknown>) => Promise<any>;
let ctxRef: any;

before(async () => {
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(tmpProject());
  run = (name, input) => registry.run(name, input, ctx);
  ctxRef = ctx;
});

test("a turn is gated by another device's ask only when it answers the ask's message, not a message of the person's", async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const { turnGates } = await import('../ops/live-sync.ts');
  const real = ENGINES.claude;
  const realGate = turnGates.of;
  const asked: string[] = [];
  let refused: string | null = null;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      refused = (await i.gate?.('note')) ?? null;
      if (refused) throw new Error(refused);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    // as live sync answers: a gate only for the turn of the ask's own message (live-asks.ts gate)
    turnGates.of = (_dir, _chat, message) => (asked.push(message), message === 'ask-9' ? async () => 'stopped: this request was cancelled' : undefined);
    await run('chat_send', { chat: chat.id, text: 'mine' });
    assert.equal(refused, null, "the person's own message runs ungated");
    await run('chat_send', { chat: chat.id, text: 'theirs', message: 'ask-9' });
    assert.match(String(refused), /cancelled/);
    assert.equal(asked.length, 2);
    assert.notEqual(asked[0], 'ask-9');
    assert.equal(asked[1], 'ask-9', 'the gate is asked for by the message the turn answers');
  } finally {
    ENGINES.claude = real;
    turnGates.of = realGate;
  }
});

test('an ask queued behind a turn is waited for while it moves to its own turn, however long that takes', async () => {
  const { turnEnded } = await import('../agent/ask-turn.ts');
  // the message is out of the conversation while it moves to its own turn (Chats held.next, then send waiting for the
  // project's lock to take its checkpoint), longer than any fixed wait
  let messages: { id: string; role: string; status?: string }[] = [];
  let moving = true;
  let ended = false;
  const wait = turnEnded(
    () => ({ messages }),
    () => undefined,
    'ask-q',
    () => moving,
  ).then(() => (ended = true));
  await new Promise((r) => setTimeout(r, 2_500));
  assert.equal(ended, false, 'still moving: its turn has not started');
  moving = false;
  messages = [
    { id: 'ask-q', role: 'user' },
    { id: 'r', role: 'agent', status: 'running' },
  ];
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(ended, false, 'its turn runs');
  messages[1]!.status = 'done';
  await wait;
  // withdrawn: out of the conversation and not moving, the wait ends at once
  await turnEnded(
    () => ({ messages: [] }),
    () => undefined,
    'gone',
    () => false,
  );
});

test('a queued message is told as moving for as long as it is out of the conversation on its way to its own turn', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  let release!: () => void;
  const first = new Promise<void>((r) => (release = r));
  let turns = 0;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(_i, on) {
      if (++turns === 1) await first;
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  const chats = ctxRef.chats;
  const save = chats.save;
  const missing: boolean[] = [];
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const running = run('chat_send', { chat: chat.id, text: 'mine' });
    await new Promise((r) => setTimeout(r, 50));
    await run('chat_send', { chat: chat.id, text: 'theirs', message: 'ask-q', queue: true });
    chats.save = function (c: { id: string; messages: { id: string }[] }) {
      if (c.id === chat.id && !c.messages.some((m) => m.id === 'ask-q')) missing.push(chats.held.moving(chat.id, 'ask-q'));
      return save.call(this, c);
    };
    release();
    await running;
    for (let i = 0; i < 100 && turns < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(turns, 2);
    assert.ok(missing.length, 'the message left the conversation on its way');
    assert.ok(
      missing.every((m) => m),
      'told as moving whenever it was out',
    );
    for (let i = 0; i < 100 && chats.held.moving(chat.id, 'ask-q'); i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(chats.held.moving(chat.id, 'ask-q'), false, 'no longer moving once in its own turn');
  } finally {
    ENGINES.claude = real;
    chats.save = save;
  }
});

test("an ask moving to its own turn stays queued when a person's message takes the project's lock first", async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const { turnGates } = await import('../ops/live-sync.ts');
  const { turnEnded } = await import('../agent/ask-turn.ts');
  const real = ENGINES.claude;
  const realGate = turnGates.of;
  let release!: () => void;
  const first = new Promise<void>((r) => (release = r));
  let releasePerson!: () => void;
  const person = new Promise<void>((r) => (releasePerson = r));
  const turns: string[] = [];
  const gated: string[] = [];
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      const k = turns.push(i.prompt);
      if (k === 1) await first;
      // the person's turn steers in what waits to be read, as an engine that steers does
      if (k === 2) {
        await person;
        i.steer?.();
      }
      if (i.gate) await i.gate('note');
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  turnGates.of = (_dir, _chat, message) => (message === 'ask-l' ? async () => (gated.push(message), null) : undefined);
  const chats = ctxRef.chats;
  const save = chats.save;
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const running = run('chat_send', { chat: chat.id, text: 'mine' });
    await new Promise((r) => setTimeout(r, 50));
    await run('chat_send', { chat: chat.id, text: 'theirs', message: 'ask-l', queue: true });
    let raced = false;
    chats.save = function (c: { id: string; messages: { id: string }[] }) {
      // the ask is out of the conversation, about to be sent again: the person's message takes the lock before it
      if (!raced && c.id === chat.id && !c.messages.some((m) => m.id === 'ask-l')) {
        raced = true;
        void chats.send({ chat: chat.id, text: 'person wins', background: true });
      }
      return save.call(this, c);
    };
    release();
    await running;
    for (let i = 0; i < 100 && turns.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(raced);
    assert.match(turns[1] ?? '', /person wins/, "the person's message took the lock first");
    for (let i = 0; i < 100 && !chats.get(chat.id).messages.some((m: { id: string }) => m.id === 'ask-l'); i++) await new Promise((r) => setTimeout(r, 20));
    releasePerson();
    await Promise.race([
      turnEnded(
        () => chats.held.running(chat.id) ?? chats.get(chat.id),
        () => undefined,
        'ask-l',
        (m: string) => chats.held.moving(chat.id, m),
      ),
      new Promise((_, no) => setTimeout(() => no(new Error("the ask's turn never ended")), 3_000)),
    ]);
    assert.equal(turns.length, 3, 'the ask ran as a turn of its own');
    assert.match(turns[2]!, /theirs/);
    assert.doesNotMatch(turns[1]!, /theirs/);
    assert.deepEqual(gated, ['ask-l'], "the ask's own turn is gated");
  } finally {
    ENGINES.claude = real;
    turnGates.of = realGate;
    chats.save = save;
  }
});
