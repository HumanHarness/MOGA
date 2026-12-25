// The domains a project lets its `<Html>` pages read from: which addresses that covers, by the same cases the desktop's
// engine is held to (engine/fixture/outside/domains.json); how the list is changed; and that a device shows each domain
// it was never shown, whoever added it and whenever (formal/page-domains/PageDomains.tla).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { domainRefused, domainsIn, refusedDomain, type PageDomains } from '../core/page-domains.ts';
import { createContext } from '../ops/context.ts';
import { pageFolderHash } from '../ops/page-frames.ts';
import { registry } from '../ops/registry.ts';
import { filmProject } from './helpers.ts';

type Cases = { config: unknown; domains: string[]; addresses: Record<string, boolean | string> };
const cases = JSON.parse(fs.readFileSync(new URL('../engine/fixture/outside/domains.json', import.meta.url), 'utf8')) as Cases;

test('a page reads only from the domains its project names', () => {
  const domains = domainsIn(cases.config);
  assert.deepEqual(domains, cases.domains);
  for (const [url, may] of Object.entries(cases.addresses)) {
    const why = domainRefused(new URL(url), domains);
    assert.equal(why === null, may === true, `${url}: ${why}`);
    // the Studio names the domain from what the page's error says, as the desktop's engine words it too
    assert.equal(why === null ? undefined : refusedDomain(`${url}: ${why}`), typeof may === 'string' ? may : undefined, url);
  }
  for (const none of [undefined, null, {}, { pageDomains: 'cdn.example.com' }]) assert.deepEqual(domainsIn(none), []);
});

const setup = () => {
  const ctx = createContext(filmProject());
  const config = path.join(ctx.project.dir, 'moga.json');
  const read = () => JSON.parse(fs.readFileSync(config, 'utf8')) as Record<string, unknown>;
  return {
    ctx,
    read,
    /** what sync or a folder copied here brings */
    write: (add: Record<string, unknown>) => fs.writeFileSync(config, JSON.stringify({ ...read(), ...add }, null, 2) + '\n'),
    change: (i: { add?: string[]; remove?: string[] }) => registry.run('page_domains', i, ctx) as Promise<PageDomains>,
    seen: (domains: string[]) => registry.run('page_domains_seen', { domains }, ctx) as Promise<PageDomains>,
  };
};

test('domains are added as a person writes them, taken away, and nothing else of the project changes', async () => {
  const { read, change, ctx } = setup();
  const before = read();
  assert.deepEqual(await change({}), { domains: [], unseen: [] });
  const now = await change({ add: ['CDN.example.com', 'https://fonts.example.com/css2?family=Inter', 'cdn.example.com.'] });
  // chosen here, so there is nothing to show
  assert.deepEqual(now, { domains: ['cdn.example.com', 'fonts.example.com'], unseen: [] });
  assert.deepEqual(read(), { ...before, pageDomains: now.domains });
  for (const bad of ['localhost', '192.168.1.1', 'http://cdn.example.com', '*.example.com', 'cdn.example.com:8443', 'a b'])
    await assert.rejects(change({ add: [bad] }), /not a public web domain/, bad);
  assert.deepEqual(read().pageDomains, now.domains);
  await assert.rejects(change({ add: Array.from({ length: 49 }, (_, i) => `d${i}.example.com`) }), /at most/);
  await change({ remove: now.domains });
  assert.deepEqual(read(), before);
  // and a view of a public link has a list, which cannot be changed
  ctx.project.config.view = { hub: '', token: 't', project: 'p', name: 'n', include: [], allow_copy: false, size: 0, opened: '' };
  await assert.rejects(change({ add: ['cdn.example.com'] }), /view of a public link/);
});

test("a page's frames are of the domains it could read from", async () => {
  const { ctx, change } = setup();
  fs.mkdirSync(path.join(ctx.project.dir, 'pages'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'pages/one.html'), 'x');
  const hash = () => pageFolderHash(ctx.project.dir, 'pages/one.html');
  const none = await hash();
  await change({ add: ['cdn.example.com'] });
  const one = await hash();
  assert.notEqual(one, none);
  await change({ remove: ['cdn.example.com'] });
  assert.equal(await hash(), none);
});

test('monkey: every domain that came from elsewhere is shown here until the person was shown it', async () => {
  let seed = 7;
  const random = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) >> 8) % n;
  const { read, write, change, seen } = setup();
  const all = ['a.example.com', 'b.example.com', 'c.example.com', 'd.example.com'];
  let list = new Set<string>();
  let shownHere = new Set<string>();
  /** the note on screen, which may be older than the project */
  let note: string[] = [];
  for (let step = 0; step < 300; step++) {
    const d = all[random(all.length)]!;
    let now: PageDomains;
    switch (random(5)) {
      case 0: // someone else's change
        if (!list.delete(d)) list.add(d);
        write({ pageDomains: [...list] });
        now = await change({});
        break;
      case 1:
        now = await change({ add: [d] });
        list.add(d);
        shownHere.add(d);
        break;
      case 2:
        now = await change({ remove: [d] });
        list.delete(d);
        break;
      case 3: // the note is drawn again
        now = await change({});
        note = now.domains;
        break;
      default:
        now = await seen(note);
        for (const n of note) shownHere.add(n);
    }
    // a device forgets a domain only when it changes its own records while the list does not hold it
    if (now.domains.length !== list.size) assert.fail(`${step}: ${now.domains}`);
    assert.deepEqual(new Set(now.domains), list);
    for (const x of now.domains) if (!shownHere.has(x)) assert.ok(now.unseen.includes(x), `${step}: ${x} was never shown`);
    assert.deepEqual(domainsIn(read()), now.domains);
  }
  await seen((await change({})).domains);
  assert.deepEqual((await change({})).unseen, []);
});
