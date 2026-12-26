// The preview's baked frames (runtime/engine-bake.ts) under random edits, undos, reloads, plays, pauses, frames let go
// and files damaged, against an engine and a storage in memory: a frame shown from storage is always the picture the
// film draws there now, and a preview left alone finds every frame of the film that storage has. The model is
// formal/preview-bake. BAKE_WEB_SEED and BAKE_WEB_STEPS choose another walk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baker } from '../runtime/engine-bake.ts';
import type { Answered, Ask } from '../runtime/engine-serve.ts';

const rate = { num: 4, den: 1 };
const FRAMES = 12;
// 17: frames that draw the same, one of them baked after the other was looked up (#2968)
const seeds = process.env.BAKE_WEB_SEED ? [Number(process.env.BAKE_WEB_SEED)] : [2899, 17];
const STEPS = Number(process.env.BAKE_WEB_STEPS ?? 600);

for (const seed of seeds)
  test(`random edits, undos, reloads and lost frames: storage never shows another picture, and what it has is found (seed ${seed})`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const real = globalThis.fetch;
    t.after(() => void (globalThis.fetch = real));
    let state = seed;
    const random = (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return (state >>> 8) % n;
    };
    /** What each frame draws: one byte. */
    let film = Array.from({ length: FRAMES }, (_, f) => f);
    const undo: number[][] = [];
    const store = new Map<string, Uint8Array>();
    const nameOf = (picture: number) => picture.toString(16).padStart(32, '0');
    let shown: number | undefined;
    const turn = async () => {
      for (let i = random(6); i > 0; i--) await Promise.resolve();
    };
    const frameOf = (req: Ask) => (req.at as { frame: number }).frame;
    const ask = async (req: Ask, bytes?: Uint8Array, current?: () => boolean): Promise<Answered> => {
      await turn();
      if (current && !current()) return { answer: { miss: 'superseded' } };
      if (req.op === 'meta') return { answer: { width: 1, height: 1, frames: FRAMES } };
      if (req.op === 'key') return { answer: { key: nameOf(film[frameOf(req)]!) } };
      if (req.op === 'encode') return { answer: {}, bytes };
      if (bytes![1]) return { answer: { miss: 'corrupt' } };
      shown = bytes![0];
      return { answer: {} };
    };
    const exactly = async (req: Ask): Promise<Answered> => {
      const picture = film[frameOf(req)]!;
      await turn();
      return { answer: { width: 1, height: 1, pages: [] }, bytes: new Uint8Array([picture, 0]) };
    };
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      await turn();
      const u = new URL(String(input));
      if (u.pathname === '/api/baked-stamp') return Response.json({ stamp: 's' });
      const name = u.pathname.slice('/baked/engine/'.length, -'.rgba.z'.length);
      if (init?.method === 'PUT') {
        store.set(name, new Uint8Array(init.body as Uint8Array));
        return new Response(null, { status: 204 });
      }
      const f = store.get(name);
      return f ? new Response(f as BufferSource) : new Response(null, { status: 404 });
    }) as typeof fetch;
    const open = () =>
      baker(
        ask,
        exactly,
        'http://stage/',
        '',
        null,
        () => ({}),
        async (names) => {
          await turn();
          return names.filter((n) => store.has(n));
        },
      );
    let b = open();
    const settle = async () => {
      t.mock.timers.tick(1000);
      for (let i = 0; i < 60; i++) await new Promise<void>((r) => setImmediate(r));
    };
    const did = { shown: 0, found: 0, damaged: 0 };
    /** Shows a frame from storage, or says it is drawn. */
    const show = async (frame: number) => {
      const damaged = !!store.get(nameOf(film[frame]!))?.[1];
      shown = undefined;
      const hit = await b.show({ frame, rate });
      if (hit) assert.equal(shown, film[frame], `frame ${frame} shows another picture (seed ${seed})`);
      if (hit) did.shown++;
      if (damaged) assert.ok(!hit, 'a damaged file is not shown');
      if (damaged) did.damaged++;
      return hit;
    };
    const changed = () => b.forget(true);
    for (let step = 0; step < STEPS; step++) {
      const f = random(FRAMES);
      switch (random(9)) {
        case 0:
          undo.push(film);
          film = film.map((p, i) => (i >= f && i < f + 3 ? random(40) : p));
          changed();
          break;
        case 1:
          if (undo.length) {
            film = undo.pop()!;
            changed();
          }
          break;
        case 2:
          b.stop();
          b = open();
          break;
        case 3:
        case 4:
          // a play, too slow where nothing is kept
          b.stop();
          for (let i = f; i < FRAMES; i++) if (!(await show(i))) b.played(i, rate, 1, false);
          break;
        case 5: {
          const names = [...store.keys()];
          if (names.length) store.delete(names[random(names.length)]!);
          break;
        }
        case 6: {
          const file = [...store.values()][random(Math.max(1, store.size))];
          if (file && random(4) === 0) file[1] = 1;
          break;
        }
        case 7:
          // an edit lands somewhere inside a look or a bake
          b.rest(f, rate);
          t.mock.timers.tick(700);
          await turn();
          break;
        default: {
          b.rest(f, rate);
          const had = film.map((p) => store.get(nameOf(p))?.[1] === 0);
          await settle();
          b.stop();
          for (let i = 0; i < FRAMES; i++) {
            if (!had[i]) continue;
            assert.ok(await show(i), `frame ${i} is in storage and not shown (seed ${seed}, step ${step})`);
            did.found++;
          }
        }
      }
    }
    b.stop();
    assert.ok(did.shown > 50 && did.found > 50 && did.damaged > 0, JSON.stringify(did));
  });
