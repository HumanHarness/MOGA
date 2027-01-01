// A package from the Marketplace comes into a project only after the person said yes to it (issue #3259,
// docs/decisions/hub.md#agents-look). The walk: agents offer packages on cards and in words, the person answers in
// time, late, in their own words, skips or refuses, writes while a turn runs and between turns, and the agent calls
// hub_import at any moment, also as an answer lands. The engine is a stub the walk drives; the conversations, the
// operations and the Hub are the real ones, and the agent's side reads the project from disk, as its process does.
//
// The walk keeps its own account of each yes, from what it made the person do. After every import:
// - it went through only when that package has a yes, in this conversation or the one it is an assignment of;
// - it was refused only when there is none.
// A failure prints the walk. Longer ones by hand:
// OFFER_MONKEY_STEPS=400 OFFER_MONKEY_SEEDS=4,5 node --test test/offer-monkey.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { ENGINES } from '../agent/engines.ts';
import type { Question, TurnInput, TurnResult } from '../agent/turn.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { createContext } from '../ops/context.ts';
import { publish } from '../ops/hub.ts';
import { registry } from '../ops/registry.ts';
import { packSource } from '../ops/source-packages.ts';
import { tmpProject } from './helpers.ts';
import { pick, random } from './monkey/random.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const STEPS = Number(process.env.OFFER_MONKEY_STEPS ?? 100);
const SEEDS = (process.env.OFFER_MONKEY_SEEDS ?? '2,3,42,51').split(',').map(Number);

// one name starts another: a yes to the longer is none to the shorter
const PACKAGES = ['@moga/motion', '@moga/motion-poster', '@moga/marks'];

/** A card, and what each answer to it says yes to. */
type Card = { ask: Question; options: string[][]; words: string[] };
const card = (question: string, options: [label: string, ...packages: string[]][], named: string[] = [], multiSelect = false): Card => ({
  ask: {
    question: [question, ...named].join(' '),
    options: options.map(([label, ...ps]) => ({ label, ...(ps.length ? { description: `Brings in ${ps.join(' and ')}` } : {}) })),
    ...(multiSelect ? { multiSelect } : {}),
  },
  // what every option names is no choice
  options: options.map(([, ...ps]) => ps.filter((p) => !options.every((o) => o.slice(1).includes(p)))),
  words: [...named, ...options.flatMap(([, ...ps]) => ps)],
});
const CARDS: ((a: string, b: string) => Card)[] = [
  (a) => card('Use ready pieces?', [['Use them', a], ['Go without']]),
  (a, b) => card('Which pieces?', [['The first', a], ['The second', b], ['Neither']]),
  (a, b) => card('Which of these?', [['One', a], ['Two', b], ['None']], [], true),
  (a) => card('Shall I use', [['Yes'], ['No']], [a]),
  (a) =>
    card('How much of it?', [
      ['All', a],
      ['Some', a],
    ]),
  () => card('How long?', [['15 s'], ['30 s']]),
];

/** A turn the walk drives. */
type Turn = { input: TurnInput; say(text: string): void; end(r: TurnResult): void; said: string; asked: boolean };
type Open = { chat: string; id: string; card: Card; turn: Turn; waits: boolean };

