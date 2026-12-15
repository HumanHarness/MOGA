// Two tabs of one browser on the same project (web/src/tabs.ts, docs/decisions/sync.md#atomic): each keeps the project
// in memory and mirrors it to browser storage. A tab hears the other's writes and takes them, and two edits to
// different properties of one composition made at once in the two tabs both survive a reload. Before, the second
// tab's mirror wrote its older copy over the first's edit. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { Page } from 'playwright';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-tabs-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
if (!real) {
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
}
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const started = (page: Page) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 60_000 });
const op = (page: Page, name: string, input: object) =>
  page.evaluate(
    async ([n, i]) => (await fetch(`/api/ops/${n}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(i) })).json(),
    [name, input] as const,
  ) as Promise<{ ok: boolean; result: any; error?: string }>;
// the composition both tabs edit, in TSX, with a text each tab changes
const TABS = 'compositions/tabs.tsx';
const SOURCE = `export default (
  <Composition id="tabs" width={1920} height={1080} fps={30} duration={2}>
    <Text id="heard" text="" />
    <Text id="one" text="" />
    <Text id="two" text="" />
  </Composition>
);
`;
/** A tab sets the text of one of the composition's texts. */
const say = (page: Page, element: string, text: string) => op(page, 'set_tsx_attr', { path: TABS, element, attr: 'text', value: JSON.stringify(text) });
/** The composition's source as a tab has it. */
const source = async (page: Page) => (await op(page, 'read_tsx', { path: TABS })).result?.text as string | undefined;

test('two tabs: each hears the other, and edits made at once in both survive a reload', { timeout: 180_000 }, async () => {
  const context = await browser.newContext();
  const a = await context.newPage();
  await a.goto(base);
  await started(a);
  const made = await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.ok(made.ok, made.error);
  const b = await context.newPage();
  await b.goto(base);
  await started(b);
  // b read the project from storage after a's mirror (every second)
  await a.waitForTimeout(1500);
  // b has the project in memory
  assert.ok(await source(b));
  // a's edit reaches b without a reload
  assert.ok((await say(a, 'heard', 'from a')).ok, 'a writes');
  await b.waitForFunction(
    async () =>
      JSON.stringify(
        (
          await (
            await fetch('/api/ops/read_tsx', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ path: 'compositions/tabs.tsx' }),
            })
          ).json()
        ).result,
      ).includes('from a'),
    null,
    { timeout: 10_000, polling: 300 },
  );
  const named = await op(a, 'snapshot', { name: 'Across tabs' });
  assert.ok(named.ok && named.result.tree[TABS]);
  await b.waitForFunction(
    async (id) => {
      const { result } = await (await fetch('/api/ops/history', { method: 'POST', body: JSON.stringify({ snapshots: true }) })).json();
      return result.some((c: { id: string; tree?: unknown }) => c.id === id && !('tree' in c));
    },
    named.result.id,
    { timeout: 10_000, polling: 300 },
  );
  // both at once, before either mirror runs: different elements of one composition
  const [ra, rb] = await Promise.all([say(a, 'one', 'a'), say(b, 'two', 'b')]);
  assert.ok(ra.ok && rb.ok, JSON.stringify([ra, rb]));
  await a.waitForTimeout(4000);
  for (const p of [a, b]) {
    const c = (await source(p)) ?? '';
    assert.ok(c.includes('id="one" text="a"') && c.includes('id="two" text="b"'), `a tab has both edits: ${c}`);
  }
  await b.close();
  await a.reload();
  await started(a);
  const c = (await source(a)) ?? '';
  assert.ok(c.includes('id="one" text="a"') && c.includes('id="two" text="b"') && c.includes('from a'), `storage has both edits: ${c}`);
  await context.close();
});
test('two tabs keep first replies, tags and translations across a reload', { timeout: 90000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const a = await context.newPage();
  await a.goto(base);
  await started(a);
  const made = await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.ok(made.ok, made.error);
  const note = await op(a, 'add_note', { composition: 'tabs', t: 1, text: 'Review' });
  assert.ok(note.ok, note.error);
  const ref = { composition: 'tabs', id: note.result.id };
  const b = await context.newPage();
  await b.goto(base);
  await started(b);
  const review = async (page: Page) => {
    const list = await op(page, 'list_notes', { composition: 'tabs' });
    assert.ok(list.ok, list.error);
    return list.result.find((n: { id: string }) => n.id === ref.id);
  };
  for (let i = 0; i < 50 && !(await review(b)); i++) await b.waitForTimeout(100);
  assert.ok(await review(b), 'both tabs have the note');
  // Hold the mirror lock until both tabs have made all three edits from the same base.
  const lock = await a.evaluateHandle(
    () =>
      new Promise<() => void>((ready) => {
        void navigator.locks.request('moga-opfs', () => new Promise<void>((release) => ready(release)));
      }),
  );
  try {
    for (const [page, name] of [
      [a, 'first'],
      [b, 'second'],
    ] as const) {
      const r = await op(page, 'reply_note', { ...ref, text: name });
      assert.ok(r.ok, r.error);
      const tag = await op(page, 'tag_note', { ...ref, tag: name });
      assert.ok(tag.ok, tag.error);
      const locale = await op(page, 'put_strings', { lang: 'fr', strings: { [name]: name } });
      assert.ok(locale.ok, locale.error);
    }
  } finally {
    await lock.evaluate((release) => release());
  }
  const both = async (p: Page) => {
    for (let i = 0; i < 50; i++) {
      const n = await review(p);
      if (n?.tags?.length === 2 && n.thread?.length === 2) break;
      await p.waitForTimeout(100);
    }
    const n = await review(p);
    assert.deepEqual(n.thread.map((r: { text: string }) => r.text).sort(), ['first', 'second']);
    assert.deepEqual(n.tags.sort(), ['first', 'second']);
  };
  await both(a);
  await both(b);
  await b.close();
  await a.reload();
  await started(a);
  await both(a);
  // A mirror after reload can replace the file between getFile() and text(). Read the
  // persisted result under the same lock as every writer so the snapshot stays valid.
  const translated = await a.evaluate(() =>
    navigator.locks.request('moga-opfs', async () => {
      const root = await navigator.storage.getDirectory();
      const moga = await root.getDirectoryHandle('moga');
      const project = await moga.getDirectoryHandle('project');
      const locales = await project.getDirectoryHandle('locales');
      const handle = await locales.getFileHandle('fr.json');
      return JSON.parse(await (await handle.getFile()).text());
    }),
  );
  assert.deepEqual(translated, { first: 'first', second: 'second' });
});
