// The files a stage page of no origin asks its Studio for (runtime/app-fetch.ts), its frame loaded again while reads are
// out, as the web comparison loads another version: whatever order the answers come in, each ask gets the file it
// asked for. formal/stage-asks checks the same rule over every order.
import assert from 'node:assert/strict';
import test from 'node:test';

type Page = typeof import('../runtime/app-fetch.ts');
type Ask = { id: number; url: string };

const FILES = ['compositions/main.tsx', 'media/a.png', 'media/b.mp4', 'api/engine-source'];

for (const seed of [71, 72, 73, 74])
  test(`asks across page loads, seed ${seed}`, async () => {
    let state = seed;
    const pick = (n: number) => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % n;
    let pages = 0;
    let page!: Page;
    let open: { url: string; answer: Promise<Response> }[] = [];
    const reads: Ask[] = [];
    const seen = { late: 0, answered: 0 };
    const load = async () => {
      // a module of its own, as each load of the frame has
      page = (await import(`../runtime/app-fetch.ts?page=${seed}-${++pages}`)) as Page;
      open = [];
      page.askVia((m) => m.type === 'fetch' && reads.push({ id: m.id, url: m.url }));
    };
    const mine = new Set<Ask>();
    const answer = async (i: number) => {
      const [ask] = reads.splice(i, 1);
      if (!ask) return;
      if (!mine.delete(ask)) seen.late++;
      page.answered({ id: ask.id, status: 200, data: Buffer.from(ask.url).toString('base64') });
      const at = open.findIndex((o) => o.url === ask.url);
      if (at < 0) return;
      const got = await Promise.race([
        ...open.map(async (o) => ({ o, text: await (await o.answer).clone().text() })),
        new Promise<null>((ok) => setImmediate(ok, null)),
      ]);
      if (!got) return;
      assert.equal(got.text, got.o.url);
      seen.answered++;
      open.splice(open.indexOf(got.o), 1);
    };
    await load();
    for (let i = 0; i < 400; i++) {
      const roll = pick(10);
      if (roll < 5) {
        const url = FILES[pick(FILES.length)]!;
        open.push({ url, answer: page.askApp(url) });
        mine.add(reads.at(-1)!);
      } else if (roll < 9) await answer(pick(Math.max(1, reads.length)));
      else {
        mine.clear();
        await load();
      }
    }
    while (reads.length) await answer(0);
    assert.equal(open.length, 0, 'every ask of the page that stayed is answered');
    assert.ok(seen.late > 5 && seen.answered > 20, JSON.stringify(seen));
  });
