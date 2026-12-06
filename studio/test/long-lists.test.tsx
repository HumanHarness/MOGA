// Long lists make only what is near the screen (nsh's List, features/card-list.tsx): a library of 2000 pictures as
// cards and as rows, and a Marketplace of 2000 packages paged in as its end comes near. The cards made stay a few
// dozen wherever the list is scrolled; the middle of the list shows the middle items, each card its own title (a cell
// given another item makes its card again); what is picked stays picked when its card scrolls away and back, and the
// cells its card leaves show the others unpicked.
// Against `node scripts/many-items.ts` (a project of 2000 pictures and a stand-in Hub of 2000 packages):
//   cd studio && MOGA_SERVER=http://127.0.0.1:8836 nsh test --target web test/long-lists.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8836';
const N = 2000;
/** The most cards (or rows) of one list made at once, wherever it is scrolled: a few screens' worth. */
const MOST = 120;
const pad = (i: number) => String(i).padStart(4, '0');
const name = (i: number) => `p${pad(i)}.png`;
const card = (i: number) => `id:card-media-media/${name(i)}`;
const row = (i: number) => `id:row-media-media/${name(i)}`;
const pack = (i: number) => `id:online-@many/card-${pad(i)}`;
const STORAGE = {
  'moga.server': SERVER,
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.seen-version': '9.9.9',
  'moga.onboarded': '1',
  'moga.setup': 'done',
  'moga.library-view': 'grid',
};

/** Which of the N pictures (or packages) have a card or a row now, by the titles made: one call, where asking for each
 * of the N would take minutes. */
const made = (app: App, sel: (i: number) => string, title = /^p(\d{4})\.png$/) => {
  const out = [
    ...new Set(
      app
        .texts()
        .map((t) => title.exec(t)?.[1])
        .filter((x): x is string => !!x)
        .map(Number),
    ),
  ].sort((a, b) => a - b);
  // each title is its own card's (or row's)
  for (const i of out) expect(app.count(sel(i))).toBe(1);
  return out;
};
const inside = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;
/** Each card made on screen holds its own item's title, not one its cell showed before. */
const ownTitles = (app: App, sel: (i: number) => string, ids: number[]) => {
  let seen = 0;
  for (const i of ids) {
    const box = app.layout(sel(i));
    if (!box || box.hidden) continue;
    const title = app.layout(`text:${name(i)}`);
    if (!title || !inside(title, box)) expect(`${i}: ${JSON.stringify(box)} title ${JSON.stringify(title)}`).toBe('inside');
    seen++;
  }
  expect(seen > 0).toBe(true);
};
/** Scrolls the library to its `at` (0 to 1) and waits for the cards there. */
async function scrollTo(app: App, list: string, at: number) {
  const box = app.layout('id:browser')!;
  const all = app.layout(list)!;
  // where the list is now, from the top of the scroll view, and where it is to be
  const target = all.height * at - (box.y - all.y);
  await app.scroll('id:browser', target);
  await app.wait(600);
}

/** Scrolls the library until the card is in view. */
async function reveal(app: App, sel: string) {
  const box = app.layout('id:browser')!;
  const b = app.layout(sel)!;
  if (b.y >= box.y && b.y + b.height <= box.y + box.height) return;
  await app.scroll('id:browser', b.y - box.y - 40);
  await app.wait(400);
}

async function library(colorScheme: 'light' | 'dark') {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: STORAGE, platform: 'macos' });
  await app.waitFor('id:rail-library', { timeout: 60000 });
  await app.press('id:rail-library');
  await app.waitFor('id:library-grid', { timeout: 20000 });
  await app.waitFor(card(1), { timeout: 20000 });
  return app;
}

