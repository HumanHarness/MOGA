// The readers of a transcription (ops/speech/crew.ts), on the desktop and in the tab (web/src/speech-job.ts), under
// random orders of asks, resizes, loads, answers, failures and ends: every segment is answered once, with its own words,
// or fails with a reason, and no more readers stay than were asked for. And how many the tab starts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Crew, type CrewAsk, type CrewWorker } from '../ops/speech/crew.ts';
import { readersFor } from '../web/src/speech-job.ts';

class Reader extends EventEmitter {
  loaded = false;
  ended = false;
  on_: number | undefined;
  postMessage(a: CrewAsk) {
    assert.ok(this.loaded && !this.ended, 'asked only once loaded, and never after it was let go');
    assert.equal(this.on_, undefined, 'one segment at a time');
    this.on_ = a.samples.length;
  }
  async terminate() {
    this.ended = true;
  }
  load() {
    this.loaded = true;
    this.emit('message', { ready: true });
  }
  answer() {
    const n = this.on_;
    this.on_ = undefined;
    this.emit('message', { heard: { lang: 'en', tokens: [{ text: String(n), t: 0 }] } });
  }
}
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('every segment is answered with its own words or fails with a reason, whatever the readers do', async () => {
  let answered = 0;
  let failed = 0;
  let passedOn = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const rng = random(seed);
    const readers: Reader[] = [];
    const crew = new Crew(() => {
      const r = new Reader();
      readers.push(r);
      return r as unknown as CrewWorker;
    });
    const here = () => readers.filter((r) => !r.ended);
    const pick = (rs: Reader[]) => rs[Math.floor(rng() * rs.length)];
    const settled = new Map<number, string>();
    let asked = 0;
    let over = false;
    const ask = () => {
      const n = ++asked;
      const settle = (what: string) => {
        assert.ok(!settled.has(n), `seed ${seed}: segment ${n} settled once`);
        settled.set(n, what);
      };
      crew.recognise(new Float32Array(n)).then(
        (h) => settle(h.tokens[0]!.text),
        (e: Error) => settle(`failed: ${e.message}`),
      );
    };
    for (let step = 0; step < 80 && !over; step++) {
      const act = rng();
      if (act < 0.3) ask();
      else if (act < 0.45) crew.resize(1 + Math.floor(rng() * 4));
      else if (act < 0.65) pick(here().filter((r) => !r.loaded))?.load();
      else if (act < 0.93) pick(here().filter((r) => r.on_ !== undefined))?.answer();
      else if (act < 0.99) {
        const r = pick(here());
        if (r?.on_ !== undefined && here().length > 1) passedOn++;
        r?.emit('error', new Error('out of memory'));
      } else {
        crew.end(new Error('stopped'));
        over = true;
      }
      await Promise.resolve();
      const working = here().filter((r) => r.on_ !== undefined).length;
      assert.ok(here().length <= Math.max(crew.size, working), `seed ${seed} step ${step}: only one still reading stays past the number asked for`);
    }
    // the readers left go on: all that was asked settles
    for (let i = 0; !over && i < 200; i++)
      for (const r of here())
        if (!r.loaded) r.load();
        else if (r.on_ !== undefined) r.answer();
    await new Promise((r) => setImmediate(r));
    assert.equal(settled.size, asked, `seed ${seed}: each settled`);
    if (over) assert.equal(here().length, 0, `seed ${seed}: none stays after the end`);
    for (const [n, what] of settled) {
      if (what.startsWith('failed: ')) failed++;
      else {
        assert.equal(what, String(n), `seed ${seed}: the words are the segment's own`);
        answered++;
      }
    }
  }
  assert.ok(answered && failed && passedOn, `each happened: ${answered} answered, ${failed} failed, ${passedOn} passed on`);
});

test('the tab starts more readers with more cores and memory, one at the least, and none for a few segments', () => {
  assert.equal(readersFor(100, 1, 1), 1);
  assert.equal(readersFor(1, 64, 64), 1);
  assert.ok(readersFor(100, 16, 16) > readersFor(100, 16, 8));
  assert.ok(readersFor(100, 16, 16) > readersFor(100, 6, 16));
  assert.equal(readersFor(100, 16, 16), readersFor(100, 128, 512), 'no more than the desktop has threads for');
});