async function walk(seed: number): Promise<number> {
  const r = random(seed);
  const person = createContext(tmpProject());
  const agent = createContext(person.project.dir);
  const turns = new Map<string, Turn>();
  ENGINES.claude = {
    ...ENGINES.claude,
    available: () => ({ ok: true, detail: 'stub' }),
    turn: (input, on) =>
      new Promise((end) => {
        const turn: Turn = { input, end, said: '', asked: false, say: (text) => ((turn.said += text), on({ kind: 'text', text })) };
        turns.set(input.conversation!, turn);
      }),
  };
  const chat = (title: string, parent?: string) => person.chats.create('claude', undefined, title, parent ? { parent } : undefined).id;
  const main = chat('main');
  const part = chat('part', main);
  const chats = [main, part, chat('other')];
  const names: Record<string, string> = Object.fromEntries(chats.map((c, k) => [c, ['main', 'part', 'other'][k]!]));
  const yes = new Map(chats.map((c) => [c, new Set<string>()]));
  const unread = new Map(chats.map((c) => [c, 0]));
  /** The packages the last finished reply of a conversation offered in words, for the person's next message. */
  const offered = new Map<string, string[]>();
  const asks: Open[] = [];
  const trail: string[] = [];
  const agreed = (c: string, p: string) => yes.get(c)!.has(p) || (c === part && yes.get(main)!.has(p));
  const started = async (c: string, before?: Turn) => {
    for (let k = 0; turns.get(c) === before || !turns.get(c); k++) {
      assert.ok(k < 1000, `no turn started in ${names[c]}`);
      await sleep(2);
    }
  };
  /** A message reaches the conversation: it steers the turn that runs, or starts one. */
  const send = async (c: string, text: string, from?: 'orchestrator') => {
    const running = turns.get(c);
    await person.chats.send({ chat: c, text, background: true, ...(from ? { from } : {}) });
    offered.delete(c);
    if (running) unread.set(c, unread.get(c)! + 1);
    else await started(c);
  };

  const offer = async (c: string) => {
    const t = turns.get(c)!;
    const a = pick(r, PACKAGES);
    const made = pick(r, CARDS)(
      a,
      pick(
        r,
        PACKAGES.filter((p) => p !== a),
      ),
    );
    const waits = r() < 0.5;
    process.env.MOGA_QUESTION_MS = waits ? '1000000' : '0';
    const heard = t.input.question!([made.ask]);
    t.asked = true;
    if (!waits) await heard;
    const id = person.chats
      .get(c)
      .messages.findLast((m) => m.asks?.length)!
      .asks!.at(-1)!.id;
    asks.push({ chat: c, id, card: made, turn: t, waits });
    return `${names[c]}: the agent asks ${JSON.stringify(made.ask)}${waits ? '' : ', nobody answers'}`;
  };
  /** One answer of the person's, and the packages it says yes to. */
  const reply = (q: Open): { said: string; allow: boolean; answer?: string; to: string[] } => {
    const n = r();
    if (n < 0.1) return { said: 'skips', allow: true, to: [] };
    if (n < 0.2) return { said: 'refuses', allow: false, to: [] };
    if (n < 0.35) return { said: 'in their own words', allow: true, answer: 'as you think best', to: q.card.words };
    const ks = q.card.ask.options.map((_, k) => k);
    const picked = q.card.ask.multiSelect ? ks.filter(() => r() < 0.5) : [];
    if (!picked.length) picked.push(pick(r, ks));
    const answer = picked.map((k) => q.card.ask.options[k]!.label).join(', ');
    return { said: `"${answer}"`, allow: true, answer, to: picked.flatMap((k) => q.card.options[k]!) };
  };
  const answer = async (q: Open, a: ReturnType<typeof reply>) => {
    asks.splice(asks.indexOf(q), 1);
    const running = turns.get(q.chat);
    const asked = { chat: q.chat, ask: q.id, allow: a.allow, ...(a.answer ? { answers: { [q.card.ask.question]: a.answer } } : {}) };
    await registry.run('answer_agent', asked, person);
    for (const p of a.to) yes.get(q.chat)!.add(p);
    if (q.waits || !a.answer) return;
    // late: it reaches the agent as a message
    offered.delete(q.chat);
    if (!running) return started(q.chat);
    const sent = person.chats.get(q.chat).messages;
    for (let k = 0; k < 1000 && person.chats.get(q.chat).messages.length === sent.length && !sent.at(-1)!.later; k++) await sleep(2);
    unread.set(q.chat, unread.get(q.chat)! + 1);
  };
  const bring = async (c: string, p: string) => {
    const by = { chat: c, message: 'm' };
    const said = await registry.run('hub_import', { name: r() < 0.5 ? p : `${p}@1.0.0` }, { ...agent, by }).then(
      () => '',
      (e: Error) => e.message,
    );
    if (said) assert.match(said, /has not said yes/);
    const dir = path.join(person.project.dir, 'packages', p);
    assert.equal(fs.existsSync(dir), !said, 'what the agent hears is what happened');
    fs.rmSync(dir, { recursive: true, force: true });
    return !said;
  };

  const step = async (): Promise<string> => {
    const c = pick(r, chats);
    const p = pick(r, PACKAGES);
    const t = turns.get(c);
    const n = r();
    if (n < 0.3) {
      const was = agreed(c, p);
      const line = `${names[c]}: the agent imports ${p}`;
      trail.push(line);
      assert.equal(await bring(c, p), was, was ? `${p} has a yes, and is refused` : `${p} came in without a yes`);
      return trail.pop()!;
    }
    if (n < 0.5 && asks.length) {
      const q = pick(r, asks);
      const a = reply(q);
      const line = `${names[q.chat]}: the person ${a.said} to "${q.card.ask.question}"${q.waits ? '' : ', late'}`;
      if (r() < 0.6) return (await answer(q, a), line);
      // at the same moment the agent imports what the card was about: with a yes now or before, or not at all
      const about = q.card.words[0] ?? p;
      trail.push(`${line}, as the agent imports ${about}`);
      const first = r() < 0.5;
      const [, came] = await Promise.all(first ? [answer(q, a), bring(q.chat, about)] : [bring(q.chat, about).then(() => {}), answer(q, a).then(() => false)]);
      if (came) assert.ok(agreed(q.chat, about), `${about} came in without a yes`);
      return trail.pop()!;
    }
    if (n < 0.62 || !t) {
      const k = r();
      const text = k < 0.25 ? `put ${p} in` : 'make it blue';
      const line = `${names[c]}: ${k > 0.85 && c !== part ? 'an orchestrator' : 'the person'} writes "${k > 0.85 && c !== part ? `use ${p}` : text}"${t ? ' while the turn runs' : ''}`;
      if (k > 0.85 && c !== part) return (await send(c, `use ${p}`, 'orchestrator'), line);
      const inWords = t ? [] : (offered.get(c) ?? []);
      await send(c, text);
      for (const x of k < 0.25 ? [...inWords, p] : inWords) yes.get(c)!.add(x);
      return line;
    }
    if (n < 0.7) return (t.input.steer!(), unread.set(c, 0), `${names[c]}: the agent reads what was sent`);
    if (n < 0.78) return (t.say(`I could use ${p}. `), `${names[c]}: the agent says it could use ${p}`);
    if (n < 0.9) return offer(c);
    if (asks.some((q) => q.turn === t && q.waits)) return `${names[c]}: the agent waits`;
    const done = person.chats.stream(c).pipeTo(new WritableStream());
    if (r() < 0.5) t.say(`Shall I use ${p}?`);
    turns.delete(c);
    t.end({ text: t.said || 'Done.', tools: [] });
    await done;
    offered.set(c, t.asked ? [] : PACKAGES.filter((x) => new RegExp(`${x}(?![a-z-])`).test(t.said)));
    if (unread.get(c)) {
      // what it did not read is a turn of its own, written before the person could see how this one ended
      await started(c);
      unread.set(c, unread.get(c)! - 1);
      offered.delete(c);
    }
    return `${names[c]}: the turn ends with "${t.said}"`;
  };

  let imports = 0;
  try {
    for (const c of chats) await send(c, 'explain our delivery');
    for (let k = 0; k < STEPS; k++) {
      trail.push(await step());
      if (/imports/.test(trail.at(-1)!)) imports++;
    }
  } catch (e) {
    throw new Error(`${(e as Error).message}\nseed ${seed}, ${trail.length} steps:\n  ${trail.join('\n  ')}`, { cause: e });
  } finally {
    for (const q of asks.filter((x) => x.waits)) person.chats.answer(q.chat, q.id, false);
    for (const c of chats) person.chats.stop(c);
    for (const t of turns.values()) t.end({ text: 'Done.', tools: [] });
  }
  return imports;
}

test('whatever order offers, answers and imports come in, a package comes in only after a yes to it', async () => {
  const { server, url } = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'local' });
  const was = { claude: ENGINES.claude, ms: process.env.MOGA_QUESTION_MS };
  process.env.MOGA_HUB_URL = url;
  process.env.MOGA_HUB_TOKEN = 'local';
  try {
    for (const name of PACKAGES) {
      const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-offer-')), name.split('/')[1]!);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, 'box.tsx'), 'export default function Box() {\n  return <Rect id="box" w={100} h={100} />;\n}\n');
      fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${path.basename(dir)}\ndescription: Pieces\n---\nUse them.\n`);
      await publish(packSource(dir, { name, version: '1.0.0', title: name, description: 'Pieces', tags: [] }).bytes);
    }
    for (const seed of SEEDS) assert.ok((await walk(seed)) > 0);
  } finally {
    ENGINES.claude = was.claude;
    if (was.ms === undefined) delete process.env.MOGA_QUESTION_MS;
    else process.env.MOGA_QUESTION_MS = was.ms;
    server.close();
  }
});