test('2000 pictures as cards: few made, the middle shows the middle, picks survive scrolling', async () => {
  const app = await library('light');
  const top = made(app, card);
  console.log(`cards made at the top: ${top.length}; texts on screen: ${app.texts().length}`);
  expect(top.length).toBeGreaterThan(0);
  expect(top.length).toBeLessThan(MOST);
  ownTitles(app, card, top);

  // the first card picked, then the middle of the list
  await reveal(app, card(1));
  await app.press(card(1));
  const idle = app.viewStyle(card(2))?.backgroundColor;
  const picked = app.viewStyle(card(1))?.backgroundColor;
  expect(picked === idle).toBe(false);
  await scrollTo(app, 'id:library-grid', 0.5);
  const mid = made(app, card);
  console.log(`cards made in the middle: ${mid.length} (${mid[0]}–${mid[mid.length - 1]}); texts on screen: ${app.texts().length}`);
  expect(mid.length).toBeGreaterThan(0);
  expect(mid.length).toBeLessThan(MOST);
  expect(mid.includes(1)).toBe(false);
  let counted = 0;
  for (let i = Math.max(1, mid[0] - 150); i <= Math.min(N, mid[mid.length - 1] + 150); i++) counted += app.count(card(i));
  expect(counted).toBeLessThan(MOST);
  // the middle items, one after another
  const centre = mid[Math.floor(mid.length / 2)];
  expect(Math.abs(centre - N / 2) < N / 5).toBe(true);
  expect(mid[mid.length - 1] - mid[0]).toBe(mid.length - 1);
  ownTitles(app, card, mid);

  // the cells that showed the picked card now show others, none of them picked
  const shown = mid.filter((i) => {
    const b = app.layout(card(i));
    return !!b && !b.hidden && !b.clipped;
  });
  for (const i of shown) expect(app.viewStyle(card(i))?.backgroundColor).toBe(idle);

  // a card in the middle picked instead: back at the top the first card is no longer picked, though its card was made
  // again, and back in the middle the one picked still is
  const far = shown[0];
  await app.press(card(far));
  expect(app.viewStyle(card(far))?.backgroundColor).toBe(picked);
  await scrollTo(app, 'id:library-grid', 0);
  await app.waitFor(card(1), { timeout: 5000 });
  await reveal(app, card(1));
  expect(app.viewStyle(card(1))?.backgroundColor).toBe(idle);
  ownTitles(app, card, made(app, card));
  await scrollTo(app, 'id:library-grid', 0.5);
  await app.waitFor(card(far), { timeout: 5000 });
  expect(app.viewStyle(card(far))?.backgroundColor).toBe(picked);
}, 900000);

test('2000 pictures as rows: few made, the middle shows the middle', async () => {
  const app = await library('light');
  await app.press('id:library-view-list');
  await app.waitFor('id:library-rows', { timeout: 10000 });
  await app.waitFor(row(1), { timeout: 10000 });
  const top = made(app, row);
  expect(top.length).toBeGreaterThan(0);
  expect(top.length).toBeLessThan(MOST);
  await scrollTo(app, 'id:library-rows', 0.5);
  const mid = made(app, row);
  console.log(`rows made in the middle: ${mid.length} (${mid[0]}–${mid[mid.length - 1]})`);
  expect(mid.length).toBeLessThan(MOST);
  expect(Math.abs(mid[Math.floor(mid.length / 2)] - N / 2) < N / 5).toBe(true);
  ownTitles(app, row, mid);
  await app.press('id:library-view-grid');
}, 300000);

test('the Marketplace pages in as its end comes near, and makes only what is near the screen', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: STORAGE,
    platform: 'macos',
  });
  await app.waitFor('id:rail-library', { timeout: 60000 });
  await app.press('id:rail-market');
  await app.waitFor(pack(1), { timeout: 20000 });
  const searches = () => app.requests().filter((r) => r.url.endsWith('/hub_search')).length;
  const first = searches();
  // scrolled down again and again, the pages come one after another
  for (let k = 0; k < 12; k++) {
    await app.scroll('id:market-list', 4000);
    await app.wait(400);
  }
  await app.waitUntil(() => searches() >= first + 3, { timeout: 15000 });
  const now = made(app, pack, /^Card (\d{4})$/);
  console.log(`Marketplace: ${searches()} pages asked, cards made ${now.length} (${now[0]}–${now[now.length - 1]})`);
  expect(now[now.length - 1]).toBeGreaterThan(90);
  expect(now.includes(1)).toBe(false);
  expect(now.length).toBeLessThan(MOST);
}, 300000);
