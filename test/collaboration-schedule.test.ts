// #1594. SCHEDULE_SEED=7 replays one run. SCHEDULE_SEEDS=30 explores more.
// Keep each WebSocket FIFO. Choose independently which writer reaches the room next,
// who gets to hear a revision, and which acknowledgements are lost on restart.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { formatFile } from '../core/sync-patch.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { memoryRoom, rng } from './live-room.ts';
import { edit, file, member, ready, until, type Member } from './collaboration-member.ts';

const first = Number(process.env.SCHEDULE_SEED ?? 1);
const count = process.env.SCHEDULE_SEED ? 1 : Number(process.env.SCHEDULE_SEEDS ?? 3);
assert.ok([first, count].every((x) => Number.isSafeInteger(x) && x > 0));
for (let seed = first; seed < first + count; seed++) {
  for (const kind of ['feedback', 'translation', 'undo', 'redo', 'edit'] as const) {
    test(`schedule seed ${seed}: ${kind} in flight, replay and cold join`, async (t) => {
      const trace: string[] = [];
      const random = rng(seed);
      const pick = <T>(xs: T[]) => xs[Math.floor(random() * xs.length)];
      // With one revision retained the reconnect needs full state if both answers were lost.
      const room = memoryRoom('owner', seed % 2 ? 1 : undefined, 'org_team');
      const a = member(t, room, 'A', true);
      const members = [a];
      try {
        await ready(room, members, 1);
        let id = '';
        if (kind === 'feedback') {
          id = ((await a.run('add_note', { composition: 'main', t: 1, text: 'Review' })) as { id: string }).id;
          await ready(room, members, 2);
        }
        const b = member(t, room, 'B');
        members.push(b);
        await ready(room, members, room.saved.rev);
        if (kind === 'undo' || kind === 'redo') {
          await edit(a, 100, 200);
          await ready(room, members, 2);
          if (kind === 'redo') {
            await a.run('undo');
            await ready(room, members, 3);
          }
        }
        const ref = { composition: 'main', id };
        const base = room.saved.rev;
        const tagsFirst = Math.floor(random() * 65536) % 2 === 0;
        if (kind === 'feedback') trace.push(tagsFirst ? 'tag then reply' : 'reply then tag');
        const feedback = (m: Member, tag: boolean) =>
          tag ? m.run('tag_note', { ...ref, tag: 'tag' + m.name }) : m.run('reply_note', { ...ref, text: 'reply' + m.name });
        for (const m of members) m.hold(true);
        await Promise.all(
          members.map((m) => {
            if (kind === 'feedback') return feedback(m, tagsFirst);
            if (kind === 'translation') return m.run('put_strings', { lang: 'en', strings: { [m.name]: 'text' + m.name } });
            if (m === a && kind !== 'edit') return a.run(kind);
            return edit(m, m === a ? 300 : 400);
          }),
        );
        await until(members, () => members.every((m) => m.up.length === 1));
        // Edit again before the first acknowledgement. These changes must outlive the first answer.
        if (kind === 'feedback') await Promise.all(members.map((m) => feedback(m, !tagsFirst)));

        const receive = async (m: Member) => {
          trace.push('receive ' + m.name);
          m.down.shift()!();
          await m.sync.idle();
        };
        const waves = kind === 'feedback' ? 2 : 1;
        for (let wave = 0; wave < waves; wave++) {
          const senders = [...members];
          const start = base + wave * 2;
          for (let j = 1; j <= 2; j++) {
            const m = senders.splice(Math.floor(random() * senders.length), 1)[0];
            await until(members, () => m.up.length === 1);
            const send = m.up.shift()!;
            trace.push('send and replay ' + m.name);
            send();
            send();
            await until(members, () => members.every((c) => c.sync.status().rev + c.down.length === start + j));
            // One reader may hear the first edit while the other's change is still in flight.
            if (j === 1 && random() < 0.5) await receive(pick(members));
          }
          if (wave + 1 < waves) {
            while (members.some((m) => m.down.length)) await receive(pick(members.filter((m) => m.down.length)));
          }
        }
        const end = base + waves * 2;
        const applied = room.applied.slice(base);
        const order = applied.map((m) => m.from!.device.id);
        trace.push('accepted ' + order.join(','));
        assert.equal(new Set(applied.map((m) => m.by + ':' + m.seq)).size, applied.length);
        for (let i = 0; i < waves; i++) assert.deepEqual(order.slice(i * 2, i * 2 + 2).sort(), ['A', 'B']);
        if (kind === 'undo' || kind === 'redo') assert.equal(applied.find((m) => m.from?.device.id === 'A')!.from!.commits.at(-1)!.op, kind);

        // End one process with its acknowledgement still in flight. The other may have
        // heard every message. Start both from persisted copy numbers and agreed files.
        const lost = members.find((m) => m.name === order.at(-1))!;
        const heard = lost === a ? b : a;
        while (heard.down.length) await receive(heard);
        assert.equal(lost.pending, applied.at(-1)!.seq);
        trace.push('lose ack ' + lost.name + ', drop and restart');
        room.drop();
        room.restart();
        for (const m of members) {
          m.restart();
          m.hold(false);
        }
        await ready(room, members, end);
        assert.equal(lost.pending, undefined);
        // Replay the exact write again after the room recovered its persisted sequence numbers.
        // The fresh join below is queued behind this replay.
        lost.replay();
        const keys = [file];
        if (kind === 'feedback') {
          const f = 'library/examples/' + id + '.json';
          keys.push(f);
          const note = room.saved.files[f] as { tags: string[]; thread: { text: string }[] };
          assert.deepEqual(note.tags?.slice().sort(), ['tagA', 'tagB']);
          assert.deepEqual(note.thread?.map((r) => r.text).sort(), ['replyA', 'replyB']);
        } else if (kind === 'translation') {
          keys.push('locales/en.json');
          assert.deepEqual(room.saved.files['locales/en.json'], { A: 'textA', B: 'textB' });
        } else {
          const attrs = parseTsx(formatFile(file, room.saved.files[file])).root[0].children[0].children[0].attrs;
          assert.equal(attrs.x, kind === 'edit' && order.at(-1) === 'A' ? '{300}' : '{400}');
          assert.equal(attrs.y, kind === 'redo' ? '{200}' : '{0}');
        }
        members.push(member(t, room, 'fresh'));
        await ready(room, members, end);
        for (const m of members)
          for (const f of keys) assert.equal(fs.readFileSync(path.join(m.dir, f), 'utf8'), formatFile(f, room.saved.files[f]), m.name + ' ' + f);
        if (process.env.SCHEDULE_TRACE) t.diagnostic(trace.join(' | '));
      } catch (cause) {
        throw new Error(`SCHEDULE_SEED=${seed} ${kind}: ${trace.join(' | ')}`, { cause });
      }
    });
  }
}
